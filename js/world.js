// Открытый мир «Альпы»: 5 × 5 км. В центре горное озеро, на южном берегу пристань Зееберг — точка старта, где
// собираются машины. От озера расходятся долины с деревнями (шале, гастхаусы, пивоварня, сараи), пастбищами
// (заборы, коровы, рулоны сена), ельниками на склонах, снегом на вершинах. Восточную долину перегораживает
// скальный ригель с каменным акведуком — дорога идёт под его аркой. На север уходит серпантин перевала Шашкихорн.
// По дорогам ездят машины. Модели — из интернета (Sketchfab CC BY / CC BY-NC, Poly Haven CC0), см. подвал страницы.
// Ездить можно где угодно. Машина живёт в координатах x = −u, z = s, поэтому та же физика работает без изменений.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEA_Y, WIND } from './road.js';
import { PHOTO, TEX } from './textures.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { NPC_SPECS, MODELS } from './cars.js';
import { fogHook } from './sky.js';

export const HALF = 3456;
const N = 1024, CELL = 2 * HALF / N, NV = N + 1, RW = 10.75, TILE = 128;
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
  [[560, 380, 5, 200], [1200, 300, 14, 180], [1800, 100, 28, 200], [2350, -100, 48, 160], [2900, -100, 52, 170]],                          // западная (для водителя: x растёт влево)
  [[-560, 400, 5, 200], [-1150, 480, 12, 170], [-1700, 300, 24, 190], [-2350, 200, 42, 160], [-2900, 200, 45, 170]],                       // восточная (с акведуком)
  [[0, 0, 4, 220], [80, -700, 10, 200], [-120, -1400, 20, 220], [80, -2350, 38, 180], [40, -2760, 7, 200]],                              // южная
  [[60, -480, 8, 160], [700, -650, 15, 180], [1300, -900, 22, 240], [1900, -1500, 34, 200], [2300, -2200, 50, 160], [2520, -2770, 9, 160]], // юго-восточная
  [[-60, -900, 12, 160], [-800, -1050, 18, 200], [-1350, -1250, 24, 260], [-1900, -1700, 34, 200], [-2300, -2250, 48, 160], [-2470, -2770, 9, 160]], // юго-западная
  [[1800, 100, 28, 150], [1750, -400, 40, 150], [1350, -880, 22, 150]],                                           // перемычка
  [[-1700, 300, 24, 140], [-1950, -500, 48, 140], [-1780, -1560, 30, 140]],                                       // лесная
  [[600, 720, 8, 200], [760, 1050, 60, 200], [900, 1400, 140, 210], [1000, 1750, 215, 220], [1050, 1950, 235, 200]], // перевал
  // новые края карты
  [[-3500, -2790, 6, 170], [-2470, -2775, 7, 170], [-1600, -2810, 6, 170], [-800, -2785, 6, 180], [40, -2765, 6, 220], [800, -2795, 6, 180], [1600, -2815, 6, 170], [2520, -2775, 7, 170], [3500, -2785, 6, 170]], // побережье
  [[3000, -2770, 8, 170], [2960, -1500, 30, 170], [2900, -100, 52, 190], [2990, 700, 62, 300], [2950, 1700, 120, 180], [2850, 2300, 170, 170], [2650, 2700, 200, 170]], // трасса и городок
  [[2650, 2700, 200, 170], [2000, 2950, 208, 180], [1250, 2920, 214, 260]],                                    // к курорту с запада
  [[1050, 1950, 235, 200], [1080, 2400, 224, 220], [1180, 2900, 214, 300]],                                     // спуск с перевала к курорту
  [[-3000, -2770, 8, 170], [-2960, -1400, 28, 200], [-2920, -700, 36, 260], [-2900, 200, 45, 220], [-2930, 1250, 80, 200], [-2750, 2100, 130, 170]], // осенний лес
];
const VAL = VDEF.map((P, vi) => { const K = vi < 7 ? 1.35 : 1; return P.slice(1).map((b, i) => { const a = P[i], dx = b[0] - a[0], dz = b[1] - a[1]; return { ax: a[0], az: a[1], dx, dz, L2: dx * dx + dz * dz, ha: a[2], hb: b[2], wa: a[3] * K, wb: b[3] * K }; }); });   // долины шире — просторнее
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
    if (Math.abs(a) < 80 && Math.abs(l) < 650) { if (BR.y === null) BR.y = nat(BR.rx, BR.rz, true) - 0.4; h = Math.max(h, BR.y + barP(l) * (1 - ss(14, 75, Math.abs(a))) * (1 - ss(170, 560, Math.abs(l)))); }   // ригель только поперёк своей долины
  }
  h += ss(HALF - 280, HALF - 20, Math.max(Math.abs(x), z)) * 260;   // край карты — стена гор (на юге — море)
  // море на юге: у берега — пляж в долинах, обрывы там, где к воде выходят горы
  const dc = coastZ(x) - z;
  if (dc > -110) { const t = ss(-110, 0, dc), tgt = dc > 0 ? SEA_Y - 1.2 - 20 * ss(0, 420, dc) : SEA_Y + 0.25 - dc * 0.045; h = h + (Math.min(h, tgt) - h) * t; }
  return h;
}
const PASS_TOP = [1050, 1950], RES = [1180, 2930];
// береговая линия моря (z), к югу от неё — вода
export const coastZ = x => -2960 + 70 * Math.sin(x * 0.0019 + 0.7) + 32 * Math.sin(x * 0.0061 + 2);
// осенняя часть карты (восток)
const autW = (x, z) => 1 - ss(-2750, -2250, x + 60 * Math.sin(z * 0.003));
const snowW = (x, z, h) => ss(300, 350, h + (fbm(x * 0.01, z * 0.01, 2) - 0.5) * 60 + 125 * (1 - ss(300, 820, Math.hypot(x - PASS_TOP[0], z - PASS_TOP[1]))) + 175 * (1 - ss(600, 1150, Math.hypot(x - RES[0], z - RES[1]))));   // у перевала и у курорта — снег   // у перевала — снежное плато
const treeLine = (h, f) => 1 - ss(225, 290, h + (f - 0.5) * 50);

// деревни: центр, радиус, главные здания
const VIL = [
  { x: 0, z: 25, r: 175, name: 'Зееберг', hall: [] },
  { x: 1300, z: -900, r: 330, name: 'Обердорф', hall: ['townhouse', 'gasthaus'] },
  { x: -1350, z: -1250, r: 320, name: 'Шашкенталь', hall: ['gasthaus'] },
  { x: 1480, z: 215, r: 230, name: 'Альпенхоф', hall: [] },
  { x: -960, z: 455, r: 210, name: 'Вестфельд', hall: ['townhouse'] },
  { x: 2990, z: 700, r: 400, name: 'Шашкштадт', hall: [], town: true },                    // альпийский городок у трассы
  { x: 40, z: -2800, r: 330, name: 'Хафенбург', hall: ['gasthaus', 'townhouse'], coast: true }, // портовый городок
  { x: 1220, z: 2920, r: 320, name: 'Шашки-Альп', hall: [], resort: true },                 // горнолыжный курорт
  { x: -2920, z: -700, r: 260, name: 'Лаубах', hall: ['gasthaus'] },                        // деревня в осеннем лесу
  { x: -2930, z: 1250, r: 170, name: 'Хинтерхоф', hall: [] },
  { x: -1600, z: -2810, r: 190, name: 'Штранддорф', hall: [], coast: true },
  { x: 1650, z: -2815, r: 180, name: 'Зонненхоф', hall: [], coast: true },
  { x: 2960, z: -1500, r: 170, name: 'Мюленталь', hall: [] },
  { x: -2950, z: -2000, r: 150, name: 'Эльсбах', hall: [] },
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
  for (let s = 110, k = 0; s < L - 130; s += 150, k++) { const sd = k % 2 ? 1 : -1; for (const ds of [-52, 0, 52]) { const [x, z, nx, nz] = at(s + ds); const w = ds ? 112 : 138; serp.push([x + nx * sd * w, z + nz * sd * w]); } }   // широкие шпильки (радиус ~55 м)
  serp.push(at(L - 40).slice(0, 2), at(L).slice(0, 2), [1062, 2150], [1080, 2400], [1125, 2650], [1190, 2860], [1250, 2905]);   // за перевалом — спуск к курорту
  const line = (a, b, ts) => ts.map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  const defs = [
    { pts: ring, closed: true, name: 'Озёрное кольцо' },
    { pts: [[0, -32], [10, -250], [60, -700], [10, -1050], [-110, -1400], [-60, -1850], [70, -2270], [55, -2560], [40, -2765]], name: 'Южное шоссе' },
    { pts: [[789, 420], [1000, 340], [1200, 300], [1500, 215], [1800, 100], [2050, 10], [2270, -70], [2600, -95], [2900, -100]], name: 'Западная долина' },
    { pts: [[-761, 420], [-950, 450], ...line(BR.a, BR.b, [0, 0.25, 0.4, 0.5, 0.6, 0.75, 1]), [-2000, 260], [-2270, 210], [-2600, 205], [-2900, 200]], name: 'Восточная долина' },
    { pts: [[34, -470], [400, -560], [700, -650], [1000, -760], [1300, -900], [1600, -1200], [1900, -1500], [2100, -1850], [2260, -2230], [2420, -2520], [2520, -2775]], name: 'Обердорфская' },
    { pts: [[31, -900], [-400, -980], [-800, -1050], [-1100, -1150], [-1350, -1250], [-1650, -1450], [-1900, -1700], [-2260, -2220], [-2400, -2520], [-2470, -2775]], name: 'Луговая' },
    { pts: [[1800, 100], [1790, -150], [1750, -400], [1560, -650], [1330, -880]], name: 'Горная перемычка' },
    { pts: [[-1700, 300], [-1850, -100], [-1950, -500], [-1880, -1000], [-1775, -1560]], name: 'Лесная дорога' },
    { pts: serp, name: 'Перевал Шашкихорн' },
    { pts: [[-3330, -2795], [-3000, -2775], [-2470, -2775], [-1600, -2810], [-800, -2785], [40, -2765], [800, -2795], [1600, -2815], [2520, -2775], [3000, -2775], [3330, -2790]], name: 'Прибрежное шоссе' },
    { pts: [[3000, -2775], [3005, -2300], [2985, -1900], [2960, -1500], [2935, -800], [2900, -100], [2930, 350]], name: 'Автобан А1', w: 16 },   // автобан: 3 + 3 полосы, разделитель, отбойники
    { pts: [[2930, 350], [2990, 700], [2975, 1100], [2950, 1700], [2880, 2200], [2780, 2550], [2620, 2730], [2300, 2880], [2000, 2950], [1650, 2950], [1330, 2930]], name: 'Трасса Шашки' },
    { pts: [[-3000, -2775], [-3005, -2300], [-2950, -2000], [-2960, -1400], [-2920, -700], [-2900, 200], [-2925, 800], [-2930, 1250], [-2850, 1750], [-2750, 2100]], name: 'Осенняя дорога' },
    { pts: [[2990, 700], [3120, 706], [3260, 700]], name: 'Кирхгассе' },
    { pts: [[2930, 350], [3080, 362], [3210, 335]], name: 'Марктштрассе' },
    { pts: [[2975, 1100], [2810, 1090], [2660, 1060]], name: 'Бергвег' },
  ];
  return [...defs, ...junctionLinks(defs)];
}
// плавные съезды на перекрёстках: где дорога упирается в другую под углом, добавляем дугу-«съезд» в каждую сторону
function junctionLinks(defs) {
  const cv = defs.map(d => { const c = new THREE.CatmullRomCurve3(d.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), !!d.closed, 'centripetal'); return c.getSpacedPoints(Math.max(8, Math.round(c.getLength() / 3))); });
  const out = [];
  defs.forEach((d, di) => { if (d.closed) return; const P = cv[di];
    for (const end of [0, 1]) { const J0 = end ? P[P.length - 1] : P[0], B = end ? P[P.length - 12] : P[11];
      let best = null, bd = 15; cv.forEach((Q, qi) => { if (qi === di) return; for (let i = 1; i < Q.length - 1; i++) { const dd = Math.hypot(Q[i].x - J0.x, Q[i].z - J0.z); if (dd < bd) { bd = dd; best = [Q, i]; } } });
      if (!best) continue;
      const [Q, i] = best, J = Q[i], tl = Math.hypot(Q[i + 1].x - Q[i - 1].x, Q[i + 1].z - Q[i - 1].z), tx = (Q[i + 1].x - Q[i - 1].x) / tl, tz = (Q[i + 1].z - Q[i - 1].z) / tl;
      const bl = Math.hypot(B.x - J.x, B.z - J.z), bx = (B.x - J.x) / bl, bz = (B.z - J.z) / bl;
      for (const sd of [1, -1]) { const dx = tx * sd, dz = tz * sd, c = dx * bx + dz * bz; if (c > 0.82 || c < -0.55) continue;   // и так плавно / почти разворот
        const th = Math.acos(Math.max(-1, Math.min(1, c))), R = 50 * Math.max(1, 1 + (th - Math.PI / 2) / (Math.PI / 6)), S = [J.x - dx * R, J.z - dz * R], E = [J.x + bx * R, J.z + bz * R], pts = [[S[0] - dx * 14, S[1] - dz * 14]];
        for (let k = 0; k <= 6; k++) { const u = k / 6; pts.push([(1 - u) ** 2 * S[0] + 2 * u * (1 - u) * J.x + u * u * E[0], (1 - u) ** 2 * S[1] + 2 * u * (1 - u) * J.z + u * u * E[1]]); }
        pts.push([E[0] + bx * 14, E[1] + bz * 14]); out.push({ pts, name: '', link: true }); } } });
  return out;
}

// стоянка пристани: два ряда по 18 мест (2,7 × 5,4 м) вдоль проезда 7,2 м, посередине и по краям — островки
const makeLot = (MX, MZ) => { const bw = 2.7, bd = 5.4, ais = 7.2, blocks = [[MX - 27, MX - 2.7], [MX + 2.7, MX + 27]];
  return { w: 70, d: 19.2, bw, bd, ais, blk1: 27, blocks,
    bays: () => { const B = []; for (const row of [1, -1]) for (const [xa] of blocks) for (let k = 0; k < 9; k++) B.push({ x: xa + (k + 0.5) * bw, z: MZ + row * (ais / 2 + bd / 2), row }); return B; },
    spawn: () => ({ x: MX + 2.7 + 3.5 * bw, z: MZ + ais / 2 + bd / 2 }) }; };
// асфальт: зерно, светлый щебень, пятна заплаток; draw — разметка поверх
function asphaltCanvas(W, H, draw) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const im = g.createImageData(W, H), d = im.data;
  for (let i = 0; i < W * H; i++) { const r = Math.random(), v = 66 + (r - 0.5) * 30 + (r > 0.985 ? 55 : 0) + (r < 0.01 ? -25 : 0); d[i * 4] = v; d[i * 4 + 1] = v + 1; d[i * 4 + 2] = v + 4; d[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  for (let k = 0; k < (W * H) / 9000; k++) { const x = Math.random() * W, y = Math.random() * H, r = 20 + Math.random() * 120, gr = g.createRadialGradient(x, y, 0, x, y, r), a = Math.random() < 0.5 ? 'rgba(20,20,24,' : 'rgba(120,118,112,';
    gr.addColorStop(0, a + (0.05 + Math.random() * 0.08) + ')'); gr.addColorStop(1, a + '0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  draw(g, W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// холст → текстура
const cTex = (W, H, draw, rep = true) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); draw(g, W, H);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
// брусчатка: ряды гранитных камней со швами, плитка 4 × 4 м
const cobbleTex = () => cTex(512, 512, (g, W) => { g.fillStyle = '#5d5953'; g.fillRect(0, 0, W, W); const n = 16, s = W / n;
  for (let r = 0; r < n; r++) for (let c = -1; c < n; c++) { const x = c * s + (r % 2) * s / 2 + (Math.random() - 0.5) * 3, y = r * s + (Math.random() - 0.5) * 2, v = 120 + Math.random() * 50, t = Math.random() * 14 - 7;
    g.fillStyle = `rgb(${v + t},${v - 4 + t * 0.6},${v - 12})`; g.beginPath(); g.roundRect(x + 2, y + 2, s - 4 + (Math.random() - 0.5) * 3, s - 4, 6); g.fill();
    const gr = g.createLinearGradient(x, y, x, y + s); gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)'); g.fillStyle = gr; g.fill(); }
  for (let i = 0; i < 7000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.08})`; g.fillRect(Math.random() * W, Math.random() * W, 2, 2); } });
// штукатурка: светлая, с лёгкими разводами
const plasterTex = hex => cTex(256, 256, (g, W) => { g.fillStyle = hex; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 60; i++) { const x = Math.random() * W, y = Math.random() * W, r = 10 + Math.random() * 50, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${Math.random() < 0.5 ? '90,80,60' : '255,255,250'},0.06)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * W, Math.random() * W, 1, 1); } });
// черепица: ряды волной
const roofTex = hex => cTex(256, 256, (g, W) => { g.fillStyle = hex; g.fillRect(0, 0, W, W); const rows = 16, h = W / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < 12; c++) { const x = c * W / 12 + (r % 2) * W / 24, y = r * h, v = Math.random() * 0.25; g.fillStyle = `rgba(0,0,0,${0.12 + v})`; g.fillRect(x, y + h - 3, W / 12, 3); g.fillStyle = `rgba(255,220,200,${v * 0.25})`; g.fillRect(x + 2, y, W / 12 - 4, h - 4); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y, 1.5, h); } });
// циферблат
const clockTex = () => cTex(256, 256, (g, W) => { g.fillStyle = '#f2ece0'; g.fillRect(0, 0, W, W); g.translate(W / 2, W / 2); g.fillStyle = '#1b2a44'; g.beginPath(); g.arc(0, 0, 110, 0, 7); g.fill();
  g.strokeStyle = '#e3c26a'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 104, 0, 7); g.stroke(); g.fillStyle = '#e3c26a';
  for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * Math.PI / 6); g.fillRect(-4, -98, 8, 20); g.restore(); }
  g.lineCap = 'round'; g.strokeStyle = '#e3c26a'; g.lineWidth = 9; g.beginPath(); g.moveTo(0, 0); g.lineTo(38, -42); g.stroke(); g.lineWidth = 6; g.beginPath(); g.moveTo(0, 0); g.lineTo(-10, -84); g.stroke(); }, false);
// полосатая ткань зонтика
const stripeTex = col => cTex(256, 32, (g, W, H) => { for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? '#f5f2ea' : col; g.fillRect(i * W / 12, 0, W / 12 + 1, H); } }, false);
// автобан: поперёк 32 м (32 px/м), вдоль 18 м — период пунктира 6 м штрих / 12 м разрыв; посередине — полоса под разделителем
function mwayTex() {
  const W = 1024, H = 576, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data, X = m => 512 + m * 32;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 4, m = Math.abs((i - 512) / 32), r = Math.random();
    let v = 46 + (r - 0.5) * 16 + (r > 0.94 ? 10 + Math.random() * 20 : 0) - (r < 0.03 ? 10 : 0);
    if (m < 1.2) v += 26; else if (m > 12.3) v += 6;   // светлее бетон у разделителя, обочина — другой асфальт
    for (const lc of [3, 6.6, 10.2]) for (const t of [-0.9, 0.9]) { const q = Math.abs(m - lc - t); if (q < 0.35) v -= 7 * (1 - q / 0.35); }   // накатанная колея
    d[k] = v; d[k + 1] = v + 1; d[k + 2] = v + 3; d[k + 3] = 255; }
  g.putImageData(im, 0, 0);
  for (let k = 0; k < 30; k++) { const x = Math.random() * W, y = Math.random() * H, r = 30 + Math.random() * 90, gr = g.createRadialGradient(x, y, 0, x, y, r), a = Math.random() < 0.5 ? 'rgba(10,10,12,' : 'rgba(90,90,86,';
    gr.addColorStop(0, a + '0.09)'); gr.addColorStop(1, a + '0)'); g.fillStyle = gr; for (const oy of [-H, 0, H]) g.fillRect(x - r, y - r + oy, r * 2, r * 2); }
  const paint = (x0, x1, y0, y1) => { g.fillStyle = 'rgba(236,236,230,0.92)'; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.fillStyle = 'rgba(40,40,40,0.18)'; for (let i = 0; i < (x1 - x0) * (y1 - y0) / 40; i++) g.fillRect(x0 + Math.random() * (x1 - x0), y0 + Math.random() * (y1 - y0), 1.5, 1.5); };
  for (const sd of [-1, 1]) {
    const L = (a, b) => [Math.min(X(a * sd), X(b * sd)), Math.max(X(a * sd), X(b * sd))];
    { const [a, b] = L(1.2, 1.45); paint(a, b, 0, H); }      // сплошная у разделителя
    { const [a, b] = L(12.0, 12.3); paint(a, b, 0, H); }     // сплошная у обочины (широкая)
    for (const m of [4.8, 8.4]) { const [a, b] = L(m - 0.08, m + 0.08); paint(a, b, 0, H / 3); }   // пунктир 6 м
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// асфальт съездов: тон как у дорожного полотна, зерно и щебень, плитка 8 × 8 м
function linkTex() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), im = g.createImageData(S, S), d = im.data;
  for (let i = 0; i < S * S; i++) { const r = Math.random(); let v = 44 + (Math.random() - 0.5) * 16; if (r < 0.06) v += 8 + Math.random() * 22; else if (r < 0.1) v -= 10 + Math.random() * 8; d[i * 4] = v; d[i * 4 + 1] = v + 1; d[i * 4 + 2] = v + 3; d[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  for (let i = 0; i < 2600; i++) { const v = 58 + Math.random() * 34 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 5},0.55)`; const z = 1.2 + Math.random() * 1.8; g.fillRect(Math.random() * S, Math.random() * S, z, z); }
  for (let k = 0; k < 40; k++) { const x = Math.random() * S, y = Math.random() * S, r = 30 + Math.random() * 90, gr = g.createRadialGradient(x, y, 0, x, y, r), a = Math.random() < 0.5 ? 'rgba(10,10,12,' : 'rgba(80,80,78,';
    gr.addColorStop(0, a + '0.1)'); gr.addColorStop(1, a + '0)'); g.fillStyle = gr; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) g.fillRect(x - r + ox, y - r + oy, r * 2, r * 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// поля: ряды культур (вдоль u), тайл 9 × 9 м
function fieldTex(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const P = { wheat: ['#a88f4e', '#8a7038', '#c4aa6a'], rape: ['#a39a3e', '#66703a', '#b9ae55'], plow: ['#5a4332', '#3d2c20', '#735845'], young: ['#5a4634', '#557c33', '#71964a'] }[kind];
  g.fillStyle = P[0]; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 16) { g.fillStyle = P[1]; g.globalAlpha = kind === 'young' ? 1 : 0.55; g.fillRect(0, y, 512, kind === 'young' ? 9 : 5); }
  if (kind === 'young') { g.globalAlpha = 1; for (let y = 3; y < 512; y += 16) for (let x = 0; x < 512; x += 3) { g.fillStyle = Math.random() < 0.5 ? P[1] : P[2]; g.fillRect(x, y + Math.random() * 3, 2, 2 + Math.random() * 3); } }
  g.globalAlpha = 1; for (let k = 0; k < 14000; k++) { g.fillStyle = Math.random() < 0.5 ? P[2] : P[1]; g.globalAlpha = 0.25 + Math.random() * 0.4; g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 2 + Math.random() * 5); }
  g.globalAlpha = 1; for (let k = 0; k < 10; k++) { const x = Math.random() * 512, y = Math.random() * 512, r = 60 + Math.random() * 140, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${Math.random() < 0.5 ? '40,35,20' : '255,250,220'},0.12)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 512, 512); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
// доски лодки: краска полосами, тёмные швы, потёртости
function boatTex(paint, stripe) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = paint; g.fillRect(0, 0, 512, 256); g.fillStyle = stripe; g.fillRect(0, 0, 512, 34);
  for (let y = 34; y < 256; y += 32) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y, 512, 2); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, y + 2, 512, 2); }
  for (let k = 0; k < 2600; k++) { g.fillStyle = Math.random() < 0.5 ? `rgba(60,40,25,${Math.random() * 0.25})` : `rgba(255,255,255,${Math.random() * 0.12})`; g.fillRect(Math.random() * 512, Math.random() * 256, 2 + Math.random() * 14, 1 + Math.random() * 2); }
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0.75, 'rgba(40,50,30,0)'); gr.addColorStop(1, 'rgba(40,50,30,0.55)'); g.fillStyle = gr; g.fillRect(0, 0, 512, 256);   // ватерлиния с налётом
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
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
    for (const k of L) { const p = this.rs[k], dx = x - p.x, dz = z - p.z, along = dx * p.tx + dz * p.tz; const d = (Math.abs(along) < 2 ? Math.abs(dx * p.tz - dz * p.tx) : Math.hypot(dx, dz)) - (p.w - RW); if (d < best) best = d; }   // у широкой дороги — от края, приведённого к обычной ширине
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
    this.buildLake();
    this.buildSea();
    this.events = [];
    this.buildSites();
    this.buildExtra();
    this.buildMotorway();
    this.buildFields();
    this.buildFalls();
    this.buildDecor();
    this.buildCover();
    this.buildMap();
    this.initTraffic();
    this.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
    this.ms = performance.now() - t0;
  }
  buildRoads() {
    const M = this.road.M, ribbons = [], links = [], mways = []; this.rs = []; this.rg = new Map(); this.lines = [];
    this.roads = [];
    roadDefs().forEach((def, ri) => {
      const curve = new THREE.CatmullRomCurve3(def.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), !!def.closed, 'centripetal');
      const len = curve.getLength(), n = Math.max(8, Math.round(len / 3)), pts = curve.getSpacedPoints(n);
      this.roads.push({ i0: this.rs.length, n, closed: !!def.closed, name: def.name, len, step: len / n, link: !!def.link, w: def.w || 0 });
      const pos = [], uv = [], lsp = [], idx = [], line = [], W0 = def.link ? 8 : RW;
      // ширина: у автобана к концам сужается до обычной дороги (полосы «уходят», разметка обрезается, а не сжимается)
      const wAt = i => def.w ? RW + (def.w - RW) * ss(30, 170, Math.min(i, n - i) * len / n) : W0;
      // высота ленты над землёй: основные дороги сверху, концы примыканий (Т-перекрёстки) чуть ниже, съезды — ещё ниже
      const lift = i => def.link ? 0.015 : !def.closed && Math.min(i, n - i) * len / n < 30 ? 0.03 : 0.045;
      for (let i = 0; i <= n; i++) {
        const p = pts[i], q = pts[Math.min(n, i + 1)], o = pts[Math.max(0, i - 1)], tx0 = q.x - o.x, tz0 = q.z - o.z, tl = Math.hypot(tx0, tz0) || 1, tx = tx0 / tl, tz = tz0 / tl;
        const rx = -tz, rz = tx;      // вправо, как у трассы
        const W = wAt(i);
        for (const [u, tu] of [[-W, 0], [W, 1]]) { const x = p.x + rx * u, z = p.z + rz * u; pos.push(x, this.hR(x, z) + lift(i), z); if (def.link) uv.push(x / 8, z / 8); else if (def.w) uv.push(0.5 + u / 32, i * len / n / 18); else uv.push(tu, i * 3 / 24); lsp.push(0); }   // съезды — под основной дорогой, без разметки
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
        const s = { x: p.x, z: p.z, tx, tz, ri, y: this.hR(p.x, p.z) + lift(i), w: def.link ? RW : W }; const k = this.rs.length; this.rs.push(s);
        if (i % 4 === 0) line.push(p.x, p.z);
        const gr = 16 + s.w - RW; for (let gx = Math.floor((p.x - gr + HALF) / 24); gx <= Math.floor((p.x + gr + HALF) / 24); gx++) for (let gz = Math.floor((p.z - gr + HALF) / 24); gz <= Math.floor((p.z + gr + HALF) / 24); gz++) { const key = gz * 1000 + gx; let L = this.rg.get(key); if (!L) this.rg.set(key, L = []); L.push(k); }
      }
      // кривизна: на сколько повернула дорога за ±30 м
      const r0 = this.roads[ri];
      for (let i = 0; i <= n; i++) { const a = this.rs[r0.i0 + Math.max(0, i - 10)], b = this.rs[r0.i0 + Math.min(n, i + 10)]; this.rs[r0.i0 + i].k = (a.tx * b.tz - a.tz * b.tx); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('lampSp', new THREE.Float32BufferAttribute(lsp, 1)); g.setIndex(idx); g.computeVertexNormals();
      (def.link ? links : def.w ? mways : ribbons).push(g); this.lines.push({ pts: line, closed: !!def.closed, name: def.name, mw: !!def.w });
    });
    // земля под дорогой на 2 см ниже асфальта: сдвиг глубины, чтобы вдали асфальт не «мерцал» сквозь землю
    const rm = M.road.clone(); rm.onBeforeCompile = M.road.onBeforeCompile; rm.customProgramCacheKey = () => 'wroad'; rm.polygonOffset = true; rm.polygonOffsetFactor = -1; rm.polygonOffsetUnits = -4; rm.userData = M.road.userData;
    const m = new THREE.Mesh(mergeGeometries(ribbons), rm); m.receiveShadow = true; this.group.add(m);
    // съезды на перекрёстках: тот же асфальт без разметки, в мировых координатах (без растяжения)
    if (links.length) { const lt = linkTex(); lt.wrapS = lt.wrapT = THREE.RepeatWrapping;
      const lm = new THREE.MeshStandardMaterial({ map: lt, roughness: 0.93, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.3, 0.3), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
      lm.onBeforeCompile = sh => fogHook(sh); const lk = new THREE.Mesh(mergeGeometries(links.map(g => { g.deleteAttribute('lampSp'); return g; })), lm); lk.receiveShadow = true; this.group.add(lk); }
    // автобан: своя разметка (3 полосы в каждую сторону, сплошные по краям, пунктир 6 / 12 м)
    if (mways.length) { const mt = mwayTex(); mt.wrapT = THREE.RepeatWrapping; mt.wrapS = THREE.ClampToEdgeWrapping;
      const mm = new THREE.MeshStandardMaterial({ map: mt, roughness: 0.9, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.25, 0.25), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
      mm.onBeforeCompile = sh => fogHook(sh); const mk = new THREE.Mesh(mergeGeometries(mways.map(g => { g.deleteAttribute('lampSp'); return g; })), mm); mk.receiveShadow = true; this.group.add(mk); }
  }
  buildTerrain() {
    // расстояние каждой вершины до ближайшей дороги
    const dist = new Float32Array(NV * NV).fill(1e9), R = 56;
    for (const p of this.rs) {
      const ex = p.w - RW, rc = Math.ceil((R + ex) / CELL), ci = Math.round((p.x + HALF) / CELL), cj = Math.round((p.z + HALF) / CELL);
      for (let j = Math.max(0, cj - rc); j <= Math.min(N, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(N, ci + rc); i++) {
        const dx = -HALF + i * CELL - p.x, dz = -HALF + j * CELL - p.z, k = j * NV + i, d = Math.sqrt(dx * dx + dz * dz) - ex; if (d < dist[k]) dist[k] = d;
      }
    }
    // высоты: у дороги земля вровень с асфальтом (на 2 см ниже), дальше плавный откос к природному рельефу
    const H = this.H = new Float32Array(NV * NV), pad = new Float32Array(NV * NV);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * NV + i, d = dist[k];
      let h = nat(x, z);
      const [pw, py] = this.padAt(x, z); if (pw > 0) { h += (py - 0.12 - h) * pw; pad[k] = pw; }
      H[k] = d < 52 ? h + (this.hR(x, z) - 0.02 - h) * (1 - ss(RW + 9.6, 52, d)) : h;
    }
    this.dist = dist;
    // слои земли в вершинах: COL — скалы/снег/луг с камнями, EXT — пляжный песок, листва, осенний тон
    const COL = this.COL = new Uint8Array(NV * NV * 3), EXT = this.EXT = new Uint8Array(NV * NV * 3);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * NV + i, h = H[k];
      const n = fbm(x * 0.02, z * 0.02, 2), e = lakeE(x, z);
      const shore = e < 1.14 ? 1 - ss(1.06, 1.14, e) : 0, crag = ss(0.55, 0.72, fbm(x * 0.008 + 3, z * 0.008, 3)) * ss(230, 300, h) * 0.9;
      const shoulder = dist[k] < 18 ? (1 - ss(RW + 1, 18, dist[k])) * 0.6 : 0;
      const dc = coastZ(x) - z, beach = dc > -140 ? (1 - ss(-130, -60, dc + (n - 0.5) * 40)) * (1 - ss(5, 9, h - SEA_Y)) : 0;
      const aw = autW(x, z), f = fbm(x * 0.005 + 5, z * 0.005, 3), leaf = aw * ss(0.35, 0.55, f) * (1 - ss(150, 230, h)) * (1 - shoulder);
      COL[k * 3] = 255 * Math.max(ss(0.6, 0.95, pad[k]) * 0.8, shore * 0.85, crag);
      COL[k * 3 + 1] = 255 * snowW(x, z, h);
      COL[k * 3 + 2] = 255 * Math.min(1, Math.max(shoulder * 0.7, ss(215, 285, h) * 0.8 * (0.6 + n * 0.6), ss(0.62, 0.7, fbm(x * 0.006 + 9, z * 0.006, 2)) * 0.45)) * (1 - beach);
      EXT[k * 3] = 255 * beach; EXT[k * 3 + 1] = 255 * leaf; EXT[k * 3 + 2] = 255 * aw * (1 - ss(180, 260, h));
    }
    // плитки 128 × 128 клеток (864 м): вдали упрощённые (шаг 2, с «юбкой» от щелей), вблизи — подробные, строятся на ходу
    this.tmat = this.road.groundMat('world'); this.tiles = [];
    const T = TILE;
    for (let tj = 0; tj < N / T; tj++) for (let ti = 0; ti < N / T; ti++) {
      const t = { ti, tj, x0: -HALF + ti * T * CELL, z0: -HALF + tj * T * CELL, S: T * CELL, hi: null };
      t.lo = new THREE.Mesh(this.tileGeo(ti, tj, 2), this.tmat); t.lo.receiveShadow = true; this.group.add(t.lo); this.tiles.push(t);
    }
    this.refreshTiles(0, 0, 1e9);
  }
  // слой земли в ближайшей вершине: 0 — пляж, 1 — листва, 2 — осень
  extAt(x, z, c) { const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL); if (i < 0 || j < 0 || i > N || j > N) return 0; return this.EXT[(j * NV + i) * 3 + c] / 255; }
  // геометрия плитки: step — шаг по сетке высот (1 — полная подробность)
  tileGeo(ti, tj, step) {
    const T = TILE, n = T / step + 1, H = this.H, C = this.COL, E = this.EXT, skirt = step > 1;
    const cnt = n * n + (skirt ? 4 * n : 0), pos = new Float32Array(cnt * 3), nor = new Float32Array(cnt * 3), uv = new Float32Array(cnt * 2), col = new Float32Array(cnt * 3), ext = new Float32Array(cnt * 3), idx = [];
    const put = (v, i, j, dy) => { const x = -HALF + i * CELL, z = -HALF + j * CELL, k = j * NV + i;
      const hl = H[j * NV + Math.max(0, i - step)], hr = H[j * NV + Math.min(N, i + step)], hd = H[Math.max(0, j - step) * NV + i], hu = H[Math.min(N, j + step) * NV + i];
      const nx = hl - hr, nz = hd - hu, ny = 2 * CELL * step, nl = Math.hypot(nx, ny, nz);
      pos[v * 3] = x; pos[v * 3 + 1] = H[k] + dy; pos[v * 3 + 2] = z; nor[v * 3] = nx / nl; nor[v * 3 + 1] = ny / nl; nor[v * 3 + 2] = nz / nl; uv[v * 2] = x / 9; uv[v * 2 + 1] = z / 9;
      for (let c = 0; c < 3; c++) { col[v * 3 + c] = C[k * 3 + c] / 255; ext[v * 3 + c] = E[k * 3 + c] / 255; } };
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) put(a * n + b, ti * T + b * step, tj * T + a * step, 0);
    for (let a = 0; a < n - 1; a++) for (let b = 0; b < n - 1; b++) { const p = a * n + b; idx.push(p, p + n, p + 1, p + 1, p + n, p + n + 1); }
    if (skirt) { // «юбка»: край плитки опущен вниз на 6 м — закрывает щели между подробной и упрощённой плиткой
      const edges = [[0, 1, 0], [n - 1, 1, 0], [0, 0, 1], [n - 1, 0, 1]]; let v = n * n;
      for (const [fix, alongB] of edges) { const v0 = v; for (let q = 0; q < n; q++) { const a = alongB ? fix : q, b = alongB ? q : fix; put(v++, ti * T + b * step, tj * T + a * step, -6); }
        for (let q = 0; q < n - 1; q++) { const a1 = alongB ? fix * n + q : q * n + fix, a2 = alongB ? fix * n + q + 1 : (q + 1) * n + fix; idx.push(a1, v0 + q, a2, a2, v0 + q, v0 + q + 1, a1, a2, v0 + q, a2, v0 + q + 1, v0 + q); } } }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aExt', new THREE.BufferAttribute(ext, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
  }
  // подробные плитки вокруг точки: ближе 1700 м — строим, дальше 2200 м — убираем; max — сколько можно построить за раз
  refreshTiles(x, z, max = 3) {
    if (!this.tiles) return; let built = 0;
    const want = []; for (const t of this.tiles) { const dx = Math.max(t.x0 - x, 0, x - t.x0 - t.S), dz = Math.max(t.z0 - z, 0, z - t.z0 - t.S), d = Math.hypot(dx, dz); t.d = d;
      if (t.hi && d > 2200) { this.group.remove(t.hi); t.hi.geometry.dispose(); t.hi = null; t.lo.visible = true; }
      else if (!t.hi && d < 1700) want.push(t); }
    want.sort((a, b) => a.d - b.d);
    for (const t of want) { if (built >= max) break; built++; t.hi = new THREE.Mesh(this.tileGeo(t.ti, t.tj, 1), this.tmat); t.hi.receiveShadow = true; this.group.add(t.hi); t.lo.visible = false; }
    return want.length - built;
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
    for (const [g, m] of parts) { const lm = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, alphaTest: 0.5, side: THREE.DoubleSide, fog: false });
      if (m.userData.tint) { lm.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + m.userData.tint); }; lm.customProgramCacheKey = () => m.userData.tint; }
      sc.add(new THREE.Mesh(g, lm)); }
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
    const S = this.sites = { houses: [], barns: [], pastures: [], lamps: [], benches: [], props: [], picnic: [] };
    // ---- пристань Зееберг (старт): стоянка, гастхаус «Зеехоф», шале, причал ----
    const MY = Math.max(SEA_Y + 3.2, nat(-5, 6, true));
    this.marina = { y: MY, x: -5, z: 6 };
    this.addPad(-5, 6, 70, 30, 0, MY, true, 16); this.occ.push({ x: -5, z: 6, r: 36 });
    const gd = this.dims('gasthaus');
    if (gd) { const x = 56, z = 46; S.houses.push({ kind: 'gasthaus', x, z, y: MY + 0.3, ry: -Math.PI / 2, far: 2200 }); this.addPad(x, z, gd.max.z - gd.min.z + 6, gd.max.x - gd.min.x + 6, 0, MY + 0.3, false, 12); this.occ.push({ x, z, r: 16 }); }
    for (const [x, z, ry] of [[-66, 48, Math.PI * 0.9], [-104, 34, Math.PI * 1.05], [-140, 52, Math.PI * 0.95], [100, 22, Math.PI * 1.1]]) {
      const y = Math.max(SEA_Y + 3.4, nat(x, z, true)); S.houses.push({ kind: 'chalet', x, z, y, ry, far: 1600 }); this.addPad(x, z, 18, 17, ry, y, false, 10); this.occ.push({ x, z, r: 12 }); }
    // ---- деревни: главные здания у центра, дома вдоль дорог фасадом к дороге ----
    const near = (x, z) => { let b = null, bd = 1e18; for (const p of this.rs) { if (this.roads[p.ri].link) continue; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p; } } return b; };
    const put = (kind, p, off, far = 1500, extra = 4) => {
      const D = this.dims(kind); if (!D) return false;
      const back = D.max.z - D.min.z, wid = D.max.x - D.min.x, sgn = Math.sign(off), o = (p.w + extra + back / 2) * sgn + (off - sgn), [x, z] = this.side(p, o), r = Math.hypot(back, wid) / 2;
      if (!this.free(x, z, Math.min(back, wid) / 2) || !this.occFree(x, z, r) || lakeE(x, z) < 1.2) return false;
      const ry = Math.atan2(sgn * p.tz, -sgn * p.tx), y = this.hR(x, z);   // фасад (+z модели) к дороге
      S.houses.push({ kind, x, z, y, ry, far }); this.addPad(x, z, wid + 2, back + 2, ry, y, false, 10); this.occ.push({ x, z, r }); return { x, z, y, ry, back, sgn };
    };
    // ---- новые места: площадь городка с церковью, курорт, гавань, маяк, пляж, заправки ----
    const X = this.extra = { plazas: [], church: null, lifts: [], gas: [], terr: [], trees: [], umb: [], loung: [], lh: null, harbor: null, park: [] };
    // площадь Шашкштадта у Кирхгассе: брусчатка, фонтан, церковь, дома по сторонам, кафе
    { const ri = this.rid('Кирхгассе'), p = this.at(ri, 0.5), ux = p.tx, uz = p.tz, vx = -p.tz, vz = p.tx, w = 64, d = 46, off = RW + 2 + d / 2;
      const cx = p.x + vx * off, cz = p.z + vz * off, ry = Math.atan2(-uz, ux), y = this.hR(cx, cz) + 0.1;
      const L = (a, b) => [cx + ux * a + vx * b, cz + uz * a + vz * b];
      this.addPad(cx, cz, w, d, ry, y, true, 12); this.occ.push({ x: cx, z: cz, r: 40 }); X.plazas.push({ x: cx, z: cz, w, d, ry, kind: 'cobble' }); X.fountain = { x: cx, z: cz };
      const cl = 34, [chx, chz] = L(0, d / 2 + cl / 2 + 3);
      X.church = { x: chx, z: chz, y: this.hR(chx, chz), ry: Math.atan2(-vx, -vz) };   // фасад к площади
      this.addPad(chx, chz, 20, cl + 6, ry, X.church.y, false, 12); this.occ.push({ x: chx, z: chz, r: 22 });
      const td = this.dims('townhouse');
      if (td) { const tw = td.max.x - td.min.x, tb = td.max.z - td.min.z;
        for (const sd of [-1, 1]) for (const k of [-0.24, 0.26]) { const [x, z] = L(sd * (w / 2 + tb / 2 + 2), k * d), hy = this.hR(x, z), r = Math.atan2(-sd * ux, -sd * uz);
          S.houses.push({ kind: 'townhouse', x, z, y: hy, ry: r, far: 2000 }); this.addPad(x, z, tw + 2, tb + 2, r, hy, false, 8); this.occ.push({ x, z, r: Math.hypot(tw, tb) / 2 }); } }
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [x, z] = L(a * (w / 2 - 2), b * (d / 2 - 2)); S.lamps.push({ x, z, ry: 0 }); }
      for (const a of [-22, -11, 11, 22]) { const [x, z] = L(a, d / 2 - 4); X.trees.push({ x, z }); const [bx, bz] = L(a + 4, d / 2 - 6.5); S.benches.push({ x: bx, z: bz, ry: Math.atan2(cx - bx, cz - bz) }); }
      for (let i = 0; i < 8; i++) { const sd = i < 4 ? -1 : 1, [x, z] = L(sd * (w / 2 - 7), ((i % 4) - 1.5) * 8.5); X.terr.push({ x, z, ry: rnd() * 6.28 }); X.umb.push({ x, z, col: i % 5, cafe: true }); }
    }
    // курорт Шашки-Альп: площадь между концами дорог, отели, подъёмники на склон
    { const a = [1250, 2905], b = [1330, 2930], L0 = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L0, uz = (b[1] - a[1]) / L0, vx = -uz, vz = ux;
      const cx = (a[0] + b[0]) / 2 + vx * 6, cz = (a[1] + b[1]) / 2 + vz * 6, w = 150, d = 62, ry = Math.atan2(-uz, ux), y = this.hR(cx, cz) + 0.1;
      const L = (p, q) => [cx + ux * p + vx * q, cz + uz * p + vz * q];
      this.addPad(cx, cz, w, d, ry, y, true, 14); this.occ.push({ x: cx, z: cz, r: 70 }); X.plazas.push({ x: cx, z: cz, w, d, ry, kind: 'asphalt' });
      const gd = this.dims('gasthaus'), cd = this.dims('chalet');
      for (const [kind, p, D] of [['gasthaus', -44, gd], ['gasthaus', 40, gd], ['chalet', -88, cd], ['chalet', 86, cd]]) { if (!D) continue; const back = D.max.z - D.min.z, wd = D.max.x - D.min.x, [x, z] = L(p, d / 2 + back / 2 + 4), hy = this.hR(x, z), r = Math.atan2(-vx, -vz);
        S.houses.push({ kind, x, z, y: hy, ry: r, far: 2600 }); this.addPad(x, z, wd + 3, back + 3, r, hy, false, 10); this.occ.push({ x, z, r: Math.hypot(wd, back) / 2 }); }
      for (const [p, ang, len, kind] of [[-2, -0.22, 360, 'chair'], [64, 0.3, 330, 'gondola'], [-70, -0.55, 300, 'chair']]) { const [x, z] = L(p, d / 2 + 26), c = Math.cos(ang), s = Math.sin(ang), dx = vx * c + ux * s, dz = vz * c + uz * s;
        X.lifts.push({ x, z, dx, dz, L: Math.min(len, (HALF - 60 - z) / Math.max(0.3, dz)), kind }); this.noDecor.push({ x: x + dx * len / 2, z: z + dz * len / 2, r: len / 2 + 6 }); this.occ.push({ x, z, r: 9 }); }
      for (let k = -6; k <= 6; k++) { if (Math.abs(k) < 1) continue; const [x, z] = L(k * 5.5, -d / 2 + 7); X.park.push({ x, z, ry: Math.atan2(-vx, -vz) + (hash(k, 3) < 0.3 ? Math.PI : 0), y }); }
    }
    // гавань Хафенбурга: причал в море; маяк на мысу; пляж с зонтиками
    { const hx = 190; let z = -2790; while (z > -3150 && nat(hx, z) > SEA_Y + 0.6) z -= 2; X.harbor = { x: hx, z }; this.noDecor.push({ x: hx, z, r: 40 }); }
    { let best = null; for (let x = -1150; x <= -250; x += 25) { const zc = coastZ(x) + 22, h = nat(x, zc); if (h > SEA_Y + 3 && this.nearRoad(x, zc) > 40 && (!best || h > best.h)) best = { x, z: zc, h }; }
      if (best) { X.lh = best; this.noDecor.push({ x: best.x, z: best.z, r: 14 }); this.occ.push({ x: best.x, z: best.z, r: 10 }); } }
    for (let x = 430; x < 1350; x += 8.5) { if (rnd() < 0.38) continue; const z = coastZ(x) + 42 + rr(-5, 5), h = nat(x, z); if (h > SEA_Y + 4.5 || h < SEA_Y + 0.5 || this.nearRoad(x, z) < 30) continue;
      X.umb.push({ x, z, col: Math.floor(rnd() * 5) }); for (const sd of [-1, 1]) X.loung.push({ x: x + sd * 1.2, z: z - 1.9, ry: rr(-0.15, 0.15) }); }
    // заправки: на трассе в обе стороны и на побережье
    for (const [rn, t0, sd] of [['Автобан А1', 0.3, 1], ['Автобан А1', 0.62, -1], ['Трасса Шашки', 0.45, -1], ['Прибрежное шоссе', 0.37, 1]]) { const ri = this.rid(rn); if (ri < 0) continue;
      for (let tr = 0; tr < 16; tr++) { const p = this.at(ri, t0 + tr * 0.005); if (Math.abs(p.k) > 0.06) continue; const [fx, fz] = this.side(p, (p.w + 9) * sd); if (!this.occFree(fx, fz, 20)) continue;
        const h = put('gasstation', p, sd, 1800, 18); if (!h) continue; const ry = Math.atan2(-p.tz, p.tx); this.addPad(fx, fz, 44, 16, ry, this.hR(fx, fz) + 0.1, true, 8); this.occ.push({ x: fx, z: fz, r: 22 });
        X.plazas.push({ x: fx, z: fz, w: 44, d: 16, ry, kind: 'asphalt' }); for (const a of [-12, 4]) X.park.push({ x: fx + p.tx * a, z: fz + p.tz * a, ry: Math.atan2(p.tx, p.tz), y: this.hR(fx, fz) + 0.1 }); break; } }
    // остановки у центров деревень
    for (const v of VIL.slice(1)) { const p = near(v.x, v.z); if (!p) continue; const R = this.roads[p.ri], k0 = this.rs.indexOf(p) - R.i0;
      for (let tr = 0; tr < 10; tr++) { const q = this.rs[R.i0 + Math.max(0, Math.min(R.n, k0 + (tr % 2 ? 1 : -1) * (8 + tr * 6)))]; if (Math.abs(q.k) > 0.15) continue; if (put('busstop', q, tr % 4 < 2 ? 1 : -1, 900, 1.5)) break; } }
    for (const v of VIL) {
      if (v.hall.length) { const p = near(v.x, v.z); v.hall.forEach((k, i) => { for (let tries = 0; tries < 8; tries++) { const ri = p.ri, R = this.roads[ri], k0 = this.rs.indexOf(p) - R.i0 + (i ? 1 : -1) * (14 + tries * 9); const q = this.rs[R.i0 + Math.max(0, Math.min(R.n, k0))]; if (put(k, q, i % 2 ? -1 : 1, 2600, 6)) break; } }); }
      this.roads.forEach((R, ri) => {
        if ((R.name === 'Перевал Шашкихорн' && !v.resort) || R.link) return;
        let acc = [30, 50];
        for (let i = 0; i <= R.n; i++) { const p = this.rs[R.i0 + i], dc = Math.hypot(p.x - v.x, p.z - v.z); if (dc > v.r * 0.95 || Math.abs(p.k) > 0.3) continue;
          for (const sd of [0, 1]) { acc[sd] -= R.step; if (acc[sd] > 0) continue; acc[sd] = (v.town ? rr(22, 32) : rr(36, 56)) * (dc > v.r * 0.6 ? 1.4 : 1);
            const u = rnd(), kind = v.town ? (u < 0.5 ? 'townhouse' : u < 0.68 ? 'chalet' : u < 0.86 ? 'house_brick' : 'modern') : v.resort ? (u < 0.68 ? 'chalet' : u < 0.8 ? 'gasthaus' : 'house_wood')
              : v.coast ? (u < 0.3 ? 'chalet' : u < 0.58 ? 'house_brick' : u < 0.82 ? 'modern' : 'house_wood') : (u < 0.5 ? 'chalet' : u < 0.75 ? 'house_wood' : 'house_brick'), h = put(kind, p, sd ? 1 : -1, kind === 'gasthaus' || kind === 'townhouse' ? 2000 : 1500);
            if (h) {
              if (rnd() < (v.town || v.resort || v.coast ? 0 : 0.45)) { const [bx, bz] = this.side(p, (p.w + 8 + h.back + 10) * h.sgn); if (this.free(bx, bz, 7) && this.occFree(bx, bz, 8) && lakeE(bx, bz) > 1.2) { const by = this.hR(bx, bz), br = h.ry + rr(-0.3, 0.3); S.barns.push({ x: bx, z: bz, y: by, ry: br }); this.addPad(bx, bz, 13, 13, br, by, false, 8); this.occ.push({ x: bx, z: bz, r: 8 });
                for (let k = 0; k < 3; k++) { const a = rnd() * 6.28; S.props.push({ kind: rnd() < 0.6 ? 'barrel' : 'crate', x: bx + Math.cos(a) * 8.5, z: bz + Math.sin(a) * 8.5, ry: rnd() * 6.28 }); } } }
              if (rnd() < 0.35) { const [x, z] = this.side(p, (p.w + 3) * h.sgn); S.benches.push({ x, z, ry: h.ry + Math.PI }); }
            }
          }
        }
        // фонари вдоль улиц
        let la = 10, sd = 1;
        for (let i = 0; i <= R.n; i++) { const p = this.rs[R.i0 + i]; if (Math.hypot(p.x - v.x, p.z - v.z) > v.r * 0.85) continue; la -= R.step; if (la > 0) continue; la = 36; sd = -sd;
          const [x, z] = this.side(p, (p.w + 1.6) * sd); if (this.nearRoad(x, z) < RW + 1.2) continue; S.lamps.push({ x, z, ry: Math.atan2(sd * p.tz, -sd * p.tx) }); }
      });
    }
    // ---- поля: пшеница, рапс, пашня, всходы — лоскутами вдоль южных долин ----
    S.fields = [];
    for (const rn of ['Луговая', 'Южное шоссе', 'Обердорфская', 'Прибрежное шоссе', 'Трасса Шашки', 'Автобан А1']) {
      const ri = this.rid(rn), R = this.roads[ri]; let sd = 1;
      for (let d = 220; d < R.len - 150; d += rr(120, 200)) {
        const p = this.at(ri, d / R.len); sd = -sd; if (Math.abs(p.k) > 0.12) continue;
        const w = rr(110, 170), dd = rr(60, 95), [x, z] = this.side(p, (p.w + 7 + dd / 2) * sd), r = Math.hypot(w, dd) / 2;
        if (Math.hypot(x, z) < 400 || vilW(x, z) > 0.2) continue;
        let ok = this.occFree(x, z, r * 0.9), lo = 1e9, hi = -1e9;
        for (let a = -1; a <= 1; a += 0.25) for (let b = -1; b <= 1; b += 0.5) { const cx = x + p.tx * a * w / 2 - p.tz * b * dd / 2 * sd, cz = z + p.tz * a * w / 2 + p.tx * b * dd / 2 * sd, h = nat(cx, cz); lo = Math.min(lo, h); hi = Math.max(hi, h); if (Math.abs(b) === 1 && this.nearRoad(cx, cz) < RW + 3) ok = false; }
        if (hi - lo > 5) ok = false;   // только ровная долина, не склон
        if (!ok) continue;
        S.fields.push({ x, z, w, d: dd, tx: p.tx, tz: p.tz, sd, kind: ['wheat', 'wheat', 'rape', 'plow', 'young'][Math.floor(rnd() * 5)] }); this.occ.push({ x, z, r: r * 0.85 });
      }
    }
    // ---- пастбища вдоль долин: забор, коровы, рулоны сена ----
    for (const rn of ['Южное шоссе', 'Восточная долина', 'Западная долина', 'Обердорфская', 'Луговая', 'Озёрное кольцо', 'Лесная дорога', 'Осенняя дорога', 'Трасса Шашки', 'Автобан А1']) {
      const ri = this.rid(rn), R = this.roads[ri]; let sd = 1;
      for (let d = 160; d < R.len - 120; d += rr(170, 300)) {
        const p = this.at(ri, d / R.len); sd = -sd; if (Math.abs(p.k) > 0.15) continue;
        const w = rr(60, 90), dd = rr(38, 56), [x, z] = this.side(p, (p.w + 9 + dd / 2) * sd), r = Math.hypot(w, dd) / 2;
        if (Math.hypot(x - LAKE.x, z - LAKE.z) < 200 || lakeE(x, z) < 1.3 || Math.hypot(x - BR.x, z - BR.z) < 240 || Math.hypot(x, z) < 260) continue;
        let ok = this.occFree(x, z, r) && this.flat(x, z, r * 0.8);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1]]) { const cx = x + p.tx * a * w / 2 - p.tz * b * dd / 2 * sd, cz = z + p.tz * a * w / 2 + p.tx * b * dd / 2 * sd; if (this.nearRoad(cx, cz) < RW + 4) ok = false; }
        if (!ok) continue;
        S.pastures.push({ x, z, w, d: dd, tx: p.tx, tz: p.tz, sd }); this.occ.push({ x, z, r: r * 0.9 });
      }
    }
    // ---- лавки, столы и костровища: у озера и на перевале ----
    for (const [x, z] of [[-185, 70], [-215, 95], [150, 40], [175, 66]]) if (lakeE(x, z) > 1.12 && this.nearRoad(x, z) > RW + 6) S.picnic.push({ x, z, ry: rnd() * 6.28 });
    { const R = this.roads[this.rid('Перевал Шашкихорн')]; let ti = R.i0 + 4; for (let i = R.i0 + 4; i <= R.i0 + R.n; i++) if (this.rs[i].y > this.rs[ti].y) ti = i;   // верхняя точка перевала
      const e = this.rs[ti], q = this.rs[ti - 4];
      for (const [kind, f, o] of [['chalet', 1, 18], ['picnic', 0, 9], ['firepit', 0, 14]]) { const [x, z] = this.side(e, (e.w + o) * (f ? 1 : -1)); if (kind === 'chalet') { const y = this.hR(x, z), ry = Math.atan2(q.tz, -q.tx); S.houses.push({ kind, x, z, y, ry, far: 2600 }); this.addPad(x, z, 18, 17, ry, y, false, 10); this.occ.push({ x, z, r: 12 }); } else S.picnic.push({ x, z, ry: rnd() * 6.28, kind }); }
      this.passTop = { x: e.x, z: e.z }; }
    // ---- акведук: без деревьев вокруг опор ----
    this.noDecor.push({ x: BR.x, z: BR.z, r: 95 });
  }

  // ---------- постройки: модели ----------
  inst(name, items, o = {}) {   // много одинаковых: InstancedMesh на каждую часть модели
    const parts = this.part(name); if (!parts || !items.length) return;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    // участками по 600 м: невидимые и дальние участки не рисуются (и не попадают в тени)
    const tiles = new Map(); for (const it of items) { const key = Math.floor((it.x + HALF) / 600) * 100 + Math.floor((it.z + HALF) / 600); let L = tiles.get(key); if (!L) tiles.set(key, L = []); L.push(it); }
    for (const L of tiles.values()) { let cx = 0, cz = 0; for (const it of L) { cx += it.x / L.length; cz += it.z / L.length; }
      for (const [g, m] of parts) { const im = new THREE.InstancedMesh(g, m, L.length);
        L.forEach((it, i) => im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.set((it.m || 1) * (it.sc || 1), it.sc || 1, it.sc || 1))));
        im.castShadow = o.shadow !== false; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im); this.big.push({ o: im, x: cx, z: cz, far: (o.far || 1300) + 450 }); } }
    if (o.col !== false) { const fp = this.footprint(parts); for (const it of items) { const c = Math.cos(it.ry), s = Math.sin(it.ry), sc = it.sc || 1, mx = it.m || 1; for (const [lx, lz] of fp) this.col.push({ x: it.x + (lx * mx * c + lz * s) * sc, z: it.z + (-lx * mx * s + lz * c) * sc, r: o.r || 0.5 }); } }
  }
  buildSites() {
    const S = this.sites, Y = (o, dy = 0) => ({ ...o, y: this.gH(o.x, o.z) + dy });
    for (const h of S.houses) this.place(h.kind, h.x, h.y, h.z, h.ry, 1, { far: h.far || 1500 });
    for (const b of S.barns) this.place('barn', b.x, b.y, b.z, b.ry, 1, { far: 1400 });
    // акведук: дорога — под второй аркой; основание — по земле у опор
    { const sc = BR.sc, rx = BR.n[0], rz = BR.n[1]; let y = 1e9; for (const l of [-39, 0, 39]) y = Math.min(y, this.gH(BR.x + rx * l, BR.z + rz * l));
      const G = this.place('bridge', BR.x, y - 0.4, BR.z, Math.atan2(-rz, rx), sc, { far: 3800 }); this.bridge = G; }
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
  // ---------- новые места: площади, церковь, фонтан, кафе, курорт с подъёмниками, гавань, маяк, пляж ----------
  // плоская «накидка» по рельефу (брусчатка, асфальт площадок)
  drape(x, z, w, d, ry, mat, uvs = 4, dy = 0.03, st = 2) {
    const c = Math.cos(ry), s = Math.sin(ry), nu = Math.ceil(w / st), nv = Math.ceil(d / st), pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = -w / 2 + w * i / nu, b = -d / 2 + d * j / nv, px = x + a * c + b * s, pz = z - a * s + b * c;
      pos.push(px, this.gH(px, pz) + dy, pz); uv.push(px / uvs, pz / uvs); if (i && j) { const k = j * (nu + 1) + i; idx.push(k - nu - 2, k - 1, k - nu - 1, k - nu - 1, k - 1, k); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m); return m;
  }
  // ---- автобан: бетонный разделитель посередине и отбойники по краям (с разрывами у съездов и заправок) ----
  buildMotorway() {
    const ri = this.roads.findIndex(r => r.w > 0); if (ri < 0) return; const R = this.roads[ri]; this.mwRi = ri;
    const nearOther = (x, z, r) => { const gi = Math.floor((x + HALF) / 24), gj = Math.floor((z + HALF) / 24), n = Math.ceil(r / 24);
      for (let j = gj - n; j <= gj + n; j++) for (let i = gi - n; i <= gi + n; i++) { const L = this.rg.get(j * 1000 + i); if (!L) continue; for (const k of L) { const p = this.rs[k]; if (p.ri !== ri && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true; } } return false; };
    const padNear = (x, z, r) => this.pads.some(p => p.hard && (p.x - x) ** 2 + (p.z - z) ** 2 < (r + Math.hypot(p.w, p.d) / 2) ** 2);
    const S = this.rs.slice(R.i0, R.i0 + R.n + 1);
    for (const p of S) { p.med = p.w > 13.5 && !nearOther(p.x, p.z, p.w + 24);
      for (const sd of [1, -1]) { const [x, z] = this.side(p, (p.w - 0.7) * sd); p[sd > 0 ? 'gR' : 'gL'] = p.w > 14.5 && !nearOther(x, z, RW + 16) && !padNear(x, z, 8); } }
    // короткие куски (< 30 м) убираем — иначе торчат обрубки
    for (const key of ['med', 'gR', 'gL']) { let a = 0; for (let i = 0; i <= S.length; i++) { if (i < S.length && S[i][key]) continue; if (i - a < 10) for (let k = a; k < i; k++) S[k][key] = false; a = i + 1; } }
    // протяжка профиля вдоль отрезков, где flag включён: prof — [поперёк наружу, высота]
    const sweep = (key, off, sd, prof, yOf) => { const pos = [], idx = [], np = prof.length; let run = 0;
      for (let i = 0; i < S.length; i++) { const p = S[i]; if (!p[key]) { run = 0; continue; }
        const [bx, bz] = this.side(p, off(p) * sd), y = yOf(p, bx, bz), rx = -p.tz * sd, rz = p.tx * sd, v0 = pos.length / 3;
        for (const [a, h] of prof) pos.push(bx + rx * a, y + h, bz + rz * a);
        if (run) for (let k = 0; k < np - 1; k++) { const A = v0 - np + k, B = v0 + k; idx.push(A, B, A + 1, A + 1, B, B + 1); }
        run++; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    const jersey = [[-0.3, 0], [-0.22, 0.1], [-0.1, 0.28], [-0.08, 0.82], [0.08, 0.82], [0.1, 0.28], [0.22, 0.1], [0.3, 0]];
    const conc = new THREE.MeshStandardMaterial({ color: 0xb9b5ab, roughness: 0.93 }); conc.onBeforeCompile = sh => fogHook(sh);
    const bar = new THREE.Mesh(sweep('med', () => 0, 1, jersey, p => p.y - 0.02), conc); bar.castShadow = true; this.group.add(bar);
    // отбойник: W-профиль из оцинковки на стойках через 4 м
    const beam = [[-0.06, 0.52], [0, 0.58], [-0.05, 0.65], [0, 0.72], [-0.06, 0.78]];
    const steel = new THREE.MeshStandardMaterial({ color: 0xc4c9ce, metalness: 0.75, roughness: 0.38, side: THREE.DoubleSide }); steel.onBeforeCompile = sh => fogHook(sh);
    const yG = (p, x, z) => this.hR(x, z) + 0.03, posts = [];
    for (const [key, sd] of [['gR', 1], ['gL', -1]]) { const m = new THREE.Mesh(sweep(key, p => p.w - 0.7, sd, beam, yG), steel); m.castShadow = true; this.group.add(m);
      let acc = 0; for (const p of S) { if (!p[key]) continue; acc -= R.step; if (acc > 0) continue; acc = 4; const [x, z] = this.side(p, (p.w - 0.58) * sd); posts.push({ x, z, y: this.hR(x, z), ry: Math.atan2(p.tx, p.tz) }); } }
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.82, 0.14).translate(0, 0.41, 0), new THREE.MeshStandardMaterial({ color: 0x8e949a, metalness: 0.6, roughness: 0.45 }), posts.length);
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    posts.forEach((o, i) => pm.setMatrixAt(i, M4.compose(V.set(o.x, o.y, o.z), Q.setFromEuler(E.set(0, o.ry, 0)), one))); pm.frustumCulled = true; pm.computeBoundingSphere(); this.group.add(pm);
  }
  buildExtra() {
    const X = this.extra; if (!X) return;
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
    // площади
    const cob = std(0xffffff, { map: cobbleTex(), roughness: 0.85, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.5, 0.5), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    const lt = linkTex(); lt.wrapS = lt.wrapT = THREE.RepeatWrapping;
    const asp = std(0xffffff, { map: lt, roughness: 0.93, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.3, 0.3), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    for (const P of X.plazas) this.drape(P.x, P.z, P.w, P.d, P.ry, P.kind === 'cobble' ? cob : asp, P.kind === 'cobble' ? 4 : 8, 0.05);
    if (X.church) this.buildChurch(X.church);
    if (X.fountain) this.buildFountain(X.fountain.x, X.fountain.z);
    this.inst('terrace', X.terr.map(o => ({ ...o, y: this.gH(o.x, o.z) + 0.02 })), { r: 0.7 });
    this.inst(this.part('stree_m') ? 'stree_m' : 'stree', X.trees.map(o => ({ x: o.x, z: o.z, y: this.gH(o.x, o.z), ry: rnd() * 6.28, sc: 0.8 })), { r: 0.4 });
    this.buildParasols(X.umb); this.buildLoungers(X.loung);
    for (const L of X.lifts) this.buildLift(L);
    // маяк на мысу
    if (X.lh) { const y = this.gH(X.lh.x, X.lh.z) - 0.3; this.place('lighthouse', X.lh.x, y, X.lh.z, rnd() * 6.28, 1, { far: 5000 }); }
    // причал гавани: в море, лодки по бокам
    const pd = this.dims('pier');
    if (pd && X.harbor) { const L6 = pd.max.z - pd.min.z, deck = pd.min.y + (pd.max.y - pd.min.y) * (1.92 / 3.07), mx = 2.2, n = 9, { x, z: sz } = X.harbor, top = SEA_Y + 0.95, y = top - deck, items = [];
      for (let k = 0; k < n; k++) items.push({ x, y, z: sz + 8 - k * L6 - L6 / 2, ry: 0, m: mx });
      const z1 = sz + 8 - n * L6, hw = (pd.max.x - pd.min.x) * mx;
      this.inst('pier', items, { col: false });
      this.decks.push({ x, z: (sz + 3 + z1) / 2, w: hw, d: sz + 3 - z1, y: top, c: 1, s: 0 });
      const cols = [['#f4f1ea', '#1f4f8a'], ['#2f6a8f', '#f2efe6'], ['#b8412e', '#f2efe6'], ['#3f6b3a', '#efe9da'], ['#e9e4d6', '#8a2f2a']], bl = [];
      for (let k = 0; k < 6; k++) { const sd = k % 2 ? 1 : -1, c = cols[k % 5]; bl.push([x + sd * (hw / 2 + 1.25), sz - 10 - k * 9, rr(-0.08, 0.08), c[0], c[1]]); }
      this.buildBoats(bl, x, hw, z1); }
    // машины на курорте и у заправок
    const npc = Object.keys(NPC_SPECS).filter(k => ['car', 'suv'].includes(NPC_SPECS[k][1]) && !/^C_/.test(k) && (!/^P_/.test(k) || MODELS.has('npc2')));
    this.parked = this.parked || [];
    if (this.traffic && npc.length) X.park.forEach((o, i) => { if (hash(i, 11) < 0.25) return; const m = this.traffic.take(0, npc[(i * 7 + 5) % npc.length]); this.traffic.group.remove(m); this.group.add(m);
      const y = this.gH(o.x, o.z) + 0.04; m.position.set(o.x, y, o.z); m.rotation.set(0, o.ry, 0); this.parked.push(m); const d = m.userData, fx = Math.sin(o.ry), fz = Math.cos(o.ry);
      for (const s of [0.25, -0.25]) this.col.push({ x: o.x + fx * (d.len || 4.6) * s, z: o.z + fz * (d.len || 4.6) * s, r: (d.wid || 1.9) * 0.55 }); this.big.push({ o: m, x: o.x, z: o.z, far: 900 }); });
  }
  // альпийская барочная церковь: неф, апсида, башня с часами и луковичной главой
  buildChurch(c) {
    const G = new THREE.Group(); G.position.set(c.x, c.y - 0.2, c.z); G.rotation.y = c.ry; this.group.add(G);
    const wall = new THREE.MeshStandardMaterial({ map: plasterTex('#f0ebdf'), roughness: 0.92 }), trim = new THREE.MeshStandardMaterial({ map: plasterTex('#dcc79c'), roughness: 0.9 });
    const roof = new THREE.MeshStandardMaterial({ map: roofTex('#7a3d2a'), roughness: 0.8 }), dome = new THREE.MeshStandardMaterial({ color: 0x5f9a80, roughness: 0.45, metalness: 0.55 }), gold = new THREE.MeshStandardMaterial({ color: 0xe0b85a, roughness: 0.3, metalness: 0.9 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.15, metalness: 0.4 }), stone = new THREE.MeshStandardMaterial({ color: 0x9c968a, roughness: 0.9, map: PHOTO.concrete_d || null }), wood = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.75 });
    const add = (geo, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; G.add(o); return o; };
    const box = (w, h, d, m, x, y, z) => add(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z);
    const NW = 12.5, NL = 23, NH = 10, z0 = -13;   // неф от z0 до z0 + NL
    box(NW + 0.8, 0.9, NL + 0.8, stone, 0, -0.5, z0 + NL / 2); box(NW, NH, NL, wall, 0, 0, z0 + NL / 2);
    for (const sx of [-1, 1]) for (const zz of [z0 + 0.3, z0 + NL - 0.3]) box(0.7, NH, 0.7, trim, sx * (NW / 2 + 0.05), 0, zz);   // угловые лопатки
    box(NW + 0.4, 0.5, NL + 0.4, trim, 0, NH - 0.5, z0 + NL / 2);   // карниз
    { const s = new THREE.Shape(); s.moveTo(-NW / 2 - 0.7, 0); s.lineTo(NW / 2 + 0.7, 0); s.lineTo(0, 6.2); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: NL + 1, bevelEnabled: false }); g.translate(0, NH, z0 - 0.5);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4); add(g, roof, 0, 0, 0); }
    for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) { const zz = z0 + 3 + k * 4.3; box(0.12, 4.4, 1.5, glass, sx * (NW / 2 + 0.02), 3.6, zz); add(new THREE.CylinderGeometry(0.75, 0.75, 0.12, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), glass, sx * (NW / 2 + 0.02), 8, zz); box(0.2, 0.3, 1.9, trim, sx * (NW / 2 + 0.05), 3.3, zz); }
    // апсида
    add(new THREE.CylinderGeometry(5.2, 5.2, NH - 1, 20, 1, false, Math.PI / 2, Math.PI), wall, 0, (NH - 1) / 2, z0);
    add(new THREE.ConeGeometry(5.6, 4, 20, 1, false, Math.PI / 2, Math.PI), roof, 0, NH - 1 + 2, z0);
    // башня
    const TW = 6.4, TH = 25, tz = z0 + NL + TW / 2 - 0.5;
    box(TW + 0.6, 1, TW + 0.6, stone, 0, -0.5, tz); box(TW, TH, TW, wall, 0, 0, tz);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.6, TH, 0.6, trim, sx * TW / 2, 0, tz + sz * TW / 2);
    for (const y of [9.5, 17.5]) box(TW + 0.3, 0.35, TW + 0.3, trim, 0, y, tz);
    const clk = new THREE.MeshStandardMaterial({ map: clockTex(), roughness: 0.6 });
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, o = add(new THREE.CircleGeometry(1.5, 32), clk, Math.sin(a) * (TW / 2 + 0.03), 15.2, tz + Math.cos(a) * (TW / 2 + 0.03), a);
      const b = add(new THREE.PlaneGeometry(1.1, 2.2), glass, Math.sin(a) * (TW / 2 + 0.03), 20.6, tz + Math.cos(a) * (TW / 2 + 0.03), a); }
    box(TW + 0.5, 0.5, TW + 0.5, trim, 0, TH - 0.5, tz);
    // луковица и крест
    const pr = [[3.0, 0], [3.1, 0.5], [3.35, 1.3], [3.2, 2.2], [2.5, 3.1], [1.4, 3.9], [0.55, 4.6], [0.5, 5.0], [0.95, 5.6], [0.9, 6.3], [0.45, 7.0], [0.18, 7.8], [0.1, 8.6], [0, 8.8]].map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(pr, 24), dome, 0, TH, tz); box(0.12, 2.2, 0.12, gold, 0, TH + 8.6, tz); box(1.1, 0.12, 0.12, gold, 0, TH + 9.9, tz);
    // портал
    box(2.4, 3.6, 0.3, wood, 0, 0, tz + TW / 2 + 0.1); box(3.4, 0.5, 0.5, trim, 0, 3.6, tz + TW / 2 + 0.2);
    for (const [x, z, r] of [[0, z0 + NL / 2, 8], [0, tz, 4.5], [0, z0, 5]]) { const cs = Math.cos(c.ry), sn = Math.sin(c.ry); this.col.push({ x: c.x + x * cs + z * sn, z: c.z - x * sn + z * cs, r }); }
    for (const zz of [z0 + 4, z0 + NL - 4]) { const cs = Math.cos(c.ry), sn = Math.sin(c.ry); for (const sx of [-1, 1]) this.col.push({ x: c.x + sx * 5 * cs + zz * sn, z: c.z - sx * 5 * sn + zz * cs, r: 2.5 }); }
    this.big.push({ o: G, x: c.x, z: c.z, far: 5000 });
  }
  // фонтан на площади: восьмигранная чаша, вода, колонна с чашей, струи
  buildFountain(x, z) {
    const G = new THREE.Group(), y = this.gH(x, z); G.position.set(x, y, z); this.group.add(G);
    const stone = new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.75, map: PHOTO.concrete_d || null }), water = new THREE.MeshStandardMaterial({ color: 0x3f8496, roughness: 0.04, metalness: 0.2, envMapIntensity: 1.4, transparent: true, opacity: 0.9, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.4, 0.4) });
    const jet = new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.38, depthWrite: false });
    const add = (g, m, yy) => { const o = new THREE.Mesh(g, m); o.position.y = yy; o.castShadow = o.receiveShadow = true; G.add(o); return o; };
    add(new THREE.CylinderGeometry(4.3, 4.5, 0.8, 8), stone, 0.4); add(new THREE.CylinderGeometry(3.85, 3.85, 0.82, 8), water, 0.42).castShadow = false;
    add(new THREE.CylinderGeometry(4.45, 4.45, 0.16, 8), stone, 0.86).scale.set(1, 1, 1);
    add(new THREE.CylinderGeometry(0.42, 0.55, 2.4, 12), stone, 1.9); add(new THREE.SphereGeometry(1.4, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), stone, 3.1).scale.set(1, -0.5, 1);
    add(new THREE.CylinderGeometry(1.25, 1.25, 0.05, 20), water, 3.12); add(new THREE.CylinderGeometry(0.2, 0.3, 1.0, 10), stone, 3.6); add(new THREE.SphereGeometry(0.35, 12, 8), stone, 4.2);
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, o = add(new THREE.ConeGeometry(0.12, 1.6, 6, 1, true), jet, 2.2); o.position.set(Math.cos(a) * 1.3, 2.4, Math.sin(a) * 1.3); o.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); o.castShadow = false; }
    this.col.push({ x, z, r: 4.4 }); this.big.push({ o: G, x, z, far: 1500 });
  }
  // зонтики (кафе и пляж) и шезлонги
  buildParasols(list) {
    if (!list.length) return; const cols = ['#c8372d', '#1f5fa8', '#2e8a57', '#e0a21a', '#d0567a'];
    const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.45, 6).translate(0, 1.22, 0), top = new THREE.ConeGeometry(1.45, 0.5, 12, 1, true).translate(0, 2.5, 0);
    const pm = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, metalness: 0.6, roughness: 0.4 }), m4 = new THREE.Matrix4();
    const ip = new THREE.InstancedMesh(pole, pm, list.length); list.forEach((o, i) => ip.setMatrixAt(i, m4.makeTranslation(o.x, this.gH(o.x, o.z) - 0.05, o.z))); ip.castShadow = true; ip.computeBoundingSphere(); this.group.add(ip);
    cols.forEach((c, ci) => { const L = list.filter(o => o.col === ci); if (!L.length) return; const im = new THREE.InstancedMesh(top, new THREE.MeshStandardMaterial({ map: stripeTex(c), roughness: 0.85, side: THREE.DoubleSide }), L.length);
      L.forEach((o, i) => im.setMatrixAt(i, m4.makeRotationY(o.x * 0.37).setPosition(o.x, this.gH(o.x, o.z) - 0.05, o.z))); im.castShadow = true; im.computeBoundingSphere(); this.group.add(im); });
    for (const o of list) this.col.push({ x: o.x, z: o.z, r: 0.15 });
  }
  buildLoungers(list) {
    if (!list.length) return;
    const g = mergeGeometries([new THREE.BoxGeometry(0.66, 0.07, 1.35).translate(0, 0.34, 0.25), new THREE.BoxGeometry(0.66, 0.07, 0.75).rotateX(-0.95).translate(0, 0.6, -0.68), ...[[-0.28, 0.75], [0.28, 0.75], [-0.28, -0.3], [0.28, -0.3]].map(([x, z]) => new THREE.BoxGeometry(0.05, 0.32, 0.05).translate(x, 0.16, z))]);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.5 }), list.length), m4 = new THREE.Matrix4();
    list.forEach((o, i) => im.setMatrixAt(i, m4.makeRotationY(o.ry).setPosition(o.x, this.gH(o.x, o.z) - 0.03, o.z))); im.castShadow = true; im.computeBoundingSphere(); this.group.add(im);
  }
  // подъёмник: опоры по склону, два троса, движущиеся кресла (или кабинки), станции внизу и наверху
  buildLift(L) {
    const G = new THREE.Group(); this.group.add(G);
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 0.65, roughness: 0.38 }), cableM = new THREE.MeshStandardMaterial({ color: 0x262626, metalness: 0.5, roughness: 0.5 });
    const conc = new THREE.MeshStandardMaterial({ color: 0xbdb8ae, roughness: 0.85, map: PHOTO.concrete_d || null }), roofM = new THREE.MeshStandardMaterial({ map: roofTex('#4a4f55'), roughness: 0.7 }), wood = new THREE.MeshStandardMaterial({ map: plasterTex('#8a5a32'), roughness: 0.8 });
    const nx = -L.dz, nz = L.dx, ry = Math.atan2(L.dx, L.dz), GAP = 2.5, gy = t => this.gH(L.x + L.dx * t, L.z + L.dz * t);
    // опорные точки троса
    const sup = [[0, gy(0) + 5.2]]; for (let t = 28; t < L.L - 22; t += 62) sup.push([t, gy(t) + 10.5]); sup.push([L.L, gy(L.L) + 5.2]);
    const geo = [];
    for (const [t, y] of sup.slice(1, -1)) { const x = L.x + L.dx * t, z = L.z + L.dz * t, g0 = gy(t) - 0.3;
      geo.push(new THREE.CylinderGeometry(0.28, 0.4, y - g0, 10).translate(0, (y - g0) / 2, 0).rotateY(ry).translate(x, g0, z), new THREE.BoxGeometry(2 * GAP + 1.2, 0.35, 0.45).rotateY(ry).translate(x, y + 0.25, z));
      for (const sd of [-1, 1]) geo.push(new THREE.BoxGeometry(0.25, 0.25, 2.6).rotateY(ry).translate(x + nx * sd * GAP, y, z + nz * sd * GAP)); this.col.push({ x, z, r: 0.6 }); }
    const tm = new THREE.Mesh(mergeGeometries(geo), steel); tm.castShadow = true; G.add(tm);
    // тросы
    const cg = [], P = []; for (const sd of [-1, 1]) { const line = sup.map(([t, y]) => new THREE.Vector3(L.x + L.dx * t + nx * sd * GAP, y, L.z + L.dz * t + nz * sd * GAP)); P.push(line);
      for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], len = a.distanceTo(b), g = new THREE.CylinderGeometry(0.035, 0.035, len, 5).rotateX(Math.PI / 2); g.lookAt(new THREE.Vector3().subVectors(b, a)); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); cg.push(g); } }
    G.add(new THREE.Mesh(mergeGeometries(cg), cableM));
    // станции
    for (const t of [0, L.L]) { const x = L.x + L.dx * t, z = L.z + L.dz * t, y = gy(t) - 0.4, sg = [];
      const st = new THREE.Mesh(new THREE.BoxGeometry(9, 4.2, 7.5).translate(0, 2.1, t ? 2.5 : -2.5), wood); st.rotation.y = ry; st.position.set(x, y, z); st.castShadow = st.receiveShadow = true; G.add(st);
      const s = new THREE.Shape(); s.moveTo(-5.2, 0); s.lineTo(5.2, 0); s.lineTo(0, 2.6); s.closePath(); const rg = new THREE.ExtrudeGeometry(s, { depth: 9.5, bevelEnabled: false }).translate(0, 4.2, t ? -2.25 : -7.25);
      const uv = rg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4); const r = new THREE.Mesh(rg, roofM); r.rotation.y = ry; r.position.set(x, y, z); r.castShadow = true; G.add(r);
      const wh = new THREE.Mesh(new THREE.TorusGeometry(GAP, 0.16, 8, 32).rotateX(Math.PI / 2), steel); wh.position.set(x, y + 5.6, z); G.add(wh);
      const pl = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.4, 6).translate(0, 0.2, t ? 1 : -1), conc); pl.rotation.y = ry; pl.position.set(x, y, z); pl.receiveShadow = true; G.add(pl);
      for (const [a, b] of [[-4.5, -3.75], [4.5, -3.75], [-4.5, 3.75], [4.5, 3.75]]) { const cs = Math.cos(ry), sn = Math.sin(ry), q = b + (t ? 2.5 : -2.5); this.col.push({ x: x + a * cs + q * sn, z: z - a * sn + q * cs, r: 1.6 }); } }
    // кресла / кабинки: едут вверх по одному тросу и вниз по другому
    const gond = L.kind === 'gondola', SP = gond ? 42 : 21;
    const cg2 = gond ? mergeGeometries([new THREE.BoxGeometry(0.08, 1.7, 0.08).translate(0, -0.85, 0), new THREE.BoxGeometry(1.8, 2.05, 1.8).translate(0, -2.75, 0)])
      : mergeGeometries([new THREE.BoxGeometry(0.06, 2.3, 0.06).translate(0, -1.15, 0), new THREE.BoxGeometry(1.9, 0.1, 0.6).translate(0, -2.3, 0.05), new THREE.BoxGeometry(1.9, 0.7, 0.07).translate(0, -1.95, -0.26), new THREE.BoxGeometry(1.9, 0.05, 0.05).translate(0, -1.75, 0.5)]);
    const cm = gond ? new THREE.MeshStandardMaterial({ color: 0xc8302a, roughness: 0.35, metalness: 0.3 }) : new THREE.MeshStandardMaterial({ color: 0x2b5fa8, roughness: 0.5 });
    const lens = P.map(line => { const a = [0]; for (let i = 1; i < line.length; i++) a.push(a[i - 1] + line[i].distanceTo(line[i - 1])); return a; }), tot = lens[0][lens[0].length - 1], per = Math.floor(tot / SP);
    const im = new THREE.InstancedMesh(cg2, cm, per * 2); im.castShadow = true; im.frustumCulled = false; G.add(im);
    const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Euler(0, ry, 0), dn = new THREE.Euler(0, ry + Math.PI, 0);
    let off = 0; const cx = L.x, cz = L.z;
    const step = dt => { off = (off + dt * (gond ? 4 : 2.3)) % SP;
      for (let side = 0; side < 2; side++) { const line = P[side], A = lens[side]; let seg = 1;
        for (let k = 0; k < per; k++) { let s = k * SP + off; if (side) s = tot - s; while (seg < A.length - 1 && A[seg] < s) seg++; while (seg > 1 && A[seg - 1] > s) seg--;
          const t = (s - A[seg - 1]) / (A[seg] - A[seg - 1] || 1); v.lerpVectors(line[seg - 1], line[seg], Math.max(0, Math.min(1, t)));
          im.setMatrixAt(side * per + k, m4.compose(v, q.setFromEuler(side ? dn : up), one)); } }
      im.instanceMatrix.needsUpdate = true; };
    step(0); this.anim.push((dt) => { if (G.visible && Math.hypot(this.lastB?.[0] - cx, this.lastB?.[1] - cz) < 1800) step(dt); });
    this.big.push({ o: G, x: L.x + L.dx * L.L / 2, z: L.z + L.dz * L.L / 2, far: 3200 });
  }
  // ---------- пристань Зееберг: старт, где собираются машины ----------
  buildMarina() {
    const G = new THREE.Group(); this.group.add(G); const { x: MX, z: MZ, y: Y } = this.marina;
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
    const add = (geo, mat, x, y, z, ry = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = cast; m.receiveShadow = true; G.add(m); return m; };
    // ---- стоянка: асфальт с разметкой, бордюры, островки с деревьями и фонарями, колёсные упоры, два въезда с кольца ----
    const L = makeLot(MX, MZ), X0 = MX - L.w / 2, Z0 = MZ - L.d / 2, PXM = 2048 / L.w, PZM = 560 / L.d;
    const lotTex = asphaltCanvas(2048, 560, (g, W, H) => {
      const px = x => (x - X0) * PXM, pz = z => (z - Z0) * PZM;
      // пятна масла по центрам мест
      for (const b of L.bays()) { if (rnd() < 0.35) continue; const r = (0.5 + rnd() * 0.7) * PXM; const gr = g.createRadialGradient(px(b.x), pz(b.z), 0, px(b.x), pz(b.z), r); gr.addColorStop(0, `rgba(10,10,12,${0.18 + rnd() * 0.2})`); gr.addColorStop(1, 'rgba(10,10,12,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(px(b.x), pz(b.z), r, r * 1.6, 0, 0, 7); g.fill(); }
      g.fillStyle = '#ecebe4'; const ln = 0.12 * PXM;
      for (const row of [1, -1]) { const za = MZ + row * L.ais / 2, zb = za + row * L.bd;
        for (const [xa, xb] of L.blocks) { for (let k = 0; k <= 9; k++) { const x = xa + k * L.bw; g.fillRect(px(x) - ln / 2, Math.min(pz(za), pz(zb)), ln, Math.abs(pz(zb) - pz(za))); }
          g.fillRect(px(xa), pz(zb) - ln / 2, px(xb) - px(xa), ln); } }
      // стрелки движения по проезду
      const arrow = (x, dir) => { const cx = px(x), cy = pz(MZ), l = 2.6 * PXM, w = 0.35 * PXM, hw = 0.9 * PXM; g.save(); g.translate(cx, cy); g.scale(dir, 1); g.beginPath(); g.moveTo(-l / 2, -w / 2); g.lineTo(l / 2 - hw, -w / 2); g.lineTo(l / 2 - hw, -hw); g.lineTo(l / 2, 0); g.lineTo(l / 2 - hw, hw); g.lineTo(l / 2 - hw, w / 2); g.lineTo(-l / 2, w / 2); g.closePath(); g.fill(); g.restore(); };
      for (const x of [MX - 20, MX - 8, MX + 8, MX + 20]) arrow(x, x < MX ? -1 : 1);
      // пешеходная «зебра» от стоянки к набережной (через северный ряд — в центре, у островка)
      g.globalCompositeOperation = 'destination-out';   // потёртости краски
      for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(0,0,0,${0.2 + rnd() * 0.5})`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2); }
      g.globalCompositeOperation = 'source-over'; });
    const asph = new THREE.MeshStandardMaterial({ map: lotTex, roughness: 0.92, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.35, 0.35) });
    add(new THREE.PlaneGeometry(L.w, L.d).rotateX(-Math.PI / 2), asph, MX, Y + 0.03, MZ, 0, false);
    this.decks.push({ x: MX, z: MZ + 1.75, w: L.w, d: L.d + 3.5, y: Y + 0.03, c: 1, s: 0 });   // строго ровная: машина не откатывается
    // подъездные дорожки до кольца (лентой по рельефу)
    const drv = asphaltCanvas(256, 1024, () => {}); drv.wrapS = drv.wrapT = THREE.RepeatWrapping;
    const drvM = new THREE.MeshStandardMaterial({ map: drv, roughness: 0.92, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.35, 0.35) });
    for (const sx of [-1, 1]) { const x = MX + sx * (L.w / 2 - 3.2), za = Z0 + 0.5; let zb = za; while (zb > za - 60 && this.nearRoad(x, zb) > RW - 1) zb -= 1; zb -= 2;
      const pos = [], uv = [], idx = [], n = Math.ceil((za - zb) / 1.5);
      for (let k = 0; k <= n; k++) { const z = za - (za - zb) * k / n; for (const dx of [-3, 3]) { pos.push(x + dx, Math.max(this.gH(x + dx, z), z > Z0 - 6 ? Y : -1e9) + 0.04, z); uv.push(dx > 0 ? 1 : 0, (za - z) / 24); } if (k) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
      const gd = new THREE.BufferGeometry(); gd.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gd.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gd.setIndex(idx); gd.computeVertexNormals();
      const me = new THREE.Mesh(gd, drvM); me.receiveShadow = true; G.add(me); }
    // бордюры и островки
    const kerbM = PHOTO.concrete_d ? std(0xcfccc4, { map: PHOTO.concrete_d, roughness: 0.8 }) : std(0xb8b6b0), kerbs = [], isl = [];
    const kerb = (xa, za, xb, zb) => { const l = Math.hypot(xb - xa, zb - za); kerbs.push(new THREE.BoxGeometry(l + 0.2, 0.16, 0.2).rotateY(-Math.atan2(zb - za, xb - xa)).translate((xa + xb) / 2, Y + 0.08, (za + zb) / 2)); };
    const box = (xa, za, xb, zb) => { kerb(xa, za, xb, za); kerb(xb, za, xb, zb); kerb(xb, zb, xa, zb); kerb(xa, zb, xa, za); isl.push(new THREE.PlaneGeometry(xb - xa - 0.2, Math.abs(zb - za) - 0.2).rotateX(-Math.PI / 2).translate((xa + xb) / 2, Y + 0.14, (za + zb) / 2)); };
    const ins = [];
    for (const row of [1, -1]) { const za = MZ + row * L.ais / 2, zb = za + row * L.bd;
      box(MX - L.bw, Math.min(za, zb), MX + L.bw, Math.max(za, zb)); ins.push({ x: MX, z: (za + zb) / 2 });
      for (const sx of [-1, 1]) { const xa = MX + sx * L.blk1, xb = xa + sx * 2.2; box(Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb)); ins.push({ x: (xa + xb) / 2, z: (za + zb) / 2, end: true }); } }
    // контур стоянки (кроме въездов) и тротуар к набережной
    { const xa = X0, xb = X0 + L.w, za = Z0, zb = Z0 + L.d, gap = 6.6;
      kerb(xa, zb, xb, zb); kerb(xa, za, xa, zb); kerb(xb, za, xb, zb);
      kerb(xa + gap, za, xb - gap, za);
      const paveM = PHOTO.concrete_d ? std(0xe4ddd0, { map: PHOTO.concrete_d.clone(), roughness: 0.85 }) : std(0xc8c2b8);
      if (paveM.map) { paveM.map.repeat.set(L.w / 4, 3.4 / 4); paveM.map.wrapS = paveM.map.wrapT = THREE.RepeatWrapping; paveM.map.needsUpdate = true; }
      add(new THREE.PlaneGeometry(L.w, 3.4).rotateX(-Math.PI / 2), paveM, MX, Y + 0.12, zb + 1.8, 0, false); kerb(xa, zb + 3.5, xb, zb + 3.5); }
    add(mergeGeometries(kerbs), kerbM, 0, 0, 0, 0, true);
    const grassM = PHOTO.grass_d ? std(0xc8d8a8, { map: PHOTO.grass_d.clone(), roughness: 0.95 }) : std(0x557a33);
    if (grassM.map) { grassM.map.repeat.set(0.5, 0.5); grassM.map.wrapS = grassM.map.wrapT = THREE.RepeatWrapping; grassM.map.needsUpdate = true; }
    add(mergeGeometries(isl), grassM, 0, 0, 0, 0, false);
    // колёсные упоры
    const stops = []; for (const b of L.bays()) stops.push(new THREE.BoxGeometry(1.7, 0.12, 0.22).translate(b.x, Y + 0.09, b.z + b.row * (L.bd / 2 - 0.75)));
    add(mergeGeometries(stops), std(0xd6d3cb, { roughness: 0.85 }), 0, 0, 0, 0, true);
    // деревья, кусты и фонари на островках
    const tr = ins.filter(o => !o.end), en = ins.filter(o => o.end);
    this.inst(this.part('stree_m') ? 'stree_m' : this.part('itree_m') ? 'itree_m' : 'stree', tr.map(o => ({ x: o.x, y: Y + 0.12, z: o.z, ry: rnd() * 6.28, sc: 0.75 })), { r: 0.4 });
    this.inst('shrub4', [...tr, ...en].flatMap(o => [-1, 1].map(k => ({ x: o.x + rr(-0.4, 0.4), y: Y + 0.12, z: o.z + k * 1.6, ry: rnd() * 6.28, sc: rr(0.7, 0.95) }))), { col: false });
    this.inst('lamp', en.map(o => ({ x: o.x, y: Y + 0.12, z: o.z, ry: 0, sc: 1.25 })), { r: 0.3 });
    // машины на местах: передом к островку/проезду по-разному, свободные места рядом со стартом
    const npc = Object.keys(NPC_SPECS).filter(k => ['car', 'suv'].includes(NPC_SPECS[k][1]) && !/^C_/.test(k) && (!/^P_/.test(k) || MODELS.has('npc2'))); this.parked = [];
    const sp = L.spawn(), bays = L.bays().filter(b => Math.hypot(b.x - sp.x, b.z - sp.z) > 3.5);
    if (this.traffic && npc.length) { let n = 0; for (const b of bays) { if (n >= 18 || hash(Math.round(b.x * 3), Math.round(b.z * 3)) < 0.42) continue;
      const m = this.traffic.take(0, npc[(n * 5 + 3) % npc.length]); this.traffic.group.remove(m); G.add(m); n++;
      const back = hash(n, 7) < 0.3, x = b.x + rr(-0.08, 0.08), z = b.z + b.row * 0.25; m.position.set(x, Y + 0.02, z); m.rotation.set(0, (b.row > 0) !== back ? 0 : Math.PI, 0); m.rotation.y += rr(-0.03, 0.03); this.parked.push(m);
      const d = m.userData; this.col.push({ x, z: z - (d.len || 4.6) * 0.25, r: (d.wid || 1.9) * 0.55 }, { x, z: z + (d.len || 4.6) * 0.25, r: (d.wid || 1.9) * 0.55 }); } }
    // причал: дощатый настил по сваям уходит в озеро, на конце — поперечная площадка; по нему можно проехать
    let sz = MZ + 20; while (sz < 300 && nat(14, sz) > SEA_Y + 0.6) sz += 2;
    const pd = this.dims('pier');
    if (pd) { const L6 = pd.max.z - pd.min.z, deck = pd.min.y + (pd.max.y - pd.min.y) * (1.92 / 3.07), mx = 2.2, n = 10, x = 14, top = SEA_Y + 0.95, y = top - deck, items = [];
      for (let k = 0; k < n; k++) items.push({ x, y, z: sz - 8 + k * L6 + L6 / 2, ry: 0, m: mx });
      const z1 = sz - 8 + n * L6, hw = (pd.max.x - pd.min.x) * mx;
      for (let k = -2; k <= 2; k++) items.push({ x: x + k * L6 * 0.98, y, z: z1 + hw / 2, ry: Math.PI / 2, m: mx });
      this.inst('pier', items, { col: false, shadow: true });
      this.decks.push({ x, z: (sz - 3 + z1) / 2, w: hw, d: z1 - sz + 3, y: top, c: 1, s: 0 }, { x, z: z1 + hw / 2, w: L6 * 5, d: hw, y: top, c: 1, s: 0 });
      this.pierEnd = { x, z: z1 };
      // спасательные круги на сваях
      const lb = this.part('lifebuoy'); if (lb) for (const [sd, z] of [[-1, sz + 14], [1, sz + 36], [-1, z1 - 5]]) for (const [g, m] of lb) { const me = new THREE.Mesh(g, m); me.rotation.set(0, sd * Math.PI / 2, 0); me.position.set(x + sd * (hw / 2 + 0.1), top + 0.05, z); me.castShadow = true; G.add(me); }
      // привязанные лодки у Т-площадки
      this.buildBoats([[x - 6, z1 + hw + 1.5, Math.PI / 2 + 0.08, '#f4f1ea', '#1f4f8a'], [x + 5.5, z1 + hw + 1.6, Math.PI / 2 - 0.1, '#2f6a8f', '#f2efe6'], [x + hw / 2 + 1.25, sz + 22, 0.04, '#b8412e', '#f2efe6'], [x - hw / 2 - 1.25, sz + 30, -0.06, '#3f6b3a', '#e9e3d2']], x, hw, z1); }
    // набережная: фонари и лавки лицом к озеру
    const lamps = [], benches = [], terr = [];
    for (let x = -80; x <= 40; x += 15) { let z = MZ + 18; while (z < 300 && nat(x, z) > SEA_Y + 2.2) z += 1.5; z -= 4; if (Math.abs(x - 14) < 4) continue; lamps.push({ x, z, y: this.gH(x, z) - 0.05, ry: 0, sc: 1.25 }); if (x < 34) benches.push({ x: x + 7.5, z: z + 0.5, y: this.gH(x + 7.5, z + 0.5) - 0.03, ry: 0 }); }
    this.inst('lamp', lamps, { r: 0.3 }); this.inst('bench', benches, { r: 0.5 });
    // терраса гастхауса: столики со стульями
    for (let i = 0; i < 6; i++) { const x = 37 + (i % 2) * 4.5, z = 36 + Math.floor(i / 2) * 6; terr.push({ x, z, y: this.gH(x, z) - 0.02, ry: rnd() * 6.28 }); }
    this.inst('terrace', terr, { r: 0.7 });
  }

  // деревянные вёсельные лодки у причала: обшивка, банки, вёсла, швартовы; покачиваются на воде
  buildBoats(list, px, hw, z1) {
    const Lb = 4.3, B = 1.45, D = 0.62, NT = 24, NU = 8;
    const pos = [], uv = [], idx = [], sec = [];
    const half = t => B / 2 * Math.pow(Math.sin(Math.PI * (0.13 + 0.87 * t)), 0.62), sheer = t => D + 0.16 * (2 * t - 1) ** 2 + 0.08 * t, bot = t => -0.06 * Math.sin(Math.PI * t);
    for (let i = 0; i <= NT; i++) { const t = i / NT, w = half(t), z = (t - 0.5) * Lb; const row = [];
      for (let j = -NU; j <= NU; j++) { const u = Math.abs(j) / NU, x = Math.sign(j) * w * Math.sin(u * Math.PI / 2), y = bot(t) + (sheer(t) - bot(t)) * (1 - Math.cos(u * Math.PI / 2)); pos.push(x, y, z); uv.push(t, 1 - u); row.push([x, y, z]); }
      sec.push(row); }
    const C = 2 * NU + 1; for (let i = 0; i < NT; i++) for (let j = 0; j < C - 1; j++) { const a = i * C + j, b = a + C; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const hull = new THREE.BufferGeometry(); hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hull.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); hull.setIndex(idx); hull.computeVertexNormals();
    // транец (корма)
    const s0 = sec[0], tp = [], ti = []; for (const p of s0) tp.push(...p); for (let j = 1; j < C - 1; j++) ti.push(0, j, j + 1);
    const tr = new THREE.BufferGeometry(); tr.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tr.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(C * 2).fill(0.5), 2)); tr.setIndex(ti); tr.computeVertexNormals();
    const woodC = document.createElement('canvas'); woodC.width = 256; woodC.height = 256; { const g = woodC.getContext('2d'); g.fillStyle = '#8a5a34'; g.fillRect(0, 0, 256, 256); for (let y = 0; y < 256; y += 32) { g.fillStyle = 'rgba(30,15,5,0.45)'; g.fillRect(0, y, 256, 2); } for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,20,8' : '200,150,100'},${Math.random() * 0.2})`; g.fillRect(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 40, 1); } }
    const woodT = new THREE.CanvasTexture(woodC); woodT.colorSpace = THREE.SRGBColorSpace; woodT.wrapS = woodT.wrapT = THREE.RepeatWrapping;
    const inner = new THREE.MeshStandardMaterial({ map: woodT, roughness: 0.75, side: THREE.BackSide }), woodM = new THREE.MeshStandardMaterial({ map: woodT, roughness: 0.7 });
    const benches = mergeGeometries([0.22, 0.5, 0.78].map(t => new THREE.BoxGeometry(half(t) * 2 - 0.12, 0.05, 0.26).translate(0, sheer(t) - 0.2, (t - 0.5) * Lb)));
    const rails = mergeGeometries([-1, 1].map(sd => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sec.map(r => new THREE.Vector3(...r[sd > 0 ? C - 1 : 0]))), 24, 0.035, 5)));
    const oars = mergeGeometries([-1, 1].map(sd => new THREE.CylinderGeometry(0.025, 0.025, 2.4, 6).rotateX(Math.PI / 2).rotateY(sd * 0.12).translate(sd * 0.32, 0.12, 0.1)));
    const blades = mergeGeometries([-1, 1].map(sd => new THREE.BoxGeometry(0.14, 0.015, 0.5).rotateY(sd * 0.12).translate(sd * 0.32 + sd * 0.12, 0.12, 1.2)));
    const rope = new THREE.MeshStandardMaterial({ color: 0xcdbb92, roughness: 0.9 });
    for (const [x, z, ry, paint, stripe] of list) {
      const outer = new THREE.MeshStandardMaterial({ map: boatTex(paint, stripe), roughness: 0.55 }), b = new THREE.Group();
      for (const [g, m] of [[hull, outer], [hull, inner], [tr, outer], [benches, woodM], [rails, woodM], [oars, woodM], [blades, woodM]]) { const me = new THREE.Mesh(g, m); me.castShadow = true; me.receiveShadow = true; b.add(me); }
      b.position.set(x, SEA_Y - 0.05, z); b.rotation.y = ry; this.group.add(b);
      const ph = rnd() * 6.28; this.anim.push((dt, t) => { b.position.y = SEA_Y - 0.05 + Math.sin(t * 1.1 + ph) * 0.03; b.rotation.z = Math.sin(t * 0.9 + ph) * 0.025; b.rotation.x = Math.sin(t * 0.7 + ph * 2) * 0.015; });
      // швартов от носа к ближайшему краю настила
      const bow = new THREE.Vector3(0, D + 0.1, Lb / 2 - 0.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(new THREE.Vector3(x, SEA_Y - 0.05, z));
      const side = Math.abs(bow.x - px) > hw / 2 + 0.3, end = side ? new THREE.Vector3(px + Math.sign(bow.x - px) * hw / 2, SEA_Y + 1.05, bow.z - 0.6) : new THREE.Vector3(bow.x, SEA_Y + 1.05, z1 + hw);
      const mid = bow.clone().lerp(end, 0.5); mid.y -= 0.35;
      const rm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(bow, mid, end), 12, 0.018, 4), rope); this.group.add(rm);
      this.col.push({ x, z, r: 1 });
    }
  }

  // ---------- водопад: каскад по самому крутому склону над северным берегом, пена, водяная пыль ----------
  buildFalls() {
    const grad = (x, z) => [(this.gH(x + 2, z) - this.gH(x - 2, z)) / 4, (this.gH(x, z + 2) - this.gH(x, z - 2)) / 4];
    let best = null;
    for (let x = -460; x <= 460; x += 20) {
      let z = LAKE.z; while (z < LAKE.z + 800 && lakeE(x, z) < 1.0) z += 4;
      const path = [[x, z]]; let px = x, pz = z, steep = 0;
      for (let k = 0; k < 220; k++) { const [gx, gz] = grad(px, pz), gl = Math.hypot(gx, gz); if (gl < 0.08 && k > 90) break; px += gx / (gl || 1) * 3; pz += gz / (gl || 1) * 3; path.push([px, pz]); if (gl > 0.9) steep += 3; if (this.gH(px, pz) > 175) break; }
      const top = this.gH(px, pz), sc = steep + top * 0.3;
      if (top > 70 && steep > 20 && (!best || sc > best.sc)) best = { sc, path: path.reverse() };
    }
    if (!best) return;
    // лента воды сверху вниз; у дороги — под мостиком-трубой (лента прерывается)
    const P = best.path, pos = [], uv = [], st = [], idx = []; let v = 0, open = false, base = 0;
    for (let i = 0; i < P.length; i++) { const [x, z] = P[i], q = P[Math.min(P.length - 1, i + 1)], o = P[Math.max(0, i - 1)], tx = q[0] - o[0], tz = q[1] - o[1], tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl;
      const t = i / (P.length - 1), w = 5 + 6 * t, h = this.gH(x, z), [gx, gz] = grad(x, z), sl = Math.min(1, Math.hypot(gx, gz) / 1.2);
      if (i) v += Math.hypot(x - P[i - 1][0], z - P[i - 1][1]) / 8;
      const road = this.nearRoad(x, z) < RW + 3, wet = lakeE(x, z) < 0.99;
      if (road || wet) { open = false; continue; }
      const k = pos.length / 3;
      for (const [sd, u] of [[-1, 0], [1, 1]]) { const ex = x + nx * w * sd, ez = z + nz * w * sd; pos.push(ex, Math.max(this.gH(ex, ez), h) + 0.3 + sl * 0.4, ez); uv.push(u, v); st.push(sl); }
      if (open) idx.push(k - 2, k, k - 1, k - 1, k, k + 1); open = true; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('steep', new THREE.Float32BufferAttribute(st, 1)); g.setIndex(idx); g.computeVertexNormals();
    const U = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, tN: { value: TEX.noise }, uAmb: { value: new THREE.Color(0.6, 0.65, 0.7) } }]);
    const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      vertexShader: `attribute float steep; varying vec2 vUv; varying float vS;
        #include <fog_pars_vertex>
        void main() { vUv = uv; vS = steep; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uT; uniform sampler2D tN; uniform vec3 uAmb; varying vec2 vUv; varying float vS;
        #include <fog_pars_fragment>
        void main() {
          float sp = mix(0.6, 3.2, vS);
          float a1 = texture2D(tN, vec2(vUv.x * 1.3, vUv.y * 0.9 - uT * sp)).r, a2 = texture2D(tN, vec2(vUv.x * 2.7 + 0.3, vUv.y * 2.1 - uT * sp * 1.4)).b;
          float streak = smoothstep(0.35, 0.75, a1 * 0.6 + a2 * 0.5);
          float a3 = texture2D(tN, vec2(vUv.x * 0.6 + 0.7, vUv.y * 0.35 - uT * sp * 0.6)).g;
          float foam = clamp(vS * 0.3 + streak * 0.9 + (a3 - 0.5) * 0.5, 0.0, 1.0);
          vec3 water = vec3(0.22, 0.42, 0.46), white = vec3(0.93, 0.96, 1.0);
          vec3 col = mix(water, white, foam) * (uAmb * 1.25 + 0.15) * (0.85 + 0.3 * a2);
          float edge = smoothstep(0.0, 0.3, vUv.x + (a3 - 0.5) * 0.15) * smoothstep(1.0, 0.7, vUv.x - (a1 - 0.5) * 0.15);
          gl_FragColor = vec4(col, edge * mix(0.45, 0.95, foam));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }` });
    TEX.noise.wrapS = TEX.noise.wrapT = THREE.RepeatWrapping; TEX.noise.needsUpdate = true;
    const m = new THREE.Mesh(g, mat); m.renderOrder = 3; this.group.add(m); this.fallsMat = mat;
    // водяная пыль у крутых ступеней и у подножия
    const c = document.createElement('canvas'); c.width = c.height = 128; { const gg = c.getContext('2d'), gr = gg.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, 128, 128); }
    const mt = new THREE.CanvasTexture(c), mists = [];
    for (let i = 2; i < P.length - 2; i += 5) { const [x, z] = P[i], [gx, gz] = grad(x, z); if (Math.hypot(gx, gz) < 0.75 || this.nearRoad(x, z) < RW + 6) continue;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mt, transparent: true, depthWrite: false, opacity: 0.5, fog: true })); sp.position.set(x, this.gH(x, z) + 4, z); sp.scale.setScalar(18); this.group.add(sp); mists.push(sp); }
    this.anim.push((dt, t) => { mat.uniforms.uT.value = t; mists.forEach((sp, i) => { const k = Math.sin(t * 0.8 + i * 1.7); sp.material.opacity = 0.3 + 0.12 * k; sp.scale.setScalar(17 + 3 * k); }); });
    const mid = P[Math.floor(P.length * 0.35)]; this.falls = { x: mid[0], z: mid[1] };
    // без деревьев на самом потоке
    for (let i = 0; i < P.length; i += 4) this.noDecor.push({ x: P[i][0], z: P[i][1], r: 9 });
  }

  // ---------- озеро: зеркальное отражение гор, волны, глубина (бирюза у берега → тёмная синь), блик солнца, пена у кромки ----------
  // вода: озеро (W × D вокруг центра) или море; box — область карты глубины, near — где считать отражение
  buildLake(o = { W: 1960, D: 1060, cx: LAKE.x, cz: LAKE.z, NX: 256, NZ: 140, near: (x, z) => lakeE(x, z) < 3.2, key: 'lake3' }) {
    const { W, D, cx, cz } = o, bx = o.box || [cx - W / 2, cz - D / 2, W, D], x0 = bx[0], z0 = bx[1];
    // карта глубины под водой (√-кодирование: точнее у берега)
    const NX = o.NX, NZ = o.NZ, dep = new Uint8Array(NX * NZ * 4);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const x = x0 + (i + 0.5) / NX * bx[2], z = z0 + (j + 0.5) / NZ * bx[3], d = Math.max(0, Math.min(25, SEA_Y - this.gH(x, z))), k = (j * NX + i) * 4;
      dep[k] = Math.round(Math.sqrt(d / 25) * 255); dep[k + 3] = 255; }
    const dt = new THREE.DataTexture(dep, NX, NZ); dt.magFilter = dt.minFilter = THREE.LinearFilter; dt.needsUpdate = true;
    const U = THREE.UniformsUtils;
    const shader = { name: 'LakeWater',
      uniforms: U.merge([THREE.UniformsLib.fog, { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, tNorm: { value: null }, tDepth: { value: null }, uBox: { value: new THREE.Vector4(x0, z0, bx[2], bx[3]) },
        uT: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.5, 0.55, 0.6) }, uSunI: { value: 1 },
        uDeep: { value: new THREE.Color(0x06303f) }, uShallow: { value: new THREE.Color(0x3fa9a2) }, uRefl: { value: 1 }, uSky: { value: new THREE.Color(0xb8cfe4) } }]),
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
        #include <fog_pars_vertex>
        void main() { vUv = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform sampler2D tDiffuse, tNorm, tDepth; uniform vec4 uBox; uniform float uT, uSunI, uRefl; uniform vec3 uSunDir, uSunC, uAmb, uDeep, uShallow, uSky; uniform vec3 color;
        varying vec4 vUv; varying vec3 vW;
        #include <fog_pars_fragment>
        vec2 wv(vec2 p, float s, vec2 v) { return texture2D(tNorm, p * s + uT * v).xy * 2.0 - 1.0; }
        void main() {
          vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
          vec2 p = vW.xz;
          vec2 s = wv(p, 0.017, vec2(0.0042, 0.0031)) * 0.45 + wv(p, 0.043, vec2(-0.0038, 0.0057)) * 0.33 + wv(p, 0.11, vec2(0.0081, -0.0052)) * 0.22 + wv(p, 0.31, vec2(-0.012, -0.009)) * 0.12;
          float near = 1.0 - smoothstep(60.0, 1400.0, dist);
          float amp = 0.05 + 0.2 * near;
          vec3 N = normalize(vec3(s.x * amp, 1.0, s.y * amp));
          float dp = texture2D(tDepth, (p - uBox.xy) / uBox.zw).r; dp = dp * dp * 25.0;
          float cosV = max(dot(N, V), 0.0), F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
          vec2 ruv = vUv.xy / vUv.w + N.xz * (0.045 * near + 0.006);
          vec3 refl = texture2D(tDiffuse, ruv).rgb;
          vec3 lit = uAmb + uSunC * uSunI * max(uSunDir.y, 0.0) * 0.55;
          vec3 body = mix(uShallow, uDeep, 1.0 - exp(-dp * 0.2)) * lit;
          // рассеяние: солнце подсвечивает толщу на гребнях
          body += uShallow * uSunC * uSunI * 0.06 * pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0) * (0.5 + 0.5 * s.x);
          vec3 col = mix(body, refl * uRefl + uSky * (1.0 - uRefl), F);   // без отражения — небо у горизонта
          vec3 H = normalize(uSunDir + V); float nh = max(dot(N, H), 0.0);
          col += uSunC * uSunI * (pow(nh, 900.0) * 6.0 + pow(nh, 120.0) * 0.25) * step(0.0, uSunDir.y);
          // пена и мокрая кромка у берега
          float fn = texture2D(tNorm, p * 0.33 + vec2(uT * 0.01, 0.0)).z, foam = (1.0 - smoothstep(0.01, 0.16, dp)) * smoothstep(0.6, 0.9, fn + 0.2 * sin(uT * 0.9 + dp * 20.0)) * 0.55;
          col = mix(col, lit * 0.9, foam);
          float a = max(0.42 + 0.58 * smoothstep(0.0, 2.8, dp) + F * 0.1, foam);
          gl_FragColor = vec4(col, clamp(a + 0.05, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }` };
    const q = this.renderer ? Math.min(768, Math.max(384, Math.round(this.renderer.domElement.width * 0.38))) : 640;
    const w = new Reflector(new THREE.PlaneGeometry(W, D), { shader, textureWidth: q, textureHeight: Math.round(q * 0.6), clipBias: 0.002, multisample: 0 });
    w.rotation.x = -Math.PI / 2; w.position.set(cx, SEA_Y, cz);
    const m = w.material; m.fog = true; m.transparent = true; m.depthWrite = false;
    Object.assign(m.uniforms.tNorm, { value: TEX.noiseN }); m.uniforms.tDepth.value = dt;
    if (TEX.noiseN) { TEX.noiseN.wrapS = TEX.noiseN.wrapT = THREE.RepeatWrapping; }
    // отражение — без травы и цветов (слой 1) и только когда камера над водой
    const draw = w.onBeforeRender;
    w.onBeforeRender = (r, sc, cam) => { const u = m.uniforms.uRefl, on = cam.position.y > SEA_Y + 0.2 && this.reflOn && (o.near(cam.position.x, cam.position.z) || (this.mapOn && o.key === 'lake3'));
      u.value = on ? 1 : 0; if (on) draw(r, sc, cam); };   // вдали от озера отражение не считаем — вода просто цвета глубины
    w.renderOrder = 2; this.reflOn = true; this[o.key] = w; this.group.add(w);
  }
  // море на юге: до горизонта, карта глубины — по всей ширине карты
  buildSea() {
    const z1 = -2560, W = 2 * HALF + 16000, D = 9000 + z1 + HALF;
    this.buildLake({ W, D, cx: 0, cz: z1 - D / 2, box: [-HALF, -HALF, 2 * HALF, z1 + HALF], NX: 512, NZ: 64, near: (x, z) => z < coastZ(x) + 700, key: 'sea3' });
    const u = this.sea3.material.uniforms; u.uDeep.value.setHex(0x05304a); u.uShallow.value.setHex(0x2fa3a6);
  }
  // свет и время — из main (солнце, небо)
  waterSync(t, sunDir, sunC, sunI, amb) { for (const w of [this.lake3, this.sea3]) { const u = w?.material.uniforms; if (!u) continue; u.uT.value = t; u.uSunDir.value.copy(sunDir); u.uSunC.value.copy(sunC); u.uSunI.value = sunI / 3; u.uAmb.value.copy(amb); if (this.scene.fog) u.uSky.value.copy(this.scene.fog.color); } if (this.fallsMat) this.fallsMat.uniforms.uAmb.value.copy(amb); }

  get lake() { return LAKE; }
  // подписи на карте: деревни, озеро, перевал, акведук
  get labels() {
    return [...VIL.map(v => ({ name: v.name, x: v.x, z: v.z, kind: 'vil' })), { name: 'Озеро Шашкизее', x: LAKE.x, z: LAKE.z + 40, kind: 'lake' },
      ...(this.passTop ? [{ name: 'Перевал Шашкихорн', x: this.passTop.x, z: this.passTop.z, kind: 'peak' }] : []), { name: 'Акведук', x: BR.x, z: BR.z, kind: 'poi' }, ...(this.falls ? [{ name: 'Водопад', x: this.falls.x, z: this.falls.z, kind: 'poi' }] : []), ...(this.extra?.lh ? [{ name: 'Маяк', x: this.extra.lh.x, z: this.extra.lh.z, kind: 'poi' }] : []), { name: 'Пляж', x: 880, z: coastZ(880) + 30, kind: 'poi' }, { name: 'Подъёмники', x: 1290, z: 3150, kind: 'poi' }, ...(this.sites?.houses || []).filter(h => h.kind === 'gasstation').map(h => ({ name: 'Заправка', x: h.x, z: h.z, kind: 'poi' })), { name: 'Осенний лес', x: -2700, z: 600, kind: 'poi' }, { name: 'Автобан А1', x: 2780, z: -1150, kind: 'poi' }, { name: 'Море', x: 0, z: -3250, kind: 'lake' }];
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
        col.setHex(0x79a052).lerp(tmp.setHex(0x2f5a2c), ss(0.3, 0.5, f) * treeLine(h, f) * (1 - vilW(x, z)) * 0.85).lerp(tmp.setHex(0xb8742e), autW(x, z) * ss(0.3, 0.5, f) * 0.7 * (1 - ss(180, 240, h)));
        if (coastZ(x) - z > -70 && h < SEA_Y + 5) col.setHex(0xd9c79a);   // пляж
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
    for (const [w0, cl0] of [[5, 'rgba(20,20,24,0.8)'], [2.6, '#f4f4f0']]) for (const L of this.lines) { const w = L.mw ? (w0 > 3 ? 8 : 4.4) : w0, cl = L.mw && w0 < 3 ? '#f0c14b' : cl0; g.beginPath(); for (let i = 0; i < L.pts.length; i += 2) { const [px, py] = to(L.pts[i], L.pts[i + 1]); i ? g.lineTo(px, py) : g.moveTo(px, py); } if (L.closed) g.closePath(); g.strokeStyle = cl; g.lineWidth = w; g.stroke(); }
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
      const k = kind(n, p, [this.bake(pm || p, i < 4 ? 384 : 256)].filter(Boolean), i < 4 ? 0.7 : i < 7 ? 0.5 : 0.3, 55, 16); k.tiers = [[p, 50, i < 7 ? 12 : 30], [pm || p, 160, i < 7 ? 110 : 160]]; }
    for (const n of ['itree', 'stree']) { const p = this.part(n), pm = this.part(n + '_m'); if (!p) continue; for (const [, m] of [...p, ...(pm || [])]) if (m.side === THREE.DoubleSide && !m.userData.sw) { m.userData.sw = 1; sway(m, 2.5, 0.012, n); }
      const k = kind(n, p, [this.bake(p, 384)].filter(Boolean), 0.5, 45, 24); if (pm) k.tiers = [[p, 32, 8], [pm, 140, 90]]; }
    for (const n of ['shrub4', 'shrubA', 'shrubB', 'fernA', 'fernB']) { const p = this.part(n); if (!p) continue; for (const [, m] of p) if (!m.userData.sw) { m.userData.sw = 1; sway(m, 0.2, 0.05, n); } kind(n, p, [], 0, n.startsWith('fern') ? 55 : n === 'shrub4' ? 70 : 85, n.startsWith('fern') ? 300 : n === 'shrub4' ? 260 : 320); }
    // осенние лиственные: та же модель, крона перекрашена по яркости листвы (жёлтая, оранжевая, багряная)
    const AUT = [];
    for (const n of ['itree', 'stree']) { const p = this.part(n), pm = this.part(n + '_m'); if (!p) continue;
      [[1.0, 0.62, 0.16], [0.92, 0.3, 0.1], [1.0, 0.82, 0.24]].forEach((c, ci) => {
        const tint = (parts) => parts.map(([g, m]) => { if (m.side !== THREE.DoubleSide) return [g, m]; const t = m.clone(), base = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
          const glsl = `{ float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = l * vec3(${c.map(v => v.toFixed(2)).join(', ')}) * 2.3; }`;
          t.onBeforeCompile = (sh, r) => { base.call(t, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + glsl); };
          t.customProgramCacheKey = () => key + '-aut' + ci; t.userData = { ...m.userData, tint: glsl }; return [g, t]; });
        const pa = tint(p), pma = pm ? tint(pm) : null, name = n + '@a' + ci;
        const k = kind(name, pa, [this.bake(pma || pa, 384)].filter(Boolean), 0.5, 45, 24); k.tiers = [[pa, 36, 14], [pma || pa, 170, 200]]; AUT.push(name); }); }
    const st = this.part('stump'); if (st) kind('stump', st, [], 0.4, 80, 140);
    if (RK) for (const n of ['namaqualand_boulder_02', 'namaqualand_boulder_05', 'rock_moss_set_01', 'rock_face_01', 'mountainside', 'dead_tree_trunk_02', 'coast_rocks_05']) if (RK[n]) { kind(n, RK[n].hi, [], 0); kind(n + '@s', RK[n].snowHi, [], 0); K[n + '@s'].rk = n; K[n].rk = n;
      K[n].tiers = [[RK[n].hi, 90, 90], [RK[n].lo, 650, 420]]; K[n + '@s'].tiers = [[RK[n].snowHi, 90, 90], [RK[n].snowLo, 650, 420]]; }   // камни: вблизи подробные, до 650 м — упрощённые, дальше не рисуются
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
    const inPasture = (x, z) => { for (const P of [...this.sites.pastures, ...this.sites.fields]) { const dx = x - P.x, dz = z - P.z; if (Math.abs(dx * P.tx + dz * P.tz) < P.w / 2 + 3 && Math.abs(dx * P.tz - dz * P.tx) < P.d / 2 + 3) return true; } return false; };
    const big = ['fir1', 'fir2', 'fir3'], mid = ['fir4', 'fir5', 'fir6'], small = ['fir7', 'fir8'];
    for (let z = -HALF + 20; z < HALF - 20; z += S) for (let x = -HALF + 20; x < HALF - 20; x += S) {
      const px = x + rr(-4, 4), pz = z + rr(-4, 4), u = rnd();
      const d = this.nearRoad(px, pz); if (d < RW + 5) continue;
      if (nearPad(px, pz) || inPasture(px, pz)) continue;
      const y = this.gH(px, pz), e = lakeE(px, pz); if (e < 1.13 || y < SEA_Y + 1.4 || this.extAt(px, pz, 0) > 0.35) continue;   // не в воде и не на пляже
      valley(px, pz, _v); const W = _v[0], f = fbm(px * 0.005 + 5, pz * 0.005, 3), tl = treeLine(y, f), wV = vilW(px, pz), snow = snowW(px, pz, y) > 0.5;
      const hl = this.gH(px - 3, pz), hr = this.gH(px + 3, pz), hd = this.gH(px, pz - 3), hu = this.gH(px, pz + 3), slope = Math.hypot(hr - hl, hu - hd) / 6;
      if (slope > 1.3) { if (u < 0.03 && d > 70) place(pick(['rock_face_01', 'namaqualand_boulder_02']), px, pz, 1, rr(3, 7), snow); continue; }   // скалы на обрывах
      if (y > 290) { if (u < 0.01 && d > 50) place(pick(['rock_face_01', 'namaqualand_boulder_02']), px, pz, 1, rr(3, 8), snow); else if (u < 0.02) place(pick(['rock_moss_set_01', 'namaqualand_boulder_05']), px, pz, 1, rr(1, 3), snow); continue; }
      // лес: сплошной на склонах, пятнами в долинах, не в деревнях
      const forest = tl * Math.max(ss(0.03, 0.3, 1 - W) * ss(0.2, 0.38, f), W * 0.45 * ss(0.55, 0.65, f)) * (1 - wV * 0.92);
      const edge = tl * (1 - wV) * 0.03 * W;
      const aw = autW(px, pz);
      if (u < forest * 0.85) { if (aw > 0.2 && y < 215 && hash(Math.round(px * 3), Math.round(pz * 3)) < aw * 0.74) place(pick(AUT), px, pz, rr(0.95, 1.4)); else place(pick(y > 200 || f < 0.4 ? [...mid, ...small, 'fir3'] : rnd() < 0.55 ? big : mid), px, pz, rr(0.8, 1.25)); }
      else if (u < forest * 0.85 + edge) place(pick(rnd() < 0.6 ? small : mid), px, pz, rr(0.7, 1.1));
      else if (u < forest * 0.85 + edge + (0.006 + aw * 0.03) * W && y < 160) place(pick(aw > 0.3 ? AUT : ['itree', 'stree']), px, pz, rr(0.9, 1.3));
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
      // дальние картинки — участками 2,3 × 2,3 км (3 × 3 на карту): участки сзади отсекаются камерой, дальше 5,5 км не рисуются
      const TS = 2 * HALF / 3, tl = new Map(); for (const it of k.items) { const key = Math.min(2, Math.floor((it.x + HALF) / TS)) * 100 + Math.min(2, Math.floor((it.z + HALF) / TS)); let L = tl.get(key); if (!L) tl.set(key, L = []); L.push(it); }
      for (const [g, m] of k.far) { const fm = lod ? hideMat(m, RH) : m;
        for (const L of tl.values()) { const im = new THREE.InstancedMesh(g, fm, L.length); let cx = 0, cz = 0;
          L.forEach((it, i) => { im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q.setFromEuler(e.set(0, it.ry, 0)), sv.setScalar(it.sc))); cx += it.x / L.length; cz += it.z / L.length; });
          if (lod) { const c = new THREE.Color(); L.forEach((it, i) => { const h = hash(Math.round(it.x), Math.round(it.z)); im.setColorAt(i, c.setRGB(0.78 + h * 0.24, 0.8 + h * 0.2, 0.74 + h * 0.2)); }); }
          im.castShadow = !lod; im.receiveShadow = true; im.computeBoundingSphere(); this.group.add(im); this.big.push({ o: im, x: cx, z: cz, far: 5500 }); } }
      if (lod) {
        const tiers = k.tiers.map(([parts, RN, cap0], ti) => { const cap = Math.min(k.items.length, cap0); return { RN, cap, meshes: parts.map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, cap); im.count = 0; if (ti === 0) im.layers.set(1); im.castShadow = ti === 0 || k.tiers.length === 1; im.receiveShadow = true; im.frustumCulled = false; this.group.add(im); return im; }) }; });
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
        const im = new THREE.InstancedMesh(g, m, n.startsWith('grass') ? 2200 : 500); im.count = 0; im.frustumCulled = false; im.layers.set(1); im.castShadow = false; im.receiveShadow = true; this.group.add(im); return im; });
      this.cover.push({ n, grass: n.startsWith('grass'), meshes, cap: meshes[0].instanceMatrix.count });
    }
  }
  inField(x, z) { for (const P of this.sites.fields) { const dx = x - P.x, dz = z - P.z; if (Math.abs(dx * P.tx + dz * P.tz) < P.w / 2 - 1 && Math.abs(dx * P.tz - dz * P.tx) < P.d / 2 - 1) return true; } return false; }
  // поля: сетка по рельефу с текстурой рядов
  buildFields() {
    const T = {}, tex = kind => T[kind] || (T[kind] = fieldTex(kind));
    const by = {};
    for (const F of this.sites.fields) {
      const NU = 18, NV2 = 10, pos = [], uv = [], idx = [], vx = -F.tz * F.sd, vz = F.tx * F.sd;
      for (let j = 0; j <= NV2; j++) for (let i = 0; i <= NU; i++) { const a = (i / NU - 0.5) * F.w, b = (j / NV2 - 0.5) * F.d, x = F.x + F.tx * a + vx * b, z = F.z + F.tz * a + vz * b;
        pos.push(x, this.gH(x, z) + 0.07, z); uv.push(a / 9, b / 9); if (i && j) { const k = j * (NU + 1) + i; idx.push(k - NU - 2, k - 1, k - NU - 1, k - NU - 1, k - 1, k); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      (by[F.kind] = by[F.kind] || []).push(g);
    }
    for (const [k, gs] of Object.entries(by)) { const m = new THREE.Mesh(mergeGeometries(gs), new THREE.MeshStandardMaterial({ map: tex(k), roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; this.group.add(m); }
    // на скошенной пшенице — рулоны
    const hay = []; for (const F of this.sites.fields) if (F.kind === 'wheat' && hash(Math.round(F.x), Math.round(F.z)) < 0.5) for (let k = 0; k < 6; k++) { const a = (hash(k, Math.round(F.x)) - 0.5) * F.w * 0.8, b = (hash(Math.round(F.z), k) - 0.5) * F.d * 0.8, x = F.x + F.tx * a - F.tz * F.sd * b, z = F.z + F.tz * a + F.tx * F.sd * b; hay.push({ x, z, y: this.gH(x, z), ry: hash(k, k) * 6.28, wrap: false }); }
    this.buildHay(hay);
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
      if (this.inField(cx, cz)) continue;
      const f = fbm(cx * 0.01 + 3, cz * 0.01, 2), h0 = this.gH(cx, cz);
      const dens = (0.6 + f * 0.9) * (1 - snowW(cx, cz, h0)) * (1 - ss(200, 250, h0) * 0.6);
      if (dens < 0.08) continue;
      const far = dd > 40 * 40 ? 0.55 : 1, nT = Math.round(dens * 9 * far);
      for (let t = 0; t < nT; t++) {
        const a = hash(i * 7 + t, j * 13 - t), b = hash(i * 11 - t, j * 5 + t * 3), px = (i + a) * C, pz = (j + b) * C;
        const dr = this.nearRoad(px, pz); if (dr < RW + 0.4) continue;
        const py = this.gH(px, pz); if (py < SEA_Y + 2.4 || lakeE(px, pz) < 1.1 || this.extAt(px, pz, 0) > 0.3) continue;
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
      if (R.link || Math.hypot(p.x - px, p.z - pz) < (far ? 330 : 80)) continue;
      if (this.npcs.some(o => o !== c && o.ri === p.ri && Math.abs(o.k - k) * R.step < 60)) continue;
      const pass = R.name === 'Перевал Шашкихорн';
      const mw = R.w > 0, ln = rnd();
      Object.assign(c, { ri: p.ri, k, dir: rnd() < 0.5 ? 1 : -1, vmax: pass ? rr(9, 13) : mw ? (ln < 0.4 ? rr(22, 27) : ln < 0.75 ? rr(28, 34) : rr(35, 44)) : rr(16, 25), lane: mw ? (ln < 0.4 ? 10.2 : ln < 0.75 ? 6.6 : 3.0) : pass || rnd() < 0.7 ? 5.25 : 1.75, stop: 0 }); c.v = c.vmax; c.mesh.visible = true; return true;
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
  spawn(P) { const m = this.marina || { x: 0, z: 0 }, p = makeLot(m.x, m.z).spawn(); P.u = -p.x; P.s = p.z; P.psi = 0; }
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
    // автобан: разделитель и отбойники — линии вдоль дороги, считаем по боковому смещению от оси
    if (this.mwRi !== undefined) for (const off of [len * 0.3, -len * 0.3]) { const cx = x + fx * off, cz = z + fz * off, q = this.nearestSampleFast(cx, cz); if (!q || q.ri !== this.mwRi) continue;
      const nx = -q.tz, nz = q.tx, lat = (cx - q.x) * nx + (cz - q.z) * nz, al = Math.abs(lat), sg = lat < 0 ? -1 : 1, e = q.w - 0.7;
      if (q.med && al < 0.3 + rad) push(nx * sg, nz * sg, 0.3 + rad - al);
      if ((sg > 0 ? q.gR : q.gL) && al > e - rad && al < e + 1.5) push(-nx * sg, -nz * sg, al - (e - rad)); }
    const B = HALF - 40;
    if (x > B) push(-1, 0, x - B); if (x < -B) push(1, 0, -B - x); if (z > B) push(0, -1, z - B); if (z < -B) push(0, 1, -B - z);
    if (hit) { P.u = -x; P.s = z; P.vx = Vx * fx + Vz * fz; P.vy = Vx * Math.cos(P.psi) - Vz * Math.sin(P.psi); P.r *= 0.5; }
    return hit;
  }
  update(dt, t, x, z, P) {
    if (!this.built) return;
    // подробная земля: после перемещения (lastN сброшен) — вся сразу, на ходу — по плитке за кадр
    if (!this.lastN || this.tilesLeft || Math.hypot(x - this.lastT[0], z - this.lastT[1]) > 40) { this.lastT = [x, z]; this.tilesLeft = this.refreshTiles(x, z, this.lastN ? 1 : 99); }
    if (!this.lastN || Math.hypot(x - this.lastN[0], z - this.lastN[1]) > 8) { this.lastN = [x, z]; this.refreshNear(x, z); }
    if (!this.lastC || Math.hypot(x - this.lastC[0], z - this.lastC[1]) > 4) { this.lastC = [x, z]; this.refreshCover(x, z); }
    if (!this.mapOn && (!this.lastB || Math.hypot(x - this.lastB[0], z - this.lastB[1]) > 50)) { this.lastB = [x, z]; for (const b of this.big) b.o.visible = Math.hypot(b.x - x, b.z - z) < b.far; }
    if (dt > 0) this.stepTraffic(Math.min(dt, 0.05), x, z, P);
    for (const f of this.anim) f(dt, t);
  }
}
