// Готовые трассы и общая геометрия трасс (для движка Track, редактора и онлайн-гонок).
// Трасса задаётся опорными точками [x, z, x, z, ...] в метрах; по ним строится гладкая замкнутая кривая.
import * as THREE from 'three';

export const STEP = 2;
// осевая: точки через STEP метров, касательная, нормаль вправо, сглаженная кривизна (> 0 — поворот вправо)
export function sampleLoop(pts, step = STEP) {
  const v = []; for (let i = 0; i + 1 < pts.length; i += 2) v.push(new THREE.Vector3(pts[i], 0, pts[i + 1]));
  const curve = new THREE.CatmullRomCurve3(v, true, 'centripetal'), L0 = curve.getLength(), n = Math.max(24, Math.round(L0 / step)), sp = curve.getSpacedPoints(n);
  const S = []; for (let i = 0; i < n; i++) S.push({ x: sp[i].x, z: sp[i].z, i, s: i * step });
  for (let i = 0; i < n; i++) { const a = S[(i - 1 + n) % n], b = S[(i + 1) % n], tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1; const p = S[i]; p.tx = tx / l; p.tz = tz / l; p.rx = -p.tz; p.rz = p.tx; }
  const k0 = S.map((p, i) => { const a = S[(i - 5 + n) % n], b = S[(i + 5) % n]; return -(a.tx * b.tz - a.tz * b.tx) / (10 * step); });
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -4; j <= 4; j++) s += k0[(i + j + n) % n]; S[i].k = s / 9; }
  return { S, n, L: n * step };
}

// проверка трассы: длина, самый крутой поворот, места, где трасса сама себя задевает или пересекает
export function checkTrack(def) {
  const out = { ok: true, L: 0, minR: Infinity, bad: [], tight: [], msg: '' };
  if (!def.pts || def.pts.length < 8) { out.ok = false; out.msg = 'Нужно минимум 4 точки'; return out; }
  const { S, n, L } = sampleLoop(def.pts, 4), hw = def.hw || 9; out.L = L;
  // радиус поворота
  for (let i = 0; i < n; i++) { const r = 1 / Math.max(1e-6, Math.abs(S[i].k)); if (r < out.minR) out.minR = r; if (r < hw + 4) out.bad.push(i); else if (r < hw * 1.6 + 8) out.tight.push(i); }
  const sharp = out.bad.length > 0;
  // чужие участки ближе, чем ширина трассы с отбойниками
  const need = hw * 2 + 6, C = 24, grid = new Map();
  for (const p of S) { const key = Math.floor(p.x / C) * 10007 + Math.floor(p.z / C); let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(p.i); }
  const sep = Math.ceil((need * 2.2) / 4);
  for (const p of S) { const gx = Math.floor(p.x / C), gz = Math.floor(p.z / C);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of grid.get((gx + dx) * 10007 + gz + dz) || []) {
      const di = Math.abs(p.i - j); if (Math.min(di, n - di) < sep) continue; const q = S[j]; if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < need * need) { out.bad.push(p.i); break; } } }
  out.S = S; out.n = n;
  if (L < 500) { out.ok = false; out.msg = 'Слишком короткая — нужно хотя бы 500 м'; }
  else if (sharp && out.bad.length) { out.ok = false; out.msg = 'Слишком крутой поворот (красный) — отодвинь точки'; }
  else if (out.bad.length) { out.ok = false; out.msg = 'Трасса пересекает или задевает сама себя (красное) — раздвинь участки'; }
  else if (out.tight.length) out.msg = 'Есть очень крутые повороты — придётся сильно тормозить';
  return out;
}

// генераторы фигур
const stadium = (L, R, rot = 0) => {   // овал: две прямые и два полукруга; старт — середина правой прямой
  const p = [], seg = (x, z) => { const c = Math.cos(rot), s = Math.sin(rot); p.push(+(x * c - z * s).toFixed(1), +(x * s + z * c).toFixed(1)); };
  for (let z = 0; z < L / 2; z += 60) seg(R, z);
  for (let a = 0; a <= 180; a += 22.5) { const t = a * Math.PI / 180; seg(R * Math.cos(t), L / 2 + R * Math.sin(t)); }
  for (let z = L / 2 - 60; z > -L / 2; z -= 60) seg(-R, z);
  for (let a = 180; a <= 360; a += 22.5) { const t = a * Math.PI / 180; seg(R * Math.cos(t), -L / 2 + R * Math.sin(t)); }
  for (let z = -L / 2 + 60; z < 0; z += 60) seg(R, z);
  return p;
};
const polar = (f, N = 64, a0 = 0) => { const p = []; for (let i = 0; i < N; i++) { const t = a0 + i / N * Math.PI * 2, r = f(t); p.push(+(Math.cos(t) * r).toFixed(1), +(Math.sin(t) * r).toFixed(1)); } return p; };
// прямоугольник со скруглёнными углами и плавной шиканой на дальней прямой
function cityRing(W, H, R) {
  const p = [], add = (x, z) => p.push(+x.toFixed(1), +z.toFixed(1)), x0 = W / 2, z0 = H / 2;
  for (let z = 0; z < z0 - R; z += 70) add(x0, z);
  const arc = (cx, cz, a0) => { for (let a = 0; a <= 90; a += 22.5) { const t = (a0 + a) * Math.PI / 180; add(cx + R * Math.cos(t), cz + R * Math.sin(t)); } };
  arc(x0 - R, z0 - R, 0);
  for (let x = x0 - R - 70; x > -x0 + R; x -= 70) add(x, z0);
  arc(-x0 + R, z0 - R, 90);
  // дальняя прямая с шиканой: мягкое смещение на 26 м
  for (let z = z0 - R - 60; z > -z0 + R; z -= 40) { const t = (z0 - R - z) / (H - 2 * R), d = 26 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.3) / 0.4))) ** 2; add(-x0 - d, z); }
  arc(-x0 + R, -z0 + R, 180);
  for (let x = -x0 + R + 70; x < x0 - R; x += 70) add(x, -z0);
  arc(x0 - R, -z0 + R, 270);
  for (let z = -z0 + R + 70; z < 0; z += 70) add(x0, z);
  return p;
}

// готовые трассы: широкие, без шпилек — чтобы гоняться с друзьями
export const PRESETS = [
  { id: 'oval', name: 'Скоростной овал', sub: 'Две длинные прямые и два широких поворота — проходится почти в пол', light: 'trkday', hw: 10, pts: stadium(520, 105) },
  { id: 'city', name: 'Городское кольцо', sub: 'Четыре поворота под 90° и плавная шикана на дальней прямой', light: 'yas', hw: 9, pts: cityRing(420, 760, 70) },
  { id: 'coast', name: 'Побережье', sub: 'Длинная плавная трасса: быстрые дуги и затяжные виражи', light: 'trkday', hw: 9, pts: polar(t => 470 * (1 + 0.14 * Math.sin(3 * t) + 0.08 * Math.cos(2 * t + 0.6)), 72) },
  { id: 'kart', name: 'Картинг-парк', sub: 'Короткая и извилистая — постоянно рядом с соперниками', light: 'trkday', hw: 8, pts: polar(t => 190 * (1 + 0.24 * Math.cos(2 * t) + 0.1 * Math.sin(3 * t + 0.4)), 56) },
];
