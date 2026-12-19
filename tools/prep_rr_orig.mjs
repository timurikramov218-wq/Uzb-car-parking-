// Range Rover Electric — исходная модель без переделок: та же сетка и тот же атлас (PNG как есть),
// только треугольники колёс вынесены в WHEEL_xx, чтобы колёса крутились. Сжатие — только геометрия (meshopt).
// node prep_rr_orig.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, meshopt, compactPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
const [,, inp, outp] = process.argv;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp), root = doc.getRoot(), scene = root.listScenes()[0];
const node = root.listNodes().find(n => n.getMesh()), mesh = node.getMesh(), p = mesh.listPrimitives()[0];
const ZF = 1.6865, ZR = -1.3325, WY = 0.4035;
const A = p.getAttribute('POSITION'), I = p.getIndices().getArray(), v = [0, 0, 0], c = [0, 0, 0];
const parts = {}, rest = [];
for (let t = 0; t < I.length; t += 3) {
  c[0] = c[1] = c[2] = 0; for (let k = 0; k < 3; k++) { A.getElement(I[t + k], v); c[0] += v[0] / 3; c[1] += v[1] / 3; c[2] += v[2] / 3; }
  const ax = Math.abs(c[0]), zc = c[2] > 0.2 ? ZF : ZR;
  if (ax > 0.69 && ax < 1.0 && Math.hypot(c[1] - WY, c[2] - zc) < 0.415) (parts[(c[2] > 0.2 ? 'F' : 'R') + (c[0] > 0 ? 'L' : 'R')] ||= []).push(I[t], I[t + 1], I[t + 2]);
  else rest.push(I[t], I[t + 1], I[t + 2]);
}
if (node.getMatrix().some((x, i) => x !== [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1][i]) || node.getParentNode()) console.log('warning: node transform', node.getMatrix());
for (const [q, ids] of Object.entries(parts)) {
  const np = p.clone(); np.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(ids))); compactPrimitive(np);
  const g = doc.createNode('WHEEL_' + q); scene.addChild(g); g.addChild(doc.createNode('WHEEL' + q).setMesh(doc.createMesh().addPrimitive(np)));
  console.log('WHEEL_' + q, ids.length / 3);
}
p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(rest))); compactPrimitive(p);
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(outp, doc);
console.log('body tris', rest.length / 3);
