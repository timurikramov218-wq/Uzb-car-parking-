// Открытый мир: карта 3 × 3 км вокруг фестиваля. Большое кольцо трассы с ответвлениями,
// пустыня с дюнами на востоке, зелёные холмы и лес на западе, горы на севере, пляж и море на юге.
// Ездить можно где угодно: по дорогам, по песку, по траве. Машина живёт в координатах x = −u, z = s
// (как прямая трасса без кривизны), поэтому та же физика работает без изменений.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEA_Y, WIND } from './road.js';
import { PHOTO, ROAD } from './textures.js';
import { NPC_SPECS } from './cars.js';

export const HALF = 1536;
const CELL = 6, N = 512, NV = N + 1, RW = 10.75;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (i, j) => { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f + i * 17.3, y * f - i * 9.1); f *= 2.03; a *= 0.5; } return s / (1 - Math.pow(0.5, o)); };
let seed = 777; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + rnd() * (b - a);

// зоны карты (0..1)
const zD = (x, z) => ss(150, 650, x - z * 0.25);           // пустыня — восток
const zH = (x, z) => ss(150, 650, -x - z * 0.1);           // холмы и лес — запад
const zM = (x, z) => ss(450, 1050, z);                     // горы — север
const zC = (x, z) => ss(520, 950, -z);                     // побережье — юг

// природный рельеф (без дорог)
function nat(x, z) {
  const wD = zD(x, z), wH = zH(x, z), wM = zM(x, z), wC = zC(x, z);
  let h = 15 + (fbm(x * 0.0016 + 3, z * 0.0016, 4) - 0.5) * 30;
  h += wH * (fbm(x * 0.004, z * 0.004 + 7, 4) - 0.3) * 75;
  const du = Math.abs(Math.sin(x * 0.017 + fbm(x * 0.004, z * 0.004, 3) * 6 + z * 0.006));
  h += wD * ((1 - du) * (1 - du) * 10 + fbm(x * 0.01, z * 0.01, 2) * 6);
  const rid = 1 - Math.abs(fbm(x * 0.003 + 11, z * 0.003, 5) * 2 - 1);
  h += wM * (rid * rid * 180 + 20);
  h = h * (1 - wC) + wC * (SEA_Y + 3.5 - ss(950, 1180, -z) * 14 + (fbm(x * 0.01, z * 0.01, 2) - 0.5) * 3);
  const e = Math.max(Math.abs(x), z); h += ss(1180, 1480, e) * (180 + fbm(x * 0.006, z * 0.006, 4) * 160) * (1 - wC);
  const r = Math.hypot(x, z); h += (6 - h) * (1 - ss(150, 270, r));
  return h;
}

// дороги: контрольные точки (x, z); closed — кольцо
function roadDefs() {
  const ring = [];
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, R = 860 + 110 * Math.sin(3 * a + 0.4) + 55 * Math.sin(5 * a + 1); ring.push([Math.cos(a) * R, Math.sin(a) * R]); }
  const spoke = (a, w) => { const c = Math.cos(a), s = Math.sin(a), n = -s, m = c, P = []; for (const [r, o] of [[120, 0], [300, w], [500, -w * 0.7], [700, w * 0.4]]) P.push([c * r + n * o, s * r + m * o]); P.push([c * 900, s * 900]); return P; };
  return [
    { pts: ring, closed: true, name: 'Кольцо' },
    { pts: spoke(0.35, 70), name: 'Пустынное шоссе' },
    { pts: spoke(2.3, -80), name: 'Лесная дорога' },
    { pts: spoke(4.45, 60), name: 'К морю' },
    { pts: [[880, 150], [1060, 60], [1240, 220], [1160, 520], [960, 640], [820, 470]], closed: true, name: 'Дюны' },
    { pts: [[-150, 900], [-60, 1010], [-190, 1080], [-40, 1150], [-170, 1230], [40, 1290], [180, 1180], [120, 1040], [260, 940]], name: 'Горный серпантин' },
    { pts: [[-1000, -760], [-500, -1010], [0, -1060], [520, -1000], [980, -720]], name: 'Пляж' },
  ];
}

// вывеска: градиент и надпись
function sign(text, sub, w, h, bg) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, w, h); for (const [s, col] of bg) gr.addColorStop(s, col); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${Math.round(h * (sub ? 0.36 : 0.5))}px system-ui, sans-serif`; g.fillText(text, w / 2, h * (sub ? 0.4 : 0.52));
  if (sub) { g.font = `700 ${Math.round(h * 0.16)}px system-ui, sans-serif`; g.fillText(sub, w / 2, h * 0.76); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// испытания как на фестивале: радары скорости, зоны дрифта, скоростные зоны (road — номер дороги, t — доля её длины)
const EVENTS = [
  { type: 'radar', name: 'Радар «Пески»', road: 1, t: 0.62 },
  { type: 'radar', name: 'Радар «Северное кольцо»', road: 0, t: 0.2 },
  { type: 'radar', name: 'Радар «Пляж»', road: 6, t: 0.45 },
  { type: 'radar', name: 'Радар «Лес»', road: 2, t: 0.55 },
  { type: 'radar', name: 'Радар «Западное кольцо»', road: 0, t: 0.52 },
  { type: 'drift', name: 'Дрифт-зона «Серпантин»', road: 5, t0: 0.03, t1: 0.95 },
  { type: 'drift', name: 'Дрифт-зона «Дюны»', road: 4, t0: 0.04, t1: 0.5 },
  { type: 'drift', name: 'Дрифт-зона «Холмы»', road: 2, t0: 0.12, t1: 0.42 },
  { type: 'speed', name: 'Скоростная зона «Кольцо»', road: 0, t0: 0.62, t1: 0.74 },
  { type: 'speed', name: 'Скоростная зона «К морю»', road: 3, t0: 0.25, t1: 0.85 },
  { type: 'speed', name: 'Скоростная зона «Восток»', road: 0, t0: 0.9, t1: 0.99 },
];
export const EV_COL = { radar: '#ff9a1f', drift: '#ff3d7f', speed: '#2ad0ff' };

export class World {
  constructor(scene, road) {
    this.scene = scene; this.road = road; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    this.built = false; this.hide = { value: new THREE.Vector3(0, 0, 105) };
  }
  // ---------- высоты ----------
  // сглаженная высота для дорог (сетка 32 м, размытая)
  makeRoadField() {
    const C = 32, n = Math.ceil(2 * HALF / C) + 1, a = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = nat(-HALF + i * C, -HALF + j * C);
    for (let pass = 0; pass < 4; pass++) { const b = a.slice(); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { let s = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) s += b[(j + dj) * n + i + di]; a[j * n + i] = s / 9; } }
    for (let k = 0; k < a.length; k++) a[k] = Math.max(SEA_Y + 2.6, a[k]);
    this.rf = { a, n, C };
  }
  hR(x, z) {
    const { a, n, C } = this.rf, fx = Math.min(n - 1.001, Math.max(0, (x + HALF) / C)), fz = Math.min(n - 1.001, Math.max(0, (z + HALF) / C));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * n + i;
    return a[k] * (1 - u) * (1 - v) + a[k + 1] * u * (1 - v) + a[k + n] * (1 - u) * v + a[k + n + 1] * u * v;
  }
  // высота рельефа так, как она нарисована (треугольники сетки)
  gH(x, z) {
    const fx = Math.min(N - 0.001, Math.max(0, (x + HALF) / CELL)), fz = Math.min(N - 0.001, Math.max(0, (z + HALF) / CELL));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H = this.H, k = j * NV + i;
    const a = H[k], b = H[k + 1], c = H[k + NV], d = H[k + NV + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  // ближайшая точка дорог: { d — расстояние до осевой, y — высота полотна }
  nearRoad(x, z) {
    const G = this.rg, C = 24, gi = Math.floor((x + HALF) / C), gj = Math.floor((z + HALF) / C), L = G.get(gj * 1000 + gi);
    let best = 1e9; if (!L) return best;
    for (const k of L) { const p = this.rs[k], dx = x - p.x, dz = z - p.z, along = dx * p.tx + dz * p.tz; const d = Math.abs(along) < 2 ? Math.abs(dx * p.tz - dz * p.tx) : Math.hypot(dx, dz); if (d < best) best = d; }
    return best;
  }
  // поверхность под точкой: высота и тип (дорога / песок / трава / вода)
  surf(x, z, o = {}) {
    const d = this.nearRoad(x, z);
    if (d < RW - 0.2) { o.y = this.hR(x, z) + 0.03; o.road = true; o.sand = 0; return o; }
    o.y = this.gH(x, z); o.road = false; o.sand = Math.max(zD(x, z), o.y < SEA_Y + 3.2 ? 1 : 0); return o;
  }
  height(x, z) { return this.surf(x, z, this._s || (this._s = {})).y; }

  // ---------- постройка ----------
  build(renderer) {
    if (this.built) return; this.built = true;
    const t0 = performance.now();
    this.makeRoadField();
    this.buildRoads();
    this.buildTerrain();
    this.buildHub();
    this.buildEvents();
    this.buildDecor();
    this.buildMap();
    this.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
    this.ms = performance.now() - t0;
  }
  buildRoads() {
    const M = this.road.M, ribbons = []; this.rs = []; this.rg = new Map(); this.lines = [];
    this.roads = [];
    roadDefs().forEach((def, ri) => {
      const curve = new THREE.CatmullRomCurve3(def.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), !!def.closed, 'centripetal');
      const len = curve.getLength(), n = Math.max(8, Math.round(len / 3)), pts = curve.getSpacedPoints(n);
      this.roads.push({ i0: this.rs.length, n, closed: !!def.closed, name: def.name, len });
      const pos = [], uv = [], lsp = [], idx = [], line = [];
      for (let i = 0; i <= n; i++) {
        const p = pts[i], q = pts[Math.min(n, i + 1)], o = pts[Math.max(0, i - 1)], tx0 = q.x - o.x, tz0 = q.z - o.z, tl = Math.hypot(tx0, tz0) || 1, tx = tx0 / tl, tz = tz0 / tl;
        // вправо от направления движения: (−tz, tx) повёрнуто так, чтобы u совпадало с трассой: x = −u
        const rx = -tz, rz = tx;      // вправо, как у трассы: (−cos h, sin h) при направлении (sin h, cos h)
        for (const [u, tu] of [[-RW, 0], [RW, 1]]) { const x = p.x + rx * u, z = p.z + rz * u; pos.push(x, this.hR(x, z) + 0.04 + ri * 0.012, z); uv.push(tu, i * 3 / 24); lsp.push(0); }
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
        const s = { x: p.x, z: p.z, tx, tz }; const k = this.rs.length; this.rs.push(s);
        if (i % 4 === 0) line.push(p.x, p.z);
        // в сетку поиска: все клетки 24 м в радиусе 16 м
        for (let gx = Math.floor((p.x - 16 + HALF) / 24); gx <= Math.floor((p.x + 16 + HALF) / 24); gx++) for (let gz = Math.floor((p.z - 16 + HALF) / 24); gz <= Math.floor((p.z + 16 + HALF) / 24); gz++) { const key = gz * 1000 + gx; let L = this.rg.get(key); if (!L) this.rg.set(key, L = []); L.push(k); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('lampSp', new THREE.Float32BufferAttribute(lsp, 1)); g.setIndex(idx); g.computeVertexNormals();
      ribbons.push(g); this.lines.push({ pts: line, closed: !!def.closed, name: def.name });
    });
    const m = new THREE.Mesh(mergeGeometries(ribbons), M.road); m.receiveShadow = true; this.group.add(m);
  }
  buildTerrain() {
    // расстояние каждой вершины до ближайшей дороги
    const dist = new Float32Array(NV * NV).fill(1e9), R = 46, rc = Math.ceil(R / CELL);
    for (const p of this.rs) {
      const ci = Math.round((p.x + HALF) / CELL), cj = Math.round((p.z + HALF) / CELL);
      for (let j = Math.max(0, cj - rc); j <= Math.min(N, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(N, ci + rc); i++) {
        const dx = -HALF + i * CELL - p.x, dz = -HALF + j * CELL - p.z, d = Math.hypot(dx, dz), k = j * NV + i; if (d < dist[k]) dist[k] = d;
      }
    }
    const H = this.H = new Float32Array(NV * NV);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * NV + i, h0 = nat(x, z), d = dist[k];
      H[k] = d < 48 ? h0 + (this.hR(x, z) - 0.3 - h0) * (1 - ss(RW + 3, 44, d)) : h0;
    }
    this.dist = dist;
    const mat = this.road.groundMat('world'), T = 64;
    for (let tj = 0; tj < N / T; tj++) for (let ti = 0; ti < N / T; ti++) {
      const pos = [], nor = [], uv = [], col = [], idx = [];
      for (let j = tj * T; j <= tj * T + T; j++) for (let i = ti * T; i <= ti * T + T; i++) {
        const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * NV + i, h = H[k];
        const hl = H[j * NV + Math.max(0, i - 1)], hr = H[j * NV + Math.min(N, i + 1)], hd = H[Math.max(0, j - 1) * NV + i], hu = H[Math.min(N, j + 1) * NV + i];
        const nx = hl - hr, nz = hd - hu, ny = 2 * CELL, nl = Math.hypot(nx, ny, nz);
        pos.push(x, h, z); nor.push(nx / nl, ny / nl, nz / nl); uv.push(x / 9, z / 9);
        const n = fbm(x * 0.02, z * 0.02, 2), sand = Math.min(1, zD(x, z) * 1.3 * (0.75 + n * 0.5)), beach = 1 - ss(SEA_Y + 2.2, SEA_Y + 4.2, h);
        const shoulder = dist[k] < 18 ? (1 - ss(RW + 1, 18, dist[k])) * 0.6 : 0;
        col.push(0, beach, Math.max(sand, shoulder * 0.7 + zM(x, z) * 0.35 * n));
      }
      for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const a = j * (T + 1) + i, b = a + 1, c = a + T + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m);
    }
  }

  // ---------- фестиваль в центре ----------
  buildHub() {
    const G = new THREE.Group(); this.group.add(G); this.col = []; this.anim = [];
    const Y = 6, std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
    const add = (geo, mat, x, y, z, ry = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = cast; m.receiveShadow = true; G.add(m); return m; };
    // площадь
    const conc = PHOTO.concrete_d ? std(0xffffff, { map: PHOTO.concrete_d.clone(), roughness: 0.85 }) : std(0x9a9a96);
    if (conc.map) { conc.map.repeat.set(30, 30); conc.map.wrapS = conc.map.wrapT = THREE.RepeatWrapping; conc.map.needsUpdate = true; }
    add(new THREE.CircleGeometry(128, 72).rotateX(-Math.PI / 2), conc, 0, Y + 0.02, 0, 0, false);
    const ringM = std(0xd8d4c8); add(new THREE.RingGeometry(128, 131, 72).rotateX(-Math.PI / 2), ringM, 0, Y + 0.05, 0, 0, false);
    // разметка парковки
    const lineM = new THREE.MeshBasicMaterial({ color: 0xf2f2ee }); const lines = [];
    for (let i = 0; i < 14; i++) lines.push(new THREE.PlaneGeometry(0.15, 5.5).rotateX(-Math.PI / 2).translate(-40 + i * 3, Y + 0.06, -58));
    add(mergeGeometries(lines), lineM, 0, 0, 0, 0, false);
    // текстура-вывеска
    const HZ = [[0, '#ff2d87'], [0.5, '#ff7a1a'], [1, '#ffd02a']];
    // сцена с большим экраном
    { const x = 0, z = 92, ry = Math.PI;
      const S = new THREE.Group(); S.position.set(x, Y, z); S.rotation.y = ry; G.add(S);
      const dark = std(0x1c1d22, { roughness: 0.5 }), truss = std(0x9aa0a8, { metalness: 0.8, roughness: 0.35 });
      const put = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = o.receiveShadow = true; S.add(o); return o; };
      put(new THREE.BoxGeometry(40, 1.8, 18), dark, 0, 0.9, 0);
      for (const [px, pz] of [[-19, -8], [19, -8], [-19, 8], [19, 8]]) put(new THREE.BoxGeometry(1.1, 16, 1.1), truss, px, 8, pz);
      put(new THREE.BoxGeometry(40, 1.2, 18), truss, 0, 16.4, 0);
      put(new THREE.BoxGeometry(20, 11.5, 0.6), dark, 0, 9, 7.6);
      const scr = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: sign('ШАШКИ МАНИЯ', 'ФЕСТИВАЛЬ · ОТКРЫТЫЙ МИР', 1024, 576, HZ), emissiveIntensity: 1.2 });
      put(new THREE.PlaneGeometry(19, 10.7), scr, 0, 9, 7.95);
      for (const sx of [-24, 24]) for (let k = 0; k < 3; k++) put(new THREE.BoxGeometry(3, 3, 3), dark, sx, 1.5 + k * 3, 4);
      this.col.push({ x, z, r: 21 }, { x: x - 16, z: z + 2, r: 12 }, { x: x + 16, z: z + 2, r: 12 });
    }
    // колесо обозрения
    { const x = -78, z = 50, R = 24, H = R + 6;
      const W = new THREE.Group(); W.position.set(x, Y + H, z); W.rotation.y = 0.9; G.add(W);
      const steel = std(0xf2f2f2, { metalness: 0.6, roughness: 0.35 }), legs = std(0xe8e8e8, { metalness: 0.5, roughness: 0.4 });
      const wheel = new THREE.Group(); W.add(wheel);
      const parts = [];
      for (const s of [-1.6, 1.6]) { parts.push(new THREE.TorusGeometry(R, 0.32, 8, 96).translate(0, 0, s)); parts.push(new THREE.TorusGeometry(R * 0.55, 0.2, 6, 64).translate(0, 0, s)); }
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; for (const s of [-1.6, 1.6]) parts.push(new THREE.CylinderGeometry(0.12, 0.12, R, 5).translate(0, R / 2, s).rotateZ(a)); }
      parts.push(new THREE.CylinderGeometry(1.2, 1.2, 4.4, 16).rotateX(Math.PI / 2));
      const wm = new THREE.Mesh(mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p)), steel); wm.castShadow = true; wheel.add(wm);
      const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 6, 4), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffc070, emissiveIntensity: 2.5 }), 96 * 2);
      const m4 = new THREE.Matrix4(); let bi = 0; for (const s of [-1.6, 1.6]) for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2; bulbs.setMatrixAt(bi++, m4.makeTranslation(Math.cos(a) * R, Math.sin(a) * R, s * 1.12)); }
      wheel.add(bulbs);
      const cabCols = [0xff2d87, 0xff7a1a, 0xffd02a, 0x2ad0ff, 0x7a5cff, 0x3dd68c];
      const cabs = [];
      for (let i = 0; i < 16; i++) { const cb = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.1, 2.2, 10), std(cabCols[i % cabCols.length], { roughness: 0.4 })); body.position.y = -1.7; const roof = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.9, 10), std(0xf4f4f0)); roof.position.y = -0.3; cb.add(body, roof); W.add(cb); cabs.push(cb); }
      for (const s of [-1, 1]) for (const lx of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, Math.hypot(H, 12), 8), legs); leg.position.set(lx * 6, -H / 2, s * 3.2); leg.rotation.z = lx * Math.atan(12 / H); leg.castShadow = true; W.add(leg); }
      this.anim.push(dt => { wheel.rotation.z += dt * 0.06; cabs.forEach((c, i) => { const a = wheel.rotation.z + i / 16 * Math.PI * 2; c.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); }); });
      this.col.push({ x, z, r: 9 });
    }
    // шатры по кругу площади
    const tentCols = [[0xff2d87, 0xffffff], [0xff7a1a, 0xffffff], [0x2ad0ff, 0xffffff], [0xffd02a, 0x222222], [0x7a5cff, 0xffffff]];
    const tentAt = [[60, 70], [85, 30], [92, -18], [70, -70], [20, -96], [-30, -95], [-80, -60], [-100, -10], [40, 104]];
    tentAt.forEach(([x, z], i) => {
      const [a, b] = tentCols[i % tentCols.length], r = 7 + (i % 3);
      const roof = new THREE.ConeGeometry(r, r * 0.8, 12, 1, true).toNonIndexed(), cl = [];
      const pa = roof.attributes.position; for (let k = 0; k < pa.count; k += 3) { const ang = Math.atan2(pa.getZ(k) + pa.getZ(k + 1) + pa.getZ(k + 2), pa.getX(k) + pa.getX(k + 1) + pa.getX(k + 2)); const c = new THREE.Color(Math.floor((ang + Math.PI) / (Math.PI * 2) * 12) % 2 ? a : b); for (let q = 0; q < 3; q++) cl.push(c.r, c.g, c.b); }
      roof.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
      add(roof, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), x, Y + 3.2 + r * 0.4, z);
      add(new THREE.CylinderGeometry(r, r, 3.2, 12, 1, true), std(0xf4f2ec, { side: THREE.DoubleSide, roughness: 0.8 }), x, Y + 1.6, z);
      add(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 5), std(0xdddddd), x, Y + 3.2 + r * 0.8 + 1, z);
      this.col.push({ x, z, r: r + 0.3 });
    });
    // флаги
    const flagM = [0xff2d87, 0xff7a1a, 0xffd02a, 0x2ad0ff].map(c => new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: 0.8 }));
    for (let i = 0; i < 28; i++) {
      const a = i / 28 * Math.PI * 2, x = Math.cos(a) * 134, z = Math.sin(a) * 134;
      if (this.nearRoad(x, z) < RW + 2) continue;
      add(new THREE.CylinderGeometry(0.1, 0.13, 12, 6), std(0xe8e8e8, { metalness: 0.6 }), x, Y + 6, z);
      const fl = add(new THREE.PlaneGeometry(1.4, 5).translate(0.75, 0, 0), flagM[i % 4], x, Y + 9, z, -a);
      this.anim.push((dt, t) => { fl.rotation.y = -a + Math.sin(t * 2.2 + i) * 0.25; });
      this.col.push({ x, z, r: 0.4 });
    }
    // ворота на выездах
    const gateTex = sign('ШАШКИ МАНИЯ', 'ФЕСТИВАЛЬ', 1024, 256, HZ), gateM = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: gateTex, emissiveIntensity: 1 });
    for (const a of [0.35, 2.3, 4.45]) {
      const c = Math.cos(a), s = Math.sin(a), x = c * 128, z = s * 128, ry = Math.atan2(c, s), rx = -s, rz = c;
      for (const side of [-1, 1]) { add(new THREE.BoxGeometry(1.6, 11, 1.6), std(0x1c1d22), x + rx * side * 13, Y + 5.5, z + rz * side * 13); this.col.push({ x: x + rx * side * 13, z: z + rz * side * 13, r: 1.3 }); }
      add(new THREE.BoxGeometry(28, 3.2, 1.2), std(0x1c1d22), x, Y + 11, z, Math.atan2(-c, -s));
      for (const f of [1, -1]) add(new THREE.PlaneGeometry(26, 2.8), gateM, x + Math.sin(ry) * 0.62 * f, Y + 11, z + Math.cos(ry) * 0.62 * f, ry + (f > 0 ? 0 : Math.PI), false);
    }
    // машины на парковке
    const npc = Object.keys(NPC_SPECS); this.parked = [];
    if (this.traffic && npc.length) for (let i = 0; i < 12; i++) {
      const m = this.traffic.take(0, npc[i % npc.length]); this.traffic.group.remove(m); G.add(m);
      const x = -38.5 + i * 3, z = -58; m.position.set(x, Y + 0.02, z); m.rotation.set(0, Math.PI, 0); this.parked.push(m);
      const d = m.userData; this.col.push({ x, z: z - (d.len || 4.6) * 0.25, r: (d.wid || 1.9) * 0.55 }, { x, z: z + (d.len || 4.6) * 0.25, r: (d.wid || 1.9) * 0.55 });
    }
  }

  // ---------- испытания: метки на дороге ----------
  at(road, t) { const r = this.roads[road], k = r.i0 + Math.min(r.n, Math.max(0, Math.round(t * r.n))); return this.rs[k]; }
  buildEvents() {
    const G = new THREE.Group(); this.group.add(G); this.events = [];
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: 0.5 });
    const mats = {}, M = (type, sub) => mats[type] || (mats[type] = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1, side: THREE.DoubleSide,
      emissiveMap: sign({ radar: 'РАДАР', drift: 'ДРИФТ-ЗОНА', speed: 'СКОРОСТНАЯ ЗОНА' }[type], sub, 1024, 256, { radar: [[0, '#ff6a00'], [1, '#ffb21f']], drift: [[0, '#ff2d87'], [1, '#ff7a1a']], speed: [[0, '#1f6bff'], [1, '#2ad0ff']] }[type]) }));
    const box = (w, h, d, m, x, y, z, ry) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true; G.add(o); return o; };
    // арка поперёк дороги в точке p
    const arch = (p, type, sub) => {
      const y = this.hR(p.x, p.z), rx = -p.tz, rz = p.tx, ry = Math.atan2(p.tx, p.tz);
      for (const s of [-1, 1]) { box(1.2, 8, 1.2, dark, p.x + rx * 13 * s, y + 4, p.z + rz * 13 * s, ry); this.col.push({ x: p.x + rx * 13 * s, z: p.z + rz * 13 * s, r: 1 }); }
      box(27, 2.4, 0.8, dark, p.x, y + 8.4, p.z, ry);
      for (const f of [1, -1]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(25, 2.2), M(type, sub)); pl.position.set(p.x + p.tx * 0.45 * f, y + 8.4, p.z + p.tz * 0.45 * f); pl.rotation.y = ry + (f > 0 ? 0 : Math.PI); G.add(pl); }
    };
    for (const d of EVENTS) {
      const e = { ...d };
      if (d.type === 'radar') {
        const p = this.at(d.road, d.t), rx = -p.tz, rz = p.tx, x = p.x + rx * 14, z = p.z + rz * 14, y = this.gH(x, z), ry = Math.atan2(p.tx, p.tz);
        box(0.3, 6, 0.3, dark, x, y + 3, z, ry); box(1.1, 0.8, 1.6, dark, x, y + 6.2, z, ry);
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), M('radar', '')); pl.position.set(x, y + 4.6, z); pl.rotation.y = ry + Math.PI; G.add(pl);
        const pl2 = pl.clone(); pl2.rotation.y = ry; pl2.position.addScaledVector(new THREE.Vector3(p.tx, 0, p.tz), 0.02); G.add(pl2);
        this.col.push({ x, z, r: 0.6 }); Object.assign(e, { x: p.x, z: p.z, tx: p.tx, tz: p.tz });
      } else {
        const a = this.at(d.road, d.t0), b = this.at(d.road, d.t1);
        arch(a, d.type, 'СТАРТ'); arch(b, d.type, 'ФИНИШ');
        Object.assign(e, { x: a.x, z: a.z, tx: a.tx, tz: a.tz, ex: b.x, ez: b.z });
      }
      this.events.push(e);
    }
  }
  // картинка карты мира (север вверху; запад справа нет — x идёт влево, как видит водитель, едущий на север)
  buildMap() {
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), img = g.createImageData(S, S);
    const col = new THREE.Color(), tmp = new THREE.Color();
    for (let pj = 0; pj < S; pj++) for (let pi = 0; pi < S; pi++) {
      const i = Math.min(N, Math.round((S - 1 - pi) * N / (S - 1))), j = Math.min(N, Math.round((S - 1 - pj) * N / (S - 1))), k = j * NV + i, h = this.H[k];
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      if (h < SEA_Y) col.setHex(0x1f6f99).lerp(tmp.setHex(0x0e3d63), Math.min(1, (SEA_Y - h) / 10));
      else {
        col.setHex(0x6f9550).lerp(tmp.setHex(0x3f6a38), ss(0.45, 0.62, fbm(x * 0.006 + 5, z * 0.006, 3)) * zH(x, z) * 0.8);
        col.lerp(tmp.setHex(0xd9be8c), Math.max(zD(x, z), h < SEA_Y + 3.2 ? 1 : 0));
        col.lerp(tmp.setHex(0x8d8678), ss(40, 120, h) * 0.9); col.lerp(tmp.setHex(0xeef1f4), ss(170, 230, h));
        const hl = this.H[j * NV + Math.max(0, i - 1)], hr = this.H[j * NV + Math.min(N, i + 1)], hd = this.H[Math.max(0, j - 1) * NV + i], hu = this.H[Math.min(N, j + 1) * NV + i];
        const sh = Math.max(0.45, Math.min(1.3, 1 + ((hr - hl) * 0.6 + (hu - hd) * 0.8) / (2 * CELL) * 1.4));
        col.multiplyScalar(sh);
      }
      const o = (pj * S + pi) * 4; img.data[o] = Math.min(255, col.r * 255); img.data[o + 1] = Math.min(255, col.g * 255); img.data[o + 2] = Math.min(255, col.b * 255); img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const to = (x, z) => [(HALF - x) / (2 * HALF) * S, (HALF - z) / (2 * HALF) * S];
    g.lineJoin = g.lineCap = 'round';
    for (const [w, cl] of [[5, 'rgba(20,20,24,0.8)'], [2.6, '#f4f4f0']]) for (const L of this.lines) { g.beginPath(); for (let i = 0; i < L.pts.length; i += 2) { const [px, py] = to(L.pts[i], L.pts[i + 1]); i ? g.lineTo(px, py) : g.moveTo(px, py); } if (L.closed) g.closePath(); g.strokeStyle = cl; g.lineWidth = w; g.stroke(); }
    { const [px, py] = to(0, 0); g.fillStyle = '#ff5a28'; g.beginPath(); g.arc(px, py, 128 / (2 * HALF) * S, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    this.mapImg = c; this.mapTo = (x, z, W) => [(HALF - x) / (2 * HALF) * W, (HALF - z) / (2 * HALF) * W];
  }
  // ближайшая точка дорог к (x, z) — для быстрого перемещения
  nearestSample(x, z) { let b = null, bd = 1e18; for (const p of this.rs) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p; } } return b; }
  travel(P, p) { P.u = -p.x; P.s = p.z; P.psi = Math.atan2(p.tx, p.tz); Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0, sink: 0 }); this.lastN = null; }

  // ---------- растительность и камни: вблизи настоящие модели, вдали — картинки ----------
  buildDecor() {
    const R = this.road, TK = R.treeKit(), PK = R.palmKit(), PI = R.palmImp, RK = R.rockKit(), P = R.proto, M = R.M;
    const K = {}, kind = (name, near, far, r) => (K[name] = { near, far, r, items: [] });
    if (TK) for (const n of ['oakA', 'oakB', 'ash', 'birch', 'pineA', 'pineB', 'pineC', 'bush']) if (TK[n]) kind(n, [TK[n].bark, TK[n].leaf], [TK[n].imp], n === 'bush' ? 0 : 0.5);
    if (PK) kind('palm', PK, PI ? [PI] : [[P.palmTrunk, M.bark], [P.palmLeaf, M.palmLeaf]], 0.4);
    kind('cactus', [], [[P.cactus, M.cactus]], 0.45);
    if (RK) for (const n of ['namaqualand_boulder_02', 'namaqualand_boulder_05', 'coast_rocks_05', 'rock_moss_set_01', 'quiver_tree_02', 'rock_face_01', 'mountainside']) if (RK[n]) kind(n, RK[n].hi, RK[n].lo, 0);
    const has = n => !!K[n], pick = a => { const l = a.filter(has); return l.length ? l[Math.floor(rnd() * l.length)] : null; };
    const place = (name, x, z, sc, hgt) => {
      if (!name) return; const k = K[name], y = this.gH(x, z);
      if (hgt && RK?.[name]) sc = hgt / RK[name].size.y;
      k.items.push({ x, y: y - (name === 'cactus' ? 0.2 : 0.12), z, ry: rnd() * 6.28, sc });
      const cr = k.r || (RK?.[name] ? Math.max(RK[name].size.x, RK[name].size.z) * sc * 0.32 : 0);
      if (cr > 0.2) this.col.push({ x, z, r: cr });
    };
    const S = 13;
    for (let z = -HALF + 20; z < HALF - 20; z += S) for (let x = -HALF + 20; x < HALF - 20; x += S) {
      const px = x + rr(-5, 5), pz = z + rr(-5, 5), r = Math.hypot(px, pz);
      if (r < 150) continue;
      const d = this.nearRoad(px, pz); if (d < RW + 5) continue;
      const y = this.gH(px, pz); if (y < SEA_Y + 1.0) continue;
      const wD = zD(px, pz), wH = zH(px, pz), wM = zM(px, pz), wC = zC(px, pz), f = fbm(px * 0.006 + 5, pz * 0.006, 3), u = rnd();
      if (y < SEA_Y + 3.4) { if (u < 0.05) place('palm', px, pz, rr(1, 1.5)); continue; }                         // пляж
      if (wC > 0.5) { if (u < 0.16) place(u < 0.13 ? 'palm' : pick(['bush']), px, pz, rr(1, 1.5)); else if (u < 0.18) place(pick(['coast_rocks_05']), px, pz, 1, rr(1.5, 4)); continue; }
      if (wD > 0.6) { if (u < 0.022) place('cactus', px, pz, rr(0.8, 1.5)); else if (u < 0.03) place(pick(['namaqualand_boulder_02', 'namaqualand_boulder_05']), px, pz, 1, rr(1.2, 5)); else if (u < 0.034) place(pick(['quiver_tree_02']), px, pz, 1, rr(3, 6)); continue; }
      if (wM > 0.5) { if (y > 150) { if (u < 0.01) place(pick(['rock_face_01', 'mountainside']), px, pz, 1, rr(8, 18)); continue; } if (u < 0.2 * ss(0.35, 0.6, f) + 0.03) place(pick(['pineA', 'pineB', 'pineC']), px, pz, rr(0.8, 1.2)); else if (u < 0.24) place(pick(['rock_moss_set_01', 'namaqualand_boulder_05']), px, pz, 1, rr(1, 3)); continue; }
      const forest = ss(0.45, 0.62, f) * (0.35 + wH * 0.65);
      if (u < forest * 0.55) place(pick(wH > 0.5 ? ['oakA', 'oakB', 'ash', 'birch', 'pineA'] : ['oakA', 'oakB', 'ash', 'birch']), px, pz, rr(0.8, 1.25));
      else if (u < forest * 0.55 + 0.02) place(pick(['oakA', 'oakB', 'ash']), px, pz, rr(0.9, 1.3));
      else if (u < forest * 0.55 + 0.045) place(pick(['bush']), px, pz, rr(1, 2));
      else if (u < forest * 0.55 + 0.05) place(pick(['rock_moss_set_01']), px, pz, 1, rr(1, 2.5));
    }
    // дальние: всё сразу; вблизи (в радиусе hide.z от точки hide.xy) картинки прячутся, а рисуются модели
    const hide = this.hide, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    const hideMat = m => {
      const c = m.clone(), base = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
      c.onBeforeCompile = (sh, r) => { base.call(c, sh, r); sh.uniforms.uHideC = hide;
        sh.vertexShader = 'uniform vec3 uHideC;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\n if (distance(vec2(instanceMatrix[3].x, instanceMatrix[3].z), uHideC.xy) < uHideC.z) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n#endif'); };
      c.customProgramCacheKey = () => key + '-whide'; return c;
    };
    this.kinds = [];
    for (const [name, k] of Object.entries(K)) {
      if (!k.items.length) continue;
      const lod = k.near.length > 0;
      for (const [g, m] of k.far) {
        const im = new THREE.InstancedMesh(g, lod ? hideMat(m) : m, k.items.length);
        k.items.forEach((it, i) => im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.setScalar(it.sc))));
        im.castShadow = !lod; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im);
      }
      if (lod) {
        const cap = Math.min(k.items.length, 900), meshes = k.near.map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, cap); im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; this.group.add(im); return im; });
        // сетка 64 м для быстрого поиска ближних
        const grid = new Map(); k.items.forEach((it, i) => { const key = Math.floor((it.z + HALF) / 64) * 100 + Math.floor((it.x + HALF) / 64); let L = grid.get(key); if (!L) grid.set(key, L = []); L.push(i); });
        this.kinds.push({ k, meshes, grid, cap });
      }
    }
    // столкновения: сетка 32 м
    this.cg = new Map(); for (const c of this.col) { const key = Math.floor((c.z + HALF) / 32) * 1000 + Math.floor((c.x + HALF) / 32); let L = this.cg.get(key); if (!L) this.cg.set(key, L = []); L.push(c); }
    this.counts = Object.fromEntries(Object.entries(K).map(([n, k]) => [n, k.items.length]));
  }
  // ближние модели вокруг точки (x, z)
  refreshNear(x, z) {
    const RN = 110, m4 = this._m4 || (this._m4 = new THREE.Matrix4()), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    this.hide.value.set(x, z, RN - 4);
    const gi = Math.floor((x + HALF) / 64), gj = Math.floor((z + HALF) / 64);
    for (const { k, meshes, grid, cap } of this.kinds) {
      let n = 0;
      for (let j = gj - 2; j <= gj + 2; j++) for (let i = gi - 2; i <= gi + 2; i++) { const L = grid.get(j * 100 + i); if (!L) continue;
        for (const idx of L) { const it = k.items[idx]; if (n >= cap || (it.x - x) ** 2 + (it.z - z) ** 2 > RN * RN) continue;
          m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.setScalar(it.sc)); for (const im of meshes) im.setMatrixAt(n, m4); n++; } }
      for (const im of meshes) { im.count = n; im.instanceMatrix.needsUpdate = true; }
    }
  }

  // ---------- игра ----------
  show(v) { this.group.visible = v; }
  // точка старта: на площади у ворот, носом к выезду
  spawn(P) {
    const a = 0.35, x = Math.cos(a) * 70, z = Math.sin(a) * 70;
    P.u = -x; P.s = z; P.psi = Math.atan2(Math.cos(a), Math.sin(a));
  }
  // «кадр трассы» для машины: начало в (0, P.s), право — −x; высота и уклоны — по земле под машиной
  frame(P, o) {
    const x = -P.u, z = P.s, s = this.surf(x, z, this._f || (this._f = {}));
    const c = Math.sin(P.psi), cz = Math.cos(P.psi), L = 1.4;
    const hf = this.height(x + c * L, z + cz * L), hb = this.height(x - c * L, z - cz * L), hl = this.height(x + cz * 0.9, z - c * 0.9), hr = this.height(x - cz * 0.9, z + c * 0.9);
    o.x = 0; o.z = z; o.y = s.y; o.h = 0; o.fx = 0; o.fz = 1; o.rx = -1; o.rz = 0; o.k = 0;
    o.grade = (hf - hb) / (2 * L); o.roll = Math.atan((hl - hr) / 1.8) * 0.9; o.tun = false; o.br = false; o.off = 0; o.riv = 0;
    o.road = s.road; o.sand = s.sand;
    return o;
  }
  // столкновения с деревьями, камнями, шатрами и краем карты; возвращает силу удара
  collide(P, len, wid) {
    let x = -P.u, z = P.s, hit = 0;
    const fx = Math.sin(P.psi), fz = Math.cos(P.psi), rad = wid * 0.5;
    let Vx = P.vx * fx + P.vy * Math.cos(P.psi), Vz = P.vx * fz - P.vy * Math.sin(P.psi);
    const push = (nx, nz, pen) => { x += nx * pen; z += nz * pen; const vn = Vx * nx + Vz * nz; if (vn < 0) { hit = Math.max(hit, -vn); Vx -= 1.25 * vn * nx; Vz -= 1.25 * vn * nz; Vx *= 0.85; Vz *= 0.85; } };
    for (const off of [len * 0.3, -len * 0.3]) {
      const cx = x + fx * off, cz = z + fz * off, gi = Math.floor((cx + HALF) / 32), gj = Math.floor((cz + HALF) / 32);
      for (let j = gj - 1; j <= gj + 1; j++) for (let i = gi - 1; i <= gi + 1; i++) { const L = this.cg.get(j * 1000 + i); if (!L) continue;
        for (const c of L) { const dx = cx - c.x, dz = cz - c.z, d = Math.hypot(dx, dz), m = c.r + rad; if (d < m && d > 1e-3) push(dx / d, dz / d, m - d); } }
    }
    const B = HALF - 40;
    if (x > B) push(-1, 0, x - B); if (x < -B) push(1, 0, -B - x); if (z > B) push(0, -1, z - B); if (z < -B) push(0, 1, -B - z);
    if (hit) { P.u = -x; P.s = z; P.vx = Vx * fx + Vz * fz; P.vy = Vx * Math.cos(P.psi) - Vz * Math.sin(P.psi); P.r *= 0.5; }
    return hit;
  }
  update(dt, t, x, z) {
    if (!this.built) return;
    if (!this.lastN || Math.hypot(x - this.lastN[0], z - this.lastN[1]) > 8) { this.lastN = [x, z]; this.refreshNear(x, z); }
    for (const f of this.anim) f(dt, t);
  }
}
