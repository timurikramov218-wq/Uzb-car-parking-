// Открытый мир: карта 5 × 5 км вокруг фестиваля. Два кольца трасс, шоссе через пустыню, деревни с домами и
// заправками, ветряная электростанция на хребте, маяк на мысу, эстакада, горный серпантин, пляж.
// Модели — из интернета: дома, сарай, заправка, ветряки, маяк, эстакада, билборды, знаки, фудтрак (Sketchfab, CC BY),
// деревья, кусты, папоротники, цветы, камни (Poly Haven, CC0), трава (Sketchfab, CC BY).
// Ездить можно где угодно. Машина живёт в координатах x = −u, z = s, поэтому та же физика работает без изменений.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEA_Y, WIND, NIGHT } from './road.js';
import { PHOTO } from './textures.js';
import { NPC_SPECS, MODELS } from './cars.js';
import { fogHook } from './sky.js';

export const HALF = 2560;
const N = 768, CELL = 2 * HALF / N, NV = N + 1, RW = 10.75;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (i, j) => { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vn(x * f + i * 17.3, y * f - i * 9.1); f *= 2.03; a *= 0.5; } return s / (1 - Math.pow(0.5, o)); };
let seed = 777; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + rnd() * (b - a);

// деревни: центры и радиус выравнивания рельефа
const VIL = [{ x: -1250, z: 980, r: 380, name: 'Деревня Яблоневка' }, { x: 1150, z: -980, r: 300, name: 'Хутор Ветерок' }];
const vilW = (x, z) => { let w = 0; for (const v of VIL) w = Math.max(w, 1 - ss(v.r * 0.6, v.r, Math.hypot(x - v.x, z - v.z))); return w; };
// зоны карты (0..1)
const zD = (x, z) => ss(250, 1100, x - z * 0.25) * (1 - vilW(x, z) * 0.85);   // пустыня — восток
const zH = (x, z) => ss(250, 1100, -x - z * 0.1);                                // холмы и лес — запад
const zM = (x, z) => ss(1350, 2050, z);                                         // горы — север
const zC = (x, z) => ss(950, 1650, -z);                                         // побережье — юг

// природный рельеф (без дорог)
function nat(x, z) {
  const wD = zD(x, z), wH = zH(x, z), wM = zM(x, z), wC = zC(x, z), wV = vilW(x, z);
  let h = 15 + (fbm(x * 0.001 + 3, z * 0.001, 4) - 0.5) * 40;
  h += wH * (fbm(x * 0.0026, z * 0.0026 + 7, 4) - 0.3) * 90 * (1 - wV * 0.8);
  const du = Math.abs(Math.sin(x * 0.012 + fbm(x * 0.003, z * 0.003, 3) * 6 + z * 0.004));
  h += wD * ((1 - du) * (1 - du) * 14 + fbm(x * 0.007, z * 0.007, 2) * 8);
  const rid = 1 - Math.abs(fbm(x * 0.002 + 11, z * 0.002, 5) * 2 - 1);
  h += wM * (rid * rid * 230 + 30);
  // хребет ветряков на северо-востоке
  const kr = Math.abs((x - 1350) * 0.6 - (z - 950) * 0.8); h += (1 - ss(60, 260, kr)) * ss(700, 1100, x + z) * (1 - ss(2700, 3100, x + z)) * 55;
  h = h * (1 - wC) + wC * (SEA_Y + 3.5 - ss(1650, 1950, -z) * 16 + (fbm(x * 0.006, z * 0.006, 2) - 0.5) * 3);
  const e = Math.max(Math.abs(x), z); h += ss(2150, 2500, e) * (220 + fbm(x * 0.004, z * 0.004, 4) * 200) * (1 - wC);
  const r = Math.hypot(x, z); h += (6 - h) * (1 - ss(160, 300, r));
  return h;
}

// дороги: контрольные точки (x, z); closed — кольцо
function roadDefs() {
  const ring = (R0, a1, a2, n, sq) => { const P = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; let R = R0 + a1 * Math.sin(3 * a + 0.4) + a2 * Math.sin(5 * a + 1); const x = Math.cos(a) * R; let z = Math.sin(a) * R; if (sq && z > 1420) z = 1420 + (z - 1420) * 0.3; P.push([x, z]); } return P; };
  const spoke = (a, w, r1) => { const c = Math.cos(a), s = Math.sin(a), n = -s, m = c, P = []; for (const [r, o] of [[120, 0], [r1 * 0.22, w], [r1 * 0.45, -w * 0.7], [r1 * 0.7, w * 0.5], [r1 * 0.88, -w * 0.3]]) P.push([c * r + n * o, s * r + m * o]); P.push([c * r1, s * r1]); return P; };
  return [
    { pts: ring(880, 110, 55, 18), closed: true, name: 'Малое кольцо' },
    { pts: ring(1850, 180, 90, 30, true), closed: true, name: 'Большое кольцо' },
    { pts: spoke(0.35, 90, 1900), name: 'Пустынное шоссе' },
    { pts: spoke(2.45, -110, 1650), name: 'Лесная дорога' },
    { pts: spoke(4.5, 80, 1820), name: 'К морю' },
    { pts: spoke(1.62, 60, 1430), name: 'Северное шоссе' },
    { pts: [[1300, 200], [1560, 60], [1820, 260], [1760, 640], [1460, 760], [1240, 560]], closed: true, name: 'Дюны' },
    { pts: [[-160, 1420], [-40, 1560], [-230, 1650], [-20, 1760], [-240, 1860], [30, 1960], [260, 1880], [150, 1720], [380, 1600], [300, 1440]], name: 'Горный серпантин' },
    { pts: [[-1700, -1500], [-1100, -1760], [-400, -1830], [300, -1850], [900, -1760], [1500, -1520]], name: 'Пляжное шоссе' },
    { pts: [[-1000, 760], [-1250, 700], [-1500, 860], [-1480, 1150], [-1200, 1240], [-1000, 1080]], closed: true, name: 'Деревенская' },
    { pts: [[900, 1180], [1150, 820], [1400, 950], [1650, 1150], [1820, 1420]], name: 'Дорога ветряков' },
    { pts: [[880, -620], [1050, -900], [1250, -1060], [1400, -1300]], name: 'Хуторская' },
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
  { type: 'radar', name: 'Радар «Пески»', road: 2, t: 0.62 },
  { type: 'radar', name: 'Радар «Северное кольцо»', road: 0, t: 0.2 },
  { type: 'radar', name: 'Радар «Пляж»', road: 8, t: 0.45 },
  { type: 'radar', name: 'Радар «Лес»', road: 3, t: 0.55 },
  { type: 'radar', name: 'Радар «Большое кольцо»', road: 1, t: 0.4 },
  { type: 'radar', name: 'Радар «Ветряки»', road: 10, t: 0.5 },
  { type: 'drift', name: 'Дрифт-зона «Серпантин»', road: 7, t0: 0.03, t1: 0.95 },
  { type: 'drift', name: 'Дрифт-зона «Дюны»', road: 6, t0: 0.04, t1: 0.5 },
  { type: 'drift', name: 'Дрифт-зона «Деревня»', road: 9, t0: 0.08, t1: 0.6 },
  { type: 'speed', name: 'Скоростная зона «Кольцо»', road: 0, t0: 0.62, t1: 0.74 },
  { type: 'speed', name: 'Скоростная зона «К морю»', road: 4, t0: 0.25, t1: 0.85 },
  { type: 'speed', name: 'Скоростная зона «Север»', road: 5, t0: 0.2, t1: 0.8 },
  { type: 'speed', name: 'Скоростная зона «Большое кольцо»', road: 1, t0: 0.05, t1: 0.16 },
];
export const EV_COL = { radar: '#ff9a1f', drift: '#ff3d7f', speed: '#2ad0ff' };
const sway = (m, h0, k, key) => {
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { if (base) base.call(m, sh, r); else fogHook(sh); sh.uniforms.uWind = WIND;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
      #else
        float ph = 0.0;
      #endif
      float hh = max(position.y - ${h0.toFixed(2)}, 0.0) * ${k.toFixed(3)};
      transformed.x += sin(uWind * 1.3 + ph) * hh + sin(uWind * 3.7 + ph * 2.0 + position.y * 0.7) * hh * 0.4;
      transformed.z += cos(uWind * 1.1 + ph) * hh * 0.7;`); };
  m.customProgramCacheKey = () => 'wsway-' + key;
};

export class World {
  constructor(scene, road) {
    this.scene = scene; this.road = road; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    this.built = false; this.hide = { value: new THREE.Vector3(0, 0, 105) }; this.pads = []; this.big = []; this.anim = [];
  }
  // ---------- высоты ----------
  // сглаженная высота для дорог (сетка 32 м, размытая)
  makeRoadField() {
    const C = 32, n = Math.ceil(2 * HALF / C) + 1, a = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = nat(-HALF + i * C, -HALF + j * C);
    for (let pass = 0; pass < 5; pass++) { const b = a.slice(); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { let s = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) s += b[(j + dj) * n + i + di]; a[j * n + i] = s / 9; } }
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
  // расстояние до осевой ближайшей дороги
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
    o.y = this.gH(x, z); o.road = this.onPad(x, z); o.sand = o.road ? 0 : Math.max(zD(x, z), o.y < SEA_Y + 3.2 ? 1 : 0); return o;
  }
  height(x, z) { return this.surf(x, z, this._s || (this._s = {})).y; }
  // площадки под постройками (асфальт заправки и т. п.): внутри — как дорога
  onPad(x, z) { for (const p of this.pads) { if (!p.hard) continue; const dx = x - p.x, dz = z - p.z, a = dx * p.c - dz * p.s, b = dx * p.s + dz * p.c; if (Math.abs(a) < p.w / 2 && Math.abs(b) < p.d / 2) return true; } return false; }
  padAt(x, z) { // поправка высоты от площадок: [вес, высота]
    let w = 0, y = 0;
    for (const p of this.pads) { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > p.R2) continue;
      const a = Math.abs(dx * p.c - dz * p.s) - p.w / 2, b = Math.abs(dx * p.s + dz * p.c) - p.d / 2, e = Math.max(a, b, 0), k = 1 - ss(0, p.m, e);
      if (k > w) { w = k; y = p.y; } }
    return [w, y];
  }
  addPad(x, z, w, d, ry, y, hard = false, m = 14) { const p = { x, z, w, d, ry, y, hard, m, c: Math.cos(ry), s: Math.sin(ry) }; p.R2 = (Math.hypot(w, d) / 2 + m) ** 2; this.pads.push(p); return p; }

  // ---------- постройка ----------
  build(renderer) {
    if (this.built) return; this.built = true; this.renderer = renderer;
    const t0 = performance.now(); seed = 777;
    this.col = [];
    this.makeRoadField();
    this.buildRoads();
    this.planSites();
    this.buildTerrain();
    this.buildHub();
    this.buildEvents();
    this.buildSites();
    this.buildDecor();
    this.buildCover();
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
        const rx = -tz, rz = tx;      // вправо, как у трассы
        for (const [u, tu] of [[-RW, 0], [RW, 1]]) { const x = p.x + rx * u, z = p.z + rz * u; pos.push(x, this.hR(x, z) + 0.04 + ri * 0.012, z); uv.push(tu, i * 3 / 24); lsp.push(0); }
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
        const s = { x: p.x, z: p.z, tx, tz, ri }; const k = this.rs.length; this.rs.push(s);
        if (i % 4 === 0) line.push(p.x, p.z);
        for (let gx = Math.floor((p.x - 16 + HALF) / 24); gx <= Math.floor((p.x + 16 + HALF) / 24); gx++) for (let gz = Math.floor((p.z - 16 + HALF) / 24); gz <= Math.floor((p.z + 16 + HALF) / 24); gz++) { const key = gz * 1000 + gx; let L = this.rg.get(key); if (!L) this.rg.set(key, L = []); L.push(k); }
      }
      // кривизна: на сколько повернула дорога за ±30 м
      const r0 = this.roads[ri];
      for (let i = 0; i <= n; i++) { const a = this.rs[r0.i0 + Math.max(0, i - 10)], b = this.rs[r0.i0 + Math.min(n, i + 10)]; this.rs[r0.i0 + i].k = (a.tx * b.tz - a.tz * b.tx); }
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
        const dx = -HALF + i * CELL - p.x, dz = -HALF + j * CELL - p.z, d = dx * dx + dz * dz, k = j * NV + i; if (d < dist[k]) dist[k] = d;
      }
    }
    for (let k = 0; k < dist.length; k++) dist[k] = Math.sqrt(dist[k]);
    const H = this.H = new Float32Array(NV * NV), pad = new Float32Array(NV * NV);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * NV + i, d = dist[k];
      let h = nat(x, z);
      const [pw, py] = this.padAt(x, z); if (pw > 0) { h += (py - 0.12 - h) * pw; pad[k] = pw; }
      H[k] = d < 48 ? h + (this.hR(x, z) - 0.3 - h) * (1 - ss(RW + 3, 44, d)) : h;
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
        // вспаханные поля у деревни — полосы сухой земли
        const field = vilW(x, z) * ss(0.55, 0.62, fbm(x * 0.004 + 9, z * 0.004, 2)) * (0.5 + 0.5 * Math.sin((x * 0.8 + z * 0.6) * 0.9));
        col.push(ss(0.6, 0.95, pad[k]) * 0.8, beach, Math.min(1, Math.max(sand, shoulder * 0.7 + zM(x, z) * 0.35 * n, field * 0.8)));
      }
      for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const a = j * (T + 1) + i, b = a + 1, c = a + T + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m);
    }
  }

  // ---------- модели из wkit.glb ----------
  // узел → [[геометрия, материал], …] с обычными float-атрибутами; pivot — сдвиг узла (для вращающихся частей)
  part(name) {
    this._parts = this._parts || {}; if (this._parts[name] !== undefined) return this._parts[name];
    const root = MODELS.get('wkit'), node = root?.getObjectByName(name);
    if (!node) return (this._parts[name] = null);
    const out = [], gf = ['getX', 'getY', 'getZ', 'getW'];
    root.updateMatrixWorld(true);
    const pv = node.userData.pivot ? new THREE.Vector3(...node.userData.pivot) : new THREE.Vector3(), inv = new THREE.Matrix4().makeTranslation(-pv.x, -pv.y, -pv.z);
    node.traverse(o => { if (!o.isMesh) return;
      const g = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv', 'color']) { const a = o.geometry.attributes[k]; if (!a) continue; const n = a.count, sz = a.itemSize, arr = new Float32Array(n * sz); for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arr[i * sz + c] = a[gf[c]](i); g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
      if (o.geometry.index) g.setIndex(o.geometry.index.clone());
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); if (g.attributes.normal) g.normalizeNormals(); g.computeBoundingSphere();
      const m = o.material; this.road.shared.add(g);
      if (!m.userData.wk) { m.userData.wk = 1; m.envMapIntensity = 0.55; if (m.map) m.map.anisotropy = 8;
        if (m.alphaTest > 0 || m.transparent) { if (!/lighthouse/.test(m.name)) { m.alphaTest = 0.5; m.transparent = false; } m.side = THREE.DoubleSide; } }
      out.push([g, m]);
    });
    out.pivot = pv;
    return (this._parts[name] = out);
  }
  // контур для столкновений: вертикальные стены и столбы на высоте 0.3–2.6 м → кружки по сетке 1.5 м (локальные координаты)
  footprint(parts) {
    if (parts.fp) return parts.fp;
    const C = 1.5, cells = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
    for (const [g] of parts) { const P = g.attributes.position, I = g.index, T = I ? I.count / 3 : P.count / 3;
      for (let t = 0; t < T; t++) { const i0 = I ? I.getX(t * 3) : t * 3, i1 = I ? I.getX(t * 3 + 1) : t * 3 + 1, i2 = I ? I.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2);
        if (Math.max(a.y, b.y, c.y) < 0.3 || Math.min(a.y, b.y, c.y) > 2.6) continue;
        n.subVectors(b, a).cross(p.subVectors(c, a)); const ar = n.length(); if (ar < 1e-6 || Math.abs(n.y / ar) > 0.6) continue;
        const k = Math.min(60, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.7));
        for (let u = 0; u <= k; u++) for (let v = 0; v <= k - u; v++) { const w = k - u - v; p.set(0, 0, 0).addScaledVector(a, u / k).addScaledVector(b, v / k).addScaledVector(c, w / k);
          if (p.y < 0.3 || p.y > 2.6) continue; cells.set(Math.round(p.x / C) * 10000 + Math.round(p.z / C), [Math.round(p.x / C) * C, Math.round(p.z / C) * C]); } } }
    return (parts.fp = [...cells.values()]);
  }
  // поставить модель: меш(и) в сцену, столкновения, площадка
  place(name, x, y, z, ry, sc = 1, o = {}) {
    const parts = this.part(name); if (!parts) return null;
    const G = new THREE.Group(); G.position.set(x, y, z); G.rotation.y = ry; G.scale.setScalar(sc);
    for (const [g, m] of parts) { const me = new THREE.Mesh(g, m); me.castShadow = o.shadow !== false; me.receiveShadow = true; G.add(me); }
    this.group.add(G);
    if (o.col !== false) { const c = Math.cos(ry), s = Math.sin(ry); for (const [lx, lz] of this.footprint(parts)) this.col.push({ x: x + (lx * c + lz * s) * sc, z: z + (-lx * s + lz * c) * sc, r: 0.85 * sc }); }
    if (o.far) this.big.push({ o: G, x, z, far: o.far });
    return G;
  }
  // дальняя картинка модели: снимок сбоку на скрещённые плоскости
  bake(parts, res = 256) {
    const r = this.renderer; if (!r) return null;
    const box = new THREE.Box3(); for (const [g] of parts) { g.computeBoundingBox(); box.union(g.boundingBox); }
    const sc = new THREE.Scene(), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const W = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.02, H = (box.max.y - box.min.y) * 1.02, cy = (box.min.y + box.max.y) / 2;
    sc.add(new THREE.AmbientLight(0xffffff, 1.4)); const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(0.3, 1, 0.6); sc.add(dl);
    for (const [g, m] of parts) sc.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: m.map, color: m.color, alphaTest: 0.5, side: THREE.DoubleSide, fog: false })));
    const RH = Math.min(1024, Math.pow(2, Math.round(Math.log2(res * H / W))));
    const rt = new THREE.WebGLRenderTarget(res, RH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 400); cam.position.set(cx, cy, cz + 150); cam.lookAt(cx, cy, cz);
    const old = r.getRenderTarget(), oc = r.getClearColor(new THREE.Color()), oa = r.getClearAlpha(), tm = r.toneMapping;
    r.setRenderTarget(rt); r.setClearColor(0x4a5a30, 0); r.toneMapping = THREE.NoToneMapping; r.clear(); r.render(sc, cam);
    r.setRenderTarget(old); r.setClearColor(oc, oa); r.toneMapping = tm;
    for (const o of sc.children) o.material?.dispose();
    const qs = [];
    for (const a of [0, Math.PI / 3, Math.PI * 2 / 3]) for (const flip of [0, Math.PI]) {
      const g = new THREE.PlaneGeometry(W, H).toNonIndexed(); if (flip) { g.rotateY(flip); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
      g.translate(0, cy, 0).rotateY(a); const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0); qs.push(g);
    }
    const g = mergeGeometries(qs); g.translate(cx, 0, cz); g.computeBoundingSphere(); this.road.shared.add(g);
    return [g, new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.5, roughness: 0.9, envMapIntensity: 0.35 })];
  }

  // ---------- постройки: где стоят (до рельефа — чтобы выровнять под ними землю) ----------
  at(road, t) { const r = this.roads[road], k = r.i0 + Math.min(r.n, Math.max(0, Math.round(t * r.n))); return this.rs[k]; }
  rid(name) { return this.roads.findIndex(r => r.name === name); }
  // точка сбоку от дороги: p — отсчёт дороги, off — отступ вправо (минус — влево)
  side(p, off) { return [p.x - p.tz * off, p.z + p.tx * off]; }
  free(x, z, r) { for (let a = 0; a < 8; a++) if (this.nearRoad(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r) < RW + 3) return false; return this.nearRoad(x, z) > RW + 3; }
  planSites() {
    const S = this.sites = { gas: [], houses: [], barns: [], over: null, light: null, turb: [], bill: [], signs: [], works: [] };
    // заправки: модель 91 × 55 м, длинной стороной вдоль дороги
    for (const [rn, t, flip] of [['Пустынное шоссе', 0.33, 1], ['Лесная дорога', 0.72, -1], ['Хуторская', 0.35, 1]]) {
      const ri = this.rid(rn); if (ri < 0) continue; const p = this.at(ri, t), off = (RW + 3 + 55.3 / 2) * flip, [x, z] = this.side(p, off);
      const ry = Math.atan2(-p.tz, p.tx) + (flip < 0 ? Math.PI : 0), y = this.hR(p.x, p.z) + 0.05;
      S.gas.push({ x, z, y, ry }); this.addPad(x, z, 94, 58, ry, y, true, 22);
    }
    // дома и сараи вдоль деревенских дорог, лицом к дороге
    for (const [rn, step, t0, t1] of [['Деревенская', 48, 0, 1], ['Хуторская', 52, 0.5, 1], ['Лесная дорога', 60, 0.86, 1]]) {
      const ri = this.rid(rn); if (ri < 0) continue; const R = this.roads[ri];
      let k = 0;
      for (let d = t0 * R.len + 20; d < t1 * R.len - 20; d += step * rr(0.85, 1.2), k++) {
        const p = this.at(ri, d / R.len), sgn = k % 2 ? 1 : -1, kind = rnd() < 0.5 ? 'house_brick' : 'house_wood', back = kind === 'house_brick' ? 13.3 : 13.8;
        if (Math.abs(p.k) > 0.25) continue;
        const off = (RW + 7 + back / 2) * sgn, [x, z] = this.side(p, off);
        if (!this.free(x, z, 9) || Math.hypot(x, z) < 300) continue;
        const ry = Math.atan2(sgn * p.tz, -sgn * p.tx), y = this.hR(x, z);   // фасад (+z модели) к дороге
        S.houses.push({ kind, x, z, y, ry }); this.addPad(x, z, 16, 16, ry, y, false, 10);
        if (rnd() < 0.45) { const [bx, bz] = this.side(p, off + 24 * sgn); if (this.free(bx, bz, 7)) { const by = this.hR(bx, bz); S.barns.push({ x: bx, z: bz, y: by, ry: ry + rr(-0.3, 0.3) }); this.addPad(bx, bz, 13, 13, ry, by, false, 8); } }
      }
    }
    // эстакада: на ровном месте в холмах, подальше от дорог
    for (const [x, z] of [[-620, -420], [-700, 300], [-450, -650], [520, -520]]) if (this.free(x, z, 60)) { const y = nat(x, z); S.over = { x, z, y, ry: 0.4 }; this.addPad(x, z, 95, 85, 0.4, y, false, 30); break; }
    // маяк: самая южная точка берега у пляжного шоссе
    { let best = null; for (let x = -900; x <= 900; x += 60) { let z = -1650; while (z > -2400 && nat(x, z) > SEA_Y + 0.5) z -= 10; if (this.nearRoad(x, z + 30) > 60 && (!best || z < best.z)) best = { x, z: z + 30 }; }
      if (best && this.free(best.x, best.z, 20)) { const y = Math.max(SEA_Y + 3.6, nat(best.x, best.z)); S.light = { ...best, y }; this.addPad(best.x, best.z, 26, 26, 0, y, false, 18); } }
    // ветряки по хребту
    for (let t = -980; t <= 300; t += 118) { const x = 1350 + 0.8 * t, z = 950 + 0.6 * t; if (this.free(x, z, 14)) S.turb.push({ x, z }); }
    // билборды вдоль трасс: справа, лицом к едущим
    for (const [rn, every] of [['Большое кольцо', 900], ['Пустынное шоссе', 520], ['Северное шоссе', 600], ['К морю', 600]]) {
      const ri = this.rid(rn); if (ri < 0) continue; const R = this.roads[ri];
      for (let d = every * 0.6; d < R.len - 100; d += every) { const p = this.at(ri, d / R.len); if (Math.abs(p.k) > 0.2) continue; const [x, z] = this.side(p, RW + 13); if (!this.free(x, z, 7) || Math.hypot(x, z) < 320) continue; S.bill.push({ x, z, ry: Math.atan2(-p.tx, -p.tz) }); }
    }
    // знаки перед поворотами, ограничения скорости, «олени» в лесу, «камнепад» в горах, «кемпинг» у моря
    this.roads.forEach((R, ri) => {
      let last = -1e9;
      for (let i = 30; i < R.n - 30; i++) { const p = this.rs[R.i0 + i]; if (Math.abs(p.k) < 0.42 || (i - last) * 3 < 160) continue; last = i;
        const q = this.rs[R.i0 + i - 25], [x, z] = this.side(q, RW + 2.2); if (this.nearRoad(x, z) < RW + 1) continue;
        S.signs.push({ name: Math.abs(p.k) > 0.7 ? 'sign_curve' : 'sign_curve2', x, z, ry: Math.atan2(q.tz, -q.tx), m: p.k > 0 ? 1 : -1 }); }
      const extra = R.name === 'Лесная дорога' ? 'sign_deer' : R.name === 'Горный серпантин' ? 'sign_rocks' : R.name === 'Пляжное шоссе' ? 'sign_camp' : /шоссе|кольцо/i.test(R.name) ? 'sign_speed' : R.name === 'Дорога ветряков' ? 'sign_slip' : null;
      if (extra) for (let d = 200; d < R.len - 100; d += 1100) { const q = this.at(ri, d / R.len); if (Math.abs(q.k) > 0.3) continue; const [x, z] = this.side(q, RW + 2.2); if (this.nearRoad(x, z) < RW + 1 || Math.hypot(x, z) < 300) continue; S.signs.push({ name: extra, x, z, ry: Math.atan2(q.tz, -q.tx), m: 1 }); }
    });
    // ремонт дороги: конусы и блоки на обочине
    for (const [rn, t] of [['Северное шоссе', 0.5], ['К морю', 0.42], ['Большое кольцо', 0.72]]) { const ri = this.rid(rn); if (ri >= 0) S.works.push(this.at(ri, t)); }
  }

  // ---------- постройки: модели ----------
  inst(name, items, o = {}) {   // много одинаковых: InstancedMesh на каждую часть модели
    const parts = this.part(name); if (!parts || !items.length) return;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    for (const [g, m] of parts) { const im = new THREE.InstancedMesh(g, m, items.length);
      items.forEach((it, i) => im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.set((it.m || 1) * (it.sc || 1), it.sc || 1, it.sc || 1))));
      im.castShadow = o.shadow !== false; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im); }
    if (o.col !== false) { const fp = this.footprint(parts); for (const it of items) { const c = Math.cos(it.ry), s = Math.sin(it.ry), sc = it.sc || 1; for (const [lx, lz] of fp) this.col.push({ x: it.x + (lx * c + lz * s) * sc, z: it.z + (-lx * s + lz * c) * sc, r: o.r || 0.5 }); } }
  }
  buildSites() {
    const S = this.sites;
    for (const g of S.gas) this.place('gas', g.x, g.y, g.z, g.ry, 1, { far: 1400 });
    for (const h of S.houses) this.place(h.kind, h.x, h.y, h.z, h.ry, 1, { far: 1300 });
    for (const b of S.barns) this.place('barn', b.x, b.y, b.z, b.ry, 1, { far: 1300 });
    if (S.over) this.place('overpass', S.over.x, S.over.y - 0.1, S.over.z, S.over.ry, 1, { far: 1800 });
    // маяк: луч крутится и виден ночью
    if (S.light) { const L = S.light, G = this.place('lighthouse', L.x, L.y, L.z, 0, 1, { far: 4000 }), lamp = this.part('lighthouse_lamp');
      if (G && lamp) { const R = new THREE.Group(); R.position.copy(lamp.pivot); G.add(R);
        for (const [g, m] of lamp) { const lm = m.clone(); if (g.boundingSphere.radius > 12) { lm.transparent = true; lm.alphaTest = 0; lm.depthWrite = false; lm.blending = THREE.AdditiveBlending; lm.emissive = new THREE.Color(0xffe2a0); lm.emissiveIntensity = 1.5; lm.userData.beam = 1; } const me = new THREE.Mesh(g, lm); me.castShadow = false; R.add(me); }
        this.anim.push((dt, t) => { R.rotation.y = t * 0.6; const n = NIGHT.value; R.children.forEach(c => { if (c.material.userData.beam) { c.visible = n > 0.25; c.material.opacity = Math.min(1, n * 1.3); } }); });
        this.lightPos = L; } }
    // ветряки: башня + вращающийся ротор, все развёрнуты по ветру
    const tw = this.part('turbine'), rot = this.part('turbine_rotor');
    if (tw) { S.turb.forEach((T, i) => { const y = nat(T.x, T.z) - 0.4, G = this.place('turbine', T.x, y, T.z, 2.6, 1, { far: 6000 });
      if (G && rot) { const R = new THREE.Group(); R.position.copy(rot.pivot); G.add(R); for (const [g, m] of rot) { const me = new THREE.Mesh(g, m); me.castShadow = true; R.add(me); }
        const sp = 0.9 + (i % 3) * 0.12, ph = i * 1.3; this.anim.push((dt, t) => { R.rotation.z = ph + t * sp; }); } }); }
    // билборды с рекламой фестиваля
    const ads = [['ШАШКОМАНИЯ', 'ФЕСТИВАЛЬ · ОТКРЫТЫЙ МИР', [[0, '#ff2d87'], [0.5, '#ff7a1a'], [1, '#ffd02a']]], ['РАДАРЫ', 'КТО БЫСТРЕЕ ВСЕХ?', [[0, '#1f6bff'], [1, '#2ad0ff']]], ['ДРИФТ-ЗОНЫ', 'ЖМИ НА ПЕСКИ И СЕРПАНТИН', [[0, '#7a1fff'], [1, '#ff2d87']]], ['ЗАПРАВКА 24/7', 'КОФЕ · ШИНЫ · МОЙКА', [[0, '#0f8a3a'], [1, '#7ad03d']]]];
    const bp = this.part('billboard');
    if (bp) S.bill.forEach((b, i) => { const y = this.gH(b.x, b.z) - 0.3, G = this.place('billboard', b.x, y, b.z, b.ry, 1, { far: 2500 });
      const [a, s, c] = ads[i % ads.length];
      if (G) G.traverse(o => { if (o.isMesh && /grid/.test(o.material.name)) { o.material = o.material.clone(); o.material.map = sign(a, s, 1024, 512, c); o.material.map.flipY = false; o.material.emissive = new THREE.Color(0xffffff); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = 0.25; o.material.userData.ad = 1; } }); });
    // знаки
    const byName = {}; for (const s of S.signs) (byName[s.name] = byName[s.name] || []).push({ ...s, y: this.gH(s.x, s.z) - 0.1 });
    for (const [n, list] of Object.entries(byName)) this.inst(n, list, { r: 0.25 });
    // ремонт дороги
    const cones = [], blocks = [], ws = [];
    for (const p of S.works) {
      for (let k = 0; k < 14; k++) { const q = { x: p.x + p.tx * (k - 7) * 6, z: p.z + p.tz * (k - 7) * 6 }; const [x, z] = this.side({ ...p, ...q }, RW - 1.6 - Math.max(0, 3 - Math.abs(k - 7)) * 0.9); cones.push({ x, z, y: this.hR(x, z) + 0.05, ry: rnd() * 6 }); }
      for (let k = -2; k <= 2; k++) { const q = { x: p.x + p.tx * k * 4.2, z: p.z + p.tz * k * 4.2 }; const [x, z] = this.side({ ...p, ...q }, RW - 0.2); blocks.push({ x, z, y: this.hR(x, z) + 0.02, ry: Math.atan2(-p.tz, p.tx) }); }
      const [x, z] = this.side({ ...p, x: p.x - p.tx * 60, z: p.z - p.tz * 60 }, RW - 1.2); ws.push({ x, z, y: this.hR(x, z), ry: Math.atan2(-p.tx, -p.tz) });
    }
    this.inst('cone', cones, { r: 0.3 }); this.inst('barrierA', blocks, { r: 0.45 }); this.inst('roadworks', ws, { r: 0.4 });
  }
  // ---------- фестиваль в центре ----------
  buildHub() {
    const G = new THREE.Group(); this.group.add(G);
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
    // фудтраки у шатров
    for (const [x, z, ry] of [[48, 40, 2.2], [56, 18, 1.9], [-58, -28, -1.2], [-40, -72, -0.6]]) { const ft = this.place('foodtruck', x, Y + 0.02, z, ry, 1, { col: true }); }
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
    const S = 640, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), img = g.createImageData(S, S);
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
    // постройки
    const S2 = this.sites; g.fillStyle = '#3b3b40';
    for (const h of [...S2.houses, ...S2.barns]) { const [px, py] = to(h.x, h.z); g.fillRect(px - 1.6, py - 1.6, 3.2, 3.2); }
    for (const p of S2.gas) { const [px, py] = to(p.x, p.z); g.fillStyle = '#e03a2f'; g.fillRect(px - 4, py - 3, 8, 6); g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.strokeRect(px - 4, py - 3, 8, 6); }
    g.fillStyle = '#f4f4f0'; for (const t of S2.turb) { const [px, py] = to(t.x, t.z); g.beginPath(); g.arc(px, py, 2, 0, Math.PI * 2); g.fill(); }
    if (S2.light) { const [px, py] = to(S2.light.x, S2.light.z); g.fillStyle = '#ffd02a'; g.beginPath(); g.arc(px, py, 4, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#222'; g.stroke(); }
    g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 3;
    for (const v of VIL) { const [px, py] = to(v.x, v.z); g.strokeText(v.name, px, py - 16); g.fillText(v.name, px, py - 16); }
    { const [px, py] = to(0, 0); g.fillStyle = '#ff5a28'; g.beginPath(); g.arc(px, py, 128 / (2 * HALF) * S, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    this.mapImg = c; this.mapTo = (x, z, W) => [(HALF - x) / (2 * HALF) * W, (HALF - z) / (2 * HALF) * W];
  }
  // ближайшая точка дорог к (x, z) — для быстрого перемещения
  nearestSample(x, z) { let b = null, bd = 1e18; for (const p of this.rs) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p; } } return b; }
  travel(P, p) { P.u = -p.x; P.s = p.z; P.psi = Math.atan2(p.tx, p.tz); Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0, sink: 0 }); this.lastN = this.lastC = this.lastB = null; }


  // ---------- растительность и камни: вблизи настоящие модели, вдали — картинки ----------
  buildDecor() {
    const R = this.road, TK = R.treeKit(), PK = R.palmKit(), PI = R.palmImp, RK = R.rockKit();
    const K = {}, kind = (name, near, far, r, RN = 110, cap = 700) => (K[name] = { near, far, r, items: [], RN, cap });
    for (const n of ['itree', 'stree']) { const p = this.part(n), pm = this.part(n + '_m'); if (!p) continue; for (const [, m] of [...p, ...(pm || [])]) if (m.side === THREE.DoubleSide && !m.userData.sw) { m.userData.sw = 1; sway(m, 2.5, 0.012, n); }
      const k = kind(n, p, [this.bake(p, 384)].filter(Boolean), 0.5, 45, 40); if (pm) k.tiers = [[p, 45, 40], [pm, 150, 260]]; }
    if (TK) for (const n of ['pineA', 'pineB', 'pineC']) if (TK[n]) kind(n, [TK[n].bark, TK[n].leaf], [TK[n].imp], 0.5);
    if (PK) kind('palm', PK, PI ? [PI] : [], 0.4);
    for (const n of ['shrub4', 'shrubA', 'shrubB', 'fernA', 'fernB']) { const p = this.part(n); if (!p) continue; for (const [, m] of p) if (!m.userData.sw) { m.userData.sw = 1; sway(m, 0.2, 0.05, n); } kind(n, p, [], 0, n.startsWith('fern') ? 90 : 150, 900); }
    const ag = this.part('agave'); if (ag) kind('agave', [], ag, 0.35);
    if (RK) for (const n of ['namaqualand_boulder_02', 'namaqualand_boulder_05', 'coast_rocks_05', 'rock_moss_set_01', 'quiver_tree_02', 'rock_face_01', 'mountainside', 'dead_tree_trunk_02']) if (RK[n]) kind(n, RK[n].hi, RK[n].lo, 0);
    const has = n => !!K[n], pick = a => { const l = a.filter(has); return l.length ? l[Math.floor(rnd() * l.length)] : null; };
    const place = (name, x, z, sc, hgt) => {
      if (!name) return; const k = K[name], y = this.gH(x, z);
      if (hgt && RK?.[name]) sc = hgt / RK[name].size.y;
      k.items.push({ x, y: y - 0.12, z, ry: rnd() * 6.28, sc });
      const cr = k.r || (RK?.[name] ? Math.max(RK[name].size.x, RK[name].size.z) * sc * 0.32 : 0);
      if (cr > 0.2) this.col.push({ x, z, r: cr * (k.r ? sc : 1) });
    };
    const S = 12, PAD = this.pads;
    const nearPad = (x, z) => { for (const p of PAD) { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz < p.R2 * 0.8) return true; } return false; };
    for (let z = -HALF + 20; z < HALF - 20; z += S) for (let x = -HALF + 20; x < HALF - 20; x += S) {
      const px = x + rr(-5, 5), pz = z + rr(-5, 5), r = Math.hypot(px, pz);
      if (r < 160) continue;
      const d = this.nearRoad(px, pz); if (d < RW + 5) continue;
      if (nearPad(px, pz)) continue;
      const y = this.gH(px, pz); if (y < SEA_Y + 1.0) continue;
      const wD = zD(px, pz), wH = zH(px, pz), wM = zM(px, pz), wC = zC(px, pz), wV = vilW(px, pz), f = fbm(px * 0.005 + 5, pz * 0.005, 3), u = rnd();
      if (y < SEA_Y + 3.4) { if (u < 0.05) place('palm', px, pz, rr(1, 1.5)); continue; }                         // пляж
      if (wC > 0.5) { if (u < 0.13) place('palm', px, pz, rr(1, 1.5)); else if (u < 0.2) place(pick(['shrub4', 'shrubA']), px, pz, rr(0.9, 1.4)); else if (u < 0.22) place(pick(['coast_rocks_05']), px, pz, 1, rr(1.5, 4)); continue; }
      if (wD > 0.6) { if (u < 0.03) place('agave', px, pz, rr(0.8, 1.6)); else if (u < 0.038) place(pick(['namaqualand_boulder_02', 'namaqualand_boulder_05']), px, pz, 1, rr(1.2, 5)); else if (u < 0.043) place(pick(['quiver_tree_02']), px, pz, 1, rr(3, 6)); else if (u < 0.046) place(pick(['dead_tree_trunk_02']), px, pz, 1, rr(0.8, 1.6)); continue; }
      if (wM > 0.5) { if (y > 190) { if (u < 0.01) place(pick(['rock_face_01', 'mountainside']), px, pz, 1, rr(8, 18)); continue; } if (u < 0.22 * ss(0.35, 0.6, f) + 0.03) place(pick(['pineA', 'pineB', 'pineC']), px, pz, rr(0.8, 1.2)); else if (u < 0.26) place(pick(['rock_moss_set_01', 'namaqualand_boulder_02']), px, pz, 1, rr(1, 3)); else if (u < 0.3) place(pick(['shrub4', 'fernA']), px, pz, rr(0.8, 1.2)); continue; }
      const forest = ss(0.45, 0.6, f) * (0.35 + wH * 0.65) * (1 - wV * 0.7);
      if (u < forest * 0.5) place(pick(['itree', 'stree', 'stree']), px, pz, rr(0.85, 1.3));
      else if (u < forest * 0.5 + 0.018) place(pick(['itree', 'stree']), px, pz, rr(0.9, 1.35));
      else if (u < forest * 0.5 + 0.05 + forest * 0.15) place(pick(['shrub4', 'shrubA', 'shrubB']), px, pz, rr(0.9, 1.6));
      else if (u < forest * 0.5 + 0.06 + forest * 0.35) place(pick(['fernA', 'fernB']), px, pz, rr(0.8, 1.3));
      else if (u < forest * 0.5 + 0.065 + forest * 0.35) place(pick(['rock_moss_set_01']), px, pz, 1, rr(1, 2.5));
    }
    // дальние: всё сразу; вблизи (в радиусе hide.z от точки hide.xy) картинки прячутся, а рисуются модели
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    const hideMat = (m, RN) => {
      const c = m.clone(), base = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '', U = { value: new THREE.Vector3(0, 0, RN - 4) };
      c.onBeforeCompile = (sh, r) => { base.call(c, sh, r); sh.uniforms.uHideC = U;
        sh.vertexShader = 'uniform vec3 uHideC;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\n if (distance(vec2(instanceMatrix[3].x, instanceMatrix[3].z), uHideC.xy) < uHideC.z) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n#endif'); };
      c.customProgramCacheKey = () => key + '-whide'; this.hides.push(U); return c;
    };
    this.kinds = []; this.hides = [];
    for (const [name, k] of Object.entries(K)) {
      if (!k.items.length) continue;
      const lod = k.near.length > 0; k.tiers = k.tiers || [[k.near, k.RN, k.cap]]; const RH = k.tiers[k.tiers.length - 1][1];
      for (const [g, m] of k.far) {
        const im = new THREE.InstancedMesh(g, lod ? hideMat(m, RH) : m, k.items.length);
        k.items.forEach((it, i) => im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.setScalar(it.sc))));
        im.castShadow = !lod; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im);
      }
      if (lod) {
        const tiers = k.tiers.map(([parts, RN, cap0], ti) => { const cap = Math.min(k.items.length, cap0); return { RN, cap, meshes: parts.map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, cap); im.count = 0; im.castShadow = ti === 0 || k.tiers.length === 1; im.receiveShadow = true; im.frustumCulled = false; this.group.add(im); return im; }) }; });
        const grid = new Map(); k.items.forEach((it, i) => { const key = Math.floor((it.z + HALF) / 64) * 100 + Math.floor((it.x + HALF) / 64); let L = grid.get(key); if (!L) grid.set(key, L = []); L.push(i); });
        this.kinds.push({ k, tiers, grid, RH });
      }
    }
    // столкновения: сетка 32 м
    this.cg = new Map(); for (const c of this.col) { const key = Math.floor((c.z + HALF) / 32) * 1000 + Math.floor((c.x + HALF) / 32); let L = this.cg.get(key); if (!L) this.cg.set(key, L = []); L.push(c); }
    this.counts = Object.fromEntries(Object.entries(K).map(([n, k]) => [n, k.items.length]));
  }
  // ближние модели вокруг точки (x, z)
  refreshNear(x, z) {
    const m4 = this._m4 || (this._m4 = new THREE.Matrix4()), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    for (const U of this.hides) U.value.x = x, U.value.y = z;
    const gi = Math.floor((x + HALF) / 64), gj = Math.floor((z + HALF) / 64);
    for (const { k, tiers, grid, RH } of this.kinds) {
      const gr = Math.ceil(RH / 64), cnt = tiers.map(() => 0);
      for (let j = gj - gr; j <= gj + gr; j++) for (let i = gi - gr; i <= gi + gr; i++) { const L = grid.get(j * 100 + i); if (!L) continue;
        for (const idx of L) { const it = k.items[idx], d2 = (it.x - x) ** 2 + (it.z - z) ** 2; if (d2 > RH * RH) continue;
          let ti = 0; while (ti < tiers.length - 1 && (d2 > tiers[ti].RN * tiers[ti].RN || cnt[ti] >= tiers[ti].cap)) ti++;
          const T = tiers[ti]; if (cnt[ti] >= T.cap) continue;
          m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.setScalar(it.sc)); for (const im of T.meshes) im.setMatrixAt(cnt[ti], m4); cnt[ti]++; } }
      tiers.forEach((T, ti) => { for (const im of T.meshes) { im.count = cnt[ti]; im.instanceMatrix.needsUpdate = true; } });
    }
  }

  // ---------- трава, цветы и сорняки вокруг машины (пересобираются на ходу) ----------
  buildCover() {
    const V = [['grassL1', 1], ['grassL2', 1], ['grassL3', 1], ['grassM1', 1.2], ['grassM2', 1.2], ['grassM3', 1.2], ['grassS1', 1.4], ['grassS2', 1.4], ['grassS3', 1.4], ['flowersA', 0], ['flowersB', 0], ['yellowA', 0], ['yellowB', 0], ['weedA', 0], ['weedB', 0]];
    this.cover = [];
    for (const [n, w] of V) { const p = this.part(n); if (!p) continue;
      const meshes = p.map(([g, m]) => { if (!m.userData.sw) { m.userData.sw = 1; sway(m, 0.05, n.startsWith('grass') ? 0.16 : 0.08, n); if (n.startsWith('grass')) { m.color.setHex(0xc9d6a8); m.roughness = 0.9; } }
        const im = new THREE.InstancedMesh(g, m, n.startsWith('grass') ? 2200 : 500); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; this.group.add(im); return im; });
      this.cover.push({ n, grass: n.startsWith('grass'), meshes, cap: meshes[0].instanceMatrix.count });
    }
  }
  refreshCover(x, z) {
    if (!this.cover?.length) return;
    const C = 5, RC = 62, ci = Math.floor(x / C), cj = Math.floor(z / C), rc = Math.ceil(RC / C);
    const grass = this.cover.filter(c => c.grass), extra = this.cover.filter(c => !c.grass), cnt = new Map(this.cover.map(c => [c, 0]));
    const m4 = this._c4 || (this._c4 = new THREE.Matrix4()), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    const put = (c, px, py, pz, ry, s) => { const n = cnt.get(c); if (n >= c.cap) return; m4.compose(v.set(px, py, pz), q.setFromEuler(e.set(0, ry, 0)), sv.setScalar(s)); for (const im of c.meshes) im.setMatrixAt(n, m4); cnt.set(c, n + 1); };
    for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
      const cx = (i + 0.5) * C, cz = (j + 0.5) * C, dd = (cx - x) ** 2 + (cz - z) ** 2; if (dd > RC * RC) continue;
      const wD = zD(cx, cz), wM = zM(cx, cz), f = fbm(cx * 0.01 + 3, cz * 0.01, 2), h0 = hash(i, j);
      let dens = (1 - ss(0.35, 0.65, wD)) * (0.55 + f * 0.9);
      if (dens < 0.08) continue;
      const far = dd > 40 * 40 ? 0.55 : 1, nT = Math.round(dens * 9 * far);
      for (let t = 0; t < nT; t++) {
        const a = hash(i * 7 + t, j * 13 - t), b = hash(i * 11 - t, j * 5 + t * 3), px = (i + a) * C, pz = (j + b) * C;
        if (px * px + pz * pz < 136 * 136) continue;
        const dr = this.nearRoad(px, pz); if (dr < RW + 0.4) continue;
        const py = this.gH(px, pz); if (py < SEA_Y + 3.3 || (wM > 0.5 && py > 190)) continue;
        if (this.pads.length && this.onPadSoft(px, pz)) continue;
        const r3 = hash(i * 3 + t * 17, j * 19 + t);
        if (r3 < 0.06 && extra.length && dr > RW + 1.5) {   // цветы — пятнами на лугах, сорняки — у обочин
          const meadow = ss(0.55, 0.7, fbm(px * 0.02 + 40, pz * 0.02, 2)), pickE = dr < RW + 6 ? extra.filter(c => c.n.startsWith('weed')) : meadow > 0.3 ? extra.filter(c => !c.n.startsWith('weed')) : extra.filter(c => c.n.startsWith('weed'));
          if (pickE.length) put(pickE[Math.floor(r3 * 1000) % pickE.length], px, py - 0.03, pz, a * 6.28, 0.8 + b * 0.5);
          continue;
        }
        put(grass[Math.floor(r3 * 977) % grass.length], px, py - 0.04, pz, b * 6.28, (0.85 + a * 0.5) * (dr < RW + 3 ? 0.7 : 1));
      }
    }
    for (const c of this.cover) { const n = cnt.get(c); for (const im of c.meshes) { im.count = n; im.instanceMatrix.needsUpdate = true; } }
  }
  onPadSoft(x, z) { for (const p of this.pads) { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > p.R2) continue; const a = dx * p.c - dz * p.s, b = dx * p.s + dz * p.c; if (Math.abs(a) < p.w / 2 + 1 && Math.abs(b) < p.d / 2 + 1) return true; } return false; }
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
    if (!this.lastC || Math.hypot(x - this.lastC[0], z - this.lastC[1]) > 4) { this.lastC = [x, z]; this.refreshCover(x, z); }
    if (!this.lastB || Math.hypot(x - this.lastB[0], z - this.lastB[1]) > 50) { this.lastB = [x, z]; for (const b of this.big) b.o.visible = Math.hypot(b.x - x, b.z - z) < b.far; }
    for (const f of this.anim) f(dt, t);
  }
}
