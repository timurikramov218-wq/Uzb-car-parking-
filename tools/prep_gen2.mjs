// Общая подготовка машины игрока: запекает трансформации, разворачивает передом к +Z, масштабирует в метры,
// режет колёса по четвертям на WHEEL_xx (крутятся) и CAL_xx (суппорты), упрощает салон, сжимает meshopt.
// node prep_gen.mjs in.glb out.glb cfg.json
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, join, simplifyPrimitive, prune, meshopt, textureCompress, transformMesh, compactPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
const [,, inp, out, cfgPath] = process.argv;
const C = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const RE = k => C[k] ? new RegExp(C[k], 'i') : null;
const WN = RE('wheelNode'), CN = RE('calNode'), DROP = RE('drop'), WHEEL = RE('wheel'), CAL = RE('cal'), INT = RE('interior'), MID = RE('mid');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp), root = doc.getRoot();
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const scene = root.listScenes()[0];
const pathOf = n => { const a = []; for (let p = n; p; p = p.getParentNode()) a.push(p.getName()); return a.join('/'); };
// 1) запекаем мировые матрицы в вершины, все меши — прямо под сценой
const items = [];
for (const n of root.listNodes()) {
  n.setSkin(null);
  const m = n.getMesh(); if (!m) continue;
  if (DROP && DROP.test(pathOf(n))) { n.setMesh(null); continue; }
  items.push([n, m, n.getWorldMatrix(), pathOf(n)]);
}
const used = new Map();
const pathMap = new Map();
for (const [n, m, W, P] of items) {
  const mm = used.has(m) ? m.clone() : m; used.set(m, 1);
  transformMesh(mm, W);
  const nn = doc.createNode(n.getName()).setMesh(mm); scene.addChild(nn); n.setMesh(null); pathMap.set(nn, P);
}
for (const n of root.listNodes()) if (!n.getMesh() && n.getParentNode()) n.dispose();
for (const c of scene.listChildren()) if (!c.getMesh()) c.dispose();
const meshes = () => scene.listChildren().filter(n => n.getMesh());
const box = () => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], v = [];
  for (const n of meshes()) for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], v[j]); mx[j] = Math.max(mx[j], v[j]); } } }
  return { mn, mx }; };
const apply = M => { for (const n of meshes()) transformMesh(n.getMesh(), M); };
// 2) длинная ось → Z; перед → +Z (по материалу задних фонарей или явному флагу)
let b = box();
if (b.mx[0] - b.mn[0] > b.mx[2] - b.mn[2]) apply([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
b = box(); const cx = (b.mn[0] + b.mx[0]) / 2, cz = (b.mn[2] + b.mx[2]) / 2, s = C.len / (b.mx[2] - b.mn[2]);
apply([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, -cx * s, -b.mn[1] * s, -cz * s, 1]);
if (C.flip) apply([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]);
b = box(); console.log('box', b.mn.map(x => x.toFixed(2)), b.mx.map(x => x.toFixed(2)));
// 3) колёса: треугольники колёсных материалов → четверть по центру треугольника; далёкие (запаска и т.п.) остаются в кузове
const groups = {};
for (const k of ['FL', 'FR', 'RL', 'RR']) for (const t of ['WHEEL', 'CAL']) { const g = doc.createNode(t + '_' + k); scene.addChild(g); groups[t + '_' + k] = g; }
const quad = (x, z) => (z > 0 ? 'F' : 'R') + (x > 0 ? 'L' : 'R');
const wheelTris = [];
for (const n of meshes()) for (const p of n.getMesh().listPrimitives()) {
  const mn = p.getMaterial()?.getName() || '', P = pathMap.get(n) || '';
  const kind = (WN && WN.test(P)) || (WHEEL && WHEEL.test(mn)) ? 'WHEEL' : (CN && CN.test(P)) || (CAL && CAL.test(mn)) ? 'CAL' : null; if (!kind) continue;
  wheelTris.push([n, p, kind]);
}
// центры колёс: медиана центров треугольников WHEEL в каждой четверти
const cen = {}; const v0 = [], v1 = [], v2 = [];
const tris = p => { const idx = p.getIndices(); const cnt = idx ? idx.getCount() : p.getAttribute('POSITION').getCount(); const out = []; for (let i = 0; i < cnt; i += 3) out.push(idx ? [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)] : [i, i + 1, i + 2]); return out; };
const centroid = (a, t) => { a.getElement(t[0], v0); a.getElement(t[1], v1); a.getElement(t[2], v2); return [0, 1, 2].map(j => (v0[j] + v1[j] + v2[j]) / 3); };
const samples = {};
for (const [, p, kind] of wheelTris) { if (kind !== 'WHEEL') continue; const a = p.getAttribute('POSITION'); for (const t of tris(p)) { const c = centroid(a, t); if (c[1] > (C.wheelTop || 1.2)) continue; (samples[quad(c[0], c[2])] ||= []).push(c); } }
const med = arr => { const s = [...arr].sort((x, y) => x - y); return s[s.length >> 1]; };
for (const [k, arr] of Object.entries(samples)) cen[k] = [0, 1, 2].map(j => med(arr.map(c => c[j])));
console.log('wheel centres', JSON.stringify(Object.fromEntries(Object.entries(cen).map(([k, c]) => [k, c.map(x => +x.toFixed(2))]))));
const WR = C.wr || 0.55;
for (const [n, p, kind] of wheelTris) {
  const a = p.getAttribute('POSITION'), parts = {}, rest = [];
  for (const t of tris(p)) { const c = centroid(a, t), q = quad(c[0], c[2]), w = cen[q];
    if (w && Math.hypot(c[0] - w[0], c[1] - w[1], c[2] - w[2]) < WR) (parts[q] ||= []).push(...t); else rest.push(...t); }
  for (const [q, ids] of Object.entries(parts)) {
    const np = p.clone(); np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(ids))); compactPrimitive(np);
    groups[kind + '_' + q].addChild(doc.createNode(kind + q).setMesh(doc.createMesh().addPrimitive(np)));
  }
  if (rest.length) { p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(rest))); compactPrimitive(p); } else n.getMesh().removePrimitive(p);
}
for (const g of Object.values(groups)) if (!g.listChildren().length) g.dispose();
console.log('groups', Object.keys(groups).filter(k => groups[k].listChildren().length).join(' '));

// 3б) светящиеся накладки: копии треугольников фонарей/фар с маской свечения из их же текстуры (красное — стоп, яркое — фары)
const maskCache = new Map();
async function maskTex(tex, kind, LUM = C.headLum || 0.55) {
  const key = tex.getName() + kind + LUM + tex.getImage().byteLength; if (maskCache.has(key)) return maskCache.get(key);
  const { data, info } = await sharp(Buffer.from(tex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const o = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < o.length; i++) { const r = data[i*3]/255, g = data[i*3+1]/255, b = data[i*3+2]/255, mx = Math.max(r,g,b), mn = Math.min(r,g,b), l = 0.3*r+0.59*g+0.11*b;
    let v = 0;
    if (kind === 'red') v = r > 0.18 && r > g * 1.7 && r > b * 1.7 ? Math.min(1, (r - Math.max(g, b)) * 2.2) : 0;
    else v = mx - mn < 0.25 && l > LUM ? Math.min(1, (l - LUM) / (1 - LUM) * 1.6) : 0;
    o[i] = Math.round(v * 255); }
  const png = await sharp(o, { raw: { width: info.width, height: info.height, channels: 1 } }).blur(0.6).png().toBuffer();
  const t = doc.createTexture(key).setImage(new Uint8Array(png)).setMimeType('image/png'); t.mask = { o, w: info.width, h: info.height }; maskCache.set(key, t); return t;
}
for (const ov of C.overlays || []) {
  const re = new RegExp(ov.mat, 'i'); let mat = null;
  let done = 0; const L = C.len, zc = ov.z ?? 0.3;
  for (const n of meshes()) for (const p of n.getMesh().listPrimitives()) {
    if (!re.test(p.getMaterial()?.getName() || '')) continue; const t0 = p.getMaterial().getBaseColorTexture(); if (!t0) continue;
    const mt = await maskTex(t0, ov.mask, ov.lum); mat = mt.ovl?.[ov.name] || ((mt.ovl ||= {})[ov.name] = doc.createMaterial(ov.name).setBaseColorTexture(mt));
    const a = p.getAttribute('POSITION'), uv = p.getAttribute('TEXCOORD_0'), ids = [], q = [0, 0], M = mt.mask;
    const smp = (u, v) => { const x = Math.floor(((u % 1) + 1) % 1 * M.w), y = Math.floor(((v % 1) + 1) % 1 * M.h); return M.o[y * M.w + x]; };
    const lit = t => { let su = 0, sv = 0; for (const i of t) { uv.getElement(i, q); su += q[0]; sv += q[1]; if (smp(q[0], q[1]) > 8) return true; } return smp(su / 3, sv / 3) > 8; };
    for (const t of tris(p)) { const c = centroid(a, t); if ((ov.side === 'rear' ? c[2] < -L * zc : c[2] > L * zc) && lit(t)) ids.push(...t); }
    if (!ids.length) continue;
    const np = p.clone(); np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(ids))); compactPrimitive(np); np.setMaterial(mat);
    scene.addChild(doc.createNode(ov.name).setMesh(doc.createMesh(ov.name).addPrimitive(np))); done += ids.length / 3;
  }
  console.log('overlay', ov.name, done);
}
// 3в) краска в атласе: альфа = где краска; цвет краски → серый «рельеф» (в игре умножается на выбранный цвет)
if (C.paintAtlas) {
  const re = new RegExp(C.paintAtlas.mat, 'i'), seen = new Set();
  for (const m of root.listMaterials()) { if (!re.test(m.getName())) continue; const t = m.getBaseColorTexture(); if (!t || seen.has(t)) continue; seen.add(t);
    const { data, info } = await sharp(Buffer.from(t.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const N = info.width * info.height, ref = C.paintAtlas.ref.map(x => x / 255), rl = 0.3*ref[0]+0.59*ref[1]+0.11*ref[2], tol = C.paintAtlas.tol || 0.06;
    const o = Buffer.alloc(N * 4); let cnt = 0, linL = 0, linN = 0;
    for (let i = 0; i < N; i++) { const r = data[i*3]/255, g = data[i*3+1]/255, b = data[i*3+2]/255, l = 0.3*r+0.59*g+0.11*b || 1e-4;
      // насколько оттенок совпадает с краской (после нормировки яркости) и яркость в разумных пределах
      const k = rl / l, d = Math.hypot(r*k - ref[0], g*k - ref[1], b*k - ref[2]), lr = l / rl;
      let a = Math.max(0, Math.min(1, (tol * 1.6 - d) / (tol * 0.6))) * Math.max(0, Math.min(1, (lr - 0.5) / 0.15)) * Math.max(0, Math.min(1, (2.2 - lr) / 0.3));
      o[i*4] = data[i*3]; o[i*4+1] = data[i*3+1]; o[i*4+2] = data[i*3+2]; o[i*4+3] = Math.round(255 * a); cnt += a;
      if (a > 0.9) { linL += 0.2126 * Math.pow(r, 2.2) + 0.7152 * Math.pow(g, 2.2) + 0.0722 * Math.pow(b, 2.2); linN++; } }
    // закрываем дыры маски (тёмные стыки панелей, тени, шум): расширение и сжатие альфы, но только по малонасыщенным
    // пикселям — салатовые полосы, логотипы и т.п. остаются вне краски; тёмные стыки затем просто темнее в шейдере
    const R = C.paintAtlas.close || 0, W = info.width, H = info.height;
    if (R) {
      const A = new Float32Array(N); for (let i = 0; i < N; i++) A[i] = o[i*4+3] / 255;
      const pass = (src, f) => { const t = new Float32Array(N), u = new Float32Array(N);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let m = src[y*W+x]; for (let d = -R; d <= R; d++) { const xx = Math.min(W-1, Math.max(0, x+d)); m = f(m, src[y*W+xx]); } t[y*W+x] = m; }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let m = t[y*W+x]; for (let d = -R; d <= R; d++) { const yy = Math.min(H-1, Math.max(0, y+d)); m = f(m, t[yy*W+x]); } u[y*W+x] = m; }
        return u; };
      const Cl = pass(pass(A, Math.max), Math.min);
      let filled = 0;
      for (let i = 0; i < N; i++) { const r = data[i*3]/255, g = data[i*3+1]/255, b = data[i*3+2]/255, sat = Math.max(r,g,b) - Math.min(r,g,b), l = 0.3*r+0.59*g+0.11*b;
        if (Cl[i] > 0.85 && Cl[i] > A[i] && sat < (C.paintAtlas.closeSat || 0.08) && l > (C.paintAtlas.closeMinL || 0.04)) { o[i*4+3] = Math.round(255 * Cl[i]); filled++; } }
      console.log('paint mask closed', filled);
    }
    const png = await sharp(o, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    t.setImage(new Uint8Array(png)).setMimeType('image/png'); fs.writeFileSync('ac/paintmask_' + m.getName().replace(/\W/g, '').slice(-12) + '.png', png);
    console.log('paint atlas', m.getName(), 'coverage', (cnt / N).toFixed(3), 'linear lum', (linL / linN).toFixed(4));
  }
}
await doc.transform(dedup(), join({ keepNamed: false }), weld());
// 4) упрощение: салон сильно, детали средне, колёса слегка
const done = new Set();
const simp = (p, r, e) => { if (done.has(p)) return; done.add(p); simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error: e }); };
for (const n of root.listNodes()) { const m = n.getMesh(); if (!m) continue; const inWheel = /^(WHEEL|CAL)_/.test(n.getParentNode()?.getName() || '');
  for (const p of m.listPrimitives()) { const mn = p.getMaterial()?.getName() || '';
    if (inWheel) simp(p, C.wheelRatio || 0.5, 0.004);
    else if (INT && INT.test(mn)) simp(p, C.intRatio || 0.3, 0.01);
    else if (MID && MID.test(mn)) simp(p, C.midRatio || 0.5, 0.005);
    if (!p.getIndices() || p.getIndices().getCount() < 3) p.dispose(); } }
await doc.transform(weld(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 85 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);
let vv = 0, np = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { vv += p.getAttribute('POSITION').getCount(); np++; }
console.log('verts', vv, 'prims', np, 'size', fs.statSync(out).size);
