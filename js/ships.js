// Корабли в море: контейнеровозы, круизные лайнеры, моторные и парусные яхты.
// Плывут вдоль дороги на расстоянии от неё, только над водой; за кормой — пенный след.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIOMES, biomeAt } from './biomes.js';
import { ROAD } from './textures.js';
import { SEA_Y } from './road.js';

let seed = 4242;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + rnd() * (b - a);
const C = new THREE.Color();

// ---------- текстуры (рисуются один раз) ----------
const canvasTex = (w, h, draw, rep = true) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
// каюты лайнера: белая рама, тёмное стекло балкона, стеклянный экран-перила, перегородки
const cabinTex = () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 18, 0, 92); gr.addColorStop(0, '#1d2c3a'); gr.addColorStop(0.5, '#2d4a62'); gr.addColorStop(1, '#16222e');
  g.fillStyle = gr; g.fillRect(8, 16, W - 16, 78);
  g.fillStyle = 'rgba(190,215,235,0.35)'; g.fillRect(8, 16, 30, 78);                 // блик на стекле
  g.fillStyle = '#e8e8e4'; g.fillRect(0, 0, 8, H); g.fillRect(W - 8, 0, 8, H);           // перегородки
  g.fillStyle = 'rgba(160,200,220,0.55)'; g.fillRect(8, 70, W - 16, 30);                 // стеклянные перила
  g.fillStyle = '#c9c9c4'; g.fillRect(0, 68, W, 3); g.fillRect(0, 100, W, 4);
  g.fillStyle = '#ddddd8'; g.fillRect(0, 104, W, 24);
});
// ряд иллюминаторов на корпусе
const portTex = () => canvasTex(64, 32, (g, W, H) => { g.fillStyle = '#e6e6e2'; g.fillRect(0, 0, W, H); g.fillStyle = '#1c2834'; for (const x of [16, 48]) { g.beginPath(); g.arc(x, 16, 7, 0, 7); g.fill(); } g.fillStyle = 'rgba(200,220,240,0.4)'; for (const x of [14, 46]) { g.beginPath(); g.arc(x, 14, 2.5, 0, 7); g.fill(); } });
// рифлёная стенка контейнера (цвет даёт вершина)
const ribTex = () => canvasTex(64, 32, (g, W, H) => { for (let x = 0; x < W; x++) { const v = 200 + 45 * Math.sin(x / W * Math.PI * 2 * 4); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, H); } g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, W, 2); g.fillRect(0, H - 2, W, 2); });
// тиковая палуба
const teakTex = () => canvasTex(128, 128, (g, W, H) => { for (let y = 0; y < H; y += 8) { const c = 150 + Math.random() * 30; g.fillStyle = `rgb(${c},${c * 0.68},${c * 0.42})`; g.fillRect(0, y, W, 7); g.fillStyle = '#2a2018'; g.fillRect(0, y + 7, W, 1); } for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(80,50,20,0.15)'; g.fillRect(Math.random() * W, Math.random() * H, 20 + Math.random() * 40, 1); } });

// ---------- геометрия ----------
// кусок одного цвета (неиндексированный, с position/normal/uv/color)
function paint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  C.set(hex); const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
// коробка; uv в метрах / cell — текстура не растягивается
function box(w, h, d, x, y, z, hex = 0xffffff, cell = 0, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (cell) { const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / cell, uv.getY(i) * dims[f][1] / cell); } }
  if (ry) g.rotateY(ry); g.translate(x, y, z); return paint(g, hex);
}
const cyl = (r0, r1, h, x, y, z, hex, seg = 14, rx = 0, rz = 0) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return paint(g.translate(x, y, z), hex); };
const sph = (r, sx, sy, sz, x, y, z, hex) => paint(new THREE.SphereGeometry(r, 18, 12).scale(sx, sy, sz).translate(x, y, z), hex);
// надстройка по боковому профилю [(z, y), …] шириной w — скошенные лобовые стёкла и обтекаемые рубки
function prof(pts, w, hex, x0 = 0) {
  const sh = new THREE.Shape(); pts.forEach(([z, y], i) => i ? sh.lineTo(z, y) : sh.moveTo(z, y));
  const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false, curveSegments: 4 }); g.rotateY(-Math.PI / 2); g.translate(x0 + w / 2, 0, 0);
  return paint(g, hex);
}
// борт с текстурой (две плоскости по бокам надстройки): u — по длине, v — по этажам
function sides(halfW, y0, h, z0, z1, cellL, rows, taper = 0) {
  const P = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.PlaneGeometry(z1 - z0, h); g.rotateY(sx * Math.PI / 2); g.translate(sx * (halfW + 0.02), y0 + h / 2, (z0 + z1) / 2);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (z1 - z0) / cellL, uv.getY(i) * rows);
    P.push(paint(g, 0xffffff));
  }
  return P;
}
// корпус «по шпангоутам»: обводы как у настоящего судна — острый нос с развалом, скулы, транец, седловатость палубы
// o: { L, B, T (осадка), D (высота борта), bow (доля длины на заострение), tr (ширина транца), flare, sheer, v (килеватость), bulb, cols }
function hullGeo(o) {
  const NT = 56, NY = 16, pos = [], col = [], idx = [], c = new THREE.Color();
  const { L, B, T, D } = o, cols = o.cols;
  const halfB = t => {   // полуширина на уровне ватерлинии по длине
    const sb = 0.07; let k = 1;
    if (t < sb) k = o.tr + (1 - o.tr) * Math.sin(t / sb * Math.PI / 2);
    const b0 = 1 - o.bow; if (t > b0) { const u = (t - b0) / o.bow; k = Math.pow(Math.max(0, 1 - u * u), 0.62); }
    return B / 2 * k;
  };
  const deckY = t => D + o.sheer * Math.pow(Math.max(0, t - 0.5) * 2, 2) + o.sheer * 0.25 * Math.pow(Math.max(0, 0.15 - t) / 0.15, 2);
  const colAt = y => y < -0.6 ? cols.bottom : y < 0.7 ? cols.boot : y > cols.stripeY ? cols.top : cols.hull;
  for (let i = 0; i <= NT; i++) {
    const t = i / NT, z = -L / 2 + t * L, hb = halfB(t), dy = deckY(t), bowU = Math.max(0, (t - (1 - o.bow)) / o.bow);
    const keel = -T * (1 - 0.85 * Math.pow(bowU, 3)) * (t < 0.04 ? 0.5 + t / 0.08 : 1);   // форштевень поднимается к носу, корма — подрезана
    const p = 2.6 - (2.6 - o.v) * Math.min(1, bowU * 1.4 + (t < 0.1 ? (0.1 - t) * 4 : 0));   // скулы: в середине — круглые, к носу — V
    for (let j = 0; j <= NY; j++) {
      const y = keel + (dy - keel) * j / NY;
      let f; if (y < 0) { const q = Math.min(1, y / keel); f = Math.pow(Math.max(0, 1 - Math.pow(q, p)), 1 / p); } else f = 1 + o.flare * bowU * (y / dy) + 0.03 * (y / dy);
      const x = hb * f + (bowU > 0.97 && y > 0 ? 0 : 0);
      for (const sx of [-1, 1]) { pos.push(sx * Math.max(0.02, x), y, z); c.set(colAt(y)); col.push(c.r, c.g, c.b); }
    }
  }
  const per = (NY + 1) * 2, V = (i, j, s) => i * per + j * 2 + s;
  for (let i = 0; i < NT; i++) for (let j = 0; j < NY; j++) for (let s = 0; s < 2; s++) {
    const a = V(i, j, s), b = V(i + 1, j, s), c2 = V(i, j + 1, s), d = V(i + 1, j + 1, s);
    if (s) idx.push(a, b, c2, b, d, c2); else idx.push(a, c2, b, b, c2, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const out = [paint(g, 0xffffff)]; out[0].setAttribute('color', g.toNonIndexed().attributes.color);
  // транец (корма) и палуба
  const cap = [], ccol = [], P = j => pos.slice(V(0, j, 0) * 3, V(0, j, 0) * 3 + 6);
  for (let j = 0; j < NY; j++) { const a = P(j), b = P(j + 1); cap.push(a[0], a[1], a[2], a[3], a[4], a[5], b[0], b[1], b[2], a[3], a[4], a[5], b[3], b[4], b[5], b[0], b[1], b[2]); c.set(colAt(a[1])); for (let k = 0; k < 6; k++) ccol.push(c.r, c.g, c.b); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(cap, 3)); tg.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3)); tg.computeVertexNormals();
  out.push(tg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(cap.length / 3 * 2), 2)));
  const dk = [];
  for (let i = 0; i < NT; i++) { const a = V(i, NY, 0) * 3, b = V(i + 1, NY, 0) * 3; const q = k => pos.slice(k, k + 6); const A = q(a), Bq = q(b); dk.push(A[0], A[1] - 0.05, A[2], Bq[0], Bq[1] - 0.05, Bq[2], A[3], A[4] - 0.05, A[5], A[3], A[4] - 0.05, A[5], Bq[0], Bq[1] - 0.05, Bq[2], Bq[3], Bq[4] - 0.05, Bq[5]); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dk, 3)); dg.computeVertexNormals();
  const duv = new Float32Array(dk.length / 3 * 2); for (let k = 0; k < dk.length / 3; k++) { duv[k * 2] = dk[k * 3] / 3; duv[k * 2 + 1] = dk[k * 3 + 2] / 3; } dg.setAttribute('uv', new THREE.BufferAttribute(duv, 2));
  const deck = paint(dg, cols.deck || 0x8a8f94);
  if (o.bulb) out.push(sph(1, o.bulb * 0.55, o.bulb * 0.7, o.bulb * 2.2, 0, -T * 0.55, L / 2 - o.bulb * 1.2, cols.bottom));
  return { hull: out, deck, halfB, deckY };
}
// леера: стойки и поручень вдоль контура
function rails(pts, h, hex = 0xd8dadc) { const P = []; for (let i = 0; i < pts.length; i++) { const [x, y, z] = pts[i]; P.push(cyl(0.03, 0.03, h, x, y + h / 2, z, hex, 5)); if (i) { const [x0, y0, z0] = pts[i - 1], dx = x - x0, dz = z - z0, l = Math.hypot(dx, dz); const g = new THREE.CylinderGeometry(0.035, 0.035, l, 5).rotateX(Math.PI / 2).rotateY(Math.atan2(dx, dz)).translate((x + x0) / 2, y + h, (z + z0) / 2); P.push(paint(g, hex)); } } return P; }
function lifeboat(x, y, z, len = 8, hex = 0xf26a1b) { return [sph(1, 1.25, 0.85, len / 2, x, y, z, hex), box(2.3, 0.35, len * 0.82, x, y + 0.55, z, 0xf2f2ee), cyl(0.12, 0.12, 2.4, x + Math.sign(x) * 1.6, y + 1.2, z - len * 0.3, 0xcccccc, 6), cyl(0.12, 0.12, 2.4, x + Math.sign(x) * 1.6, y + 1.2, z + len * 0.3, 0xcccccc, 6)]; }
function radarMast(x, y, z, s = 1) { return [cyl(0.25 * s, 0.35 * s, 6 * s, x, y + 3 * s, z, 0xeeeeea, 8), box(4 * s, 0.25 * s, 0.6 * s, x, y + 5.2 * s, z, 0xeeeeea), box(3.2 * s, 0.18 * s, 0.35 * s, x, y + 6.4 * s, z, 0x333538), sph(0.45 * s, 1, 1, 1, x + 1.2 * s, y + 5.7 * s, z, 0xf4f4f0), cyl(0.05, 0.05, 2.5 * s, x, y + 7.2 * s, z, 0xdddddd, 5)]; }

// ---------- суда ----------
function containerShip() {
  const L = 188, B = 30, P = { paint: [], glass: [], cont: [], ports: [] };
  const H = hullGeo({ L, B, T: 9, D: 9, bow: 0.24, tr: 0.82, flare: 0.22, sheer: 2.2, v: 1.4, bulb: 3.2, cols: { bottom: 0x7a1f1a, boot: 0x141414, hull: 0x1d3150, top: 0x1d3150, stripeY: 99, deck: 0x6e7176 } });
  P.paint.push(...H.hull, H.deck);
  const cols = [0xb83a2e, 0x2d5f9a, 0x3d8a4a, 0xd9a227, 0xe0e0dc, 0x8a4c2a, 0x2a8a8a, 0xc45c1e, 0x6a6f78, 0x1e3f7a, 0x7a2a6a, 0x1f6a3a];
  // крышки трюмов и контейнеры в 40-футовых ячейках (12.2 × 2.44 × 2.59)
  for (let z = -56; z < 70; z += 13.2) {
    const t = (z + L / 2) / L, hb = H.halfB(t) - 1.4, wid = Math.max(2, Math.min(11, Math.floor(hb * 2 / 2.5))), tiers = 2 + Math.floor(rnd() * 5);
    P.paint.push(box(wid * 2.5 + 0.6, 0.8, 12.8, 0, 9.4, z, 0x3c4a3e));
    for (let c = 0; c < wid; c++) { const ht = Math.max(1, tiers - (c === 0 || c === wid - 1 ? 1 + Math.floor(rnd() * 2) : Math.floor(rnd() * 1.6))); for (let k = 0; k < ht; k++) {
      const x = (c - (wid - 1) / 2) * 2.5; P.cont.push(box(2.44, 2.59, 12.19, x, 9.8 + 1.3 + k * 2.62, z, cols[Math.floor(rnd() * cols.length)], 1.2)); } }
    P.paint.push(box(0.5, 9, 0.5, -hb, 13, z - 6.7, 0x9aa0a6), box(0.5, 9, 0.5, hb, 13, z - 6.7, 0x9aa0a6));   // найтовые мостики
  }
  // надстройка: этажи с окнами, мостик с крыльями, труба
  const zs = -72;
  for (let i = 0; i < 7; i++) { P.paint.push(box(24 - i * 0.4, 2.8, 13 - i * 0.3, 0, 10.4 + i * 2.8, zs, 0xf0f0ec)); P.glass.push(box(24.1 - i * 0.4, 1.1, 13.1 - i * 0.3, 0, 10.6 + i * 2.8, zs, 0xffffff)); }
  P.paint.push(box(36, 0.6, 5, 0, 30.2, zs + 3.5, 0xf0f0ec)); P.glass.push(box(26, 1.7, 9.8, 0, 31.3, zs + 0.8, 0xffffff)); P.paint.push(box(26.4, 0.5, 10.4, 0, 32.4, zs + 0.8, 0xf0f0ec));
  P.paint.push(...radarMast(0, 32.6, zs - 1, 1.3));
  P.paint.push(box(7, 12, 7, 0, 18, zs - 12, 0x2a2a2e), box(7.2, 2, 7.2, 0, 23.5, zs - 12, 0xb83a2e), box(6, 0.6, 6, 0, 24.6, zs - 12, 0x111111));
  for (const x of [-13.2, 13.2]) P.paint.push(...lifeboat(x * 0.95, 14.5, zs - 2, 8.5));
  // бак: швартовное оборудование, носовой знак
  P.paint.push(box(B * 0.6, 2.2, 10, 0, 10.1, 80, 0x1d3150), cyl(0.9, 0.9, 1, -4, 11.7, 84, 0x7d8288, 12), cyl(0.9, 0.9, 1, 4, 11.7, 84, 0x7d8288, 12), cyl(0.3, 0.3, 6, 0, 14, 86, 0xeeeeea, 6));
  return { parts: P, L, B };
}

function cruiseShip() {
  const L = 250, B = 33, P = { paint: [], glass: [], cabins: [], ports: [], deck: [], pool: [] };
  const H = hullGeo({ L, B, T: 8, D: 12, bow: 0.22, tr: 0.88, flare: 0.28, sheer: 1.2, v: 1.6, bulb: 3, cols: { bottom: 0x8a2420, boot: 0x12243e, hull: 0x12243e, top: 0xf1f1ed, stripeY: 5.5, deck: 0xb9b9b4 } });
  P.paint.push(...H.hull, H.deck);
  // ряды иллюминаторов на корпусе
  P.ports.push(...sides(B / 2 + 0.05, 6.8, 3.2, -L * 0.42, L * 0.3, 3.2, 1));
  // палубы с балконами ступенями к носу и корме
  const nD = 9;
  for (let i = 0; i < nD; i++) {
    const y = 12 + i * 3.1, l0 = -L * (0.44 - i * 0.012), l1 = L * (0.3 - i * 0.022), w = B / 2 - 0.4;
    P.paint.push(box(w * 2, 3.1, l1 - l0, 0, y + 1.55, (l0 + l1) / 2, 0xf1f1ed));
    P.cabins.push(...sides(w, y + 0.05, 3.0, l0 + 2, l1 - 6, 4, 1));
    // закруглённый фасад каждой палубы — стекло ресторанов/салонов
    P.glass.push(box(w * 2 - 1, 1.6, 0.3, 0, y + 1.7, l1 + 0.05, 0xffffff));
  }
  const top = 12 + nD * 3.1;
  // солнечная палуба: бассейны, горка, шезлонги
  P.deck.push(box(B - 3, 0.3, L * 0.5, 0, top + 0.15, -L * 0.08, 0xffffff, 1.2));
  P.pool.push(box(8, 0.2, 14, -5, top + 0.35, 10, 0xffffff), box(8, 0.2, 12, 5, top + 0.35, -26, 0xffffff));
  for (let k = 0; k < 18; k++) P.paint.push(box(0.7, 0.35, 1.9, (k % 2 ? 1 : -1) * (11 + (k % 3)), top + 0.5, -60 + k * 6, 0xf6f6f2));
  P.paint.push(...[0, 1, 2, 3, 4, 5].map(k => cyl(1.1, 1.1, 1.5, 10 - k * 1.4, top + 2 + k * 1.2, -10 - k * 3, 0x2a8ad8, 10, 0, Math.PI / 2.5)));
  // мостик с крыльями
  P.paint.push(box(B + 4, 0.6, 6, 0, top - 2.6, L * 0.24, 0xf1f1ed)); P.glass.push(box(B - 6, 2.2, 6, 0, top - 1.3, L * 0.22, 0xffffff));
  // труба (как у лайнеров: обтекаемая, с цветной полосой), мачта
  P.paint.push(sph(1, 4.2, 6, 9, 0, top + 5, -L * 0.3, 0xf1f1ed), box(8, 1.6, 15, 0, top + 9.2, -L * 0.3 - 1, 0x1c3d7a), box(6, 0.5, 12, 0, top + 10.3, -L * 0.3 - 1, 0x151515));
  P.paint.push(...radarMast(0, top, L * 0.17, 1.4));
  // шлюпки по обоим бортам на уровне прогулочной палубы
  for (let k = 0; k < 9; k++) for (const x of [-B / 2 - 0.6, B / 2 + 0.6]) P.paint.push(...lifeboat(x, 13.6, -70 + k * 13.5, 10.5, 0xf47a1f));
  P.glass.push(...sides(B / 2 + 0.06, 9.4, 2.2, -L * 0.4, L * 0.28, 3, 1).map(g => g));
  return { parts: P, L, B };
}

function motorYacht() {
  const L = 38, B = 8, P = { paint: [], glass: [], deck: [], metal: [] };
  const H = hullGeo({ L, B, T: 2.1, D: 3, bow: 0.42, tr: 0.92, flare: 0.3, sheer: 1.1, v: 1.1, bulb: 0, cols: { bottom: 0x22262b, boot: 0x2a2e33, hull: 0xf4f4f2, top: 0xf4f4f2, stripeY: 99, deck: 0xffffff } });
  P.paint.push(...H.hull); P.deck.push(H.deck);
  // главная палуба: салон со скошенным лобовым и сплошным тонированным остеклением
  P.paint.push(prof([[-11, 3], [4, 3], [8, 3], [4.6, 5.7], [-11, 5.7]], 6.8, 0xf4f4f2));
  P.glass.push(prof([[-10, 3.9], [6.6, 3.9], [4.3, 5.35], [-10, 5.35]], 6.9, 0xffffff));
  // верхняя палуба
  P.paint.push(prof([[-8, 5.7], [5, 5.7], [1.8, 7.8], [-8, 7.8]], 6, 0xf4f4f2));
  P.glass.push(prof([[-7.4, 6.1], [4, 6.1], [1.7, 7.45], [-7.4, 7.45]], 6.1, 0xffffff));
  // флайбридж: козырёк-хардтоп на стойках, радарная арка, консоль
  P.paint.push(prof([[-9.5, 9.9], [0.5, 9.9], [2.2, 10.15], [-9.5, 10.2]], 6.4, 0xf4f4f2));
  for (const x of [-2.8, 2.8]) for (const z of [-8.8, -0.5]) P.metal.push(cyl(0.07, 0.07, 2.2, x, 8.9, z, 0xdddddd, 6));
  P.paint.push(prof([[-1.2, 7.8], [0.4, 7.8], [0.1, 8.9], [-1.2, 8.9]], 1.6, 0x1e2226));
  P.paint.push(...radarMast(0, 10.2, -5.5, 0.35));
  // кормовая кокпит-зона: диваны, платформа для купания, тиковая палуба
  P.deck.push(box(6.5, 0.15, 7, 0, 3.08, -14.5, 0xffffff, 1.2)); P.deck.push(box(7, 0.25, 2.2, 0, 0.55, -19.9, 0xffffff, 1.2));
  P.paint.push(box(5.6, 0.7, 1.2, 0, 3.5, -16.8, 0xe9e4da), box(5.6, 0.25, 1.4, 0, 3.6, -11.2, 0x8a6a4a));
  P.deck.push(box(4.4, 0.12, 6, 0, 3.1, 13, 0xffffff, 1.2));                       // носовой солярий
  P.paint.push(box(3.6, 0.35, 3.2, 0, 3.35, 13.5, 0xeae6dc));
  // леера
  const rp = []; for (let z = -17; z <= 15; z += 2) { const t = (z + L / 2) / L, hb = H.halfB(t) * 0.97; rp.push([hb, H.deckY(t), z]); }
  P.metal.push(...rails(rp, 0.85), ...rails(rp.map(([x, y, z]) => [-x, y, z]), 0.85));
  return { parts: P, L, B };
}

function sailYacht() {
  const L = 18, B = 5, P = { paint: [], deck: [], metal: [], sail: [], glass: [] };
  const H = hullGeo({ L, B, T: 1.0, D: 1.35, bow: 0.5, tr: 0.75, flare: 0.15, sheer: 0.35, v: 0.9, bulb: 0, cols: { bottom: 0x1b2630, boot: 0x0f1c2c, hull: 0x14304f, top: 0x14304f, stripeY: 99, deck: 0xffffff } });
  P.paint.push(...H.hull); P.deck.push(H.deck);
  // киль-плавник с бульбом и перо руля
  P.paint.push(box(0.25, 2.6, 1.6, 0, -2.1, 0.5, 0x1b2630), sph(1, 0.35, 0.35, 1.1, 0, -3.4, 0.4, 0x1b2630), box(0.15, 1.5, 0.8, 0, -1.3, -7.2, 0x1b2630));
  // рубка с тонированными окнами, кокпит, штурвалы
  P.paint.push(box(2.8, 0.7, 5, 0, 1.7, 0.5, 0xf2f2ee)); P.glass.push(box(2.85, 0.3, 4, 0, 1.75, 0.7, 0xffffff));
  P.paint.push(box(3, 0.5, 3, 0, 1.2, -4.5, 0xf2f2ee));
  for (const x of [-0.9, 0.9]) P.metal.push(paint(new THREE.TorusGeometry(0.42, 0.03, 6, 16).translate(x, 2.0, -6.2), 0xcfcfcf));
  // мачта с краспицами, гик
  const mH = 23, mz = 1.8;
  P.metal.push(cyl(0.1, 0.13, mH, 0, 1.4 + mH / 2, mz, 0xcfd2d6, 8));
  for (const y of [9, 16]) P.metal.push(cyl(0.04, 0.04, 3.2 - y * 0.08, 0, 1.4 + y, mz, 0xcfd2d6, 5, 0, Math.PI / 2));
  P.metal.push(cyl(0.08, 0.08, 6.8, 0, 2.9, mz - 3.4, 0xcfd2d6, 6, Math.PI / 2));
  // паруса с «пузом»: сетка, прогиб по хорде
  const sail = (a, b, c, belly, hex) => {   // a — галс, b — фал (верх), c — шкот
    const N = 10, pos = [], idx = []; for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
      const u = i / N, v = j / N, w = 1 - u - v, x = a[0] * w + b[0] * u + c[0] * v, y = a[1] * w + b[1] * u + c[1] * v, z = a[2] * w + b[2] * u + c[2] * v;
      pos.push(x + belly * 4 * v * (1 - v - u) * (1 - u * 0.6), y, z);
    }
    const id = (i, j) => { let k = 0; for (let q = 0; q < i; q++) k += N - q + 1; return k + j; };
    for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) { idx.push(id(i, j), id(i, j + 1), id(i + 1, j)); if (j < N - i - 1) idx.push(id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return paint(g, hex);
  };
  P.sail.push(sail([0.05, 3.2, mz - 0.1], [0.05, 1.4 + mH - 0.4, mz - 0.1], [0.6, 3.2, mz - 6.6], 0.8, 0xf4f1ea));     // грот
  P.sail.push(sail([0, 1.6, 8.4], [0.05, 1.4 + mH * 0.86, mz + 0.15], [0.9, 2.2, mz - 1.6], 0.7, 0xeeebe4));          // генуя
  // такелаж: штаги и ванты
  const line = (a, b) => { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(), g = new THREE.CylinderGeometry(0.018, 0.018, l, 4); g.translate(0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(...a); return paint(g, 0x8c9094); };
  const top = [0, 1.4 + mH, mz];
  P.metal.push(line([0, 1.5, 8.6], top), line([0, 1.4, -8.6], top), line([2.3, 1.4, mz - 0.4], [0, 1.4 + mH * 0.95, mz]), line([-2.3, 1.4, mz - 0.4], [0, 1.4 + mH * 0.95, mz]));
  const rp = []; for (let z = -8; z <= 7; z += 1.5) { const t = (z + L / 2) / L; rp.push([H.halfB(t) * 0.95, H.deckY(t), z]); }
  P.metal.push(...rails(rp, 0.6), ...rails(rp.map(([x, y, z]) => [-x, y, z]), 0.6));
  return { parts: P, L, B };
}

// пена за кормой: V-образный след и бурлящая полоса посередине
function wakeTex() {
  const W = 64, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), img = x.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = j / H, u = Math.abs(i / W - 0.5) * 2, fade = Math.pow(1 - v, 1.6), sp = 0.18 + v * 0.8;
    const edge = Math.exp(-Math.pow((u - sp) / (0.05 + v * 0.08), 2)), mid = Math.exp(-Math.pow(u / (0.16 + v * 0.25), 2)) * (1 - v * 0.6);
    const a = Math.min(1, (edge * 0.8 + mid * 0.9) * fade * (0.55 + Math.random() * 0.45)) * Math.min(1, v * 30);
    const k = (j * W + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t;
}

// бурун: пена расходится от форштевня по обоим бортам
function bowTex() {
  const W = 64, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), img = x.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = j / H, u = Math.abs(i / W - 0.5) * 2, edge = 0.5 * (1 - v) + 0.05, a = Math.exp(-Math.pow((u - edge) / 0.09, 2)) * Math.pow(v, 0.6) * (0.5 + Math.random() * 0.5);
    const k = (j * W + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.min(1, a * 1.3) * 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const TYPES = [
  { make: containerShip, v: [6, 9], d: [200, 650], w: 3 },
  { make: cruiseShip, v: [7, 10], d: [240, 700], w: 2 },
  { make: motorYacht, v: [9, 16], d: [60, 320], w: 3 },
  { make: sailYacht, v: [3, 5], d: [45, 260], w: 4 },
];

export class Ships {
  constructor(scene, road) {
    this.road = road; this.group = new THREE.Group(); scene.add(this.group);
    const std = o => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
    const MAT = {
      paint: std({ roughness: 0.36, metalness: 0.12, envMapIntensity: 1.2 }),
      glass: std({ color: 0x24394a, roughness: 0.05, metalness: 0.65, envMapIntensity: 1.8 }),
      cabins: std({ map: cabinTex(), roughness: 0.3, metalness: 0.1, envMapIntensity: 1.3 }),
      ports: std({ map: portTex(), roughness: 0.35, metalness: 0.1 }),
      cont: std({ map: ribTex(), roughness: 0.62, metalness: 0.25 }),
      deck: std({ map: teakTex(), roughness: 0.75 }),
      pool: std({ color: 0x2fc6e8, roughness: 0.05, metalness: 0.1, emissive: 0x0a4f66, emissiveIntensity: 0.5 }),
      metal: std({ roughness: 0.2, metalness: 1, envMapIntensity: 1.4 }),
      sail: std({ roughness: 0.92, metalness: 0 }),
    };
    const wmat = new THREE.MeshBasicMaterial({ map: wakeTex(), transparent: true, depthWrite: false, opacity: 0.8, fog: true });
    const bmat = new THREE.MeshBasicMaterial({ map: bowTex(), transparent: true, depthWrite: false, opacity: 0.85, fog: true });
    this.kinds = TYPES.map(t => { const k = { ...t, ...t.make() }; k.geos = Object.entries(k.parts).filter(([, l]) => l.length).map(([m, l]) => [MAT[m], mergeGeometries(l)]); return k; });
    this.list = [];
    const plan = [0, 1, 2, 2, 3, 3, 3, 0, 2];
    for (const ki of plan) {
      const k = this.kinds[ki], m = new THREE.Group();
      for (const [mt, g] of k.geos) { const me = new THREE.Mesh(g, mt); me.castShadow = me.receiveShadow = false; m.add(me); }
      const w = new THREE.Mesh(new THREE.PlaneGeometry(k.B * 3.2, k.L * 2.6).rotateX(-Math.PI / 2).translate(0, 0.08, -k.L * 1.75), wmat);
      w.renderOrder = 1; m.add(w);
      const bw = new THREE.Mesh(new THREE.PlaneGeometry(k.B * 1.9, k.L * 0.5).rotateX(-Math.PI / 2).translate(0, 0.1, k.L * 0.36), bmat);   // бурун у носа
      bw.renderOrder = 1; m.add(bw);
      m.visible = false; this.group.add(m);
      this.list.push({ k, m, s: 0, u: 0, dir: 1, v: 0, ph: rnd() * 6, live: false, wait: rnd() * 2 });
    }
    this.f = {}; this.o = {};
  }
  maxS() { return (this.road.pts.length - 3) * 2; }
  sea(s) { const q = biomeAt(s, this.road.order); return !!BIOMES[q.t > 0.5 ? q.b : q.a]?.sea; }
  // вода ли под всем корпусом (с запасом), и не слишком ли близко к дороге
  wet(s, side, d, L, B) {
    const r = this.road;
    for (const ds of [-L * 0.6, 0, L * 0.6]) for (const dd of [-B - 6, B + 6]) {
      const f = r.frame(s + ds); if (!this.sea(s + ds) || f.tun) return false;
      if (f.y + r.landH(s + ds, Math.max(4, d + dd), side, f) > SEA_Y - 1.2) return false;
    }
    return true;
  }
  spawn(o, ps, first) {
    const k = o.k;
    for (let tries = 0; tries < 6; tries++) {
      const s = ps + (first ? rr(-150, 1500) : rr(900, 1700)), oc = BIOMES[biomeAt(s, this.road.order).a]?.ocean;
      const side = oc ? (rnd() < 0.5 ? -1 : 1) : -1, d = rr(k.d[0], k.d[1]);
      if (s > this.maxS() - 150 || !this.sea(s) || !this.wet(s, side, d, k.L, k.B)) continue;
      o.s = s; o.side = side; o.d = d; o.u = side > 0 ? ROAD.right + d : ROAD.left - d;
      o.dir = rnd() < 0.5 ? 1 : -1; o.v = rr(k.v[0], k.v[1]); o.live = true; o.m.visible = true; o.chk = 0; return true;
    }
    return false;
  }
  update(dt, ps, time) {
    // новый заезд / телепорт / только что подъехали к морю — расставить корабли сразу по всей видимой воде
    if (Math.abs(ps - (this.lastPs ?? -1e9)) > 300) { this.started = false; for (const o of this.list) { o.live = false; o.m.visible = false; o.wait = 0; } }
    this.lastPs = ps;
    const near = [0, 600, 1400].some(d => this.sea(ps + d));
    this.group.visible = near; if (!near) { this.started = false; for (const o of this.list) { o.live = false; o.m.visible = false; o.wait = 0; } return; }
    for (const o of this.list) {
      if (!o.live) { o.wait -= dt; if (o.wait <= 0) { o.wait = 1 + rnd(); this.spawn(o, ps, !this.started); } continue; }
      o.s += o.dir * o.v * dt;
      // позади игрока или впереди на краю — переставить; заплыл на мель — тоже
      if (o.s < ps - 500 || o.s > Math.min(ps + 2600, this.maxS())) { o.live = false; o.m.visible = false; o.wait = 0.3 + rnd(); continue; }
      if ((o.chk -= dt) < 0) { o.chk = 2; if (!this.wet(o.s + o.dir * o.k.L * 0.5, o.side, o.d, o.k.L * 0.6, o.k.B)) { o.live = false; o.m.visible = false; o.wait = 0.5; continue; } }
      const f = this.road.frame(o.s, this.f), p = this.road.pos(o.s, o.u, this.o), bob = Math.sin(time * 0.8 + o.ph);
      o.m.position.set(p.x, SEA_Y - 0.05 + bob * (o.k.L < 40 ? 0.12 : 0.04), p.z);
      o.m.rotation.set(Math.sin(time * 0.6 + o.ph * 2) * (o.k.L < 40 ? 0.03 : 0.006), f.h + (o.dir < 0 ? Math.PI : 0), bob * (o.k.L < 40 ? 0.04 : 0.008), 'YXZ');
    }
    this.started = true;
  }
}
