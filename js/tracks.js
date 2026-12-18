// Трассы из кусков (как конструктор): прямые, повороты, углы, шпильки, шиканы, мосты.
// Трасса = список кусков; из него получается плотная осевая с высотой, по ней строится гладкая замкнутая кривая.
// Конец последнего куска сам соединяется со стартом плавной вставкой («авто-замыкание»).
import * as THREE from 'three';

export const STEP = 2;
export const BRIDGE_H = 8.5;   // высота моста над землёй, м (под ним проезжает трасса)

// куски: kind — s (прямая), c (дуга), ch (шикана), br (мост), up/dn (подъём/спуск); sd — направление поворота (1 — вправо)
export const PIECES = [
  { id: 's', name: 'Прямая', sub: '50 м', kind: 's', len: 50 },
  { id: 's2', name: 'Длинная прямая', sub: '120 м', kind: 's', len: 120 },
  { id: 'c45l', name: 'Дуга', sub: '45° влево', kind: 'c', R: 90, a: 45, sd: -1 },
  { id: 'c45r', name: 'Дуга', sub: '45° вправо', kind: 'c', R: 90, a: 45, sd: 1 },
  { id: 'c90l', name: 'Поворот', sub: '90° влево', kind: 'c', R: 48, a: 90, sd: -1 },
  { id: 'c90r', name: 'Поворот', sub: '90° вправо', kind: 'c', R: 48, a: 90, sd: 1 },
  { id: 'k90l', name: 'Резкий угол', sub: '90° влево', kind: 'c', R: 21, a: 90, sd: -1 },
  { id: 'k90r', name: 'Резкий угол', sub: '90° вправо', kind: 'c', R: 21, a: 90, sd: 1 },
  { id: 'k135l', name: 'Острый угол', sub: '135° влево', kind: 'c', R: 24, a: 135, sd: -1 },
  { id: 'k135r', name: 'Острый угол', sub: '135° вправо', kind: 'c', R: 24, a: 135, sd: 1 },
  { id: 'hpl', name: 'Шпилька', sub: '180° влево', kind: 'c', R: 22, a: 180, sd: -1 },
  { id: 'hpr', name: 'Шпилька', sub: '180° вправо', kind: 'c', R: 22, a: 180, sd: 1 },
  { id: 'chl', name: 'Шикана', sub: 'влево-вправо', kind: 'ch', R: 30, a: 40, sd: -1 },
  { id: 'chr', name: 'Шикана', sub: 'вправо-влево', kind: 'ch', R: 30, a: 40, sd: 1 },
  { id: 'br', name: 'Мост', sub: '240 м · над трассой', kind: 'br', len: 240 },
  { id: 'up', name: 'Подъём', sub: 'на высоту моста', kind: 'up', len: 100 },
  { id: 'dn', name: 'Спуск', sub: 'на землю', kind: 'dn', len: 100 },
];
export const PIECE = Object.fromEntries(PIECES.map(p => [p.id, p]));
const ss = t => t * t * (3 - 2 * t);

// раскладка кусков: точки каждые ~4 м, высота, где кончается каждый кусок; старт в (0,0), едем вправо (+x)
export function layPieces(list) {
  let x = 0, z = 0, a = 0, y = 0; const pts = [0, 0], ys = [0], parts = [];
  const step = (ds, da, yy) => { const am = a + da / 2; x += Math.cos(am) * ds; z += Math.sin(am) * ds; a += da; y = yy; pts.push(+x.toFixed(2), +z.toFixed(2)); ys.push(+y.toFixed(2)); };
  for (const id of list) {
    const P = PIECE[id]; if (!P) continue; const i0 = ys.length - 1, y0 = y;
    if (P.kind === 's') { const n = Math.ceil(P.len / 4); for (let k = 0; k < n; k++) step(P.len / n, 0, y); }
    else if (P.kind === 'c') { const L = P.R * P.a * Math.PI / 180, n = Math.ceil(L / 4); for (let k = 0; k < n; k++) step(L / n, P.sd * (P.a * Math.PI / 180) / n, y); }
    else if (P.kind === 'ch') { const L = P.R * P.a * Math.PI / 180, n = Math.ceil(L / 4), da = (P.a * Math.PI / 180) / n;
      for (const [sd, m] of [[P.sd, 1], [-P.sd, 2], [P.sd, 1]]) for (let k = 0; k < n * m / 1; k++) step(L / n, sd * da, y);
      for (let k = 0; k < 4; k++) step(5, 0, y); }
    else if (P.kind === 'br') { const n = Math.ceil(P.len / 4), hi = y0 > 1; for (let k = 1; k <= n; k++) { const t = k / n, u = t < 0.375 ? ss(t / 0.375) : t > 0.625 ? ss((1 - t) / 0.375) : 1; step(P.len / n, 0, hi ? BRIDGE_H : BRIDGE_H * u); } }
    else if (P.kind === 'up' || P.kind === 'dn') { const yT = P.kind === 'up' ? BRIDGE_H : 0, n = Math.ceil(P.len / 4); for (let k = 1; k <= n; k++) step(P.len / n, 0, y0 + (yT - y0) * ss(k / n)); }
    parts.push([i0, ys.length - 1]);
  }
  return { pts, ys, parts, end: { x, z, a, y } };
}

// авто-замыкание: плавная кривая от конца последнего куска к старту (с совпадающим направлением)
export function closeLoop(lay) {
  const { pts, ys, end } = lay, d = Math.hypot(end.x, end.z), da = Math.atan2(Math.sin(end.a), Math.cos(end.a));
  if (d < 6 && Math.abs(da) < 0.15 && end.y < 0.5) { pts.length -= 2; ys.length -= 1; return { pts, ys, auto: 0 }; }
  const T = Math.max(30, d * 0.9), p0 = [end.x, end.z], m0 = [Math.cos(end.a) * T, Math.sin(end.a) * T], p1 = [0, 0], m1 = [T, 0];
  const H = t => { const t2 = t * t, t3 = t2 * t; return [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2]; };
  const at = t => { const h = H(t); return [h[0] * p0[0] + h[1] * m0[0] + h[2] * p1[0] + h[3] * m1[0], h[0] * p0[1] + h[1] * m0[1] + h[2] * p1[1] + h[3] * m1[1]]; };
  let L = 0, prev = p0; for (let k = 1; k <= 64; k++) { const q = at(k / 64); L += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  const n = Math.max(2, Math.ceil(L / 4)), out = { pts: pts.slice(), ys: ys.slice(), auto: L, autoFrom: ys.length };
  for (let k = 1; k < n; k++) { const q = at(k / n); out.pts.push(+q[0].toFixed(2), +q[1].toFixed(2)); out.ys.push(+(end.y * (1 - ss(k / n))).toFixed(2)); }
  return out;
}

// точки трассы (с кэшем): из кусков или старым способом — из опорных точек
export function trackPoints(def) {
  const key = JSON.stringify(def.pieces || def.pts) + '|' + (def.pieces ? '' : def.pts.length); if (def._lay && def._lay.key === key) return def._lay;
  let r; if (def.pieces) { const lay = layPieces(def.pieces); r = { ...closeLoop(lay), parts: lay.parts, end: lay.end }; } else r = { pts: def.pts, ys: null, auto: 0 };
  r.key = key; Object.defineProperty(def, '_lay', { value: r, writable: true, configurable: true, enumerable: false }); return r;
}

// осевая: точки через STEP метров, касательная, нормаль вправо, высота, сглаженная кривизна (> 0 — поворот вправо)
export function sampleLoop(pts, step = STEP, ys = null) {
  const v = []; for (let i = 0, j = 0; i + 1 < pts.length; i += 2, j++) v.push(new THREE.Vector3(pts[i], ys ? ys[j] || 0 : 0, pts[i + 1]));
  const curve = new THREE.CatmullRomCurve3(v, true, ys ? 'catmullrom' : 'centripetal', 0.5), L0 = curve.getLength(), n = Math.max(24, Math.round(L0 / step)), sp = curve.getSpacedPoints(n);
  const S = []; for (let i = 0; i < n; i++) S.push({ x: sp[i].x, z: sp[i].z, y: Math.max(0, sp[i].y), i, s: i * step });
  for (let i = 0; i < n; i++) { const a = S[(i - 1 + n) % n], b = S[(i + 1) % n], tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1; const p = S[i]; p.tx = tx / l; p.tz = tz / l; p.rx = -p.tz; p.rz = p.tx; }
  const k0 = S.map((p, i) => { const a = S[(i - 5 + n) % n], b = S[(i + 5) % n]; return -(a.tx * b.tz - a.tz * b.tx) / (10 * step); });
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -4; j <= 4; j++) s += k0[(i + j + n) % n]; S[i].k = s / 9; }
  return { S, n, L: n * step };
}
export const loopOf = (def, step = STEP) => { const r = trackPoints(def); return sampleLoop(r.pts, step, r.ys); };

// проверка трассы: длина, самый крутой поворот, места, где трасса задевает сама себя (мост над трассой — можно)
export function checkTrack(def) {
  const out = { ok: true, L: 0, minR: Infinity, bad: [], tight: [], msg: '', turns: 0, bridges: 0 };
  const r = trackPoints(def);
  if (!r.pts || r.pts.length < 8) { out.ok = false; out.msg = def.pieces ? 'Добавь куски трассы снизу' : 'Нужно минимум 4 точки'; return out; }
  const { S, n, L } = sampleLoop(r.pts, 4, r.ys), hw = def.hw || 9; out.L = L; out.S = S; out.n = n;
  for (let i = 0; i < n; i++) { const rr = 1 / Math.max(1e-6, Math.abs(S[i].k)); if (rr < out.minR) out.minR = rr; if (rr < hw + 4) out.bad.push(i); else if (rr < hw * 1.6 + 8) out.tight.push(i); }
  const sharp = out.bad.length > 0;
  const need = hw * 2 + 6, C = 24, grid = new Map();
  for (const p of S) { const key = Math.floor(p.x / C) * 10007 + Math.floor(p.z / C); let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(p.i); }
  const sep = Math.ceil((need * 2.2) / 4); let cross = false;
  for (const p of S) { const gx = Math.floor(p.x / C), gz = Math.floor(p.z / C);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of grid.get((gx + dx) * 10007 + gz + dz) || []) {
      const di = Math.abs(p.i - j); if (Math.min(di, n - di) < sep) continue; const q = S[j]; if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 >= need * need) continue;
      if (Math.abs(q.y - p.y) > 6) { cross = true; continue; } out.bad.push(p.i); break; } }
  // сколько поворотов и мостов
  let inT = false; for (let i = 0; i < n; i++) { const t = Math.abs(S[i].k) > 1 / 120; if (t && !inT) out.turns++; inT = t; }
  let inB = false; for (let i = 0; i < n; i++) { const b = S[i].y > BRIDGE_H - 1; if (b && !inB) out.bridges++; inB = b; }
  out.cross = cross;
  if (L < 500) { out.ok = false; out.msg = 'Слишком короткая — нужно хотя бы 500 м'; }
  else if (sharp && out.bad.length) { out.ok = false; out.msg = def.pieces ? 'Конец не может красиво соединиться со стартом (красное) — поверни трассу к старту' : 'Слишком крутой поворот (красный) — отодвинь точки'; }
  else if (out.bad.length) { out.ok = false; out.msg = 'Трасса задевает сама себя (красное) — разведи участки или проведи один над другим мостом'; }
  else if (out.tight.length) out.msg = 'Готово · есть резкие повороты — придётся тормозить';
  return out;
}
// сложность 1..5 — по резким поворотам, их числу и мостам
export function difficulty(c) {
  if (!c?.S) return 1; const tight = new Set(c.tight.map(i => Math.floor(i / 8))).size;
  return Math.max(1, Math.min(5, Math.round(1 + c.turns / 5 + tight / 5 + (c.minR < 30 ? 1 : 0))));
}

// готовые трассы: из тех же кусков, что и в конструкторе
export const PRESETS = [
  { id: 'ring8', name: 'Восьмёрка', sub: 'Трасса проходит сама над собой по мосту · быстрые повороты', light: 'trkday', hw: 9,
    pieces: ['br', 'c90r', 's2', 'c90r', 's', 'c90r', 's2', 's2', 's', 'c90l', 's2', 'c90l', 's', 's', 'k90l'] },
  { id: 'tech', name: 'Технический парк', sub: 'Шиканы, резкие углы и две шпильки подряд — решают тормоза', light: 'trkday', hw: 9,
    pieces: ['s2', 'chl', 's', 'k90r', 's2', 's2', 'k90r', 's', 'hpr', 'hpl', 's', 's2', 's2', 'chr', 's', 'k90r', 's2', 's', 'k90r'] },
  { id: 'harbor', name: 'Порт на закате', sub: 'Длинные прямые, жёсткие торможения в углы, эстакада вдоль набережной', light: 'yas', hw: 10,
    pieces: ['s2', 'chr', 's2', 'k90r', 's2', 'c45l', 'c45r', 'k90r', 's2', 's2', 'br', 'k90r', 'hpl', 'hpr', 's2', 's2', 'k90r'] },
  { id: 'snake', name: 'Змейка', sub: 'Связка поворотов без передышки и зигзаг из шпилек', light: 'trkday', hw: 9,
    pieces: ['s2', 'c90r', 'c90l', 'c90r', 'c90l', 'c90r', 's2', 'c90r', 'c45l', 'c45r', 's', 'hpl', 's', 'hpr', 's2', 's2', 'c90r', 's2', 's2', 's2', 's', 's', 'c90r'] },
];
