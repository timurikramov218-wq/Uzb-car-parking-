// Открытый мир «Альпы»: 5 × 5 км. В центре горное озеро, на южном берегу пристань Зееберг — точка старта, где
// собираются машины. От озера расходятся долины с деревнями (шале, гастхаусы, пивоварня, сараи), пастбищами
// (заборы, коровы, рулоны сена), ельниками на склонах, снегом на вершинах. Восточную долину перегораживает
// скальный ригель с каменным акведуком — дорога идёт под его аркой. На север уходит серпантин перевала Шашкихорн.
// По дорогам ездят машины. Модели — из интернета (Sketchfab CC BY / CC BY-NC, Poly Haven CC0), см. подвал страницы.
// Ездить можно где угодно. Машина живёт в координатах x = −u, z = s, поэтому та же физика работает без изменений.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEA_Y, WIND } from './road.js';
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

// ---------- рельеф ----------
// озеро: эллипс с неровным берегом; e < 1 — вода
const LAKE = { x: 0, z: 420, ax: 620, az: 330 };
const lakeE = (x, z) => { const dx = (x - LAKE.x) / LAKE.ax, dz = (z - LAKE.z) / LAKE.az, a = Math.atan2(dz, dx); return Math.hypot(dx, dz) / (1 + 0.035 * Math.sin(3 * a + 1) + 0.02 * Math.sin(7 * a + 2)); };
// долины: оси [x, z, высота дна, полуширина ровного дна]; дальше 330 м — склоны до гор
const VDEF = [
  [[560, 380, 5, 200], [1200, 300, 14, 180], [1800, 100, 28, 200], [2350, -100, 48, 160]],                          // западная (для водителя: x растёт влево)
  [[-560, 400, 5, 200], [-1150, 480, 12, 170], [-1700, 300, 24, 190], [-2350, 200, 42, 160]],                       // восточная (с акведуком)
  [[0, 0, 4, 220], [80, -700, 10, 200], [-120, -1400, 20, 220], [80, -2350, 38, 180]],                              // южная
  [[60, -480, 8, 160], [700, -650, 15, 180], [1300, -900, 22, 240], [1900, -1500, 34, 200], [2300, -2200, 50, 160]], // юго-восточная
  [[-60, -900, 12, 160], [-800, -1050, 18, 200], [-1350, -1250, 24, 260], [-1900, -1700, 34, 200], [-2300, -2250, 48, 160]], // юго-западная
  [[1800, 100, 28, 150], [1750, -400, 40, 150], [1350, -880, 22, 150]],                                           // перемычка
  [[-1700, 300, 24, 140], [-1950, -500, 48, 140], [-1780, -1560, 30, 140]],                                       // лесная
  [[600, 720, 8, 200], [760, 1050, 60, 200], [900, 1400, 140, 210], [1000, 1750, 215, 220], [1050, 1950, 235, 200]], // перевал
];
const VAL = VDEF.map(P => P.slice(1).map((b, i) => { const a = P[i], dx = b[0] - a[0], dz = b[1] - a[1]; return { ax: a[0], az: a[1], dx, dz, L2: dx * dx + dz * dz, ha: a[2], hb: b[2], wa: a[3], wb: b[3] }; }));
// вес долины (1 — дно) и высота дна
function valley(x, z, o) {
  let W = 0, sw = 0, sf = 0;
  for (const V of VAL) {
    let bd = 1e18, bf = 0, bw = 0;
    for (const s of V) { let t = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const px = s.ax + s.dx * t - x, pz = s.az + s.dz * t - z, d = px * px + pz * pz; if (d < bd) { bd = d; bf = s.ha + (s.hb - s.ha) * t; bw = s.wa + (s.wb - s.wa) * t; } }
    const w = 1 - ss(bw, bw + 470, Math.sqrt(bd)); if (w > 0) { sw += w; sf += w * bf; if (w > W) W = w; }
  }
  const e = lakeE(x, z), wb = 1 - ss(1.45, 2.6, e);
  if (wb > 0) { sw += wb * 2; sf += wb * 2 * (1.6 + Math.max(0, e - 1.12) * 16); if (wb > W) W = wb; }
  o[0] = W; o[1] = sw ? sf / sw : 0; return o;
}
// горы: хребты выше на севере (там Шашкихорн)
function mtn(x, z) {
  const r = fbm(x * 0.0017 + 11, z * 0.0017 - 4, 5), rid = 1 - Math.abs(r * 2 - 1);
  return 80 + fbm(x * 0.0011, z * 0.0011 + 5, 3) * 170 + rid * rid * (190 + 430 * ss(500, 1700, z));
}
// акведук: стоит поперёк восточной долины; дорога проходит под второй аркой (локально x = +BR.off)
const BR = (() => { const a = [-1150, 480], b = [-1700, 300], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), d = [dx / L, dz / L], n = [-d[1], d[0]], off = 19.6, sc = 1.4;
  const rx = (a[0] + b[0]) / 2, rz = (a[1] + b[1]) / 2; return { a, b, d, n, off, sc, rx, rz, x: rx - n[0] * off, z: rz - n[1] * off, y: null }; })();
const BAR = [[0, 0], [46, 0], [74, 22], [95, 72], [160, 112], [700, 112]];
const barP = l => { l = Math.abs(l); for (let i = 1; i < BAR.length; i++) if (l < BAR[i][0]) { const [l0, h0] = BAR[i - 1], [l1, h1] = BAR[i]; return h0 + (h1 - h0) * (l - l0) / (l1 - l0); } return 112; };
const _v = [0, 0];
// природный рельеф (без дорог); road — для дорожного поля (без скального ригеля)
function nat(x, z, road) {
  valley(x, z, _v); const W = _v[0], F = _v[1], M = mtn(x, z), e = lakeE(x, z);
  let h = M + (F - M) * W;
  h += (fbm(x * 0.0045 + 2, z * 0.0045, 3) - 0.5) * 9 * W * ss(1.2, 1.6, e);   // луга на дне долин — мягкие волны
  if (e < 1.45) h = Math.min(h, e < 1 ? SEA_Y - 1.2 - 22 * (1 - e * e) : SEA_Y - 1.2 + (e - 1) * 34);
  if (!road) {
    const px = x - BR.x, pz = z - BR.z, a = px * BR.d[0] + pz * BR.d[1], l = px * BR.n[0] + pz * BR.n[1];
    if (Math.abs(a) < 80) { if (BR.y === null) BR.y = nat(BR.rx, BR.rz, true) - 0.4; h = Math.max(h, BR.y + barP(l) * (1 - ss(14, 75, Math.abs(a)))); }
  }
  h += ss(2280, 2540, Math.max(Math.abs(x), Math.abs(z))) * 260;   // край карты — стена гор
  return h;
}
const snowW = (x, z, h) => ss(300, 350, h + (fbm(x * 0.01, z * 0.01, 2) - 0.5) * 60);
const treeLine = (h, f) => 1 - ss(225, 290, h + (f - 0.5) * 50);

// деревни: центр, радиус, главные здания
const VIL = [
  { x: 0, z: 25, r: 175, name: 'Зееберг', hall: [] },
  { x: 1300, z: -900, r: 330, name: 'Обердорф', hall: ['townhouse', 'gasthaus'] },
  { x: -1350, z: -1250, r: 320, name: 'Шашкенталь', hall: ['gasthaus'] },
  { x: 1480, z: 215, r: 230, name: 'Альпенхоф', hall: [] },
  { x: -960, z: 455, r: 210, name: 'Вестфельд', hall: ['townhouse'] },
];
const vilW = (x, z) => { let w = 0; for (const v of VIL) w = Math.max(w, 1 - ss(v.r * 0.6, v.r, Math.hypot(x - v.x, z - v.z))); return w; };

// дороги: контрольные точки (x, z); closed — кольцо
function roadDefs() {
  const ring = [];
  for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2, s = Math.sin(a); const rx = 775 + 30 * Math.sin(3 * a + 0.5), rz = 400 + 20 * Math.cos(2 * a) + 70 * Math.max(0, -s) ** 3; ring.push([LAKE.x + Math.cos(a) * rx, LAKE.z + s * rz]); }
  // серпантин: петли поперёк висячей долины перевала
  const A = VDEF[7], seg = []; let L = 0;
  for (let i = 0; i < A.length - 1; i++) { const dx = A[i + 1][0] - A[i][0], dz = A[i + 1][1] - A[i][1], l = Math.hypot(dx, dz); seg.push({ x: A[i][0], z: A[i][1], dx: dx / l, dz: dz / l, l, s0: L }); L += l; }
  const at = s => { let g = seg[seg.length - 1]; for (const q of seg) if (s <= q.s0 + q.l) { g = q; break; } const t = s - g.s0; return [g.x + g.dx * t, g.z + g.dz * t, -g.dz, g.dx]; };
  const serp = [[558, 703], at(20).slice(0, 2)];
  for (let s = 95, k = 0; s < L - 110; s += 100, k++) { const sd = k % 2 ? 1 : -1; for (const ds of [-28, 28]) { const [x, z, nx, nz] = at(s + ds); serp.push([x + nx * sd * 125, z + nz * sd * 125]); } }
  serp.push(at(L - 40).slice(0, 2), at(L).slice(0, 2));
  const line = (a, b, ts) => ts.map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  return [
    { pts: ring, closed: true, name: 'Озёрное кольцо' },
    { pts: [[0, -32], [10, -250], [60, -700], [10, -1050], [-110, -1400], [-60, -1850], [70, -2270]], name: 'Южное шоссе' },
    { pts: [[789, 420], [1000, 340], [1200, 300], [1500, 215], [1800, 100], [2050, 10], [2270, -70]], name: 'Западная долина' },
    { pts: [[-761, 420], [-950, 450], ...line(BR.a, BR.b, [0, 0.25, 0.4, 0.5, 0.6, 0.75, 1]), [-2000, 260], [-2270, 210]], name: 'Восточная долина' },
    { pts: [[34, -470], [400, -560], [700, -650], [1000, -760], [1300, -900], [1600, -1200], [1900, -1500], [2100, -1850], [2260, -2230]], name: 'Обердорфская' },
    { pts: [[31, -900], [-400, -980], [-800, -1050], [-1100, -1150], [-1350, -1250], [-1650, -1450], [-1900, -1700], [-2260, -2220]], name: 'Луговая' },
    { pts: [[1800, 100], [1790, -150], [1750, -400], [1560, -650], [1330, -880]], name: 'Горная перемычка' },
    { pts: [[-1700, 300], [-1850, -100], [-1950, -500], [-1880, -1000], [-1775, -1560]], name: 'Лесная дорога' },
    { pts: serp, name: 'Перевал Шашкихорн' },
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
// испытания: радары скорости, зоны дрифта, скоростные зоны (road — имя дороги, t — доля её длины)
const EVENTS = [
  { type: 'radar', name: 'Радар «Южное шоссе»', road: 'Южное шоссе', t: 0.62 },
  { type: 'radar', name: 'Радар «Озеро»', road: 'Озёрное кольцо', t: 0.08 },
  { type: 'radar', name: 'Радар «Запад»', road: 'Западная долина', t: 0.62 },
  { type: 'radar', name: 'Радар «Луга»', road: 'Луговая', t: 0.42 },
  { type: 'radar', name: 'Радар «Обердорф»', road: 'Обердорфская', t: 0.78 },
  { type: 'drift', name: 'Дрифт-зона «Серпантин Шашкихорн»', road: 'Перевал Шашкихорн', t0: 0.04, t1: 0.96 },
  { type: 'drift', name: 'Дрифт-зона «Лесная»', road: 'Лесная дорога', t0: 0.08, t1: 0.9 },
  { type: 'drift', name: 'Дрифт-зона «Перемычка»', road: 'Горная перемычка', t0: 0.08, t1: 0.9 },
  { type: 'speed', name: 'Скоростная зона «Южное шоссе»', road: 'Южное шоссе', t0: 0.14, t1: 0.5 },
  { type: 'speed', name: 'Скоростная зона «Акведук»', road: 'Восточная долина', t0: 0.3, t1: 0.62 },
  { type: 'speed', name: 'Скоростная зона «Озеро»', road: 'Озёрное кольцо', t0: 0.55, t1: 0.72 },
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
// текстура рулона сена: торец — спираль, бок — волокна
function hayTex(end) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.fillStyle = '#b89a52'; g.fillRect(0, 0, S, S);
  if (end) { for (let r = 4; r < S / 2; r += 3) { g.strokeStyle = `hsl(${40 + Math.random() * 8},${45 + Math.random() * 15}%,${36 + Math.random() * 22}%)`; g.lineWidth = 2 + Math.random() * 2; g.beginPath(); g.arc(S / 2, S / 2, r, Math.random() * 6, Math.random() * 6 + 5); g.stroke(); } }
  else for (let i = 0; i < 1400; i++) { const x = Math.random() * S, y = Math.random() * S; g.strokeStyle = `hsla(${38 + Math.random() * 10},${40 + Math.random() * 20}%,${30 + Math.random() * 35}%,0.8)`; g.lineWidth = 1 + Math.random() * 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 10, y + 10 + Math.random() * 30); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

export class World {
  constructor(scene, road) {
    this.scene = scene; this.road = road; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    this.built = false; this.pads = []; this.big = []; this.anim = []; this.occ = []; this.decks = []; this.npcs = []; this.noDecor = [];
  }
  // ---------- высоты ----------
  // сглаженная высота для дорог (сетка 32 м, размытая)
  makeRoadField() {
    const C = 32, n = Math.ceil(2 * HALF / C) + 1, a = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = nat(-HALF + i * C, -HALF + j * C, true);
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
  // поверхность под точкой: высота и тип (дорога / гравий / трава / вода)
  surf(x, z, o = {}) {
    for (const k of this.decks) { const dx = x - k.x, dz = z - k.z, a = dx * k.c - dz * k.s, b = dx * k.s + dz * k.c; if (Math.abs(a) < k.w / 2 && Math.abs(b) < k.d / 2) { o.y = k.y; o.road = true; o.sand = 0; return o; } }
    const d = this.nearRoad(x, z);
    if (d < RW - 0.2) { o.y = this.hR(x, z) + 0.03; o.road = true; o.sand = 0; return o; }
    o.y = this.gH(x, z); o.road = this.onPad(x, z); o.sand = !o.road && o.y < SEA_Y + 2.6 ? 1 : 0; return o;
  }
  height(x, z) { return this.surf(x, z, this._s || (this._s = {})).y; }
  // площадки под постройками (асфальт стоянки и т. п.): внутри — как дорога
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
    const t0 = performance.now(); seed = 777; BR.y = null;
    this.col = [];
    this.makeRoadField();
    this.buildRoads();
    this.planSites();
    this.buildTerrain();
    this.buildMarina();
    this.buildEvents();
    this.buildSites();
    this.buildDecor();
    this.buildCover();
    this.buildMap();
    this.initTraffic();
    this.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
    this.ms = performance.now() - t0;
  }
  buildRoads() {
    const M = this.road.M, ribbons = []; this.rs = []; this.rg = new Map(); this.lines = [];
    this.roads = [];
    roadDefs().forEach((def, ri) => {
      const curve = new THREE.CatmullRomCurve3(def.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), !!def.closed, 'centripetal');
      const len = curve.getLength(), n = Math.max(8, Math.round(len / 3)), pts = curve.getSpacedPoints(n);
      this.roads.push({ i0: this.rs.length, n, closed: !!def.closed, name: def.name, len, step: len / n });
      const pos = [], uv = [], lsp = [], idx = [], line = [];
      for (let i = 0; i <= n; i++) {
        const p = pts[i], q = pts[Math.min(n, i + 1)], o = pts[Math.max(0, i - 1)], tx0 = q.x - o.x, tz0 = q.z - o.z, tl = Math.hypot(tx0, tz0) || 1, tx = tx0 / tl, tz = tz0 / tl;
        const rx = -tz, rz = tx;      // вправо, как у трассы
        for (const [u, tu] of [[-RW, 0], [RW, 1]]) { const x = p.x + rx * u, z = p.z + rz * u; pos.push(x, this.hR(x, z) + 0.04 + ri * 0.012, z); uv.push(tu, i * 3 / 24); lsp.push(0); }
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
        const s = { x: p.x, z: p.z, tx, tz, ri, y: this.hR(p.x, p.z) + 0.04 + ri * 0.012 }; const k = this.rs.length; this.rs.push(s);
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
        const n = fbm(x * 0.02, z * 0.02, 2), e = lakeE(x, z);
        // r — скалы и галька (берег озера, выходы скал выше леса), g — снег, b — альпийский луг с камнями (обочины, высокогорье)
        const shore = e < 1.14 ? 1 - ss(1.06, 1.14, e) : 0, crag = ss(0.55, 0.72, fbm(x * 0.008 + 3, z * 0.008, 3)) * ss(230, 300, h) * 0.9;
        const shoulder = dist[k] < 18 ? (1 - ss(RW + 1, 18, dist[k])) * 0.6 : 0;
        col.push(Math.max(ss(0.6, 0.95, pad[k]) * 0.8, shore * 0.85, crag), snowW(x, z, h), Math.min(1, Math.max(shoulder * 0.7, ss(215, 285, h) * 0.8 * (0.6 + n * 0.6), ss(0.62, 0.7, fbm(x * 0.006 + 9, z * 0.006, 2)) * 0.45)));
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
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); if (g.attributes.normal) g.normalizeNormals(); else g.computeVertexNormals(); g.computeBoundingSphere();
      const m = o.material; this.road.shared.add(g);
      if (!m.userData.wk) { m.userData.wk = 1; m.envMapIntensity = 0.55; if (m.map) m.map.anisotropy = 8;
        if (m.alphaTest > 0 || m.transparent) { m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide; } }
      out.push([g, m]);
    });
    out.pivot = pv;
    return (this._parts[name] = out);
  }
  dims(name) { const p = this.part(name); if (!p) return null; if (p.box) return p.box; const b = new THREE.Box3(); for (const [g] of p) { g.computeBoundingBox(); b.union(g.boundingBox); } return (p.box = b); }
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
  // поставить модель: меш(и) в сцену, столкновения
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
    sc.add(new THREE.AmbientLight(0xffffff, 1.05)); const dl = new THREE.DirectionalLight(0xffffff, 1.25); dl.position.set(0.3, 1, 0.6); sc.add(dl);
    for (const [g, m] of parts) sc.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: m.map, color: m.color, alphaTest: 0.5, side: THREE.DoubleSide, fog: false })));
    const RH = Math.min(1024, Math.pow(2, Math.round(Math.log2(res * H / W))));
    const rt = new THREE.WebGLRenderTarget(res, RH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 400); cam.position.set(cx, cy, cz + 150); cam.lookAt(cx, cy, cz);
    const old = r.getRenderTarget(), oc = r.getClearColor(new THREE.Color()), oa = r.getClearAlpha(), tm = r.toneMapping;
    r.setRenderTarget(rt); r.setClearColor(0x2a3a22, 0); r.toneMapping = THREE.NoToneMapping; r.clear(); r.render(sc, cam);
    r.setRenderTarget(old); r.setClearColor(oc, oa); r.toneMapping = tm;
    for (const o of sc.children) o.material?.dispose();
    const qs = [];
    for (const a of [0, Math.PI / 3, Math.PI * 2 / 3]) for (const flip of [0, Math.PI]) {
      const g = new THREE.PlaneGeometry(W, H).toNonIndexed(); if (flip) { g.rotateY(flip); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
      g.translate(0, cy, 0).rotateY(a); const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0); qs.push(g);
    }
    const g = mergeGeometries(qs); g.translate(cx, 0, cz); g.computeBoundingSphere(); this.road.shared.add(g);
    return [g, new THREE.MeshStandardMaterial({ map: rt.texture, color: 0xd8d8d8, alphaTest: 0.5, roughness: 0.92, envMapIntensity: 0.3 })];
  }

  // ---------- постройки: где стоят (до рельефа — чтобы выровнять под ними землю) ----------
  at(road, t) { const r = this.roads[road], k = r.i0 + Math.min(r.n, Math.max(0, Math.round(t * r.n))); return this.rs[k]; }
  rid(name) { return this.roads.findIndex(r => r.name === name); }
  // точка сбоку от дороги: p — отсчёт дороги, off — отступ вправо (минус — влево)
  side(p, off) { return [p.x - p.tz * off, p.z + p.tx * off]; }
  free(x, z, r) { for (let a = 0; a < 8; a++) if (this.nearRoad(x + Math.cos(a * 0.785) * r, z + Math.sin(a * 0.785) * r) < RW + 3) return false; return this.nearRoad(x, z) > RW + 3; }
  occFree(x, z, r) { for (const o of this.occ) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2) return false; return true; }
  flat(x, z, r) { const a = nat(x - r, z), b = nat(x + r, z), c = nat(x, z - r), d = nat(x, z + r); return Math.max(a, b, c, d) - Math.min(a, b, c, d) < r * 0.22; }
  planSites() {
    const S = this.sites = { houses: [], barns: [], bill: [], signs: [], pastures: [], lamps: [], benches: [], props: [], picnic: [] };
    // ---- пристань Зееберг (старт): стоянка, гастхаус «Зеехоф», шале, причал ----
    const MY = Math.max(SEA_Y + 3.2, nat(-5, 6, true));
    this.marina = { y: MY, x: -5, z: 6 };
    this.addPad(-5, 6, 70, 30, 0, MY, true, 16); this.occ.push({ x: -5, z: 6, r: 36 });
    const gd = this.dims('gasthaus');
    if (gd) { const x = 56, z = 46; S.houses.push({ kind: 'gasthaus', x, z, y: MY + 0.3, ry: -Math.PI / 2, far: 2200 }); this.addPad(x, z, gd.max.z - gd.min.z + 6, gd.max.x - gd.min.x + 6, 0, MY + 0.3, false, 12); this.occ.push({ x, z, r: 16 }); }
    for (const [x, z, ry] of [[-66, 48, Math.PI * 0.9], [-104, 34, Math.PI * 1.05], [-140, 52, Math.PI * 0.95], [100, 22, Math.PI * 1.1]]) {
      const y = Math.max(SEA_Y + 3.4, nat(x, z, true)); S.houses.push({ kind: 'chalet', x, z, y, ry, far: 1600 }); this.addPad(x, z, 18, 17, ry, y, false, 10); this.occ.push({ x, z, r: 12 }); }
    // ---- деревни: главные здания у центра, дома вдоль дорог фасадом к дороге ----
    const near = (x, z) => { let b = null, bd = 1e18; for (const p of this.rs) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p; } } return b; };
    const put = (kind, p, off, far = 1500, extra = 4) => {
      const D = this.dims(kind); if (!D) return false;
      const back = D.max.z - D.min.z, wid = D.max.x - D.min.x, sgn = Math.sign(off), o = (RW + extra + back / 2) * sgn + (off - sgn), [x, z] = this.side(p, o), r = Math.hypot(back, wid) / 2;
      if (!this.free(x, z, Math.min(back, wid) / 2) || !this.occFree(x, z, r) || lakeE(x, z) < 1.2) return false;
      const ry = Math.atan2(sgn * p.tz, -sgn * p.tx), y = this.hR(x, z);   // фасад (+z модели) к дороге
      S.houses.push({ kind, x, z, y, ry, far }); this.addPad(x, z, wid + 2, back + 2, ry, y, false, 10); this.occ.push({ x, z, r }); return { x, z, y, ry, back, sgn };
    };
    for (const v of VIL) {
      if (v.hall.length) { const p = near(v.x, v.z); v.hall.forEach((k, i) => { for (let tries = 0; tries < 8; tries++) { const ri = p.ri, R = this.roads[ri], k0 = this.rs.indexOf(p) - R.i0 + (i ? 1 : -1) * (14 + tries * 9); const q = this.rs[R.i0 + Math.max(0, Math.min(R.n, k0))]; if (put(k, q, i % 2 ? -1 : 1, 2600, 6)) break; } }); }
      this.roads.forEach((R, ri) => {
        if (R.name === 'Перевал Шашкихорн') return;
        let acc = [30, 50];
        for (let i = 0; i <= R.n; i++) { const p = this.rs[R.i0 + i], dc = Math.hypot(p.x - v.x, p.z - v.z); if (dc > v.r * 0.95 || Math.abs(p.k) > 0.3) continue;
          for (const sd of [0, 1]) { acc[sd] -= R.step; if (acc[sd] > 0) continue; acc[sd] = rr(36, 56) * (dc > v.r * 0.6 ? 1.4 : 1);
            const u = rnd(), kind = u < 0.5 ? 'chalet' : u < 0.75 ? 'house_wood' : 'house_brick', h = put(kind, p, sd ? 1 : -1);
            if (h) {
              if (rnd() < 0.45) { const [bx, bz] = this.side(p, (RW + 8 + h.back + 10) * h.sgn); if (this.free(bx, bz, 7) && this.occFree(bx, bz, 8) && lakeE(bx, bz) > 1.2) { const by = this.hR(bx, bz), br = h.ry + rr(-0.3, 0.3); S.barns.push({ x: bx, z: bz, y: by, ry: br }); this.addPad(bx, bz, 13, 13, br, by, false, 8); this.occ.push({ x: bx, z: bz, r: 8 });
                for (let k = 0; k < 3; k++) { const a = rnd() * 6.28; S.props.push({ kind: rnd() < 0.6 ? 'barrel' : 'crate', x: bx + Math.cos(a) * 8.5, z: bz + Math.sin(a) * 8.5, ry: rnd() * 6.28 }); } } }
              if (rnd() < 0.35) { const [x, z] = this.side(p, (RW + 3) * h.sgn); S.benches.push({ x, z, ry: h.ry + Math.PI }); }
            }
          }
        }
        // фонари вдоль улиц
        let la = 10, sd = 1;
        for (let i = 0; i <= R.n; i++) { const p = this.rs[R.i0 + i]; if (Math.hypot(p.x - v.x, p.z - v.z) > v.r * 0.85) continue; la -= R.step; if (la > 0) continue; la = 36; sd = -sd;
          const [x, z] = this.side(p, (RW + 1.6) * sd); if (this.nearRoad(x, z) < RW + 1.2) continue; S.lamps.push({ x, z, ry: Math.atan2(sd * p.tz, -sd * p.tx) }); }
      });
    }
    // ---- пастбища вдоль долин: забор, коровы, рулоны сена ----
    for (const rn of ['Южное шоссе', 'Восточная долина', 'Западная долина', 'Обердорфская', 'Луговая', 'Озёрное кольцо', 'Лесная дорога']) {
      const ri = this.rid(rn), R = this.roads[ri]; let sd = 1;
      for (let d = 160; d < R.len - 120; d += rr(170, 300)) {
        const p = this.at(ri, d / R.len); sd = -sd; if (Math.abs(p.k) > 0.15) continue;
        const w = rr(60, 90), dd = rr(38, 56), [x, z] = this.side(p, (RW + 9 + dd / 2) * sd), r = Math.hypot(w, dd) / 2;
        if (Math.hypot(x - LAKE.x, z - LAKE.z) < 200 || lakeE(x, z) < 1.3 || Math.hypot(x - BR.x, z - BR.z) < 240 || Math.hypot(x, z) < 260) continue;
        let ok = this.occFree(x, z, r) && this.flat(x, z, r * 0.8);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1]]) { const cx = x + p.tx * a * w / 2 - p.tz * b * dd / 2 * sd, cz = z + p.tz * a * w / 2 + p.tx * b * dd / 2 * sd; if (this.nearRoad(cx, cz) < RW + 4) ok = false; }
        if (!ok) continue;
        S.pastures.push({ x, z, w, d: dd, tx: p.tx, tz: p.tz, sd }); this.occ.push({ x, z, r: r * 0.9 });
      }
    }
    // ---- лавки, столы и костровища: у озера и на перевале ----
    for (const [x, z] of [[-185, 70], [-215, 95], [150, 40], [175, 66]]) if (lakeE(x, z) > 1.12 && this.nearRoad(x, z) > RW + 6) S.picnic.push({ x, z, ry: rnd() * 6.28 });
    { const R = this.roads[this.rid('Перевал Шашкихорн')], e = this.rs[R.i0 + R.n], q = this.rs[R.i0 + R.n - 4];
      for (const [kind, f, o] of [['chalet', 1, 18], ['picnic', 0, 9], ['firepit', 0, 14]]) { const [x, z] = this.side(e, (RW + o) * (f ? 1 : -1)); if (kind === 'chalet') { const y = this.hR(x, z), ry = Math.atan2(q.tz, -q.tx); S.houses.push({ kind, x, z, y, ry, far: 2600 }); this.addPad(x, z, 18, 17, ry, y, false, 10); this.occ.push({ x, z, r: 12 }); } else S.picnic.push({ x, z, ry: rnd() * 6.28, kind }); }
      this.passTop = { x: e.x, z: e.z }; }
    // ---- билборды вдоль трасс: справа, лицом к едущим ----
    for (const [rn, every] of [['Южное шоссе', 700], ['Восточная долина', 800], ['Луговая', 900]]) {
      const ri = this.rid(rn); if (ri < 0) continue; const R = this.roads[ri];
      for (let d = every * 0.6; d < R.len - 100; d += every) { const p = this.at(ri, d / R.len); if (Math.abs(p.k) > 0.2) continue; const [x, z] = this.side(p, RW + 13); if (!this.free(x, z, 7) || !this.occFree(x, z, 8) || Math.hypot(x, z) < 320) continue; S.bill.push({ x, z, ry: Math.atan2(-p.tx, -p.tz) }); this.occ.push({ x, z, r: 8 }); }
    }
    // ---- знаки перед поворотами; «олени» в лесу, «камнепад» и «скользко» на перевале, «кемпинг» у озера ----
    this.roads.forEach((R, ri) => {
      let last = -1e9;
      for (let i = 30; i < R.n - 30; i++) { const p = this.rs[R.i0 + i]; if (Math.abs(p.k) < 0.42 || (i - last) * R.step < 160) continue; last = i;
        const q = this.rs[R.i0 + i - 25], [x, z] = this.side(q, RW + 2.2); if (this.nearRoad(x, z) < RW + 1) continue;
        S.signs.push({ name: Math.abs(p.k) > 0.7 ? 'sign_curve' : 'sign_curve2', x, z, ry: Math.atan2(q.tz, -q.tx), m: p.k > 0 ? 1 : -1 }); }
      const extra = { 'Лесная дорога': 'sign_deer', 'Перевал Шашкихорн': 'sign_rocks', 'Озёрное кольцо': 'sign_camp', 'Горная перемычка': 'sign_slip', 'Южное шоссе': 'sign_speed', 'Восточная долина': 'sign_deer', 'Луговая': 'sign_speed' }[R.name];
      if (extra) for (let d = 200; d < R.len - 100; d += 900) { const q = this.at(ri, d / R.len); if (Math.abs(q.k) > 0.3) continue; const [x, z] = this.side(q, RW + 2.2); if (this.nearRoad(x, z) < RW + 1 || Math.hypot(x, z) < 200) continue; S.signs.push({ name: extra, x, z, ry: Math.atan2(q.tz, -q.tx), m: 1 }); }
    });
    // ---- акведук: без деревьев вокруг опор ----
    this.noDecor.push({ x: BR.x, z: BR.z, r: 95 });
  }

  // ---------- постройки: модели ----------
  inst(name, items, o = {}) {   // много одинаковых: InstancedMesh на каждую часть модели
    const parts = this.part(name); if (!parts || !items.length) return;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    for (const [g, m] of parts) { const im = new THREE.InstancedMesh(g, m, items.length);
      items.forEach((it, i) => im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.set((it.m || 1) * (it.sc || 1), it.sc || 1, it.sc || 1))));
      im.castShadow = o.shadow !== false; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im); }
    if (o.col !== false) { const fp = this.footprint(parts); for (const it of items) { const c = Math.cos(it.ry), s = Math.sin(it.ry), sc = it.sc || 1, mx = it.m || 1; for (const [lx, lz] of fp) this.col.push({ x: it.x + (lx * mx * c + lz * s) * sc, z: it.z + (-lx * mx * s + lz * c) * sc, r: o.r || 0.5 }); } }
  }
  buildSites() {
    const S = this.sites, Y = (o, dy = 0) => ({ ...o, y: this.gH(o.x, o.z) + dy });
    for (const h of S.houses) this.place(h.kind, h.x, h.y, h.z, h.ry, 1, { far: h.far || 1500 });
    for (const b of S.barns) this.place('barn', b.x, b.y, b.z, b.ry, 1, { far: 1400 });
    // акведук: дорога — под второй аркой; основание — по земле у опор
    { const sc = BR.sc, rx = BR.n[0], rz = BR.n[1]; let y = 1e9; for (const l of [-39, 0, 39]) y = Math.min(y, this.gH(BR.x + rx * l, BR.z + rz * l));
      const G = this.place('bridge', BR.x, y - 0.4, BR.z, Math.atan2(-rz, rx), sc, { far: 3800 }); this.bridge = G; }
    // билборды с рекламой
    const ads = [['ШАШКОМАНИЯ', 'АЛЬПЫ · ОТКРЫТЫЙ МИР', [[0, '#ff2d87'], [0.5, '#ff7a1a'], [1, '#ffd02a']]], ['ПЕРЕВАЛ ШАШКИХОРН', 'СЕРПАНТИН · 2 400 М · ДРИФТ', [[0, '#1f6bff'], [1, '#2ad0ff']]], ['ГАСТХАУС «ЗЕЕХОФ»', 'ШТРУДЕЛЬ · КАКАО · ВИД НА ОЗЕРО', [[0, '#0f8a3a'], [1, '#7ad03d']]], ['РАДАРЫ', 'КТО БЫСТРЕЕ ВСЕХ?', [[0, '#7a1fff'], [1, '#ff2d87']]]];
    if (this.part('billboard')) S.bill.forEach((b, i) => { const y = this.gH(b.x, b.z) - 0.3, G = this.place('billboard', b.x, y, b.z, b.ry, 1, { far: 2500 });
      const [a, s, c] = ads[i % ads.length];
      if (G) G.traverse(o => { if (o.isMesh && /grid/.test(o.material.name)) { o.material = o.material.clone(); o.material.map = sign(a, s, 1024, 512, c); o.material.map.flipY = false; o.material.emissive = new THREE.Color(0xffffff); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = 0.25; } }); });
    // знаки
    const byName = {}; for (const s of S.signs) (byName[s.name] = byName[s.name] || []).push({ ...s, y: this.gH(s.x, s.z) - 0.1 });
    for (const [n, list] of Object.entries(byName)) this.inst(n, list, { r: 0.25 });
    // фонари, лавки, бочки и ящики у сараев, столы для пикника, костровища
    this.inst('lamp', S.lamps.map(o => Y({ ...o, sc: 1.25 }, -0.05)), { r: 0.3 });
    this.inst('bench', S.benches.map(o => Y(o, -0.03)), { r: 0.5 });
    this.inst('barrel', S.props.filter(o => o.kind === 'barrel').map(o => Y(o, -0.03)), { r: 0.45 });
    this.inst('crate', S.props.filter(o => o.kind === 'crate').map(o => Y({ ...o, sc: 1.4 }, -0.02)), { r: 0.5 });
    this.inst('picnic', S.picnic.filter(o => !o.kind).map(o => Y(o, -0.03)), { r: 0.8 });
    this.inst('firepit', S.picnic.filter(o => o.kind === 'firepit').map(o => Y(o, -0.05)), { r: 0.8 });
    // пастбища
    const fence = [], cows = [], hay = [];
    for (const P of S.pastures) {
      const ux = P.tx, uz = P.tz, vx = -P.tz * P.sd, vz = P.tx * P.sd, pt = (a, b) => [P.x + ux * a + vx * b, P.z + uz * a + vz * b];
      const edges = [[-P.w / 2, -P.d / 2, P.w / 2, -P.d / 2, true], [P.w / 2, -P.d / 2, P.w / 2, P.d / 2], [P.w / 2, P.d / 2, -P.w / 2, P.d / 2], [-P.w / 2, P.d / 2, -P.w / 2, -P.d / 2]];
      for (const [a0, b0, a1, b1, gate] of edges) { const L = Math.hypot(a1 - a0, b1 - b0), n = Math.max(1, Math.round(L / 4)), [x0, z0] = pt(a0, b0), [x1, z1] = pt(a1, b1), ry = Math.atan2(x1 - x0, z1 - z0);
        for (let k = 0; k < n; k++) { if (gate && Math.abs(k - (n - 1) / 2) < 1.1) continue; const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; fence.push({ x, z, y: this.gH(x, z) - 0.06, ry, sc: L / n / 4 > 0.8 ? 1 : 1, m: 1 }); } }
      const nc = 3 + Math.floor(rnd() * 5);
      for (let k = 0; k < nc; k++) { const [x, z] = pt(rr(-P.w / 2 + 6, P.w / 2 - 6), rr(-P.d / 2 + 6, P.d / 2 - 6)); cows.push({ x, z, y: this.gH(x, z) - 0.04, ry: rnd() * 6.28, sc: rr(0.92, 1.08) }); }
      const nh = 2 + Math.floor(rnd() * 5), row = rnd() < 0.5, a0 = rr(-P.w / 2 + 8, 0), b0 = rr(-P.d / 2 + 6, P.d / 2 - 6);
      for (let k = 0; k < nh; k++) { const [x, z] = row ? pt(a0 + k * 2.2, b0) : pt(rr(-P.w / 2 + 5, P.w / 2 - 5), rr(-P.d / 2 + 5, P.d / 2 - 5)); hay.push({ x, z, y: this.gH(x, z), ry: row ? Math.atan2(ux, uz) : rnd() * 6.28, wrap: rnd() < 0.55 }); }
    }
    this.inst('fence', fence, { r: 0.35 }); this.inst('cow', cows, { r: 0.75 });
    this.buildHay(hay);
  }
  // рулоны сена: в белой плёнке и просто соломенные
  buildHay(items) {
    if (!items.length) return;
    const g = new THREE.CylinderGeometry(0.75, 0.75, 1.2, 24, 1).rotateZ(Math.PI / 2).translate(0, 0.72, 0);
    const side = hayTex(false), end = hayTex(true); side.repeat.set(2, 1);
    const mats = { straw: [new THREE.MeshStandardMaterial({ map: side, roughness: 0.95 }), new THREE.MeshStandardMaterial({ map: end, roughness: 0.95 }), new THREE.MeshStandardMaterial({ map: end, roughness: 0.95 })],
      wrap: [new THREE.MeshStandardMaterial({ color: 0xeef0ea, roughness: 0.32, envMapIntensity: 0.8 }), new THREE.MeshStandardMaterial({ color: 0xe6e8e2, roughness: 0.4 }), new THREE.MeshStandardMaterial({ color: 0xe6e8e2, roughness: 0.4 })] };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const kind of ['straw', 'wrap']) { const L = items.filter(it => it.wrap === (kind === 'wrap')); if (!L.length) continue;
      const im = new THREE.InstancedMesh(g, mats[kind], L.length); L.forEach((it, i) => im.setMatrixAt(i, m4.compose(v.set(it.x, it.y - 0.05, it.z), q.setFromEuler(e.set(0, it.ry, 0)), one)));
      im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im); }
    for (const it of items) this.col.push({ x: it.x, z: it.z, r: 0.75 });
  }
  // ---------- пристань Зееберг: старт, где собираются машины ----------
  buildMarina() {
    const G = new THREE.Group(); this.group.add(G); const { x: MX, z: MZ, y: Y } = this.marina;
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
    const add = (geo, mat, x, y, z, ry = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = cast; m.receiveShadow = true; G.add(m); return m; };
    // стоянка: бетон и разметка
    const conc = PHOTO.concrete_d ? std(0xd8d6d0, { map: PHOTO.concrete_d.clone(), roughness: 0.85 }) : std(0x9a9a96);
    if (conc.map) { conc.map.repeat.set(10, 4.5); conc.map.wrapS = conc.map.wrapT = THREE.RepeatWrapping; conc.map.needsUpdate = true; }
    add(new THREE.PlaneGeometry(68, 28).rotateX(-Math.PI / 2), conc, MX, Y + 0.02, MZ, 0, false);
    const lineM = new THREE.MeshBasicMaterial({ color: 0xf2f2ee }), lines = [];
    for (let i = 0; i <= 18; i++) for (const zz of [MZ + 8.5, MZ - 8.5]) lines.push(new THREE.PlaneGeometry(0.15, 5.5).rotateX(-Math.PI / 2).translate(MX - 27 + i * 3, Y + 0.05, zz));
    lines.push(new THREE.PlaneGeometry(56, 0.15).rotateX(-Math.PI / 2).translate(MX, Y + 0.05, MZ + 5.75), new THREE.PlaneGeometry(56, 0.15).rotateX(-Math.PI / 2).translate(MX, Y + 0.05, MZ - 5.75));
    add(mergeGeometries(lines), lineM, 0, 0, 0, 0, false);
    // ворота-вывеска у въезда со стороны кольца
    { const HZ = [[0, '#ff2d87'], [0.5, '#ff7a1a'], [1, '#ffd02a']], wood = std(0x5a3d26, { roughness: 0.8 }), gz = MZ - 17;
      const gm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: sign('ШАШКОМАНИЯ', 'ПРИСТАНЬ ЗЕЕБЕРГ · СТАРТ', 1024, 256, HZ), emissiveIntensity: 0.9 });
      for (const sx of [-15, 15]) { add(new THREE.BoxGeometry(0.9, 9, 0.9), wood, MX + sx, Y + 4.5, gz); this.col.push({ x: MX + sx, z: gz, r: 0.9 }); }
      add(new THREE.BoxGeometry(32, 2.6, 0.6), wood, MX, Y + 9.4, gz);
      for (const f of [1, -1]) add(new THREE.PlaneGeometry(30, 2.3), gm, MX, Y + 9.4, gz + 0.32 * f, f > 0 ? 0 : Math.PI, false); }
    // машины на стоянке: два ряда носом к проезду
    const npc = Object.keys(NPC_SPECS).filter(k => ['car', 'suv'].includes(NPC_SPECS[k][1]) && !/^C_/.test(k) && (!/^P_/.test(k) || MODELS.has('npc2'))); this.parked = [];
    if (this.traffic && npc.length) for (let i = 0; i < 16; i++) {
      if (i % 8 === 3) continue;   // свободные места
      const m = this.traffic.take(0, npc[(i * 5) % npc.length]); this.traffic.group.remove(m); G.add(m);
      const row = i < 8 ? 1 : -1, x = MX - 24 + (i % 8) * 6.4 + (row < 0 ? 1.6 : 0), z = MZ + row * 8.7; m.position.set(x, Y + 0.02, z); m.rotation.set(0, row > 0 ? 0 : Math.PI, 0); this.parked.push(m);
      const d = m.userData; this.col.push({ x, z: z - (d.len || 4.6) * 0.25, r: (d.wid || 1.9) * 0.55 }, { x, z: z + (d.len || 4.6) * 0.25, r: (d.wid || 1.9) * 0.55 });
    }
    // причал: настил по сваям уходит в озеро (по нему можно доехать до конца)
    let sz = MZ + 20; while (sz < 300 && nat(14, sz) > SEA_Y + 0.6) sz += 2;
    const pd = this.dims('pier');
    if (pd) { const L = pd.max.z - pd.min.z, top = pd.max.y, mx = 1.7, n = 9, x = 14, y = SEA_Y + 0.85 - top, items = [];
      for (let k = 0; k < n; k++) items.push({ x, y, z: sz - 8 + k * L + L / 2, ry: 0, m: mx });
      this.inst('pier', items, { col: false, shadow: true });
      const z0 = sz - 8, z1 = sz - 8 + n * L, w = (pd.max.x - pd.min.x) * mx; this.decks.push({ x, z: (z0 + z1) / 2, w, d: z1 - z0, y: SEA_Y + 0.85, c: 1, s: 0 });
      this.pierEnd = { x, z: z1 }; }
    // набережная: фонари и лавки лицом к озеру
    const lamps = [], benches = [], terr = [];
    for (let x = -80; x <= 40; x += 15) { let z = MZ + 18; while (z < 300 && nat(x, z) > SEA_Y + 2.2) z += 1.5; z -= 4; if (Math.abs(x - 14) < 4) continue; lamps.push({ x, z, y: this.gH(x, z) - 0.05, ry: 0, sc: 1.25 }); if (x < 34) benches.push({ x: x + 7.5, z: z + 0.5, y: this.gH(x + 7.5, z + 0.5) - 0.03, ry: 0 }); }
    this.inst('lamp', lamps, { r: 0.3 }); this.inst('bench', benches, { r: 0.5 });
    // терраса гастхауса: столики со стульями
    for (let i = 0; i < 6; i++) { const x = 37 + (i % 2) * 4.5, z = 36 + Math.floor(i / 2) * 6; terr.push({ x, z, y: this.gH(x, z) - 0.02, ry: rnd() * 6.28 }); }
    this.inst('terrace', terr, { r: 0.7 });
  }

  // ---------- испытания: метки на дороге ----------
  buildEvents() {
    const G = new THREE.Group(); this.group.add(G); this.events = [];
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: 0.5 });
    const mats = {}, M = (type, sub) => mats[type + sub] || (mats[type + sub] = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1, side: THREE.DoubleSide,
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
      const e = { ...d }, ri = this.rid(d.road); if (ri < 0) continue;
      if (d.type === 'radar') {
        const p = this.at(ri, d.t), rx = -p.tz, rz = p.tx, x = p.x + rx * 14, z = p.z + rz * 14, y = this.gH(x, z), ry = Math.atan2(p.tx, p.tz);
        box(0.3, 6, 0.3, dark, x, y + 3, z, ry); box(1.1, 0.8, 1.6, dark, x, y + 6.2, z, ry);
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), M('radar', '')); pl.position.set(x, y + 4.6, z); pl.rotation.y = ry + Math.PI; G.add(pl);
        const pl2 = pl.clone(); pl2.rotation.y = ry; pl2.position.addScaledVector(new THREE.Vector3(p.tx, 0, p.tz), 0.02); G.add(pl2);
        this.col.push({ x, z, r: 0.6 }); Object.assign(e, { x: p.x, z: p.z, tx: p.tx, tz: p.tz });
      } else {
        const a = this.at(ri, d.t0), b = this.at(ri, d.t1);
        arch(a, d.type, 'СТАРТ'); arch(b, d.type, 'ФИНИШ');
        Object.assign(e, { x: a.x, z: a.z, tx: a.tx, tz: a.tz, ex: b.x, ez: b.z });
      }
      this.events.push(e);
    }
  }
  get lake() { return LAKE; }
  // подписи на карте: деревни, озеро, перевал, акведук
  get labels() {
    return [...VIL.map(v => ({ name: v.name, x: v.x, z: v.z, kind: 'vil' })), { name: 'Озеро Шашкизее', x: LAKE.x, z: LAKE.z + 40, kind: 'lake' },
      ...(this.passTop ? [{ name: 'Перевал Шашкихорн', x: this.passTop.x, z: this.passTop.z, kind: 'peak' }] : []), { name: 'Акведук', x: BR.x, z: BR.z, kind: 'poi' }];
  }
  // картинка карты мира (север вверху; x — влево, как видит водитель, едущий на север)
  buildMap() {
    const S = 640, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), img = g.createImageData(S, S);
    const col = new THREE.Color(), tmp = new THREE.Color();
    for (let pj = 0; pj < S; pj++) for (let pi = 0; pi < S; pi++) {
      const i = Math.min(N, Math.round((S - 1 - pi) * N / (S - 1))), j = Math.min(N, Math.round((S - 1 - pj) * N / (S - 1))), k = j * NV + i, h = this.H[k];
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      if (h < SEA_Y) col.setHex(0x2f8f9c).lerp(tmp.setHex(0x0f4a63), Math.min(1, (SEA_Y - h) / 14));
      else {
        const f = fbm(x * 0.005 + 5, z * 0.005, 3);
        col.setHex(0x79a052).lerp(tmp.setHex(0x2f5a2c), ss(0.3, 0.5, f) * treeLine(h, f) * (1 - vilW(x, z)) * 0.85);
        col.lerp(tmp.setHex(0x9a9484), ss(240, 310, h) * 0.85); col.lerp(tmp.setHex(0xf1f4f8), snowW(x, z, h));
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
    g.fillStyle = '#3b3b40';
    for (const h of [...this.sites.houses, ...this.sites.barns]) { const [px, py] = to(h.x, h.z); g.fillRect(px - 1.6, py - 1.6, 3.2, 3.2); }
    { const [px, py] = to(this.marina.x, this.marina.z); g.fillStyle = '#ff5a28'; g.beginPath(); g.arc(px, py, 6, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    this.mapImg = c; this.mapTo = (x, z, W) => [(HALF - x) / (2 * HALF) * W, (HALF - z) / (2 * HALF) * W]; this.mapFrom = (px, py, W) => [HALF - px / W * 2 * HALF, HALF - py / W * 2 * HALF];
  }
  // ближайшая точка дорог к (x, z) — для быстрого перемещения
  nearestSample(x, z) { let b = null, bd = 1e18; for (const p of this.rs) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p; } } return b; }
  travel(P, p) { P.u = -p.x; P.s = p.z; P.psi = Math.atan2(p.tx, p.tz); Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0, sink: 0 }); this.lastN = this.lastC = this.lastB = null; }

  // ---------- растительность и камни: вблизи настоящие модели, вдали — картинки ----------
  buildDecor() {
    const R = this.road, RK = R.rockKit();
    const K = {}, kind = (name, near, far, r, RN = 110, cap = 700) => (K[name] = { near, far, r, items: [], RN, cap });
    // ели: вблизи полная модель, дальше упрощённая, вдали — картинка
    for (let i = 1; i <= 8; i++) { const n = 'fir' + i, p = this.part(n), pm = this.part(n + '_m'); if (!p) continue;
      for (const [, m] of [...p, ...(pm || [])]) if (m.side === THREE.DoubleSide && !m.userData.sw) { m.userData.sw = 1; sway(m, 3, 0.008, 'fir'); }
      const k = kind(n, p, [this.bake(pm || p, i < 4 ? 384 : 256)].filter(Boolean), i < 4 ? 0.7 : i < 7 ? 0.5 : 0.3, 55, 16); k.tiers = [[p, 55, i < 7 ? 16 : 40], [pm || p, 175, i < 7 ? 130 : 200]]; }
    for (const n of ['itree', 'stree']) { const p = this.part(n), pm = this.part(n + '_m'); if (!p) continue; for (const [, m] of [...p, ...(pm || [])]) if (m.side === THREE.DoubleSide && !m.userData.sw) { m.userData.sw = 1; sway(m, 2.5, 0.012, n); }
      const k = kind(n, p, [this.bake(p, 384)].filter(Boolean), 0.5, 45, 24); if (pm) k.tiers = [[p, 45, 24], [pm, 150, 140]]; }
    for (const n of ['shrub4', 'shrubA', 'shrubB', 'fernA', 'fernB']) { const p = this.part(n); if (!p) continue; for (const [, m] of p) if (!m.userData.sw) { m.userData.sw = 1; sway(m, 0.2, 0.05, n); } kind(n, p, [], 0, n.startsWith('fern') ? 90 : 150, 900); }
    const st = this.part('stump'); if (st) kind('stump', st, [], 0.4, 120, 300);
    if (RK) for (const n of ['namaqualand_boulder_02', 'namaqualand_boulder_05', 'rock_moss_set_01', 'rock_face_01', 'mountainside', 'dead_tree_trunk_02', 'coast_rocks_05']) if (RK[n]) { kind(n, RK[n].hi, RK[n].lo, 0); kind(n + '@s', RK[n].snowHi, RK[n].snowLo, 0); K[n + '@s'].rk = n; K[n].rk = n; }
    const has = n => !!K[n], pick = a => { const l = a.filter(has); return l.length ? l[Math.floor(rnd() * l.length)] : null; };
    const place = (name, x, z, sc, hgt, snow) => {
      if (!name) return; if (snow && K[name + '@s']) name += '@s'; const k = K[name], y = this.gH(x, z), rk = k.rk && RK[k.rk];
      if (hgt && rk) sc = hgt / rk.size.y;
      k.items.push({ x, y: y - 0.12, z, ry: rnd() * 6.28, sc });
      const cr = k.r || (rk ? Math.max(rk.size.x, rk.size.z) * sc * 0.32 : 0);
      if (cr > 0.2) this.col.push({ x, z, r: cr * (k.r ? sc : 1) });
    };
    const S = 9.5, PAD = this.pads, ND = this.noDecor;
    const nearPad = (x, z) => { for (const p of PAD) { const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz < p.R2 * 0.8) return true; } for (const o of ND) if ((x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r) return true; return false; };
    const inPasture = (x, z) => { for (const P of this.sites.pastures) { const dx = x - P.x, dz = z - P.z; if (Math.abs(dx * P.tx + dz * P.tz) < P.w / 2 + 3 && Math.abs(dx * P.tz - dz * P.tx) < P.d / 2 + 3) return true; } return false; };
    const big = ['fir1', 'fir2', 'fir3'], mid = ['fir4', 'fir5', 'fir6'], small = ['fir7', 'fir8'];
    for (let z = -HALF + 20; z < HALF - 20; z += S) for (let x = -HALF + 20; x < HALF - 20; x += S) {
      const px = x + rr(-4, 4), pz = z + rr(-4, 4), u = rnd();
      const d = this.nearRoad(px, pz); if (d < RW + 5) continue;
      if (nearPad(px, pz) || inPasture(px, pz)) continue;
      const y = this.gH(px, pz), e = lakeE(px, pz); if (e < 1.13) continue;
      valley(px, pz, _v); const W = _v[0], f = fbm(px * 0.005 + 5, pz * 0.005, 3), tl = treeLine(y, f), wV = vilW(px, pz), snow = snowW(px, pz, y) > 0.5;
      const hl = this.gH(px - 3, pz), hr = this.gH(px + 3, pz), hd = this.gH(px, pz - 3), hu = this.gH(px, pz + 3), slope = Math.hypot(hr - hl, hu - hd) / 6;
      if (slope > 1.3) { if (u < 0.03 && d > 70) place(pick(['rock_face_01', 'namaqualand_boulder_02']), px, pz, 1, rr(3, 7), snow); continue; }   // скалы на обрывах
      if (y > 290) { if (u < 0.01 && d > 50) place(pick(['rock_face_01', 'namaqualand_boulder_02']), px, pz, 1, rr(3, 8), snow); else if (u < 0.02) place(pick(['rock_moss_set_01', 'namaqualand_boulder_05']), px, pz, 1, rr(1, 3), snow); continue; }
      // лес: сплошной на склонах, пятнами в долинах, не в деревнях
      const forest = tl * Math.max(ss(0.03, 0.3, 1 - W) * ss(0.2, 0.38, f), W * 0.45 * ss(0.55, 0.65, f)) * (1 - wV * 0.92);
      const edge = tl * (1 - wV) * 0.03 * W;
      if (u < forest * 0.85) place(pick(y > 200 || f < 0.4 ? [...mid, ...small, 'fir3'] : rnd() < 0.55 ? big : mid), px, pz, rr(0.8, 1.25));
      else if (u < forest * 0.85 + edge) place(pick(rnd() < 0.6 ? small : mid), px, pz, rr(0.7, 1.1));
      else if (u < forest * 0.85 + edge + 0.006 * W * (1 - tl * 0) && y < 120) place(pick(['itree', 'stree']), px, pz, rr(0.9, 1.3));
      else if (u < forest * 0.85 + edge + 0.03 + forest * 0.12) place(pick(forest > 0.2 ? ['fernA', 'fernB', 'shrub4'] : ['shrub4', 'shrubA', 'shrubB']), px, pz, rr(0.8, 1.4));
      else if (u < forest * 0.85 + edge + 0.033 + forest * 0.14) place(pick(forest > 0.2 ? ['stump', 'rock_moss_set_01'] : ['namaqualand_boulder_05', 'rock_moss_set_01']), px, pz, rr(0.8, 1.2), rr(0.8, 2.2));
      else if (y > 200 && u < forest * 0.85 + edge + 0.045 + forest * 0.14) place(pick(['namaqualand_boulder_02', 'rock_moss_set_01']), px, pz, 1, rr(1, 3.5), snow);
    }
    // дальние: всё сразу; вблизи (в радиусе от точки) картинки прячутся, а рисуются модели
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
        if (lod) { const c = new THREE.Color(); k.items.forEach((it, i) => { const h = hash(Math.round(it.x), Math.round(it.z)); im.setColorAt(i, c.setRGB(0.78 + h * 0.24, 0.8 + h * 0.2, 0.74 + h * 0.2)); }); }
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
    const V = [['grassL1', 1], ['grassL2', 1], ['grassL3', 1], ['grassM1', 1.2], ['grassM2', 1.2], ['grassM3', 1.2], ['grassS1', 1.4], ['grassS2', 1.4], ['grassS3', 1.4], ['flowersA', 0], ['flowersB', 0], ['yellowA', 0], ['yellowB', 0], ['dandB', 0], ['dandE', 0], ['weedA', 0], ['weedB', 0]];
    this.cover = [];
    for (const [n] of V) { const p = this.part(n); if (!p) continue;
      const meshes = p.map(([g, m]) => { if (!m.userData.sw) { m.userData.sw = 1; sway(m, 0.05, n.startsWith('grass') ? 0.16 : 0.08, n); if (n.startsWith('grass')) { m.color.setHex(0xc9d6a8); m.roughness = 0.9; } }
        const im = new THREE.InstancedMesh(g, m, n.startsWith('grass') ? 2200 : 500); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; this.group.add(im); return im; });
      this.cover.push({ n, grass: n.startsWith('grass'), meshes, cap: meshes[0].instanceMatrix.count });
    }
  }
  refreshCover(x, z) {
    if (!this.cover?.length) return;
    const C = 5, RC = 62, ci = Math.floor(x / C), cj = Math.floor(z / C), rc = Math.ceil(RC / C);
    const grass = this.cover.filter(c => c.grass), extra = this.cover.filter(c => !c.grass), cnt = new Map(this.cover.map(c => [c, 0]));
    const weeds = extra.filter(c => c.n.startsWith('weed')), flowers = extra.filter(c => !c.n.startsWith('weed'));
    const m4 = this._c4 || (this._c4 = new THREE.Matrix4()), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    const put = (c, px, py, pz, ry, s) => { const n = cnt.get(c); if (n >= c.cap) return; m4.compose(v.set(px, py, pz), q.setFromEuler(e.set(0, ry, 0)), sv.setScalar(s)); for (const im of c.meshes) im.setMatrixAt(n, m4); cnt.set(c, n + 1); };
    for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
      const cx = (i + 0.5) * C, cz = (j + 0.5) * C, dd = (cx - x) ** 2 + (cz - z) ** 2; if (dd > RC * RC) continue;
      const f = fbm(cx * 0.01 + 3, cz * 0.01, 2), h0 = this.gH(cx, cz);
      const dens = (0.6 + f * 0.9) * (1 - snowW(cx, cz, h0)) * (1 - ss(200, 250, h0) * 0.6);
      if (dens < 0.08) continue;
      const far = dd > 40 * 40 ? 0.55 : 1, nT = Math.round(dens * 9 * far);
      for (let t = 0; t < nT; t++) {
        const a = hash(i * 7 + t, j * 13 - t), b = hash(i * 11 - t, j * 5 + t * 3), px = (i + a) * C, pz = (j + b) * C;
        const dr = this.nearRoad(px, pz); if (dr < RW + 0.4) continue;
        const py = this.gH(px, pz); if (py < SEA_Y + 2.4 || lakeE(px, pz) < 1.1) continue;
        if (this.pads.length && this.onPadSoft(px, pz)) continue;
        const r3 = hash(i * 3 + t * 17, j * 19 + t);
        if (r3 < 0.08 && extra.length && dr > RW + 1.5) {   // цветы (одуванчики, герани, лютики) — пятнами на лугах, сорняки — у обочин
          const meadow = ss(0.5, 0.66, fbm(px * 0.02 + 40, pz * 0.02, 2)), L = dr < RW + 6 ? weeds : meadow > 0.3 ? flowers : weeds;
          if (L.length) put(L[Math.floor(r3 * 1000) % L.length], px, py - 0.03, pz, a * 6.28, 0.8 + b * 0.5);
          continue;
        }
        put(grass[Math.floor(r3 * 977) % grass.length], px, py - 0.04, pz, b * 6.28, (0.85 + a * 0.5) * (dr < RW + 3 ? 0.7 : 1));
      }
    }
    for (const c of this.cover) { const n = cnt.get(c); for (const im of c.meshes) { im.count = n; im.instanceMatrix.needsUpdate = true; } }
  }
  onPadSoft(x, z) { for (const p of this.pads) { if (!p.hard) continue; const dx = x - p.x, dz = z - p.z; if (dx * dx + dz * dz > p.R2) continue; const a = dx * p.c - dz * p.s, b = dx * p.s + dz * p.c; if (Math.abs(a) < p.w / 2 + 1 && Math.abs(b) < p.d / 2 + 1) return true; } return false; }

  // ---------- машины на дорогах мира ----------
  // едут по своей полосе (правостороннее движение), тормозят перед игроком; далеко уехавшие переставляются ближе
  initTraffic() {
    const types = Object.keys(NPC_SPECS).filter(k => NPC_SPECS[k][1] !== 'semi' && !/^C_/.test(k) && (!/^P_/.test(k) || MODELS.has('npc2'))); this.npcs = []; if (!this.traffic || !types.length) return;
    for (let i = 0; i < 14; i++) { const m = this.traffic.take(0, types[(i * 7 + 3) % types.length]); this.traffic.group.remove(m); this.group.add(m); m.visible = false; this.npcs.push({ mesh: m, ri: -1, k: 0, dir: 1, v: 0, vmax: 20, lane: 5.25, stop: 0 }); }
  }
  placeNpc(c, px, pz, far) {
    for (let tries = 0; tries < 30; tries++) {
      const a = rnd() * 6.28, d = rr(far ? 380 : 90, far ? 720 : 600), x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d, p = this.nearestSampleFast(x, z); if (!p) continue;
      const R = this.roads[p.ri], k = this.rs.indexOf(p) - R.i0;
      if (Math.hypot(p.x - px, p.z - pz) < (far ? 330 : 80)) continue;
      if (this.npcs.some(o => o !== c && o.ri === p.ri && Math.abs(o.k - k) * R.step < 60)) continue;
      const pass = R.name === 'Перевал Шашкихорн';
      Object.assign(c, { ri: p.ri, k, dir: rnd() < 0.5 ? 1 : -1, vmax: pass ? rr(9, 13) : rr(16, 25), lane: pass || rnd() < 0.7 ? 5.25 : 1.75, stop: 0 }); c.v = c.vmax; c.mesh.visible = true; return true;
    }
    c.mesh.visible = false; c.ri = -1; return false;
  }
  nearestSampleFast(x, z) { const C = 24, gi = Math.floor((x + HALF) / C), gj = Math.floor((z + HALF) / C); let b = null, bd = 1e18;
    for (let j = gj - 3; j <= gj + 3; j++) for (let i = gi - 3; i <= gi + 3; i++) { const L = this.rg.get(j * 1000 + i); if (!L) continue; for (const k of L) { const p = this.rs[k], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p; } } }
    return b; }
  stepTraffic(dt, px, pz, P) {
    const fx = P ? Math.sin(P.psi) : 0, fz = P ? Math.cos(P.psi) : 1;
    for (const c of this.npcs) {
      if (c.ri < 0 || Math.hypot(c.mesh.position.x - px, c.mesh.position.z - pz) > 900) { if (!this.placeNpc(c, px, pz, c.ri >= 0)) continue; }
      const R = this.roads[c.ri], m = c.mesh, d = m.userData;
      // впереди игрок — притормозить
      let want = c.vmax; c.stop = Math.max(0, c.stop - dt); if (c.stop > 0) want = 0;
      const p0 = this.rs[R.i0 + Math.max(0, Math.min(R.n, Math.round(c.k)))], hx = p0.tx * c.dir, hz = p0.tz * c.dir;
      const dx = px - m.position.x, dz = pz - m.position.z, ahead = dx * hx + dz * hz;
      if (ahead > 0 && ahead < 40 && Math.abs(-dx * hz + dz * hx) < 3.2) want = Math.min(want, Math.max(0, (ahead - 9) * 0.5) + (P ? Math.max(0, P.vx * (fx * hx + fz * hz)) : 0));
      // и другие машины тоже
      for (const o of this.npcs) if (o !== c && o.ri === c.ri && o.dir === c.dir && o.lane === c.lane) { const g = (o.k - c.k) * c.dir * R.step; if (g > 0 && g < 35) want = Math.min(want, o.v * 0.9 + Math.max(0, g - 12) * 0.4); }
      // в повороте — медленнее
      want = Math.min(want, 9 + 10 / Math.max(0.15, Math.abs(p0.k)));
      c.v += Math.max(-9 * dt, Math.min(3 * dt, want - c.v)); c.brk = want < c.v - 0.5;
      c.k += c.dir * c.v * dt / R.step;
      if (R.closed) c.k = (c.k + R.n) % R.n;
      else if (c.k < 0 || c.k > R.n) { c.dir = -c.dir; c.k = Math.max(0, Math.min(R.n, c.k)); }
      const i = Math.floor(c.k), t = c.k - i, a = this.rs[R.i0 + Math.min(R.n, i)], b = this.rs[R.i0 + Math.min(R.n, i + 1)];
      const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t, tl = Math.hypot(tx, tz) || 1, ux = tx / tl * c.dir, uz = tz / tl * c.dir;
      const off = c.lane;
      // правая сторона по ходу: (−uz, ux)
      m.position.set(a.x + (b.x - a.x) * t - uz * off, a.y + (b.y - a.y) * t + 0.02, a.z + (b.z - a.z) * t + ux * off);
      const grade = (b.y - a.y) / R.step * c.dir;
      m.rotation.set(-Math.atan(grade), Math.atan2(ux, uz), 0);
      for (const w of d.wheels || []) w.spin.rotation.x += Math.min(0.32, c.v * dt / (d.R || 0.33));
      const br = d.brake; if (br) { if (br.isSpriteMaterial) br.opacity = c.brk ? 1 : 0.12; else br.emissiveIntensity = c.brk ? 6 : 1; }
    }
  }

  // ---------- игра ----------
  show(v) { this.group.visible = v; }
  // карта: показать всё сразу (дальние постройки не прятать)
  mapMode(on) { this.mapOn = on; if (on) for (const b of this.big) b.o.visible = true; else this.lastB = null; }
  // точка старта: свободное место на стоянке пристани, носом к озеру
  spawn(P) { const m = this.marina || { x: 0, z: 0 }, x = m.x - 24 + 3 * 6.4, z = m.z + 8.2; P.u = -x; P.s = z; P.psi = 0; }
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
  // столкновения с деревьями, камнями, домами, машинами и краем карты; возвращает силу удара
  collide(P, len, wid) {
    let x = -P.u, z = P.s, hit = 0;
    const fx = Math.sin(P.psi), fz = Math.cos(P.psi), rad = wid * 0.5;
    let Vx = P.vx * fx + P.vy * Math.cos(P.psi), Vz = P.vx * fz - P.vy * Math.sin(P.psi);
    const push = (nx, nz, pen) => { x += nx * pen; z += nz * pen; const vn = Vx * nx + Vz * nz; if (vn < 0) { hit = Math.max(hit, -vn); Vx -= 1.25 * vn * nx; Vz -= 1.25 * vn * nz; Vx *= 0.85; Vz *= 0.85; } };
    for (const off of [len * 0.3, -len * 0.3]) {
      const cx = x + fx * off, cz = z + fz * off, gi = Math.floor((cx + HALF) / 32), gj = Math.floor((cz + HALF) / 32);
      for (let j = gj - 1; j <= gj + 1; j++) for (let i = gi - 1; i <= gi + 1; i++) { const L = this.cg.get(j * 1000 + i); if (!L) continue;
        for (const c of L) { const dx = cx - c.x, dz = cz - c.z, d = Math.hypot(dx, dz), m = c.r + rad; if (d < m && d > 1e-3) push(dx / d, dz / d, m - d); } }
      // машины на дорогах: два круга по длине кузова
      for (const c of this.npcs) { if (c.ri < 0) continue; const m = c.mesh, d0 = m.userData, ux = Math.sin(m.rotation.y), uz = Math.cos(m.rotation.y), cl = (d0.len || 4.6) * 0.27, r = (d0.wid || 1.9) * 0.5;
        for (const s of [cl, -cl]) { const ex = m.position.x + ux * s, ez = m.position.z + uz * s, dx = cx - ex, dz = cz - ez, d = Math.hypot(dx, dz), mm = r + rad; if (d < mm && d > 1e-3) { const h0 = hit; push(dx / d, dz / d, mm - d); if (hit > h0 + 1) { c.stop = 4; c.v *= 0.3; } } } }
    }
    const B = HALF - 40;
    if (x > B) push(-1, 0, x - B); if (x < -B) push(1, 0, -B - x); if (z > B) push(0, -1, z - B); if (z < -B) push(0, 1, -B - z);
    if (hit) { P.u = -x; P.s = z; P.vx = Vx * fx + Vz * fz; P.vy = Vx * Math.cos(P.psi) - Vz * Math.sin(P.psi); P.r *= 0.5; }
    return hit;
  }
  update(dt, t, x, z, P) {
    if (!this.built) return;
    if (!this.lastN || Math.hypot(x - this.lastN[0], z - this.lastN[1]) > 8) { this.lastN = [x, z]; this.refreshNear(x, z); }
    if (!this.lastC || Math.hypot(x - this.lastC[0], z - this.lastC[1]) > 4) { this.lastC = [x, z]; this.refreshCover(x, z); }
    if (!this.mapOn && (!this.lastB || Math.hypot(x - this.lastB[0], z - this.lastB[1]) > 50)) { this.lastB = [x, z]; for (const b of this.big) b.o.visible = Math.hypot(b.x - x, b.z - z) < b.far; }
    if (dt > 0) this.stepTraffic(Math.min(dt, 0.05), x, z, P);
    for (const f of this.anim) f(dt, t);
  }
}
