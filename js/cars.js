import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEX } from './textures.js';

// Машины потока: процедурные кузова с вырезанными колёсными арками, остеклением со стойками,
// фарами и фонарями, бамперами, номерами, ручками, зеркалами и колёсами с дисками.
// Неподвижные детали одной машины сливаются по материалам — несколько вызовов отрисовки на машину.
// Вперёд по +z, ширина по x, низ колёс на y = 0.
export const PAINTS = ['#e9e9e5', '#0f1013', '#a9adb2', '#4b4f55', '#1a2c4e', '#5a1219', '#a3141c', '#1f3a2e', '#c9c3b5', '#2f5f9e', '#6b7a52', '#8a5a2b', '#f2f2ee', '#16181c'];

// len, wid; профиль кузова и кабины: [доля длины от зада, высота]; axles — оси (доля длины), R — радиус колеса
const TYPES = {
  coupe: { len: 4.55, wid: 1.92, R: 0.35, axles: [0.2, 0.79], body: [[0, 0.34], [0.004, 0.62], [0.03, 0.8], [0.14, 0.86], [0.32, 0.88], [0.6, 0.86], [0.8, 0.76], [0.93, 0.64], [0.995, 0.5], [1, 0.34]], cab: [[0.13, 0.84], [0.24, 1.07], [0.36, 1.21], [0.5, 1.22], [0.6, 1.11], [0.71, 0.86]] },
  sedan: { len: 4.75, wid: 1.84, R: 0.33, axles: [0.19, 0.8], body: [[0, 0.36], [0.005, 0.72], [0.03, 0.92], [0.2, 0.96], [0.5, 0.95], [0.72, 0.92], [0.88, 0.82], [0.985, 0.66], [1, 0.36]], cab: [[0.17, 0.94], [0.27, 1.31], [0.38, 1.44], [0.6, 1.45], [0.7, 1.31], [0.79, 0.92]] },
  hatch: { len: 4.0, wid: 1.76, R: 0.31, axles: [0.17, 0.81], body: [[0, 0.36], [0.004, 0.76], [0.02, 0.96], [0.3, 0.98], [0.62, 0.96], [0.84, 0.86], [0.98, 0.68], [1, 0.36]], cab: [[0.03, 0.97], [0.07, 1.39], [0.16, 1.51], [0.52, 1.52], [0.64, 1.31], [0.77, 0.96]] },
  suv: { len: 4.85, wid: 1.96, R: 0.39, axles: [0.18, 0.8], body: [[0, 0.46], [0.004, 0.92], [0.02, 1.12], [0.4, 1.14], [0.74, 1.12], [0.9, 1.02], [0.99, 0.86], [1, 0.46]], cab: [[0.03, 1.12], [0.06, 1.67], [0.12, 1.81], [0.6, 1.83], [0.68, 1.61], [0.79, 1.12]], rails: true },
  pickup: { len: 5.3, wid: 1.98, R: 0.4, axles: [0.17, 0.8], body: [[0, 0.5], [0.004, 1.06], [0.02, 1.1], [0.45, 1.1], [0.6, 1.12], [0.74, 1.12], [0.9, 1.04], [0.99, 0.88], [1, 0.5]], cab: [[0.44, 1.1], [0.46, 1.78], [0.5, 1.86], [0.64, 1.86], [0.7, 1.62], [0.78, 1.12]], bed: [0.02, 0.43] },
  van: { len: 5.2, wid: 2.0, R: 0.36, axles: [0.16, 0.82], body: [[0, 0.42], [0.005, 2.08], [0.02, 2.14], [0.78, 2.14], [0.86, 1.92], [0.93, 1.32], [0.99, 1.0], [1, 0.42]], cab: [[0.74, 2.0], [0.8, 1.98], [0.86, 1.8], [0.9, 1.4], [0.74, 1.36]], van: true },
  truck: { len: 11.5, wid: 2.5, R: 0.52, truck: true },
};
export const TRAFFIC_TYPES = ['sedan', 'sedan', 'sedan', 'hatch', 'hatch', 'coupe', 'suv', 'suv', 'pickup', 'van', 'truck'];

const MAT = {};
function mats() {
  if (MAT.glass) return;
  MAT.glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1015, metalness: 0.1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.8, side: THREE.DoubleSide });
  MAT.dark = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
  MAT.trim = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.22, metalness: 0.3, envMapIntensity: 1.2 });
  MAT.plastic = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.75 });
  MAT.tire = new THREE.MeshStandardMaterial({ color: 0x161617, roughness: 0.92, side: THREE.DoubleSide });
  MAT.rimS = new THREE.MeshStandardMaterial({ color: 0xc9cdd3, metalness: 0.95, roughness: 0.22, envMapIntensity: 1.3, side: THREE.DoubleSide });
  MAT.rimD = new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide });
  MAT.disc = new THREE.MeshStandardMaterial({ color: 0x55575b, metalness: 0.8, roughness: 0.45 });
  MAT.chrome = new THREE.MeshStandardMaterial({ color: 0xe6e9ee, metalness: 1, roughness: 0.08, envMapIntensity: 1.5 });
  MAT.head = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, emissive: 0xfff3df, emissiveIntensity: 1.4, roughness: 0.1, metalness: 0.4 });
  MAT.headIn = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.12, envMapIntensity: 1.6 });
  MAT.drl = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f0ff, emissiveIntensity: 3 });
  MAT.amber = new THREE.MeshStandardMaterial({ color: 0x7a4a08, emissive: 0xff8a10, emissiveIntensity: 0.25 });
  MAT.lens = new THREE.MeshStandardMaterial({ color: 0x3a0204, roughness: 0.08, metalness: 0.2, envMapIntensity: 1.4 });
  MAT.plate = new THREE.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.5 });
  MAT.trailer = new THREE.MeshStandardMaterial({ color: 0xe0ded8, roughness: 0.5, metalness: 0.25 });
}
function tailMat() { return new THREE.MeshStandardMaterial({ color: 0x4a0306, emissive: 0xff1410, emissiveIntensity: 1, roughness: 0.15, metalness: 0.3 }); }
const paintCache = new Map();
export function paint(hex) {
  if (!paintCache.has(hex)) {
    const l = new THREE.Color(hex).getHSL({}).l;
    paintCache.set(hex, new THREE.MeshPhysicalMaterial({ color: hex, metalness: l < 0.1 ? 0.3 : 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.35 }));
  }
  return paintCache.get(hex);
}

// ---------- геометрия ----------
function curvePts(pts, L, n) {
  const c = new THREE.CatmullRomCurve3(pts.map(([f, y]) => new THREE.Vector3(f * L - L / 2, y, 0)), false, 'centripetal', 0.5);
  return c.getPoints(n).map(p => new THREE.Vector2(p.x, p.y));
}
// выдавить боковой профиль на ширину W; фаска не раздувает размеры (bevelOffset)
function extrude(shape, W, bev, seg = 5) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.02, W - bev * 2), bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: seg, curveSegments: 16 });
  g.translate(0, 0, -(W - bev * 2) / 2); g.rotateY(-Math.PI / 2); g.deleteAttribute('uv'); g.computeVertexNormals();
  return g;      // после поворота: профиль x → z (вперёд), ширина → x
}
// профиль кузова с вырезами под колёса
function bodyShape(top, axles, R) {
  const sh = new THREE.Shape(); top.forEach((p, i) => (i ? sh.lineTo(p.x, p.y) : sh.moveTo(p.x, p.y)));
  const yb = top[top.length - 1].y, ra = R + 0.07, cy = R;
  for (const zc of [...axles].sort((a, b) => b - a)) {
    const th = Math.asin(Math.max(-1, Math.min(1, (yb - cy) / ra))), dx = Math.cos(th) * ra;
    sh.lineTo(zc + dx, yb); sh.absarc(zc, cy, ra, th, Math.PI - th, false); sh.lineTo(zc - dx, yb);
  }
  sh.closePath(); return sh;
}
// z поверхности профиля на высоте y (спереди или сзади)
function surfX(pts, y, front) {
  let best = front ? -1e9 : 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1]; if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;
    const x = a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y); best = front ? Math.max(best, x) : Math.min(best, x);
  }
  return best;
}
const box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
const cyl = (r, h, x, y, z, seg = 16) => new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2).translate(x, y, z);
// лента по 2D-ломаной профиля (z, y), шириной ±hw по x, приподнятая по нормали на off — лобовое/заднее стекло
function ribbon(pts, hw, off) {
  const pos = [], idx = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], tx = b.x - a.x, ty = b.y - a.y, l = Math.hypot(tx, ty) || 1;
    let nx = ty / l, ny = -tx / l; if (ny < 0) { nx = -nx; ny = -ny; }
    const z = p.x + nx * off, y = p.y + ny * off; pos.push(-hw, y, z, hw, y, z);
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// плоская фигура профиля, поставленная на бок машины (x = const), лицом наружу
function sideShape(shape, x, sx) {
  const g = new THREE.ShapeGeometry(shape), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const zz = p.getX(i), yy = p.getY(i); p.setXYZ(i, x, yy, zz); }
  if (sx > 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
  g.deleteAttribute('uv'); g.computeVertexNormals(); return g;
}

// ---------- колёса (общие геометрии) ----------
const WG = new Map();
function wheelGeo(R, w, style) {
  const key = R + ':' + w + ':' + style; if (WG.has(key)) return WG.get(key);
  // шина: профиль с закруглённым плечом, вращение вокруг оси
  const pr = [], ri = R * 0.66, hw = w / 2;
  pr.push(new THREE.Vector2(ri, -hw * 0.92));
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; pr.push(new THREE.Vector2(R - 0.05 + Math.cos(a) * 0.05, hw * 0.885 * Math.sin(a))); }
  pr.push(new THREE.Vector2(ri, hw * 0.92));
  const tire = new THREE.LatheGeometry(pr, 28).rotateZ(Math.PI / 2); tire.deleteAttribute('uv');
  // диск: обод, спицы, ступица; тормозной диск
  const parts = [], rimR = ri + 0.01, face = hw * 0.55;
  parts.push(new THREE.CylinderGeometry(rimR, rimR, w * 0.84, 24, 1, true).rotateZ(Math.PI / 2));
  parts.push(new THREE.TorusGeometry(rimR - 0.012, 0.016, 6, 28).rotateY(Math.PI / 2).translate(face, 0, 0));
  parts.push(new THREE.CylinderGeometry(R * 0.13, R * 0.15, 0.06, 12).rotateZ(Math.PI / 2).translate(face - 0.02, 0, 0));
  const n = style === 0 ? 5 : style === 1 ? 10 : 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, sw = style === 1 ? 0.025 : 0.05;
    const s = new THREE.BoxGeometry(0.035, rimR - R * 0.13, sw).translate(0, (rimR + R * 0.13) / 2, 0); s.rotateX(a); s.translate(face - 0.025, 0, 0); parts.push(s);
  }
  const prep = p => { p = p.index ? p.toNonIndexed() : p; p.deleteAttribute('uv'); return p; };
  const g = { tire, rim: mergeGeometries(parts.map(prep)), disc: new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.03, 20).rotateZ(Math.PI / 2).translate(-0.02, 0, 0) };
  WG.set(key, g); return g;
}
function wheel(R, w, side, style, rimM) {
  const G = wheelGeo(R, w, style), g = new THREE.Group(); g.rotation.order = 'YXZ';
  const inner = new THREE.Group(); inner.scale.x = side; g.add(inner);     // лицевая сторона диска — наружу
  const t = new THREE.Mesh(G.tire, MAT.tire); t.castShadow = true;
  inner.add(t, new THREE.Mesh(G.rim, rimM), new THREE.Mesh(G.disc, MAT.disc));
  return g;
}

// ---------- сборка ----------
function finish(body, parts, castMats) {
  for (const [mat, geos] of parts) {
    if (!geos.length) continue;
    const m = new THREE.Mesh(mergeGeometries(geos.map(x => (x.index ? x.toNonIndexed() : x)).map(x => { if (x.attributes.uv) x.deleteAttribute('uv'); return x; })), mat);
    m.castShadow = castMats.includes(mat); m.receiveShadow = true; body.add(m);
  }
}

export function buildCar(type, color) {
  mats();
  const T = TYPES[type], L = T.len, W = T.wid, g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const brake = tailMat(), P = paint(color), parts = new Map(), add = (m, geo) => { if (!parts.has(m)) parts.set(m, []); parts.get(m).push(geo); };
  const rimM = Math.random() < 0.35 ? MAT.rimD : MAT.rimS, style = Math.floor(Math.random() * 3);
  const wheels = [];
  if (T.truck) {
    buildTruck(T, add, P, brake);
    for (const z of [L / 2 - 1.55, -L / 2 + 1.35, -L / 2 + 2.65]) for (const sx of [-1, 1]) {
      const w = wheel(T.R, 0.42, sx, 2, MAT.rimS); w.position.set(sx * (W / 2 - 0.3), T.R, z); g.add(w); wheels.push({ m: w, spin: w, front: z > 0 });
    }
    finish(body, parts, [P, MAT.trailer]);
    g.userData = { len: L, wid: W, wheels, brake, body, R: T.R };
    return g;
  }
  const R = T.R, top = curvePts(T.body, L, 90), axles = T.axles.map(f => f * L - L / 2);
  // кузов с арками
  add(P, extrude(bodyShape(top, axles, R), W, 0.11, 5));
  // подкрылки — тёмные полуцилиндры внутри арок
  for (const zc of axles) add(MAT.dark, new THREE.CylinderGeometry(R + 0.065, R + 0.065, W - 0.14, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, R, zc));
  // днище
  add(MAT.dark, box(W - 0.3, 0.08, axles[1] - axles[0] - 2 * R - 0.1, 0, top[0].y + 0.02, (axles[0] + axles[1]) / 2));
  // кабина: крыша и стойки цвета кузова (иногда чёрная крыша), стёкла — поверх
  const Wc = W - 0.2, cab = curvePts(T.cab, L, 60), roofM = !T.van && Math.random() < 0.18 ? MAT.trim : P;
  const maxY = Math.max(...cab.map(p => p.y)), iTop0 = cab.findIndex(p => p.y > maxY - 0.03), iTop1 = cab.length - 1 - [...cab].reverse().findIndex(p => p.y > maxY - 0.03);
  const belt = Math.min(cab[0].y, cab[cab.length - 1].y) + 0.06;
  if (!T.van) {
    const cabSh = new THREE.Shape(); cab.forEach((p, i) => (i ? cabSh.lineTo(p.x, p.y) : cabSh.moveTo(p.x, p.y))); cabSh.closePath();
    add(roofM, extrude(cabSh, Wc, 0.07, 4));
    const front = cab.slice(iTop1).filter(p => p.y > cab[cab.length - 1].y + 0.04), rear = cab.slice(0, iTop0 + 1).filter(p => p.y > cab[0].y + 0.04);
    if (front.length > 2) add(MAT.glass, ribbon(front, Wc / 2 - 0.1, 0.012));
    if (rear.length > 2) add(MAT.glass, ribbon(rear, Wc / 2 - 0.12, 0.012));
  } else {
    // фургон: лобовое по наклонной передней части кузова
    const z0 = 0.79 * L - L / 2, z1 = 0.925 * L - L / 2, ws = top.filter(p => p.x > z0 && p.x < z1 && p.y > 1.34);
    if (ws.length > 2) add(MAT.glass, ribbon(ws, W / 2 - 0.12, 0.012));
  }
  // боковые окна: профиль кабины, сжатый внутрь; стойка B; хромированная линия окон
  const cx = cab.reduce((s, p) => s + p.x, 0) / cab.length, cy = cab.reduce((s, p) => s + p.y, 0) / cab.length;
  const win = cab.map(p => { const dx = p.x - cx, dy = p.y - cy, l = Math.hypot(dx, dy) || 1; return new THREE.Vector2(p.x - dx / l * 0.07, Math.max(belt, p.y - dy / l * 0.07)); });
  const winSh = new THREE.Shape(win), sideX = T.van ? W / 2 + 0.004 : Wc / 2 + 0.004;
  const zMid = (cab[iTop0].x + cab[iTop1].x) / 2 - 0.05;
  for (const sx of [-1, 1]) {
    add(MAT.glass, sideShape(winSh, sx * sideX, sx));
    if (!T.van && !T.bed) add(MAT.trim, box(0.012, maxY - belt - 0.08, 0.09, sx * (sideX + 0.004), (maxY + belt) / 2 - 0.04, zMid));
    add(MAT.trim, box(0.012, 0.025, Math.abs(cab[cab.length - 1].x - cab[0].x) - 0.2, sx * (sideX + 0.002), belt - 0.005, (cab[0].x + cab[cab.length - 1].x) / 2));
  }
  // пикап: кузов под чёрной крышкой
  if (T.bed) { const z0 = T.bed[0] * L - L / 2, z1 = T.bed[1] * L - L / 2; add(MAT.plastic, box(W - 0.26, 0.02, z1 - z0, 0, T.body[2][1] + 0.005, (z0 + z1) / 2)); }
  // перёд и зад
  const zF = y => surfX(top, y, true), zR = y => surfX(top, y, false);
  const bodyTop = T.body.reduce((m, p) => Math.max(m, p[1]), 0);
  const hy = T.van ? 0.98 : Math.min(bodyTop - 0.14, T.body[T.body.length - 2][1] + 0.02), ty = T.van ? 1.05 : T.body[1][1] + (T.body[2][1] - T.body[1][1]) * 0.5;
  const hz = zF(hy), tz = zR(ty), headStyle = Math.floor(Math.random() * 3), ly = top[top.length - 1].y + 0.07;
  const aF = axles[1], aR = axles[0], tStyle = Math.floor(Math.random() * 3);
  for (const sx of [-1, 1]) {
    // фары: тёмный корпус, хромированный отражатель, две линзы, ходовые огни
    const hx = sx * (W / 2 - 0.38);
    add(MAT.trim, box(0.56, 0.17, 0.04, hx, hy, hz - 0.014));
    add(MAT.headIn, box(0.5, 0.13, 0.03, hx, hy, hz - 0.004));
    add(MAT.head, box(0.13, 0.09, 0.03, hx + sx * 0.14, hy + 0.005, hz + 0.008));
    add(MAT.head, box(0.11, 0.08, 0.03, hx - sx * 0.02, hy + 0.005, hz + 0.008));
    if (headStyle === 0) add(MAT.drl, box(0.5, 0.02, 0.02, hx, hy - 0.06, hz + 0.01));
    else if (headStyle === 1) { add(MAT.drl, box(0.02, 0.12, 0.02, hx - sx * 0.22, hy, hz + 0.01)); add(MAT.drl, box(0.36, 0.018, 0.02, hx - sx * 0.04, hy + 0.065, hz + 0.01)); }
    else add(MAT.drl, box(0.06, 0.06, 0.02, hx - sx * 0.17, hy, hz + 0.01));
    add(MAT.amber, box(0.08, 0.05, 0.02, sx * (W / 2 - 0.12), hy - 0.01, zF(hy - 0.01) - 0.03));
    // противотуманки в бампере
    add(MAT.headIn, cyl(0.045, 0.03, sx * (W / 2 - 0.3), ly, zF(ly) - 0.004, 14));
    // фонари: красная линза, внутри — светящиеся секции (стоп-сигнал), поворотник, задний ход
    const tx = sx * (W / 2 - 0.34);
    add(MAT.trim, box(0.58, 0.17, 0.03, tx, ty, tz + 0.006));
    add(MAT.lens, box(0.54, 0.14, 0.03, tx, ty, tz - 0.004));
    if (tStyle === 0) { add(brake, box(0.5, 0.025, 0.02, tx, ty + 0.035, tz - 0.016)); add(brake, box(0.5, 0.025, 0.02, tx, ty - 0.02, tz - 0.016)); }
    else if (tStyle === 1) { add(brake, box(0.46, 0.03, 0.02, tx, ty + 0.045, tz - 0.016)); add(brake, box(0.03, 0.11, 0.02, tx + sx * 0.23, ty, tz - 0.016)); add(brake, box(0.09, 0.05, 0.02, tx - sx * 0.05, ty - 0.01, tz - 0.016)); }
    else add(brake, box(0.32, 0.08, 0.02, tx + sx * 0.08, ty + 0.01, tz - 0.016));
    add(MAT.amber, box(0.12, 0.03, 0.02, tx - sx * 0.17, ty - 0.045, tz - 0.016));
    add(MAT.plate, box(0.08, 0.03, 0.02, tx - sx * 0.05, ty - 0.045, tz - 0.016));
    add(MAT.lens, box(0.1, 0.04, 0.02, sx * (W / 2 - 0.25), top[0].y + 0.1, zR(top[0].y + 0.1) - 0.02));
    // зеркала: на ножке у основания стойки A
    const mz = cab[cab.length - 1].x - 0.18, my = belt + 0.1, mx = T.van ? W / 2 : Wc / 2;
    add(P, box(0.2, 0.13, 0.12, sx * (mx + 0.16), my, mz)); add(MAT.trim, box(0.008, 0.1, 0.09, sx * (mx + 0.16), my, mz - 0.065));
    add(MAT.trim, box(0.1, 0.035, 0.06, sx * (mx + 0.05), my - 0.05, mz + 0.02));
    // линии дверей (не заходят на арки), ручки, пороги
    const lim = z => Math.min(aF - R - 0.14, Math.max(aR + R + 0.14, z));
    const dz = (T.van ? [cab[cab.length - 1].x - 0.05, cab[0].x - 0.1] : [cab[cab.length - 1].x - 0.05, zMid, cab[0].x + 0.25]).map(lim);
    const dy0 = top[0].y + 0.08, dy1 = belt - 0.03, xs = sx * (W / 2 - 0.002);
    for (const z of dz) add(MAT.dark, box(0.008, dy1 - dy0, 0.012, xs, (dy0 + dy1) / 2, z));
    for (let i = 0; i < dz.length - 1; i++) add(MAT.chrome, box(0.02, 0.03, 0.16, sx * (W / 2 + 0.005), belt - 0.12, dz[i] - 0.22));
    add(MAT.plastic, box(0.04, 0.09, aF - aR - 2 * R - 0.2, sx * (W / 2 - 0.015), top[0].y + 0.04, (aF + aR) / 2));
  }
  // световая полоса через весь зад у части машин; номера; эмблема
  if (!T.van && Math.random() < 0.45) add(brake, box(W - 1.4, 0.035, 0.03, 0, ty + 0.04, zR(ty + 0.04) - 0.006));
  add(MAT.plate, box(0.52, 0.12, 0.02, 0, ty - 0.24, zR(ty - 0.24) - 0.01));
  const yb = top[top.length - 1].y;
  add(MAT.plate, box(0.52, 0.11, 0.02, 0, yb + 0.17, zF(yb + 0.17) + 0.012));
  // решётка между фарами, хромированная рамка и планки; эмблема; нижний воздухозаборник; задний бампер
  const gy = hy - 0.005, gz = zF(gy), gw = W - 1.38;
  add(MAT.trim, box(gw, 0.15, 0.04, 0, gy, gz - 0.012));
  add(MAT.chrome, box(gw + 0.04, 0.018, 0.03, 0, gy + 0.08, gz - 0.004));
  for (let i = 0; i < 3; i++) add(MAT.chrome, box(gw - 0.04, 0.01, 0.02, 0, gy - 0.045 + i * 0.045, gz + 0.012));
  add(MAT.chrome, cyl(0.055, 0.02, 0, gy, gz + 0.02, 16));
  add(MAT.trim, box(W * 0.62, 0.09, 0.04, 0, ly, zF(ly) - 0.012));
  add(MAT.plastic, box(W - 0.3, 0.1, 0.05, 0, top[0].y + 0.08, zR(top[0].y + 0.08) + 0.015));
  // выхлоп
  for (const sx of (Math.random() < 0.5 ? [1] : [-1, 1])) add(MAT.chrome, cyl(0.045, 0.16, sx * (W / 2 - 0.45), top[0].y + 0.02, -L / 2 + 0.04, 12));
  // рейлинги
  if (T.rails) for (const sx of [-1, 1]) add(MAT.trim, box(0.04, 0.05, (cab[iTop1].x - cab[iTop0].x) + 0.3, sx * (Wc / 2 - 0.12), maxY + 0.09, (cab[iTop0].x + cab[iTop1].x) / 2));
  // колёса
  for (const zc of axles) for (const sx of [-1, 1]) {
    const w = wheel(R, 0.25, sx, style, rimM); w.position.set(sx * (W / 2 - 0.16), R, zc); g.add(w); wheels.push({ m: w, spin: w, front: zc > 0 });
  }
  finish(body, parts, [P, MAT.glass, roofM]);
  g.userData = { len: L, wid: W, wheels, brake, body, R };
  return g;
}

function buildTruck(T, add, P, brake) {
  const L = T.len, W = T.wid, cz = L / 2 - 1.2;
  // кабина: скруглённая, лобовое, окна, решётка, фары, козырёк, зеркала
  const cabSh = new THREE.Shape(); [[-1.15, 0.75], [-1.15, 3.2], [0.9, 3.25], [1.12, 2.7], [1.18, 1.7], [1.16, 0.75]].forEach(([z, y], i) => (i ? cabSh.lineTo(z, y) : cabSh.moveTo(z, y))); cabSh.closePath();
  add(P, extrude(cabSh, W, 0.12, 4).translate(0, 0, cz));
  add(MAT.glass, box(W - 0.3, 0.85, 0.04, 0, 2.62, cz + 1.12, -0.1));
  for (const sx of [-1, 1]) add(MAT.glass, box(0.02, 0.7, 0.8, sx * (W / 2 + 0.005), 2.55, cz + 0.55));
  add(MAT.trim, box(W - 0.6, 0.75, 0.05, 0, 1.45, cz + 1.18));
  for (let i = 0; i < 5; i++) add(MAT.chrome, box(W - 0.65, 0.025, 0.03, 0, 1.15 + i * 0.15, cz + 1.21));
  add(MAT.plastic, box(W, 0.32, 0.25, 0, 0.82, cz + 1.12));
  for (const sx of [-1, 1]) { add(MAT.headIn, box(0.4, 0.18, 0.05, sx * (W / 2 - 0.35), 0.95, cz + 1.24)); add(MAT.head, box(0.16, 0.1, 0.03, sx * (W / 2 - 0.3), 0.95, cz + 1.27)); add(MAT.drl, box(0.36, 0.02, 0.02, sx * (W / 2 - 0.35), 1.06, cz + 1.27)); }
  add(P, box(W - 0.1, 0.08, 0.5, 0, 3.32, cz + 0.85));
  for (const sx of [-1, 1]) add(MAT.trim, box(0.06, 0.5, 0.06, sx * (W / 2 + 0.25), 2.4, cz + 1.0));
  // рама, баки, прицеп с рёбрами, боковая защита, фонари, номер
  add(MAT.dark, box(W - 0.5, 0.35, L - 0.4, 0, 0.75, 0));
  for (const sx of [-1, 1]) add(MAT.chrome, new THREE.CylinderGeometry(0.3, 0.3, 0.9, 18).rotateX(Math.PI / 2).translate(sx * (W / 2 - 0.35), 0.85, cz - 1.8));
  const tr0 = -L / 2 + 0.05, tr1 = cz - 1.3;
  add(MAT.trailer, box(W, 2.9, tr1 - tr0, 0, 2.55, (tr0 + tr1) / 2));
  for (let z = tr0 + 0.4; z < tr1; z += 0.62) for (const sx of [-1, 1]) add(MAT.trailer, box(0.04, 2.8, 0.06, sx * (W / 2 + 0.02), 2.55, z));
  add(MAT.plastic, box(W + 0.02, 0.12, tr1 - tr0, 0, 1.06, (tr0 + tr1) / 2));
  for (const sx of [-1, 1]) add(MAT.dark, box(0.05, 0.35, L - 5.2, sx * (W / 2 - 0.05), 0.72, -0.6));
  add(MAT.dark, box(W - 0.2, 0.12, 0.12, 0, 0.55, -L / 2 + 0.2));
  for (const sx of [-1, 1]) { add(brake, box(0.32, 0.16, 0.05, sx * (W / 2 - 0.3), 0.85, -L / 2 + 0.06)); add(MAT.amber, box(0.16, 0.16, 0.05, sx * (W / 2 - 0.62), 0.85, -L / 2 + 0.06)); add(MAT.plastic, box(0.5, 0.5, 0.02, sx * (W / 2 - 0.3), 0.4, -L / 2 + 1.0)); }
  add(MAT.plate, box(0.52, 0.12, 0.02, 0, 0.85, -L / 2 + 0.06));
  add(MAT.trim, box(0.02, 2.7, 0.02, 0, 2.55, -L / 2 + 0.04));
}

// ----- загрузка GLB-моделей -----
export const MODELS = new Map();
export async function loadModels(list) {
  if (!list.length) return;
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  await MeshoptDecoder.ready;
  const L = new GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder);
  // всем BMW нужен общий салон
  for (const [ids, key] of [[BMW_IDS, 'bmwint'], [AMG_IDS, 'amgint']]) if (list.some(([id]) => ids.has(id)) && !MODELS.has(key) && !list.some(([id]) => id === key)) list = [...list, [key, 'models/' + key + '.glb']];
  await Promise.all(list.map(async ([id, url]) => { try { let b64 = window.__MODELS?.[id]; if (!b64 && window.__EXT?.[id]) b64 = (await (await fetch(window.__EXT[id])).text()).trim(); MODELS.set(id, (b64 ? await L.parseAsync(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer, '') : await L.loadAsync(url)).scene); } catch (e) { console.warn('model', id, e); } }));
}

// ----- главная машина из GLB: масштаб под реальную длину, колёса на отдельных осях, кузов отдельно (крен) -----
export function buildModelCar(id, len = 4.55) {
  const src = MODELS.get(id); if (!src) return null;
  mats();
  const sc = src.clone(true);
  // задние фонари модели — материал bulb_red под тёмным стеклом; своя копия, чтобы менять яркость.
  // (материал «material» — это красные суппорты, их не трогаем)
  const brake = new THREE.MeshStandardMaterial({ color: 0x5a0306, emissive: 0xff1208, emissiveIntensity: 2, roughness: 0.3, side: THREE.DoubleSide });
  const headM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 0.6 });
  const tails = [], paints = [];
  sc.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const n = o.material.name || '';
    if (n === 'bulb_red') { o.material = brake; tails.push(o); }
    else if (n === 'bulb') o.material = headM;
    else { o.material = o.material.clone(); o.material.envMapIntensity = n === 'body' ? 1.35 : 1.1; if (n === 'body') paints.push(o.material); }
  });
  const inner = new THREE.Group(); inner.add(sc);
  const body = new THREE.Group(); body.add(inner);
  const g = new THREE.Group(); g.add(body);
  g.updateMatrixWorld(true);
  let bx = new THREE.Box3().setFromObject(g);
  const k = len / (bx.max.z - bx.min.z); inner.scale.setScalar(k); g.updateMatrixWorld(true);
  bx = new THREE.Box3().setFromObject(g); const c = bx.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -bx.min.y, -c.z); g.updateMatrixWorld(true);
  bx = new THREE.Box3().setFromObject(g); const size = bx.getSize(new THREE.Vector3());
  // общий меш «bulb_red» содержит и передние габариты: передние треугольники — янтарные, задние — стоп-сигнал
  const tailBox = new THREE.Box3();
  const amberM = new THREE.MeshStandardMaterial({ color: 0x6a3a06, emissive: 0xff7a10, emissiveIntensity: 0.6, side: THREE.DoubleSide });
  for (const t of tails) {
    const geo = t.geometry.clone(), pos = geo.attributes.position, ix = geo.index ? geo.index.array : [...Array(pos.count).keys()], v = new THREE.Vector3();
    const back = [], fr = [];
    for (let i = 0; i < ix.length; i += 3) {
      let z = 0; const tri = [0, 1, 2].map(j => v.fromBufferAttribute(pos, ix[i + j]).applyMatrix4(t.matrixWorld).clone()); for (const q of tri) z += q.z;
      if (z < 0) { back.push(ix[i], ix[i + 1], ix[i + 2]); for (const q of tri) tailBox.expandByPoint(q); } else fr.push(ix[i], ix[i + 1], ix[i + 2]);
    }
    geo.setIndex([...back, ...fr]); geo.clearGroups(); geo.addGroup(0, back.length, 0); geo.addGroup(back.length, fr.length, 1);
    t.geometry = geo; t.material = [brake, amberM];
  }
  // где фонари (задняя часть модели) — для свечения стоп-сигналов
  const wheels = []; let R = 0.34;
  sc.traverse(o => { if (/^wheel\d$/.test(o.name)) wheels.push(o); });
  // в модели передние колёса стоят вывернутыми (~33°): выравниваем их как задние того же борта
  {
    const ctr = o => new THREE.Box3().setFromObject(o.children.find(c => /tyre/i.test(c.name)) || o).getCenter(new THREE.Vector3());
    const side = o => Math.sign(g.worldToLocal(ctr(o)).x), zz = o => g.worldToLocal(ctr(o)).z;
    for (const f of wheels) {
      if (zz(f) <= 0) continue;
      const r = wheels.find(o => o !== f && zz(o) < 0 && side(o) === side(f)); if (!r || r.parent !== f.parent) continue;
      const before = ctr(f); f.quaternion.copy(r.quaternion); f.updateMatrixWorld(true);
      const after = ctr(f), d = before.sub(after); f.parent.updateMatrixWorld(true);
      const lp = f.parent.worldToLocal(f.getWorldPosition(new THREE.Vector3()).add(d)); f.position.copy(lp); f.updateMatrixWorld(true);
    }
  }
  const out = [];
  for (const w of wheels) {
    // центр и радиус — по шине (суппорт смещён и не должен влиять на ось)
    const tyre = w.children.find(c => /tyre/i.test(c.name)) || w;
    const wb = new THREE.Box3().setFromObject(tyre), wc = wb.getCenter(new THREE.Vector3()); R = (wb.max.y - wb.min.y) / 2;
    // поворот руля — внешняя группа, вращение колеса — внутренняя; суппорт держим на поворотной (он не крутится)
    const steer = new THREE.Group(); steer.position.copy(g.worldToLocal(wc.clone())); g.add(steer);
    const spin = new THREE.Group(); steer.add(spin); g.updateMatrixWorld(true);
    const calip = w.children.filter(c => /red/i.test(c.name));
    spin.attach(w); for (const c of calip) steer.attach(c);
    out.push({ m: steer, spin, front: steer.position.z > 0, side: Math.sign(steer.position.x) });
  }
  const blurMat = wheelBlur(out, R, g);
  // фары: где лампы (для ореолов и лучей)
  const headBox = new THREE.Box3();
  // лампы фар — передние треугольники материала bulb (тот же меш содержит и задние фонари заднего хода)
  g.updateMatrixWorld(true);
  sc.traverse(o => {
    if (!o.isMesh || o.material !== headM) return;
    const pos = o.geometry.attributes.position, v = new THREE.Vector3(), inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv); if (v.z > size.z * 0.25) headBox.expandByPoint(v); }
  });
  g.userData = { paints, len: size.z, wid: size.x * 0.96, wheels: out, brake, head: headM, body, R, model: true, tailBox: tailBox.isEmpty() ? null : tailBox, headBox: headBox.isEmpty() ? null : headBox, blurMat };
  return g;
}

// ----- салон BMW M3 CS Touring (Ddiaz Design, CC BY-NC-SA 4.0) — общий для всех BMW -----
// bmwint.glb: метры, центр машины-донора по x/z, земля y=0, +z вперёд; extras: size, front/rear (оси), R.
// В машине прячем её собственный (упрощённый) интерьер — всё, что целиком внутри салона, — и ставим этот,
// подогнав по ширине кузова, передней оси и высоте крыши.
// amgint.glb — салон Mercedes-AMG GT Black Series (Tiaan Pretorius, CC BY-NC 4.0) для Mercedes, кроме Майбахов:
// двухместный, поэтому ставится по лобовому стеклу (передняя кромка и её высота), задний ряд машины остаётся свой.
export const BMW_IDS = new Set(['bmw', 'm6', 'm5', 'm5cs', 'x7']), AMG_IDS = new Set(['g63', 'e63', 'brabus', 'gle']);
const intMats = {};
const fitBMWInterior = g => fitInterior(g, 'bmwint'), fitAMGInterior = g => fitInterior(g, 'amgint');
function fitInterior(g, key) {
  const src = MODELS.get(key); if (!g || !src) return g;
  let node = null; src.traverse(o => { if (!node && o.userData?.size) node = o; });
  const E = node?.userData || { size: [2.077, 1.454, 4.795], front: 1.535, rear: -1.324 };
  const U = g.userData, body = U.body; g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), size = visBox(g).getSize(new THREE.Vector3());
  const fr = U.wheels.filter(w => w.front), rr = U.wheels.filter(w => !w.front);
  const fz = fr.reduce((a, w) => a + w.m.position.z, 0) / fr.length, rz = rr.reduce((a, w) => a + w.m.position.z, 0) / rr.length;
  // 0) профиль крыши этой машины (макс. высота кузова и стёкол над салоном по длине) — чтобы салон-донор не торчал сквозь купе
  const BIN = 0.05, nb = Math.ceil(size.z / BIN) + 2, roof = new Float32Array(nb).fill(-1), zOf = z => Math.max(0, Math.min(nb - 1, Math.round((z + size.z / 2) / BIN)));
  { const M0 = new THREE.Matrix4(), v = new THREE.Vector3(); body.traverse(o => { if (!o.isMesh || !o.visible) return; M0.multiplyMatrices(inv, o.matrixWorld); const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(M0); if (Math.abs(v.x) < 0.45) { const j = zOf(v.z); if (v.y > roof[j]) roof[j] = v.y; } } }); }
  // 1) прячем старый салон: целые меши внутри салона — скрываем, у общих мешей (у некоторых моделей весь кузов
  //    одним мешем на материал) вырезаем только треугольники внутри салона
  // привязка по лобовому стеклу (для AMG): передняя нижняя кромка стёкол над капотом
  let shZ = -9, shY = 9; if (E.shield !== undefined) { const M0 = new THREE.Matrix4(), v = new THREE.Vector3();
    body.traverse(o => { if (!o.isMesh || !o.visible || Array.isArray(o.material) || !o.material.transparent || o.material === U.brake) return; M0.multiplyMatrices(inv, o.matrixWorld); const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(M0); if (Math.abs(v.x) < 0.3 && v.y > size.y * 0.55 && v.z > shZ) { shZ = v.z; shY = v.y; } } });
    if (shZ < -8) shZ = fz - 1.2, shY = size.y * 0.62; }
  const k = size.x / E.size[0], ky = THREE.MathUtils.clamp(size.y / E.size[1], 0.94, 1.08);
  const dy = E.shield !== undefined ? Math.max(0, shY - E.shieldY * ky) : Math.max(0, size.y - E.size[1] * ky) * 0.8;
  const igz = E.shield !== undefined ? shZ - E.shield * k : fz - E.front * k;
  const hw = size.x / 2 * 0.84, y0 = U.R * 0.55; let y1 = size.y - 0.09; const z0 = E.cutRear !== undefined ? Math.max(rz - 0.35, igz + E.cutRear * k) : rz - 0.35, z1 = fz - 0.3, t = new THREE.Box3();
  if (E.shield !== undefined) y1 = Math.min(y1, dy + (E.cutTop ?? 1.05) * ky);   // двухместный донор: выше его сидений салон машины свой
  const AM = E.shield !== undefined;
  const zf = igz + ((E.eyeZ ?? 0) + 0.3) * k;   // AMG: перед водителем режем и то, что выше торпедо донора (старые панели, экраны)
  const inCab = v => (v.x > -hw && v.x < hw && v.y > y0 && v.y < y1 && v.z > z0 && v.z < z1) || (AM && v.z > zf && v.z < shZ + 0.3 && v.y > y0 && v.y < shY + 0.22 && Math.abs(v.x) < hw * 0.85);
  const M = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  body.traverse(o => {
    if (!o.isMesh || !o.visible) return; const m = o.material;
    if (Array.isArray(m) || U.paints.includes(m) || m === U.brake || m === U.head || (m.transparent && !AM)) return;   // у AMG режем и стёкла экранов (ниже лобового)
    const tr = m.transparent, cab = tr ? v => inCab(v) && v.y < shY - 0.02 && Math.abs(v.x) < hw * 0.8 : inCab;   // стёкла: только экраны под лобовым, не окна
    t.makeEmpty().expandByObject(o, true).applyMatrix4(inv);
    if (!tr && t.min.x > -hw && t.max.x < hw && t.min.y > y0 && t.max.y < y1 && t.min.z > z0 && t.max.z < z1) { o.visible = false; return; }
    if (t.max.y < y0 || t.min.y > y1 || t.max.z < z0 || t.min.z > z1 || o.geometry.groups.length > 1) return;
    const geo = o.geometry, pa = geo.attributes.position, ix = geo.index ? geo.index.array : null, n = ix ? ix.length : pa.count, keep = [];
    M.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < n; i += 3) { const i0 = ix ? ix[i] : i, i1 = ix ? ix[i + 1] : i + 1, i2 = ix ? ix[i + 2] : i + 2;
      a.fromBufferAttribute(pa, i0).applyMatrix4(M); b.fromBufferAttribute(pa, i1).applyMatrix4(M); c.fromBufferAttribute(pa, i2).applyMatrix4(M);
      if (!cab(a.add(b).add(c).multiplyScalar(1 / 3))) keep.push(i0, i1, i2); }
    if (keep.length === n) return; if (!keep.length) { o.visible = false; return; }
    const g2 = geo.clone(); g2.setIndex(keep); g2.clearGroups(); o.geometry = g2;
  });
  // 2) материалы салона: у рипа Forza металличность задана числом без карты — кожа и пластик выглядят как металл
  const mm = intMats[key] ??= new Map(); if (!mm.size) src.traverse(o => { if (!o.isMesh || mm.has(o.material)) return; const m = o.material.clone(), n = m.name;
    // альфа в текстурах Forza — не прозрачность (маска блеска), поэтому салон непрозрачный
    if (/InteriorA/.test(n) && !/^emiss/.test(n)) { m.transparent = false; m.alphaTest = 0; m.depthWrite = true; m.metalness = 0.12; m.roughness = 0.62; }
    else if (/red_Int/.test(n)) { m.transparent = false; m.alphaTest = 0; m.metalness = 0.05; m.roughness = 0.5; }
    else if (/Carbon/.test(n)) { m.metalness = 0.2; m.roughness = 0.28; }
    else if (/Badge/.test(n)) { m.transparent = false; m.alphaTest = 0.5; }
    else if (n === 'Interior') { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; }   // AMG: альфа — вырезы (сетки, перфорация)
    else if (n === 'Gloss_Carbon') { m.color.setRGB(0.04, 0.04, 0.045); m.metalness = 0.3; m.roughness = 0.25; }
    else if (/^emiss/.test(n)) { m.metalness = 0.05; m.roughness = 0.35; m.emissiveIntensity = 0.9; }
    else if (/Coloured/.test(n)) { m.metalness = 0.6; m.roughness = 0.3; }
    m.envMapIntensity = 0.9; m.side = THREE.DoubleSide; mm.set(o.material, m); });
  const I = src.clone(true); I.traverse(o => { if (o.isMesh) { o.material = mm.get(o.material) || o.material; o.castShadow = false; o.receiveShadow = true; } });
  // 3) подгонка: ширина кузова, передняя ось, крыша (у X7 сиденья выше)
  // потолок донора поджимаем под крышу этой машины: всё выше пояса (y > 1 м) сжимается к её потолку
  // (позиции квантованы: у узла масштаб и сдвиг — переводим в метры и обратно)
  { src.updateMatrixWorld(true); I.updateMatrixWorld(true); const hb = new THREE.Box3().setFromObject(src, true), hTop = hb.max.y, want = (size.y - 0.07 - dy) / ky, sq = Math.min(1, (want - 1) / (hTop - 1));
    if (sq < 0.999) I.traverse(o => { if (!o.isMesh) return; const e = o.matrixWorld.elements, g2 = o.geometry = o.geometry.clone(), pa = g2.attributes.position;
      for (let i = 0; i < pa.count; i++) { const y = e[5] * pa.getY(i) + e[13]; if (y > 1) pa.setY(i, (1 + (y - 1) * sq - e[13]) / e[5]); } pa.needsUpdate = true; g2.computeBoundingSphere(); g2.computeBoundingBox(); }); }
  const ig = new THREE.Group(); ig.add(I); ig.scale.set(k, ky, k); ig.position.set(0, dy, igz);
  // салон не выше крыши: треугольники, задевающие её профиль (минус толщина крыши), убираем
  I.updateMatrixWorld(true);
  I.traverse(o => { if (!o.isMesh) return; const e = o.matrixWorld.elements, geo = o.geometry, pa = geo.attributes.position, ix = geo.index.array, keep = [];
    const hit = i => { const z = ig.position.z + k * (e[10] * pa.getZ(i) + e[14]), y = dy + ky * (e[5] * pa.getY(i) + e[13]); return y > roof[zOf(z)] - 0.035; };
    for (let i = 0; i < ix.length; i += 3) if (!hit(ix[i]) && !hit(ix[i + 1]) && !hit(ix[i + 2])) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    if (keep.length < ix.length) { const g2 = o.geometry = geo.clone(); g2.setIndex(keep); } });
  ig.name = key; body.add(ig);
  // точка глаз водителя (руль слева): для камеры «Салон»
  U.seat = { z: ig.position.z + (E.eyeZ ?? -0.22) * k, y: dy + (E.eyeY ?? 1.09) * ky, side: (E.eyeX ?? 0.36) * k };
  return g;
}

// ----- BMW M3 G80 (Drifter Models, CC BY 4.0): у модели из Sketchfab почти все материалы матовые (roughness≈0.96) —
// чиним по именам узлов: лак с прозрачным слоем, хром, стекло, шины, диски; фары и стоп-сигналы — свои материалы.
export function buildBMW(id = 'bmw', len = 4.79) {
  const src = MODELS.get(id); if (!src) return null;
  mats();
  const sc = src.clone(true);
  const brake = new THREE.MeshStandardMaterial({ color: 0x4a0204, emissive: 0xff1006, emissiveIntensity: 2, roughness: 0.15, metalness: 0.1, side: THREE.DoubleSide });
  const headM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 0.8, side: THREE.DoubleSide });
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x1d4fbf, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.35 });
  const tails = [], heads = [];
  const path = o => { let p = o, s = ''; while (p) { s += '/' + (p.name || ''); p = p.parent; } return s; };
  sc.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const n = o.material.name || '', P = path(o);
    if (n === 'mat_237_41' || (n === 'mat_237_77' && /wing_a/.test(P))) { o.material = paint; return; }
    if (n === 'mat_237_75') { o.material = brake; tails.push(o); return; }
    if (/LED_[LR]_white/.test(P)) { o.material = headM; heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.15;
    if (m.roughness > 0.9) m.roughness = 0.62;
    if (/Tyre/i.test(P)) { m.roughness = 0.9; m.metalness = 0; m.envMapIntensity = 0.5; }
    else if (/BRAKEDISC/i.test(P)) { m.metalness = 0.85; m.roughness = 0.38; }
    else if (/g80_rim|EXT_RIM_BRAKE_/i.test(P)) { m.metalness = 0.75; m.roughness = 0.26; }
    else if (/chrome|nipel/i.test(P)) { m.metalness = 1; m.roughness = 0.14; }
    else if (/pureblack|shiny|PianoBlack|gloss|carbon/i.test(P)) { m.roughness = 0.2; m.metalness = 0.1; }
    else if (/glass|Window|glassin|wind_|glas_/i.test(P)) { m.roughness = 0.03; m.metalness = 0; if (m.transparent) m.opacity = Math.max(m.opacity, 0.3); m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (/Light_Geo|headlight|light_|fonari/i.test(P)) { m.roughness = 0.12; m.metalness = 0.6; }
    else if (/vixlop/i.test(P)) { m.metalness = 0.9; m.roughness = 0.3; }
    if (m.transparent && m.opacity < 0.05 && !/glass|Window/i.test(P)) o.visible = false;   // пустые служебные полупрозрачные слои
  });
  const inner = new THREE.Group(); inner.add(sc);
  const body = new THREE.Group(); body.add(inner);
  const g = new THREE.Group(); g.add(body);
  g.updateMatrixWorld(true);
  let bx = new THREE.Box3().setFromObject(g);
  inner.scale.setScalar(len / (bx.max.z - bx.min.z)); g.updateMatrixWorld(true);
  bx = new THREE.Box3().setFromObject(g); const c = bx.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -bx.min.y, -c.z); g.updateMatrixWorld(true);
  bx = new THREE.Box3().setFromObject(g); const size = bx.getSize(new THREE.Vector3());
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), boxOf = list => { const b = new THREE.Box3(); for (const o of list) b.union(new THREE.Box3().setFromObject(o, true).applyMatrix4(inv)); return b; };
  const tailBox = boxOf(tails), headBox = boxOf(heads);
  const wheels = []; let R = 0.34;
  sc.traverse(o => { if (/^WHEEL_(LF|LR|RF|RR)/.test(o.name)) wheels.push(o); });
  const out = [];
  for (const w of wheels) {
    let tyre = null; w.traverse(o => { if (!tyre && /Tyre/i.test(o.name)) tyre = o; });
    const wb = new THREE.Box3().setFromObject(tyre || w), wc = wb.getCenter(new THREE.Vector3()); R = (wb.max.y - wb.min.y) / 2;
    const steer = new THREE.Group(); steer.position.copy(g.worldToLocal(wc.clone())); g.add(steer);
    const spin = new THREE.Group(); steer.add(spin); g.updateMatrixWorld(true);
    spin.attach(w);
    out.push({ m: steer, spin, front: steer.position.z > 0, side: Math.sign(steer.position.x) });
  }
  const blurMat = wheelBlur(out, R, g);
  g.userData = { paints: [paint], len: size.z, wid: size.x * 0.96, wheels: out, brake, head: headM, body, R, model: true, tailBox: tailBox.isEmpty() ? null : tailBox, headBox: headBox.isEmpty() ? null : headBox, blurMat };
  return fitBMWInterior(g);
}

// ----- машины, у которых колёса и суппорты заранее собраны в группы WHEEL_xx / CAL_xx (tools: prep_*.mjs) -----
// mat(o, name, K) — настраивает материал меша; K = { paint, brake, headM, tails, heads, lights }
// габариты только по видимым мешам (скрытые служебные слои не должны сдвигать машину)
function visBox(root) {
  const b = new THREE.Box3(), t = new THREE.Box3();
  root.traverseVisible(o => { if (o.isMesh) b.union(t.makeEmpty().expandByObject(o, true)); });   // точно по вершинам: у повёрнутых деталей AABB раздувается
  return b;
}
function buildGroupedCar(id, len, paintHex, mat) {
  const src = MODELS.get(id); if (!src) return null;
  mats();
  const sc = src.clone(true);
  const K = {
    brake: new THREE.MeshStandardMaterial({ color: 0x5a0306, emissive: 0xff1006, emissiveIntensity: 2, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    headM: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 0.8 }),
    paint: new THREE.MeshPhysicalMaterial({ color: paintHex, metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.35 }),
    tails: [], heads: [], lights: [],
  };
  sc.traverse(o => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; mat(o, o.material.name || '', K); });
  const inner = new THREE.Group(); inner.add(sc);
  const body = new THREE.Group(); body.add(inner);
  const g = new THREE.Group(); g.add(body);
  g.updateMatrixWorld(true);
  let bx = visBox(g);
  inner.scale.setScalar(len / (bx.max.z - bx.min.z)); g.updateMatrixWorld(true);
  bx = visBox(g); const c = bx.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -bx.min.y, -c.z); g.updateMatrixWorld(true);
  bx = visBox(g); const size = bx.getSize(new THREE.Vector3());
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), boxOf = list => { const b = new THREE.Box3(); for (const o of list) b.union(new THREE.Box3().setFromObject(o, true).applyMatrix4(inv)); return b; };
  const tailBox = boxOf(K.tails), headBox = boxOf(K.heads), v = new THREE.Vector3();
  // фары внутри общей сетки фонарей (Porsche) — берём её переднюю часть
  for (const o of K.lights) { const pa = o.geometry.attributes.position, mw = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < pa.count; i += 3) { v.fromBufferAttribute(pa, i).applyMatrix4(mw); if (v.z > size.z * 0.3) headBox.expandByPoint(v); } }
  const out = []; let R = 0.34;
  for (const k of ['FL', 'FR', 'RL', 'RR']) {
    const w = sc.getObjectByName('WHEEL_' + k), cal = sc.getObjectByName('CAL_' + k); if (!w) continue;
    const wb = new THREE.Box3().setFromObject(w), wc = wb.getCenter(new THREE.Vector3()); R = (wb.max.y - wb.min.y) / 2;
    const steer = new THREE.Group(); steer.position.copy(g.worldToLocal(wc.clone())); g.add(steer);
    const spin = new THREE.Group(); steer.add(spin); g.updateMatrixWorld(true);
    spin.attach(w); if (cal) steer.attach(cal);
    out.push({ m: steer, spin, front: steer.position.z > 0, side: Math.sign(steer.position.x) });
  }
  const blurMat = wheelBlur(out, R, g);
  g.userData = { paints: [K.paint], len: size.z, wid: size.x * 0.96, wheels: out, brake: K.brake, head: K.headM, body, R, model: true, tailBox: tailBox.isEmpty() ? null : tailBox, headBox: headBox.isEmpty() ? null : headBox, blurMat };
  return g;
}

// Porsche 911 GT3 (992)
export function buildPorsche(id = 'porsche', len = 4.57) {
  return buildGroupedCar(id, len, 0xd9dde2, (o, n, K) => {
    if (/Paint_Material/.test(n)) { o.material = K.paint; return; }
    if (n === 'RED_GLASS') { o.material = K.brake; K.tails.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.15;
    if (/Window/.test(n)) { m.color.setRGB(0.02, 0.02, 0.025); m.roughness = 0.03; m.metalness = 0; m.opacity = 0.42; m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (/LightA/.test(n)) { m.roughness = 0.1; m.metalness = 0.5; K.lights.push(o); }
    else if (/Wheel1A/.test(n)) { m.envMapIntensity = 1.3; }
    else if (/Carbon/.test(n)) { m.roughness = 0.25; }
    else if (/Base_Material/.test(n)) { m.color.setRGB(0.015, 0.015, 0.017); }
  });
}

// модели одной схемы материалов (рипы Forza от Ddiaz Design): краска, красное стекло фонарей, общая сетка фар, стёкла, тёмная база
function buildDdiaz(id, len, paintHex, R) {
  return buildGroupedCar(id, len, paintHex, (o, n, K) => {
    if (R.paint.test(n)) { o.material = K.paint; return; }
    if (R.red.test(n)) { o.material = K.brake; K.tails.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.15;
    if (R.glass.test(n)) { m.color.setRGB(0.02, 0.02, 0.025); m.roughness = 0.03; m.metalness = 0; m.opacity = 0.42; m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (R.light.test(n)) { m.roughness = 0.1; m.metalness = 0.5; K.lights.push(o); }
    else if (/Wheel1A|wheel|Tire_Hub/i.test(n)) { m.envMapIntensity = 1.3; }
    else if (/Carbon/.test(n)) { m.roughness = 0.25; }
    else if (R.base && R.base.test(n)) { m.color.setRGB(0.015, 0.015, 0.017); }
  });
}
export const buildG63 = (id = 'g63') => fitAMGInterior(buildDdiaz(id, 4.87, 0xe9eaec, { paint: /CarPaint/, red: /^$/, glass: /Glass/, light: /Lights/ }));
export const buildBentayga = (id = 'bentayga') => buildDdiaz(id, 5.14, 0xe9eaec, { paint: /Paint_Geo/, red: /red_glass/i, glass: /Window/, light: /Light_Geo/, base: /Base_Geo/ });
export const buildBatur = (id = 'batur') => buildDdiaz(id, 4.88, 0xe9eaec, { paint: /Paint_Material/, red: /RED_GLASS/, glass: /Window/, light: /LightA/, base: /Base_Material/ });

// Mercedes-AMG GLE 63 S Coupé (2022, ceron_alex): материалы без имён — по свойствам из исходника
export function buildGLE(id = 'gle', len = 4.94) {
  return fitAMGInterior(buildGroupedCar(id, len, 0xe9eaec, (o, n, K) => {
    if (n === 'Material_2125660675') { o.material = K.paint; return; }
    if (n === 'Red_Light22') { o.material = K.brake; K.tails.push(o); return; }
    if (n === 'Material_2125656983') { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (n === 'Material_2125660666' || n === '565625660666') { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.opacity = n === '565625660666' ? 0.2 : 0.42; m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (n === 'Material_2125648194') { m.color.setRGB(0.35, 0.02, 0.02); m.metalness = 0; m.roughness = 0.05; m.opacity = 0.35; m.transparent = true; m.depthWrite = false; }   // красное стекло фонарей
    else if (n === 'Material_212565056834' || n === 'Wardmetal2') { m.color.setRGB(0.75, 0.76, 0.78); m.metalness = 1; m.roughness = 0.14; }   // хром
    else if (n === 'Material_2125663859') { m.color.setRGB(0.06, 0.06, 0.065); m.metalness = 0.7; m.roughness = 0.3; m.envMapIntensity = 1.3; }   // диски
    else if (n === 'Iron_Clean_Distorted') { m.color.setRGB(0.32, 0.32, 0.33); m.metalness = 0.9; m.roughness = 0.45; }   // тормозные диски
    else if (n === 'Material_2125641720') { m.color.setRGB(0.55, 0.04, 0.04); m.roughness = 0.35; }   // красные суппорты
    else if (m.roughness > 0.9) m.roughness = 0.6;
  }));
}

// BMW M6 Coupé (F13, Mona x Supercars)
export function buildM6(id = 'm6', len = 4.9) {
  return fitBMWInterior(buildGroupedCar(id, len, 0xe9eaec, (o, n, K) => {
    if (n === 'Meshesuntitledbootok0021Mtl') { o.material = K.paint; return; }
    if (n === 'Meshesuntitledbootok0051Mtl') { o.material = K.brake; K.tails.push(o); return; }
    if (n === 'Meshesuntitledday0011Mtl') { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (n === 'Meshesuntitledglasslfok1Mtl') { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.opacity = 0.42; m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (n === 'Meshesuntitledlight0881Mtl') { m.roughness = 0.1; K.lights.push(o); }
    else if (n === 'Meshescoloured0151Mtl') { m.color.setRGB(0.04, 0.16, 0.75); m.metalness = 0.3; m.roughness = 0.35; }   // синие суппорты M
    else if (n === 'Mesheswheel1Mtl') { m.envMapIntensity = 1.3; }
  }));
}

// BMW M5 (G90, 2025) — Ddiaz Design
export const buildM5 = (id = 'm5') => fitBMWInterior(buildDdiaz(id, 5.10, 0xe9eaec, { paint: /Paint_Material/, red: /red_glass/, glass: /Window_Material/, light: /LightA_Material/, base: /Base_Material/ }));

// BMW M5 CS (F90, Es-star kings): материалы TEX.0xx — по свойствам из исходника
export function buildM5CS(id = 'm5cs', len = 4.98) {
  return fitBMWInterior(buildGroupedCar(id, len, 0xe9eaec, (o, n, K) => {
    if (n === 'TEX.005') { o.material = K.paint; return; }
    if (n === 'TEX.010') { o.material = K.brake; K.tails.push(o); return; }
    if (n === 'TEX.013') { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (n === 'TEX.016' || n === 'TEX.017') { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.opacity = 0.42; m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (n === 'TEX.014') { m.metalness = 0; m.roughness = 0.05; m.opacity = 0.55; m.depthWrite = false; }
    else if (n === 'TEX.012') { m.color.setRGB(0.35, 0.02, 0.02); m.metalness = 0; m.roughness = 0.05; }
    else if (n === 'TEX.003') { m.color.setRGB(0.75, 0.5, 0.08); m.metalness = 0.4; m.roughness = 0.35; }   // золотые суппорты CS
    else if (m.roughness > 0.9) m.roughness = 0.6;
  }));
}

// BMW X7 M60i (rexrain studio)
export function buildX7(id = 'x7', len = 5.18) {
  return fitBMWInterior(buildGroupedCar(id, len, 0x111216, (o, n, K) => {
    if (n === 'inmx7m60i_body') { o.material = K.paint; return; }
    if (n === 'inmx7m60i_taillight') { o.material = K.brake; K.tails.push(o); return; }
    if (n === 'inmx7m60i_running_r') { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (n === 'inmx7m60i_glass') { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.opacity = 0.42; m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (n === 'inmx7m60i_wheel_03a') { m.metalness = 1; m.roughness = 0.14; m.envMapIntensity = 1.5; }   // хром
    else if (n === 'inmx7m60i_headlight2') { m.color.setRGB(0.6, 0.6, 0.62); m.metalness = 0.6; m.roughness = 0.1; K.lights.push(o); }
    else if (n === 'inmx7m60i_black') { m.roughness = 0.3; m.metalness = 0.3; }
    else if (/^mm_tire/.test(n)) { m.color.setRGB(0.03, 0.03, 0.03); m.metalness = 0; m.roughness = 0.88; m.envMapIntensity = 0.5; }
    else if (m.roughness > 0.9) m.roughness = 0.6;
  }));
}

// Mercedes-AMG E 63 Brabus 800 (материалы без осмысленных имён — по свойствам из исходника)
export function buildE63(id = 'e63', len = 5.0) {
  return fitAMGInterior(buildGroupedCar(id, len, 0xe9eaec, (o, n, K) => {
    if (n === 'body') { o.material = K.paint; return; }
    if (n === 'plasticRoughrearviewmirror_a_10') { o.material = K.brake; K.tails.push(o); return; }
    if (/^lbk_CH3Lite|^gls_CH1_Custom/.test(n)) { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (m.transparent && m.color.r < 0.05) { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.opacity = Math.max(0.35, m.opacity); m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (n === 'Carbonblack_coat') { m.roughness = 0.25; }
    else if (m.roughness > 0.9) m.roughness = 0.6;
  }));
}

// Mercedes-Maybach S-Class (2021)
export function buildSMaybach(id = 'smaybach', len = 5.47) {
  return buildGroupedCar(id, len, 0xe9eaec, (o, n, K) => {
    if (n === 'Mphong4SG1' || n === 'Mphong6SG1') { o.material = K.paint; return; }
    if (n === 'Mphong3SG1') { o.material = K.brake; K.tails.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (n === 'Mphong13SG1') { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.opacity = 0.45; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (n === 'Mphong11SG1') { m.roughness = 0.1; m.metalness = 0.5; K.lights.push(o); }
    else if (n === 'Mphong7SG1' || n === 'Mphong22SG1') { m.metalness = 1; m.roughness = 0.12; m.envMapIntensity = 1.5; }
    else if (n === 'Material_2125663091' || n === 'Material_2125663093') { m.color.setRGB(0.03, 0.03, 0.03); m.metalness = 0; m.roughness = 0.88; m.envMapIntensity = 0.5; }
  });
}

// Brabus 800 (S 63 Coupé)
export function buildBrabus(id = 'brabus', len = 5.03) {
  return fitAMGInterior(buildGroupedCar(id, len, 0xe9eaec, (o, n, K) => {
    if (/^(s63amg21|S63_Carbon1)$/.test(n)) { o.material = K.paint; return; }   // кузовные панели модели — «карбоновые» (_cf)
    if (/taillight|S63_Light$/.test(n)) { o.material = K.brake; K.tails.push(o); return; }
    if (/s63amg21_headlight|runninglight\.001/.test(n)) { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (/glass/.test(n)) { m.color.setRGB(0.02, 0.02, 0.025); m.metalness = 0; m.roughness = 0.03; m.transparent = true; m.opacity = 0.42; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (/Scene_-_Root/.test(n)) { m.color.setRGB(0.03, 0.03, 0.03); m.metalness = 0; m.roughness = 0.88; m.envMapIntensity = 0.5; }
    else if (/brabus_black/.test(n)) { m.roughness = 0.18; m.metalness = 0.9; }
    else if (/amdb11_brake/.test(n)) { m.metalness = 0.85; m.roughness = 0.38; }
    else if (m.roughness > 0.9) m.roughness = 0.6;
  }));
}

// Mercedes-Maybach GLS 600: много хрома, тёмный лак
export function buildMaybach(id = 'maybach', len = 5.21) {
  return buildGroupedCar(id, len, 0x111216, (o, n, K) => {
    if (!n && o.geometry.attributes.position.count <= 4) { o.visible = false; return; }   // запечённая плоскость-тень из исходника
    if (/^gls_paint\.021/.test(n)) { o.material = K.paint; return; }
    if (/^gls_run|^gls_stop/.test(n)) { o.material = K.brake; K.tails.push(o); return; }
    if (/^lsiggls|^gls_fara/.test(n)) { o.material = K.headM; K.heads.push(o); return; }
    const m = o.material = o.material.clone(); m.envMapIntensity = 1.2;
    if (/^gls_kaki|^wheel_42a|^gls_ras\.|^gls_lettering/.test(n)) { m.metalness = 1; m.roughness = Math.max(0.08, Math.min(m.roughness, 0.18)); m.color.setRGB(0.86, 0.86, 0.88); m.envMapIntensity = 1.5; }
    else if (/^gls_glass|vehglass/.test(n)) { m.color.setRGB(0.03, 0.03, 0.035); m.metalness = 0; m.roughness = 0.03; m.transparent = true; m.opacity = 0.45; m.depthWrite = false; m.envMapIntensity = 1.6; }
    else if (/^etk800_glass/.test(n)) { m.color.setRGB(0.35, 0.02, 0.02); m.metalness = 0.1; m.roughness = 0.05; m.opacity = 0.6; m.depthWrite = false; }
    else if (/^Scene_-_Root/.test(n)) { m.color.setRGB(0.03, 0.03, 0.03); m.metalness = 0; m.roughness = 0.88; m.envMapIntensity = 0.5; }
    else if (/^amdb11_brake/.test(n)) { m.metalness = 0.85; m.roughness = 0.38; }
    else if (m.roughness > 0.9) m.roughness = 0.6;
    if (m.transparent && m.opacity < 0.05) o.visible = false;   // служебные пустые слои
  });
}

// ----- машины потока из GLB (набор «Traffic Rider NPC Vehicles») -----
// ключ узла → [реальная длина, класс, частота появления]
export const NPC_SPECS = {
  Bmw4: [4.64, 'car', 3], Clio: [4.06, 'car', 3], Cruze: [4.6, 'car', 3], Golf7: [4.26, 'car', 3], Kia_Ceed: [4.31, 'car', 3],
  Mazda2: [3.9, 'car', 3], Mazda3: [4.58, 'car', 3], Skoda_Octavia: [4.66, 'car', 3],
  Freelander: [4.5, 'suv', 2], Ford_Excursion: [5.76, 'suv', 1.2], Chevy: [5.85, 'pickup', 1.2], Ford_F150: [5.9, 'pickup', 1.2], Vw_Amorak: [5.25, 'pickup', 1.2],
  Ford_Transit: [4.43, 'van', 1.5], Ford_E150: [5.4, 'van', 1], Mb_Sprinter: [5.9, 'van', 1.5],
  Maxity: [5.0, 'truck', 0.8], Nissan_Atlas: [5.6, 'truck', 0.8], Nissan_Atleon: [7.5, 'truck', 0.8], Truck1: [7.4, 'truck', 0.8], Mb_Unimog: [5.5, 'truck', 0.4],
  Scania: [16.5, 'semi', 0.9], Tir: [16, 'semi', 0.9],
  // второй набор (npc2): [длина, класс, вес за городом, вес в городе]
  P_Compact: [3.6, 'car', 1.4, 2], P_Coupe: [4.3, 'car', 1.4, 1.6], P_Hatch: [4.0, 'car', 1.6, 2.2], P_Minivan: [4.7, 'van', 1.2, 1.6], P_Offroad: [4.1, 'suv', 1.2, 1],
  P_Pickup: [5.3, 'pickup', 1.4, 1], P_Sedan: [4.6, 'car', 1.6, 2.2], P_Sport: [4.3, 'car', 0.8, 1], P_Suv: [4.8, 'suv', 1.4, 1.8], P_Wagon: [4.6, 'car', 1.3, 1.4],
  C_Taxi: [5.1, 'car', 0.2, 3.2], C_Police: [5.1, 'car', 0.35, 1.3], C_Citybus: [11.5, 'truck', 0, 1.1], C_Schoolbus: [9.6, 'truck', 0.3, 0.6], C_Ambulance: [6.9, 'van', 0.2, 0.6],
  C_Firetruck: [9.4, 'truck', 0.1, 0.4], C_Garbage: [8.3, 'truck', 0.1, 0.6], C_Service: [5.6, 'pickup', 0.3, 0.5], C_Towtruck: [7.4, 'truck', 0.3, 0.5], C_Postvan: [5.5, 'van', 0.4, 0.9],
};
const NPC2 = k => /^[PC]_/.test(k);
const npcMats = new Map();
export const NPC_HEAD = { mat: null };
export function pickNPC(city = false) {
  const w = k => (NPC2(k) && !MODELS.has('npc2')) ? 0 : (city ? NPC_SPECS[k][3] ?? NPC_SPECS[k][2] : NPC_SPECS[k][2]);
  const ks = Object.keys(NPC_SPECS), tot = ks.reduce((s, k) => s + w(k), 0); let r = Math.random() * tot;
  for (const k of ks) if ((r -= w(k)) <= 0) return k;
  return ks[0];
}
// Передняя ось NPC в моделях — одним мешем на оба колеса. Режем треугольники по сторонам (x<0 / x>0) и
// сажаем каждое колесо в свой узел поворота (rotation.y) с узлом вращения внутри (rotation.x), как у настоящей машины.
const npcSteerGeo = new Map();
function npcSteerWheels(key, w, g) {
  let sides = npcSteerGeo.get(key);
  if (!sides) {
    const acc = [[], []];   // [сторона][{geo, mat}]
    w.updateMatrixWorld(true);
    w.traverse(o => {
      if (!o.isMesh) return;
      // атрибуты в моделях квантованы (int16) и могут быть перемежены — переводим во float32, иначе после матрицы мусор
      const src = o.geometry, flat = new THREE.BufferGeometry(), get = ['getX', 'getY', 'getZ', 'getW'];
      for (const name of ['position', 'normal', 'uv']) {
        const a = src.attributes[name]; if (!a) continue;
        const arr = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a[get[k]](i);
        flat.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
      }
      if (src.index) flat.setIndex(src.index.clone());
      const geo = (flat.index ? flat.toNonIndexed() : flat).applyMatrix4(o.matrixWorld);   // g — корень с единичной матрицей
      const pos = geo.attributes.position, n = pos.count / 3, keep = [[], []];
      for (let t = 0; t < n; t++) keep[(pos.getX(3 * t) + pos.getX(3 * t + 1) + pos.getX(3 * t + 2)) > 0 ? 1 : 0].push(t);
      for (const k of [0, 1]) {
        if (!keep[k].length) continue;
        const part = new THREE.BufferGeometry();
        for (const name in geo.attributes) {
          const a = geo.attributes[name], arr = new a.array.constructor(keep[k].length * 3 * a.itemSize);
          keep[k].forEach((t, i) => arr.set(a.array.subarray(3 * t * a.itemSize, (3 * t + 3) * a.itemSize), i * 3 * a.itemSize));
          part.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
        }
        acc[k].push({ geo: part, mat: o.material });
      }
    });
    sides = acc.filter(a => a.length).map(parts => {
      const b = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); b.union(p.geo.boundingBox); }
      const c = b.getCenter(new THREE.Vector3());
      for (const p of parts) { p.geo.translate(-c.x, -c.y, -c.z); p.geo.computeBoundingSphere(); }
      return { c, parts };
    });
    npcSteerGeo.set(key, sides);
  }
  w.removeFromParent();
  return sides.map(({ c, parts }) => {
    const steer = new THREE.Group(), spin = new THREE.Group(); steer.position.copy(c); steer.add(spin); g.add(steer);
    for (const p of parts) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = true; spin.add(m); }
    return { m: steer, spin, steer, front: true };
  });
}
export function buildNPC(key) {
  const root = MODELS.get(NPC2(key) ? 'npc2' : 'npc'); if (!root) return null;
  const src = root.getObjectByName('AI_' + key + '_High'); if (!src) return null;
  mats(); root.updateMatrixWorld(true);
  const [len, cls] = NPC_SPECS[key];
  const sc = src.clone(true); sc.applyMatrix4(src.parent.matrixWorld);
  // материалы: запечённые текстуры; лак с умеренным бликом
  sc.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const k = o.material.uuid;
    if (!npcMats.has(k)) { const m = o.material.clone(); const wheel = /whee/i.test(m.name), glass = /glass/i.test(m.name), opt = /optic/i.test(m.name);
      m.roughness = wheel ? 0.75 : glass ? 0.05 : opt ? 0.15 : 0.36; m.metalness = wheel ? 0.2 : glass ? 0.3 : 0.12; m.envMapIntensity = wheel ? 0.6 : glass ? 1.4 : 1.0;
      if (glass && m.transparent) { m.opacity = Math.max(m.opacity, 0.55); m.depthWrite = false; }
      npcMats.set(k, m); }
    o.material = npcMats.get(k);
  });
  const inner = new THREE.Group(); inner.add(sc);
  const body = new THREE.Group(); body.add(inner);
  const g = new THREE.Group(); g.add(body); g.updateMatrixWorld(true);
  let bx = new THREE.Box3().setFromObject(g);
  inner.scale.setScalar(len / (bx.max.z - bx.min.z)); g.updateMatrixWorld(true);
  bx = new THREE.Box3().setFromObject(g); const c = bx.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -bx.min.y, -c.z); g.updateMatrixWorld(true);
  bx = new THREE.Box3().setFromObject(g); const size = bx.getSize(new THREE.Vector3());
  // колёса: ось вращения через центр каждой пары колёс
  const wn = []; sc.traverse(o => { if (/teker|wheels_new/i.test(o.name) && !o.isMesh) wn.push(o); });
  const wheels = []; let R = 0.33;
  for (const w of wn) {
    const wb = new THREE.Box3().setFromObject(w); if (wb.isEmpty()) continue;
    const wc = wb.getCenter(new THREE.Vector3()); R = (wb.max.y - wb.min.y) / 2;
    if (/^on|_on/.test(w.name)) { wheels.push(...npcSteerWheels(key, w, g)); continue; }   // передняя ось — делим на два колеса, чтобы каждое поворачивало
    const pivot = new THREE.Group(); pivot.position.copy(wc); g.add(pivot); g.updateMatrixWorld(true); pivot.attach(w);
    wheels.push({ m: pivot, spin: pivot, front: false });
  }
  // фонари: ореолы стоп-сигналов и фар (текстура кузова сама не светится)
  // фары: круглое яркое ядро + мягкий ореол (текстура glow) и слабый конус луча; без текстуры спрайт был квадратом
  if (!NPC_HEAD.mat) {
    NPC_HEAD.mat = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xfff6e6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    NPC_HEAD.halo = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xffe2b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    NPC_HEAD.beam = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uO: { value: 0 } },
      vertexShader: 'varying float vT, vD; varying vec3 vN, vV; void main(){ vT = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = length(mv.xyz); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uO; varying float vT, vD; varying vec3 vN, vV; void main(){ float e = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(vec3(1.0, 0.93, 0.8) * uO * vT * vT * e * smoothstep(6.0, 18.0, vD), 1.0); }' });
    NPC_HEAD.beamGeo = new THREE.ConeGeometry(1.6, 11, 20, 1, true).translate(0, -5.5, 0).rotateX(-Math.PI / 2);   // вершина у фары, раструб вперёд
  }
  const brake = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff1a10, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
  const big = cls === 'truck' || cls === 'semi', W = size.x, ty = big ? 0.95 : cls === 'van' ? 1.0 : Math.min(1.0, Math.max(0.72, size.y * 0.55)), hy = big ? 1.0 : Math.min(0.95, Math.max(0.7, size.y * 0.54));
  for (const sx of [-1, 1]) {
    const t = new THREE.Sprite(brake); t.position.set(sx * (W / 2 - 0.25), ty, -size.z / 2 - 0.05); t.scale.set(1.0, 0.7, 1); body.add(t);
    const hx = sx * (W / 2 - 0.45), hz = size.z / 2 + 0.12;   // у скруглённых углов кузова фара стоит ближе к центру
    const h = new THREE.Sprite(NPC_HEAD.mat); h.position.set(hx, hy, hz); h.scale.set(0.38, 0.3, 1); body.add(h);
    const hl = new THREE.Sprite(NPC_HEAD.halo); hl.position.set(hx, hy, hz + 0.05); hl.scale.set(1.5, 0.75, 1); body.add(hl);
    const bm = new THREE.Mesh(NPC_HEAD.beamGeo, NPC_HEAD.beam); bm.position.set(hx, hy, hz + 0.1); bm.rotation.x = 0.06; bm.renderOrder = 2; bm.frustumCulled = false; body.add(bm);
  }
  // поворотники: оранжевые огни по углам кузова, свои материалы у каждой машины — мигают независимо
  const sig = [-1, 1].map(sx => {
    const mt = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff8a14, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const fr = new THREE.Sprite(mt); fr.position.set(sx * (W / 2 - 0.16), hy - 0.04, size.z / 2 + 0.02); fr.scale.set(0.4, 0.3, 1); body.add(fr);
    const rr = new THREE.Sprite(mt); rr.position.set(sx * (W / 2 - 0.1), ty - 0.1, -size.z / 2 - 0.1); rr.scale.set(0.5, 0.36, 1); body.add(rr);
    const sd = new THREE.Sprite(mt); sd.position.set(sx * (W / 2 + 0.01), Math.min(hy, 0.85), size.z * 0.3); sd.scale.set(0.2, 0.15, 1); body.add(sd);   // повторитель на крыле
    return mt;
  });
  // пятно света фар на асфальте (ночью)
  if (!NPC_HEAD.pool) { NPC_HEAD.pool = new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0xffe6c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }); NPC_HEAD.poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); }
  const pool = new THREE.Mesh(NPC_HEAD.poolGeo, NPC_HEAD.pool); pool.scale.set(W * 1.9, 1, 13); pool.position.set(0, 0.06, size.z / 2 + 6); pool.renderOrder = 1; g.add(pool);
  g.userData = { len: size.z, wid: size.x * 0.94, hgt: size.y, wheels, brake, sig, body, R, type: cls, key, base: Math.max(1.8, size.z * 0.6) };
  return g;
}

// ----- размытие диска на скорости: как в кино — спицы сливаются в круг, а не «стоят» (стробоскоп) -----
let blurTex = null;
function blurTexture() {
  if (blurTex) return blurTex;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(40,40,44,0.95)'); gr.addColorStop(0.12, 'rgba(70,70,76,0.9)'); gr.addColorStop(0.2, 'rgba(25,25,28,0.85)');
  gr.addColorStop(0.55, 'rgba(48,48,54,0.7)'); gr.addColorStop(0.8, 'rgba(90,90,98,0.75)'); gr.addColorStop(0.9, 'rgba(150,150,160,0.8)'); gr.addColorStop(0.97, 'rgba(60,60,66,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  // тонкие концентрические полосы — следы спиц
  for (let r = 30; r < 118; r += 3) { g.strokeStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.05})`; g.lineWidth = 1; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke(); }
  blurTex = new THREE.CanvasTexture(c); blurTex.colorSpace = THREE.SRGBColorSpace; return blurTex;
}
function wheelBlur(list, R, g) {
  const mat = new THREE.MeshStandardMaterial({ map: blurTexture(), transparent: true, opacity: 0, roughness: 0.35, metalness: 0.6, depthWrite: false });
  for (const w of list) {
    // наружная плоскость колеса в координатах поворотной группы
    const b = new THREE.Box3().setFromObject(w.spin), wx = g.worldToLocal(b.max.clone()).x, wn = g.worldToLocal(b.min.clone()).x;
    const out = (w.side > 0 ? Math.max(wx, wn) : Math.min(wx, wn)) - w.m.position.x;
    const d = new THREE.Mesh(new THREE.CircleGeometry(R * 0.86, 40), mat);
    d.rotation.y = w.side > 0 ? Math.PI / 2 : -Math.PI / 2; d.position.x = out + w.side * 0.006; d.renderOrder = 2;
    w.m.add(d); w.blur = d;
  }
  return mat;
}
