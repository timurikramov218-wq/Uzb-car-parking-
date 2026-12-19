// Range Rover Electric (низкополигональная модель с одним атласом) → models/rr.glb для игры.
// Кузов: краска в альфе атласа (перекрашивается), карта металла/шероховатости/лака из атласа (хром, чёрный глянец, краска).
// Стёкла — отдельный меш. Фары/фонари — светящиеся накладки с маской. Колёса заменены круглыми (64 сегмента)
// с текстурой дисков из атласа, прорезями между спицами, тормозным диском и суппортом.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, prune, meshopt, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
const [,, inp, outp] = process.argv;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const src = await io.read(inp);
const sp = src.getRoot().listMeshes()[0].listPrimitives()[0];
const P = sp.getAttribute('POSITION'), Nn = sp.getAttribute('NORMAL'), T = sp.getAttribute('TEXCOORD_0'), I = sp.getIndices().getArray();
const atlasPng = Buffer.from(src.getRoot().listMaterials()[0].getBaseColorTexture().getImage());
const { data: AT, info: AI } = await sharp(atlasPng).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const S = AI.width;
const ATB = await sharp(atlasPng).removeAlpha().blur(1.6).raw().toBuffer();
const px = (u, v) => { const x = Math.min(S - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * S))), y = Math.min(S - 1, Math.max(0, Math.floor((((v % 1) + 1) % 1) * S))), i = (y * S + x) * 3; return [AT[i] / 255, AT[i + 1] / 255, AT[i + 2] / 255]; };
const lum = c => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const sat = c => Math.max(...c) - Math.min(...c);

// ---------- маска краски (Belgravia Green) ----------
const cl = x => Math.max(0, Math.min(1, x));
// краска: зелёно-бирюзовый оттенок с заметной насыщенностью (по HSV), мягкие края
const paintA = c => { const mx = Math.max(...c), mn = Math.min(...c), d = mx - mn; if (mx < 0.02 || d < 1e-4) return 0;
  let h = mx === c[0] ? ((c[1] - c[2]) / d) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4; h /= 6; if (h < 0) h += 1;
  const sv = d / mx;
  return cl((h - 0.27) / 0.05) * cl((0.58 - h) / 0.05) * cl((sv - 0.07) / 0.06) * cl((mx - 0.05) / 0.05); };

// ---------- геометрия: классификация треугольников ----------
const v = [0, 0, 0], n = [0, 0, 0], t = [0, 0];
const ZF = 1.6865, ZR = -1.3325, WY = 0.4035, R = 0.4035;
const isWheelV = p => { const ax = Math.abs(p[0]), zc = p[2] > 0.2 ? ZF : ZR; return ax > 0.69 && ax < 1.0 && Math.hypot(p[1] - WY, p[2] - zc) < 0.415; };
const body = [], glass = [], tail = [], head = [];
let wheelTris = 0;
for (let i = 0; i < I.length; i += 3) {
  const ps = [], uvs = []; let allW = true;
  for (let k = 0; k < 3; k++) { P.getElement(I[i + k], v); T.getElement(I[i + k], t); ps.push([...v]); uvs.push([...t]); if (!isWheelV(v)) allW = false; }
  if (allW) { wheelTris++; continue; }
  const c = [0, 1, 2].map(j => (ps[0][j] + ps[1][j] + ps[2][j]) / 3), cu = (uvs[0][0] + uvs[1][0] + uvs[2][0]) / 3, cv = (uvs[0][1] + uvs[1][1] + uvs[2][1]) / 3;
  // цвет треугольника: среднее по 7 точкам
  const smp = [[1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2], [0.45, 0.45], [0.7, 0.15], [0.15, 0.7]].map(([a, b]) => px(uvs[0][0] * (1 - a - b) + uvs[1][0] * a + uvs[2][0] * b, uvs[0][1] * (1 - a - b) + uvs[1][1] * a + uvs[2][1] * b));
  const col = [0, 1, 2].map(j => smp.reduce((s, q) => s + q[j], 0) / smp.length);
  const tri = [I[i], I[i + 1], I[i + 2]];
  // стекло: тёмное, без цвета, выше пояса; не краска
  if (c[1] > 1.15 && lum(col) < 0.36 && sat(col) < 0.1 && col[2] >= col[1] - 0.012) glass.push(tri); else body.push(tri);      // стекло: сине-серое (краска — зелёная)
  if (c[2] < -2.15 && c[1] > 0.55 && smp.some(q => q[0] > 0.2 && q[0] > q[1] * 1.8 && q[0] > q[2] * 1.8)) tail.push(tri);      // только треугольники с красным
  if (c[2] > 2.2 && c[1] > 0.72 && c[1] < 1.08 && Math.abs(c[0]) > 0.4) head.push(tri);      // фары по бокам (не решётка и не номер)
}
console.log('wheel tris removed', wheelTris, 'body', body.length, 'glass', glass.length, 'tail', tail.length, 'head', head.length);

// ---------- текстуры кузова ----------
const N = S * S, maskA = Buffer.alloc(N); let linL = 0; const base = Buffer.alloc(N * 4), mr = Buffer.alloc(N * 3), mTail = Buffer.alloc(N), mHead = Buffer.alloc(N);
let pr = 0, pg = 0, pb = 0, pc = 0;
for (let i = 0; i < N; i++) {
  const c = [AT[i * 3] / 255, AT[i * 3 + 1] / 255, AT[i * 3 + 2] / 255], l = lum(c), s = sat(c), a = paintA([ATB[i * 3] / 255, ATB[i * 3 + 1] / 255, ATB[i * 3 + 2] / 255]);
  if (a > 0.9) { pr += c[0]; pg += c[1]; pb += c[2]; pc++; }
  base[i * 4] = AT[i * 3]; base[i * 4 + 1] = AT[i * 3 + 1]; base[i * 4 + 2] = AT[i * 3 + 2]; maskA[i] = Math.round(255 * a);
  if (a > 0.9) { const lin = x => Math.pow(x, 2.2); linL += 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]); }
  // не-краска: хром (светлое без цвета), чёрный глянец (тёмное), прочее
  const chrome = Math.max(0, Math.min(1, (l - 0.38) / 0.2)) * Math.max(0, Math.min(1, (0.12 - s) / 0.06));
  const dark = Math.max(0, Math.min(1, (0.14 - l) / 0.08));
  let rough = 0.5 + (0.2 - 0.5) * chrome + (0.32 - 0.5) * dark, metal = 0.3 + (0.85 - 0.3) * chrome + (0.15 - 0.3) * dark, cc = 0.2 + (0.35 - 0.2) * chrome + (0.6 - 0.2) * dark;
  rough += (0.3 - rough) * a; metal += (0.55 - metal) * a; cc += (1 - cc) * a;
  mr[i * 3] = Math.round(cc * 255); mr[i * 3 + 1] = Math.round(rough * 255); mr[i * 3 + 2] = Math.round(metal * 255);
  // маски света: красное — стоп-сигналы, светлое белое — фары/ДХО
  const red = c[0] > 0.2 && c[0] > c[1] * 1.8 && c[0] > c[2] * 1.8 ? Math.min(1, (c[0] - Math.max(c[1], c[2])) * 2.4) : 0;
  mTail[i] = Math.round(red * 255);
  mHead[i] = Math.round(255 * (s < 0.2 && l > 0.7 ? Math.min(1, (l - 0.7) / 0.25 * 1.4) : 0));
}
const paintHex = '#' + [pr, pg, pb].map(x => Math.round(Math.pow(x / pc, 1) * 255).toString(16).padStart(2, '0')).join('');
console.log('paint mean', paintHex, 'coverage', (pc / N).toFixed(3), 'linear lum', (linL / pc).toFixed(4));
{ const bl = await sharp(maskA, { raw: { width: S, height: S, channels: 1 } }).blur(1.1).extractChannel(0).raw().toBuffer(); for (let i = 0; i < N; i++) base[i * 4 + 3] = bl[i]; }
const webp = (buf, ch, q = 92, lossless = false) => sharp(buf, { raw: { width: S, height: S, channels: ch } }).webp({ quality: q, alphaQuality: 100, lossless }).toBuffer();
const baseWebp = await webp(base, 4, 94), mrWebp = await sharp(mr, { raw: { width: S, height: S, channels: 3 } }).blur(0.6).webp({ lossless: true }).toBuffer();   // без потерь: блоки сжатия видны в отражениях хрома
const tailPng = await sharp(mTail, { raw: { width: S, height: S, channels: 1 } }).blur(0.7).png().toBuffer();
const headPng = await sharp(mHead, { raw: { width: S, height: S, channels: 1 } }).blur(0.7).png().toBuffer();
fs.writeFileSync('rrw/base.png', await sharp(base, { raw: { width: S, height: S, channels: 4 } }).png().toBuffer());
fs.writeFileSync('rrw/mr.png', await sharp(mr, { raw: { width: S, height: S, channels: 3 } }).png().toBuffer());
fs.writeFileSync('rrw/tail.png', tailPng); fs.writeFileSync('rrw/head.png', headPng);

// ---------- текстура колеса: внешний диск (с прорезями), внутренний диск, протектор ----------
const WS = 1024, wt = Buffer.alloc(WS * WS * 4), wmr = Buffer.alloc(WS * WS * 3);
const bil = (u, v) => { const x = (((u % 1) + 1) % 1) * S - 0.5, y = (((v % 1) + 1) % 1) * S - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const g = (xx, yy) => { xx = Math.min(S - 1, Math.max(0, xx)); yy = Math.min(S - 1, Math.max(0, yy)); const i = (yy * S + xx) * 3; return [AT[i], AT[i + 1], AT[i + 2]]; };
  const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
  return [0, 1, 2].map(j => ((a[j] * (1 - fx) + b[j] * fx) * (1 - fy) + (c[j] * (1 - fx) + d[j] * fx) * fy) / 255); };
const DO = { u: 0.1335, v: 0.573, r: 0.0705 }, DI = { u: 0.1995, v: 0.4365, r: 0.0705 }, TR = { u0: 0.008, u1: 0.051, v0: 0.365, v1: 0.807 };
const RIM = 0.775;      // радиус обода в долях радиуса колеса (по картинке диска)
const put = (x, y, c, a, rough, metal) => { const i = y * WS + x; wt[i * 4] = Math.round(c[0] * 255); wt[i * 4 + 1] = Math.round(c[1] * 255); wt[i * 4 + 2] = Math.round(c[2] * 255); wt[i * 4 + 3] = Math.round(a * 255); wmr[i * 3] = 0; wmr[i * 3 + 1] = Math.round(rough * 255); wmr[i * 3 + 2] = Math.round(metal * 255); };
for (let y = 0; y < WS; y++) for (let x = 0; x < WS; x++) {
  if (y < 512) {
    const D = x < 512 ? DO : DI, lx = (x % 512 + 0.5) / 256 - 1, ly = (y + 0.5) / 256 - 1, d = Math.hypot(lx, ly);
    const c = bil(D.u + lx * D.r, D.v + ly * D.r), l = lum(c);
    let a = 1;
    if (x < 512 && d > 0.19 && d < RIM - 0.02) a = Math.max(0, Math.min(1, (l - 0.11) / 0.07));      // прорези между спицами
    const onRim = d < RIM, bright = Math.max(0, Math.min(1, (l - 0.3) / 0.25));
    if (d < RIM + 0.02) { const g = Math.min(l, 0.72); c[0] = c[1] = c[2] = g; }      // убрать оранжевый блик фото с диска
    put(x, y, c, a, onRim ? 0.42 - 0.24 * bright : 0.86, onRim ? 0.45 + 0.5 * bright : 0);
  } else if (x < 256) {
    // протектор: полоса атласа, по высоте — окружность
    const c = bil(TR.u0 + (x + 0.5) / 256 * (TR.u1 - TR.u0), TR.v0 + (y - 512 + 0.5) / 512 * (TR.v1 - TR.v0));
    put(x, y, c, 1, 0.9, 0);
  } else put(x, y, [0.035, 0.035, 0.04], 1, 0.55, 0.6);          // внутренняя бочка обода
}
const wtex = await sharp(wt, { raw: { width: WS, height: WS, channels: 4 } }).sharpen({ sigma: 0.8 }).webp({ quality: 92, alphaQuality: 100 }).toBuffer();
const wmrTex = await sharp(wmr, { raw: { width: WS, height: WS, channels: 3 } }).webp({ quality: 88 }).toBuffer();
fs.writeFileSync('rrw/wheel.png', await sharp(wt, { raw: { width: WS, height: WS, channels: 4 } }).png().toBuffer());

// ---------- сборка документа ----------
const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene();
const tex = (b, mime, name) => doc.createTexture(name).setImage(new Uint8Array(b)).setMimeType(mime);
const tBase = tex(baseWebp, 'image/webp', 'rr_atlas'), tMR = tex(mrWebp, 'image/webp', 'rr_mr');
const mPaint = doc.createMaterial('rr_paint').setBaseColorTexture(tBase).setMetallicRoughnessTexture(tMR).setMetallicFactor(1).setRoughnessFactor(1);
const mGlass = doc.createMaterial('rr_glass').setBaseColorTexture(tBase).setMetallicFactor(0).setRoughnessFactor(0.05);
const matTail = doc.createMaterial('OVL_TAIL').setBaseColorTexture(tex(tailPng, 'image/png', 'rr_tail'));
const matHead = doc.createMaterial('OVL_HEAD').setBaseColorTexture(tex(headPng, 'image/png', 'rr_head'));
const tW = tex(wtex, 'image/webp', 'rr_wheel'), tWMR = tex(wmrTex, 'image/webp', 'rr_wheel_mr');
const mWheel = doc.createMaterial('rr_wheel').setBaseColorTexture(tW).setMetallicRoughnessTexture(tWMR).setMetallicFactor(1).setRoughnessFactor(1).setAlphaMode('MASK').setAlphaCutoff(0.5);
const mRotor = doc.createMaterial('rr_rotor').setBaseColorFactor([0.42, 0.42, 0.43, 1]).setMetallicFactor(0.9).setRoughnessFactor(0.35);
const mHub = doc.createMaterial('rr_hub').setDoubleSided(true).setBaseColorFactor([0.05, 0.05, 0.055, 1]).setMetallicFactor(0.5).setRoughnessFactor(0.5);
const mCal = doc.createMaterial('rr_cal').setDoubleSided(true).setBaseColorFactor([0.09, 0.09, 0.1, 1]).setMetallicFactor(0.3).setRoughnessFactor(0.35);
const acc = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
function primFromSrc(tris, mat) {
  const map = new Map(), pos = [], nrm = [], uv = [], idx = [];
  for (const tr of tris) for (const i of tr) { if (!map.has(i)) { map.set(i, pos.length / 3); P.getElement(i, v); Nn.getElement(i, n); T.getElement(i, t); pos.push(...v); nrm.push(...n); uv.push(...t); } idx.push(map.get(i)); }
  return doc.createPrimitive().setAttribute('POSITION', acc(new Float32Array(pos), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(nrm), 'VEC3')).setAttribute('TEXCOORD_0', acc(new Float32Array(uv), 'VEC2')).setIndices(acc(new Uint32Array(idx), 'SCALAR')).setMaterial(mat);
}
const addMesh = (name, prims, parent = scene) => { const m = doc.createMesh(name); for (const p of prims) m.addPrimitive(p); const nd = doc.createNode(name).setMesh(m); parent.addChild(nd); return nd; };
addMesh('rr_body', [primFromSrc(body, mPaint)]);
addMesh('rr_glass', [primFromSrc(glass, mGlass)]);
addMesh('OVL_TAIL', [primFromSrc(tail, matTail)]);
addMesh('OVL_HEAD', [primFromSrc(head, matHead)]);

// ---------- процедурное колесо (ось по X, +X наружу), потом зеркалим для правого борта ----------
class G { constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  v(p, n, u) { this.p.push(...p); this.n.push(...n); this.u.push(...u); return this.p.length / 3 - 1; }
  q(a, b, c, d) { this.i.push(a, b, c, a, c, d); } }
const SEG = 64;
function wheelGeo() {
  const g = new G(), cal = new G(), rot = new G(), hub = new G();
  const ang = k => k / SEG * Math.PI * 2;
  const yz = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];          // (y, z) относительно центра
  // профиль шины: [x, r, nx, nr, vTex] — протектор и закруглённые плечи
  const X0 = 0.716, X1 = 0.992, Rs = R - 0.028;
  const prof = [[X0 + 0.004, Rs, -0.9, 0.44], [X0 + 0.018, R - 0.006, -0.45, 0.89], [X0 + 0.034, R, 0, 1], [X1 - 0.034, R, 0, 1], [X1 - 0.018, R - 0.006, 0.45, 0.89], [X1 - 0.004, Rs, 0.9, 0.44]];
  const tU = j => j / (prof.length - 1);       // по ширине полосы протектора
  const rows = prof.map(([x, r, nx, nr], j) => { const row = []; for (let k = 0; k <= SEG; k++) { const a = ang(k), [y, z] = yz(r, a), [ny, nz] = yz(nr, a); row.push(g.v([x, y, z], [nx, ny, nz], [tU(j) * 0.25, 0.5 + (k / SEG) * 0.5])); } return row; });
  for (let j = 0; j < rows.length - 1; j++) for (let k = 0; k < SEG; k++) g.q(rows[j][k], rows[j][k + 1], rows[j + 1][k + 1], rows[j + 1][k]);
  // наружная боковина + обод + спицы (плоский диск с лёгкой вогнутостью к центру): UV — левая половина текстуры
  const faceRings = [[X1 - 0.004, Rs / R], [X1 - 0.002, 0.86], [X1 - 0.012, RIM + 0.01], [X1 - 0.026, RIM - 0.01], [X1 - 0.03, 0.55], [X1 - 0.045, 0.2], [X1 - 0.05, 0.0]];
  const disc = (rings, sgn, U0) => { const ctr = []; const rr = rings.map(([x, f]) => { const row = []; for (let k = 0; k <= SEG; k++) { const a = ang(k), [y, z] = yz(f * R, a);
      // текстура: картинка диска; z → горизонталь картинки (перед — вправо), y → вниз
      const uu = U0 + 0.25 - sgn * (Math.sin(a) * f) * 0.25, vv = 0.25 - Math.cos(a) * f * 0.25;
      row.push(g.v([x, y, z], [sgn, 0, 0], [uu, vv])); } return row; });
    for (let j = 0; j < rr.length - 1; j++) for (let k = 0; k < SEG; k++) sgn < 0 ? g.q(rr[j][k], rr[j + 1][k], rr[j + 1][k + 1], rr[j][k + 1]) : g.q(rr[j][k], rr[j][k + 1], rr[j + 1][k + 1], rr[j + 1][k]); };
  disc(faceRings, 1, 0);
  disc([[X0 + 0.004, Rs / R], [X0 + 0.01, 0.6], [X0 + 0.012, 0.0]], -1, 0.5);
  // бочка обода изнутри (видна сквозь спицы)
  const bx = [X1 - 0.028, X0 + 0.03], br = (RIM - 0.015) * R; const bRows = bx.map(x => { const row = []; for (let k = 0; k <= SEG; k++) { const a = ang(k), [y, z] = yz(br, a), [ny, nz] = yz(-1, a); row.push(g.v([x, y, z], [0, ny, nz], [0.375, 0.75])); } return row; });
  for (let k = 0; k < SEG; k++) g.q(bRows[0][k], bRows[0][k + 1], bRows[1][k + 1], bRows[1][k]);
  // тормозной диск (крутится с колесом): кольцо с двух сторон + торец
  const rx = X1 - 0.11, rIn = 0.11, rOut = 0.33 * R / 0.4;
  for (const [x, s] of [[rx + 0.014, 1], [rx - 0.014, -1]]) { const a0 = [], a1 = []; for (let k = 0; k <= SEG; k++) { const a = ang(k); a0.push(rot.v([x, ...yz(rIn, a)], [s, 0, 0], [0, 0])); a1.push(rot.v([x, ...yz(rOut, a)], [s, 0, 0], [0, 0])); }
    for (let k = 0; k < SEG; k++) s > 0 ? rot.q(a0[k], a1[k], a1[k + 1], a0[k + 1]) : rot.q(a0[k], a0[k + 1], a1[k + 1], a1[k]); }
  { const e0 = [], e1 = []; for (let k = 0; k <= SEG; k++) { const a = ang(k), [ny, nz] = yz(1, a); e0.push(rot.v([rx + 0.014, ...yz(rOut, a)], [0, ny, nz], [0, 0])); e1.push(rot.v([rx - 0.014, ...yz(rOut, a)], [0, ny, nz], [0, 0])); }
    for (let k = 0; k < SEG; k++) rot.q(e0[k], e1[k], e1[k + 1], e0[k + 1]); }
  // ступица (тёмная, за центром диска)
  { const hr = 0.12, x0 = rx - 0.02, x1 = X1 - 0.05; const c0 = [], c1 = []; for (let k = 0; k <= SEG; k += 2) { const a = ang(k), [ny, nz] = yz(1, a); c0.push(hub.v([x0, ...yz(hr, a)], [0, ny, nz], [0, 0])); c1.push(hub.v([x1, ...yz(hr, a)], [0, ny, nz], [0, 0])); }
    for (let k = 0; k < c0.length - 1; k++) hub.q(c0[k], c1[k], c1[k + 1], c0[k + 1]); }
  // суппорт: изогнутая скоба над задней частью диска (не крутится)
  { const a0 = Math.PI * 0.62, a1 = Math.PI * 0.98, rI = rOut - 0.075, rO = rOut + 0.02, xa = rx - 0.045, xb = rx + 0.045, K = 10;
    const ring = (x, r, nrm) => { const row = []; for (let k = 0; k <= K; k++) { const a = a0 + (a1 - a0) * k / K; row.push(cal.v([x, ...yz(r, a)], nrm(a), [0, 0])); } return row; };
    const sides = [[ring(xb, rI, () => [1, 0, 0]), ring(xb, rO, () => [1, 0, 0])], [ring(xa, rO, () => [-1, 0, 0]), ring(xa, rI, () => [-1, 0, 0])],
      [ring(xb, rO, a => [0, ...yz(1, a)]), ring(xa, rO, a => [0, ...yz(1, a)])], [ring(xa, rI, a => [0, ...yz(-1, a)]), ring(xb, rI, a => [0, ...yz(-1, a)])]];
    for (const [A, B] of sides) for (let k = 0; k < K; k++) cal.q(A[k], B[k], B[k + 1], A[k + 1]);
    for (const [k, s] of [[0, -1], [K, 1]]) { const a = a0 + (a1 - a0) * k / K, tn = [0, ...yz(1, a + Math.PI / 2)].map(x => x * s);
      const c = [[xa, rI], [xb, rI], [xb, rO], [xa, rO]].map(([x, r]) => cal.v([x, ...yz(r, a)], tn, [0, 0])); s > 0 ? cal.q(c[0], c[1], c[2], c[3]) : cal.q(c[0], c[3], c[2], c[1]); } }
  return { g, cal, rot, hub };
}
const W = wheelGeo();
function prim(gg, mat, mirror, cx, cy, cz) {
  const pos = new Float32Array(gg.p.length), nrm = new Float32Array(gg.n.length), idx = new Uint32Array(gg.i);
  for (let i = 0; i < gg.p.length; i += 3) { pos[i] = (mirror ? -gg.p[i] : gg.p[i]) * 1 + (mirror ? 0 : 0); pos[i + 1] = gg.p[i + 1] + cy; pos[i + 2] = gg.p[i + 2] + cz; nrm[i] = mirror ? -gg.n[i] : gg.n[i]; nrm[i + 1] = gg.n[i + 1]; nrm[i + 2] = gg.n[i + 2]; }
  if (mirror) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const uv = new Float32Array(gg.u);
  if (mirror) for (let i = 0; i < uv.length; i += 2) if (uv[i + 1] < 0.5) { const half = uv[i] < 0.5 ? 0 : 0.5; uv[i] = half + (0.5 - (uv[i] - half)); }   // диск не зеркалится
  return doc.createPrimitive().setAttribute('POSITION', acc(pos, 'VEC3')).setAttribute('NORMAL', acc(nrm, 'VEC3')).setAttribute('TEXCOORD_0', acc(uv, 'VEC2')).setIndices(acc(idx, 'SCALAR')).setMaterial(mat);
}
for (const [k, mirror, z] of [['FL', false, ZF], ['FR', true, ZF], ['RL', false, ZR], ['RR', true, ZR]]) {
  const wn = doc.createNode('WHEEL_' + k); scene.addChild(wn);
  addMesh('wheel' + k, [prim(W.g, mWheel, mirror, 0, WY, z), prim(W.rot, mRotor, mirror, 0, WY, z), prim(W.hub, mHub, mirror, 0, WY, z)], wn);
  const cn = doc.createNode('CAL_' + k); scene.addChild(cn);
  addMesh('cal' + k, [prim(W.cal, mCal, mirror, 0, WY, z)], cn);
}
await doc.transform(weld(), dedup(), prune(), ...(process.env.NOMO ? [] : [meshopt({ encoder: MeshoptEncoder, level: 'medium' })]));
await io.write(outp, doc);
let tri = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tri += p.getIndices().getCount() / 3;
console.log('tris', tri, 'size', fs.statSync(outp).size, 'paint', paintHex);
