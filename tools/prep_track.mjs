import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { join, flatten, prune, dedup, weld, meshopt, textureCompress, simplify, simplifyPrimitive, metalRough } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const out = new Document(); const buf = out.createBuffer(); const scene = out.createScene();
const mul = (M, v, w = 1) => [M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12]*w, M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13]*w, M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]*w];
function gather(node) {
  const res = [];
  node.traverse(n => { const m = n.getMesh(); if (!m) return; const W = n.getWorldMatrix();
    const det = W[0]*(W[5]*W[10]-W[6]*W[9]) - W[4]*(W[1]*W[10]-W[2]*W[9]) + W[8]*(W[1]*W[6]-W[2]*W[5]);
    for (const p of m.listPrimitives()) { const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), T = p.getAttribute('TEXCOORD_0'), I = p.getIndices();
      const pos = [], nrm = [], uv = [], v = [0,0,0], t = [0,0];
      for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); pos.push(mul(W, v)); if (N) { N.getElement(i, v); const q = mul(W, v, 0), l = Math.hypot(...q) || 1; nrm.push(q.map(x => x / l)); } if (T) { T.getElement(i, t); uv.push([t[0], t[1]]); } }
      let idx = I ? Array.from(I.getArray()) : [...Array(P.getCount()).keys()];
      if (det < 0) for (let i = 0; i < idx.length; i += 3) [idx[i+1], idx[i+2]] = [idx[i+2], idx[i+1]];
      res.push({ mat: p.getMaterial(), pos, nrm, uv, idx }); } });
  return res;
}
const matMap = new Map();
function cm(src) {
  if (matMap.has(src)) return matMap.get(src);
  const m = out.createMaterial(src.getName()).setBaseColorFactor(src.getBaseColorFactor()).setMetallicFactor(src.getMetallicFactor()).setRoughnessFactor(src.getRoughnessFactor())
    .setEmissiveFactor(src.getEmissiveFactor()).setAlphaMode(src.getAlphaMode()).setAlphaCutoff(src.getAlphaCutoff()).setDoubleSided(src.getDoubleSided());
  const tex = t => { if (!t) return null; if (!matMap.has(t)) matMap.set(t, out.createTexture(t.getName()).setImage(t.getImage()).setMimeType(t.getMimeType())); return matMap.get(t); };
  m.setBaseColorTexture(tex(src.getBaseColorTexture())); m.setNormalTexture(tex(src.getNormalTexture())); m.setMetallicRoughnessTexture(tex(src.getMetallicRoughnessTexture())); m.setEmissiveTexture(tex(src.getEmissiveTexture()));
  matMap.set(src, m); return m;
}
function sub(g, tris) { const map = new Map(), r = { mat: g.mat, pos: [], nrm: [], uv: [], idx: [] };
  for (const t of tris) for (let k = 0; k < 3; k++) { const i = g.idx[t * 3 + k]; if (!map.has(i)) { map.set(i, r.pos.length); r.pos.push(g.pos[i]); if (g.nrm.length) r.nrm.push(g.nrm[i]); if (g.uv.length) r.uv.push(g.uv[i]); } r.idx.push(map.get(i)); }
  return r; }
function emit(name, gs, xf, nx = p => p) {   // xf: позиция мир->реквизит, nx: нормаль
  const node = out.createNode(name); const mesh = out.createMesh(name);
  for (const g of gs) { if (!g.idx.length) continue;
    const pos = new Float32Array(g.pos.length * 3), nrm = new Float32Array(g.pos.length * 3), uv = new Float32Array(g.pos.length * 2);
    g.pos.forEach((p, i) => { pos.set(xf(p, g), i * 3); if (g.nrm[i]) nrm.set(nx(g.nrm[i]), i * 3); if (g.uv[i]) uv.set(g.uv[i], i * 2); });
    const p = out.createPrimitive().setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf))
      .setIndices(out.createAccessor().setType('SCALAR').setArray(new Uint32Array(g.idx)).setBuffer(buf)).setMaterial(cm(g.mat));
    if (g.nrm.length) p.setAttribute('NORMAL', out.createAccessor().setType('VEC3').setArray(nrm).setBuffer(buf));
    if (g.uv.length && (g.mat.getBaseColorTexture() || g.mat.getNormalTexture())) p.setAttribute('TEXCOORD_0', out.createAccessor().setType('VEC2').setArray(uv).setBuffer(buf));
    mesh.addPrimitive(p); }
  node.setMesh(mesh); scene.addChild(node);
  let lo = [1e9,1e9,1e9], hi = [-1e9,-1e9,-1e9]; for (const g of gs) for (const p of g.pos) { const q = xf(p, g); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } }
  console.log(name, gs.reduce((a, g) => a + g.idx.length / 3, 0), 'tris', lo.map(v => v.toFixed(2)).join(','), '|', hi.map(v => v.toFixed(2)).join(','));
}
const bounds = gs => { let lo = [1e9,1e9,1e9], hi = [-1e9,-1e9,-1e9]; for (const g of gs) for (const p of g.pos) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } return [lo, hi]; };
const U = '/root/.claude/uploads/5956f271-5902-5842-bac8-d360bb325b09/';
const nd = (d, name) => d.getRoot().listNodes().find(n => n.getName() === name);
// поворот вокруг Y на deg, масштаб sc, центр по x/z, низ в 0
function put(name, gs, deg, sc, drop = () => false) {
  gs = gs.filter(g => !drop(g.mat.getName()));
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), R = p => [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
  const r = gs.map(g => ({ ...g, pos: g.pos.map(p => R(p).map(v => v * sc)), nrm: g.nrm.map(R) }));
  const [lo, hi] = bounds(r); emit(name, r, p => [p[0] - (lo[0] + hi[0]) / 2, p[1] - lo[1], p[2] - (lo[2] + hi[2]) / 2]);
}
const ROT = JSON.parse(process.env.ROT || '{}'), rot = (k, d) => ROT[k] ?? d;
const kit = await io.read('tk_in/scene.gltf');
put('tecpro', gather(nd(await io.read(U + '991842f8-tecpro_barriers.glb'), 'Tecpro_Barriers.obj.cleaner.materialmerger.gles')), rot('tecpro', 90), 1);
put('tyres', gather(nd(kit, 'barrier_tyre.001')), rot('tyres', 0), 1);
put('fence', gather(nd(kit, 'barrier_fance')), rot('fence', 0), 1);
put('mast', gather(nd(kit, 'lighting_mast')), rot('mast', 0), 1);
put('slights', gather(nd(kit, 'lights')), rot('slights', 0), 1);
for (const v of [50, 100, 150, 200]) put('b' + v, gather(nd(kit, 'brake_tablet_' + v)), rot('b', 0), 1);
put('cone', gather(nd(kit, 'conus_clear')), 0, 1);
put('banners', ['barrier_concrete', 'barrier_concrete.001', 'barrier_concrete.002'].flatMap(k => gather(nd(kit, k))), 0, 1, n => !/banner/.test(n));
put('post', gather(nd(kit, 'post_clear')), 0, 1);
put('stadium', gather((await io.read(U + 'c5097dff-race_track_stadium.glb')).getRoot().listScenes()[0]), rot('stadium', 180), 0.17);
put('stand', gather((await io.read(U + 'f6bfdff5-race_track_stadium_viewing_stand_and_seating.glb')).getRoot().listScenes()[0]), rot('stand', 90), 0.21);
const gd = await io.read(U + '44e97377-red_bull_f1_garage.glb');
for (const n of gd.getRoot().listNodes()) if (/^Text|^Samsung/.test(n.getName())) n.dispose();
put('garage', gather(nd(gd, 'Empty_35')), rot('garage', 90), 0.2, n => /FE_|VER_33|red_bull|oracle|SUMSUNG|Material\.048|^Metal$|^Plastic$|Crome|Stick|^material$/.test(n));
await out.transform(metalRough(), prune(), dedup(), join({ keepNamed: true }), weld());
const ERR = { tyres: 0.01, tecpro: 0.1, stadium: 0.05, garage: 0.05, stand: 0.05, slights: 0.1, mast: 0.08 };
const target = { tecpro: 300, tyres: 1500, fence: 700, mast: 1400, slights: 2600, cone: 160, post: 160, stadium: 22000, stand: 9000, garage: 12000 };
for (const n of out.getRoot().listNodes()) { const T = target[n.getName()]; if (!T) continue; let t = 0; for (const p of n.getMesh().listPrimitives()) t += p.getIndices().getCount() / 3;
  if (t > T) for (const p of n.getMesh().listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: T / t, error: ERR[n.getName()] ?? 0.02, lockBorder: false }); }
const SLOP = { tyres: 1, stadium: 1, tecpro: 1 };
for (const n of out.getRoot().listNodes()) { const T = target[n.getName()]; if (!T || !SLOP[n.getName()]) continue; let t = 0; for (const p of n.getMesh().listPrimitives()) t += p.getIndices().getCount() / 3;
  for (const p of n.getMesh().listPrimitives()) { const I = p.getIndices(), P = p.getAttribute('POSITION'); if (I.getCount() < (n.getName() === 'stadium' ? 9000 : 300)) continue; const want = Math.max(3, Math.floor(I.getCount() * T / t / 3) * 3);
    const r = MeshoptSimplifier.simplifySloppy(new Uint32Array(I.getArray()), new Float32Array(P.getArray()), 3, null, want, n.getName() === 'stadium' ? 0.05 : 0.5); I.setArray(new Uint32Array(r[0] || r)); } }
for (const n of out.getRoot().listNodes()) { let t = 0; for (const p of n.getMesh().listPrimitives()) t += p.getIndices().getCount() / 3; console.log(' final', n.getName(), t); }
await out.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 80 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(process.env.OUT || 'trackkit.glb', out);
console.log('size', fs.statSync(process.env.OUT || 'trackkit.glb').size);
