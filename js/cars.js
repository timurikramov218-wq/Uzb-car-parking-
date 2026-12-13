import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Машины. Пока нет твоих моделей — аккуратные процедурные кузова (профиль сбоку, выдавленный с фаской),
// стёкла, колёса с дисками, фары/фонари со свечением. Когда пришлёшь GLB — подставятся вместо них.
// Вперёд по +z, ширина по x.
export const PAINTS = ['#e9e9e5', '#0f1013', '#a9adb2', '#4b4f55', '#1a2c4e', '#5a1219', '#a3141c', '#1f3a2e', '#c9c3b5', '#2f5f9e'];

const TYPES = {
  // len, wid, hgt; профиль кузова и стекла: [доля длины от зада, высота]
  coupe: { len: 4.55, wid: 1.92, body: [[0, 0.36], [0.005, 0.6], [0.03, 0.78], [0.14, 0.84], [0.32, 0.86], [0.6, 0.84], [0.8, 0.74], [0.93, 0.62], [0.995, 0.48], [1, 0.36]], cab: [[0.13, 0.82], [0.24, 1.06], [0.36, 1.2], [0.5, 1.21], [0.6, 1.1], [0.71, 0.84]], wheelR: 0.35 },
  sedan: { len: 4.7, wid: 1.82, body: [[0, 0.38], [0.005, 0.7], [0.03, 0.9], [0.2, 0.94], [0.5, 0.93], [0.72, 0.9], [0.88, 0.8], [0.985, 0.64], [1, 0.38]], cab: [[0.17, 0.92], [0.27, 1.3], [0.38, 1.43], [0.6, 1.44], [0.7, 1.3], [0.79, 0.9]], wheelR: 0.33 },
  hatch: { len: 3.95, wid: 1.74, body: [[0, 0.38], [0.004, 0.75], [0.02, 0.95], [0.3, 0.97], [0.62, 0.95], [0.84, 0.84], [0.98, 0.66], [1, 0.38]], cab: [[0.03, 0.96], [0.07, 1.38], [0.16, 1.5], [0.52, 1.51], [0.64, 1.3], [0.77, 0.95]], wheelR: 0.31 },
  suv: { len: 4.85, wid: 1.96, body: [[0, 0.5], [0.004, 0.9], [0.02, 1.1], [0.4, 1.12], [0.74, 1.1], [0.9, 1.0], [0.99, 0.84], [1, 0.5]], cab: [[0.03, 1.1], [0.06, 1.66], [0.12, 1.8], [0.6, 1.82], [0.68, 1.6], [0.79, 1.1]], wheelR: 0.39 },
  van: { len: 5.2, wid: 2.0, body: [[0, 0.45], [0.005, 2.1], [0.8, 2.12], [0.92, 1.4], [1, 1.05], [1, 0.45]], cab: [[0.78, 1.95], [0.86, 1.92], [0.93, 1.38], [0.8, 1.36]], wheelR: 0.36 },
  truck: { len: 11.5, wid: 2.5, truck: true, wheelR: 0.52 },
};
export const TRAFFIC_TYPES = ['sedan', 'sedan', 'hatch', 'hatch', 'suv', 'van', 'truck'];

const MAT = {};
function mats() {
  if (MAT.glass) return;
  MAT.glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1116, metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 });
  MAT.dark = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.6, metalness: 0.2 });
  MAT.tire = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  MAT.rim = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.9, roughness: 0.25 });
  MAT.head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 1.2 });
  MAT.tail = new THREE.MeshStandardMaterial({ color: 0x5a0508, emissive: 0xff1a1a, emissiveIntensity: 0.9 });
  MAT.chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.15 });
  MAT.trailer = new THREE.MeshStandardMaterial({ color: 0xdedcd6, roughness: 0.55, metalness: 0.2 });
}
const paintCache = new Map();
export function paint(hex) {
  if (!paintCache.has(hex)) paintCache.set(hex, new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3 }));
  return paintCache.get(hex);
}

function profileGeo(pts, L, W, bevel) {
  // гладкий контур: кривая через контрольные точки, низ — прямой
  const curve = new THREE.CatmullRomCurve3(pts.map(([f, y]) => new THREE.Vector3(f * L - L / 2, y, 0)), false, 'centripetal', 0.5);
  const sm = curve.getPoints(Math.max(24, pts.length * 10));
  const sh = new THREE.Shape(); sm.forEach((p, i) => (i ? sh.lineTo(p.x, p.y) : sh.moveTo(p.x, p.y))); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.05, W - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 12 });
  g.translate(0, 0, -(W - bevel * 2) / 2); g.rotateY(-Math.PI / 2); g.computeVertexNormals();
  return g;
}
function wheel(R, w) {
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(R, R, w, 24).rotateZ(Math.PI / 2), MAT.tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.68, R * 0.68, w + 0.02, 10).rotateZ(Math.PI / 2), MAT.rim);
  g.add(tire, rim); return g;
}

// собрать машину; возвращает группу с userData { len, wid, wheels, brake: [материалы стоп-сигналов] }
export function buildCar(type, color) {
  mats();
  const T = TYPES[type], L = T.len, W = T.wid, g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const brake = MAT.tail.clone(), head = MAT.head;
  if (T.truck) {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(W, 2.6, 2.3), paint(color)); cab.position.set(0, 1.85, L / 2 - 1.2); body.add(cab);
    const win = new THREE.Mesh(new THREE.BoxGeometry(W - 0.15, 0.9, 0.05), MAT.glass); win.position.set(0, 2.55, L / 2 - 0.03); body.add(win);
    const tr = new THREE.Mesh(new THREE.BoxGeometry(W, 3.0, L - 2.8), MAT.trailer); tr.position.set(0, 2.2, -1.2); body.add(tr);
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.4, L - 0.6), MAT.dark); chassis.position.set(0, 0.7, 0); body.add(chassis);
    for (const sx of [-1, 1]) { const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, 0.05), head); hl.position.set(sx * (W / 2 - 0.35), 1.0, L / 2 + 0.01); body.add(hl); const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.05), brake); tl.position.set(sx * (W / 2 - 0.25), 0.9, -L / 2 - 0.01); body.add(tl); }
  } else {
    const bev = 0.16;
    body.add(new THREE.Mesh(profileGeo(T.body, L, W, bev), paint(color)));
    const cab = new THREE.Mesh(profileGeo(T.cab, L, W - 0.18, 0.08), MAT.glass); body.add(cab);
    // крыша поверх стекла (тонкая, цвета кузова)
    const top = T.cab.slice(1, 3), roof = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.05, (top[1][0] - top[0][0]) * L * 0.92), paint(color));
    roof.position.set(0, Math.max(top[0][1], top[1][1]) + 0.07, ((top[0][0] + top[1][0]) / 2 - 0.5) * L); body.add(roof);
    // фары, фонари, решётка, зеркала
    const fy = T.body[T.body.length - 2][1] - 0.08, ry = T.body[1][1] - 0.1;
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.06), head); hl.position.set(sx * (W / 2 - 0.32), fy, L / 2 - 0.02); body.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.06), brake); tl.position.set(sx * (W / 2 - 0.3), ry, -L / 2 + 0.02); body.add(tl);
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.14), paint(color)); mir.position.set(sx * (W / 2 + 0.06), T.cab[0][1] + 0.12, (T.cab[T.cab.length - 1][0] - 0.55) * L); body.add(mir);
    }
    // колёсные арки: тёмные проёмы по бокам
    for (const z of [L * 0.32, -L * 0.33]) for (const sx of [-1, 1]) { const a = new THREE.Mesh(new THREE.CircleGeometry(T.wheelR + 0.07, 24), MAT.dark); a.rotation.y = sx * Math.PI / 2; a.position.set(sx * (W / 2 + 0.004), T.wheelR, z); body.add(a); }
    const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.45, 0.16, 0.04), MAT.dark); grille.position.set(0, fy - 0.16, L / 2 - 0.01); body.add(grille);
    const under = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.16, L - 0.4), MAT.dark); under.position.y = T.body[0][1] - 0.04; body.add(under);
  }
  // колёса
  const wheels = [], R = T.wheelR, wb = T.truck ? [L / 2 - 1.6, -L / 2 + 1.4, -L / 2 + 2.7] : [L * 0.32, -L * 0.33];
  for (const z of wb) for (const sx of [-1, 1]) { const w = wheel(R, T.truck ? 0.4 : 0.24); w.position.set(sx * (W / 2 - (T.truck ? 0.3 : 0.1)), R, z); g.add(w); wheels.push({ m: w, front: z > 0 }); }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData = { len: L, wid: W, wheels, brake, body, R };
  return g;
}

// ----- загрузка твоих GLB-моделей (когда пришлёшь) -----
export const MODELS = new Map();
export async function loadModels(list) {
  if (!list.length) return;
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  await MeshoptDecoder.ready;
  const L = new GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(list.map(async ([id, url]) => { try { const b64 = window.__MODELS?.[id]; MODELS.set(id, (b64 ? await L.parseAsync(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer, '') : await L.loadAsync(url)).scene); } catch (e) { console.warn('model', id, e); } }));
}

// ----- главная машина из GLB: масштаб под реальную длину, колёса на отдельных осях, кузов отдельно (крен) -----
export function buildModelCar(id, len = 4.55) {
  const src = MODELS.get(id); if (!src) return null;
  mats();
  const sc = src.clone(true);
  // своя копия материалов: стоп-сигналы и фары меняют яркость
  const brake = new THREE.MeshStandardMaterial({ color: 0x5a0508, emissive: 0xff1a1a, emissiveIntensity: 0.8 });
  const headM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 0.6 });
  sc.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const n = o.material.name || '';
    if (n === 'bulb_red' || n === 'red' || n === 'material') o.material = brake;
    else if (n === 'bulb') o.material = headM;
    else { o.material = o.material.clone(); o.material.envMapIntensity = n === 'body' ? 1.35 : 1.1; }
  });
  const inner = new THREE.Group(); inner.add(sc);
  const body = new THREE.Group(); body.add(inner);
  const g = new THREE.Group(); g.add(body);
  g.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(g);
  const k = len / (box.max.z - box.min.z); inner.scale.setScalar(k); g.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(g); const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z); g.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(g); const size = box.getSize(new THREE.Vector3());
  // колёса: оси в центре каждого колеса, руль и вращение на оси
  const wheels = []; let R = 0.34;
  sc.traverse(o => { if (/^wheel\d$/.test(o.name)) wheels.push(o); });
  const out = [];
  for (const w of wheels) {
    const wb = new THREE.Box3().setFromObject(w), wc = wb.getCenter(new THREE.Vector3()); R = (wb.max.y - wb.min.y) / 2;
    const pivot = new THREE.Group(); pivot.rotation.order = 'YXZ'; pivot.position.copy(g.worldToLocal(wc.clone())); g.add(pivot); g.updateMatrixWorld(true);
    pivot.attach(w);
    out.push({ m: pivot, front: pivot.position.z > 0 });
  }
  g.userData = { len: size.z, wid: size.x * 0.96, wheels: out, brake, head: headM, body, R, model: true };
  return g;
}
