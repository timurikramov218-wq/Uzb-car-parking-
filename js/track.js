// Гоночная трасса «Яс-Марина» (Абу-Даби): настоящая схема 5,28 км (геоданные f1-circuits, Tomislav Bacinger, MIT),
// асфальт с разметкой, поребрики в поворотах, зоны безопасности, бетонные отбойники с сеткой, трибуны, боксы,
// отель над трассой с LED-сеткой, марина с яхтами, пальмы, город на горизонте.
// Интерфейс как у открытого мира (WM): frame / collide / height / update / spawn — физика в мировых координатах.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEX, PHOTO } from './textures.js';
import { SEA_Y } from './road.js';
import { STEP, sampleLoop, trackPoints, BRIDGE_H } from './tracks.js';

const RAW = [-13.9,3.3,225.7,-29.1,238.3,-33.4,247.9,-43.3,254.4,-56.9,255.6,-70.5,252.1,-84.7,213.7,-247.7,207.2,-265.5,198.2,-278.7,183.2,-291.2,170.6,-297.4,102.7,-318.6,80.2,-330.0,63.4,-341.5,48.2,-355.8,36.7,-369.3,28.2,-380.5,17.9,-405.2,14.2,-424.0,13.9,-444.4,18.0,-468.7,25.7,-494.2,42.6,-559.0,48.6,-607.0,49.2,-641.1,46.2,-670.7,27.4,-822.8,15.0,-918.7,12.5,-929.8,10.2,-938.8,3.0,-948.0,-9.2,-958.2,-16.6,-960.7,-25.1,-961.6,-33.2,-960.3,-41.9,-956.8,-48.4,-950.3,-52.3,-944.2,-57.3,-933.9,-72.2,-889.7,-86.3,-825.6,-206.2,-468.4,-252.9,-330.0,-278.8,-252.9,-298.3,-193.0,-318.5,-118.8,-361.3,18.0,-402.1,141.2,-406.9,153.2,-408.1,162.2,-406.9,167.5,-402.3,172.7,-392.0,173.0,-353.8,168.5,-345.4,168.5,-338.6,176.6,-317.0,258.9,-312.5,274.3,-298.9,308.5,-286.4,332.9,-259.6,371.9,-229.0,407.5,-190.6,440.6,-27.5,569.2,9.6,599.3,38.9,620.2,77.9,645.5,111.4,664.8,165.6,691.0,215.1,713.2,288.6,748.0,320.1,760.7,337.8,760.8,356.6,757.0,373.7,747.1,382.8,738.3,388.8,729.7,394.9,716.9,398.4,704.4,400.4,692.9,398.8,673.7,394.9,659.8,389.4,646.4,381.4,634.4,370.1,623.5,356.0,614.0,341.2,607.5,319.5,604.3,147.9,590.6,126.7,587.8,117.6,585.8,108.0,582.3,15.8,524.7,6.5,517.7,0.2,509.7,-6.5,492.6,-27.9,392.2,-26.5,384.3,-21.6,379.0,-14.1,376.8,62.4,365.4,71.5,361.6,77.2,358.6,83.3,352.4,89.4,340.9,90.8,326.8,91.0,257.3,85.4,245.4,78.5,238.3,68.1,234.3,53.8,231.2,41.4,229.5,24.8,229.0,8.4,230.2,-151.3,254.7,-165.1,255.7,-182.6,255.1,-199.7,252.1,-211.4,248.2,-219.2,241.1,-227.3,232.4,-271.1,152.8,-293.8,116.2,-298.6,105.4,-301.9,91.1,-303.0,78.8,-303.2,64.2,-300.8,54.2,-294.9,46.9,-287.6,43.3,-270.9,40.3];
const Y0 = 0.45;
const BIOME_OK = k => (k === 'yas' || k === 'trkday' ? k : 'trkday');
export const YAS = { id: 'yas', name: 'Яс-Марина', sub: 'Настоящая схема трассы Формулы-1 в Абу-Даби: 16 поворотов, длинная прямая, шпилька и отель над трассой', light: 'yas', hw: 7.5, yas: true, pts: RAW };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + rnd() * (b - a);
function canvasTex(w, h, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const grain = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { const v = Math.random() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); } };
// лента вдоль трассы: lat(i) → [u0, u1], y(i, side) ; uv: по длине s/rep, поперёк 0..1 (или мировые)
function ribbon(S, rows, u0, u1, y0, y1, rep, world = 0) {
  const pos = [], uv = [], idx = []; let k = 0;
  for (const i of rows) {
    const j = ((i % S.length) + S.length) % S.length, p = S[j], a = u0(j), b = u1(j), s = i * STEP;
    for (const [u, t, y] of [[a, 0, y0], [b, 1, y1]]) { const x = p.x + p.rx * u, z = p.z + p.rz * u; pos.push(x, (typeof y === 'function' ? y(j) : y) + (p.y || 0), z); uv.push(world ? x / world : t, world ? z / world : s / rep); }
    if (k) { const q = (k - 1) * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } k++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };

export class Track {
  constructor(scene, road, def = YAS) {
    this.scene = scene; this.road = road; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group);
    this.def = def; this.id = def.id; this.hw = def.hw || 9; this.yas = !!def.yas;
    this.built = false; this.isTrack = true; this.key = BIOME_OK(def.light); this.order = [this.key]; this.events = []; this.anim = []; this.sea = true; this.noRing = true;
    this.title = this.yas ? ['Яс-Марина · Абу-Даби', 'Гоночная трасса 5,28 км · закат'] : [def.name, 'Гоночная трасса'];
  }
  // освободить видеопамять (свои трассы пересобираются при каждом выборе)
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const m of ms) { for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k]?.isCanvasTexture) m[k].dispose(); m.dispose(); } });
  }
  // ---------- осевая: сглаженная замкнутая кривая, точки через 2 м ----------
  centerline() {
    if (this.S) return;
    const r = trackPoints(this.def), { S, n, L } = sampleLoop(r.pts, STEP, r.ys); this.S = S; this.n = n; this.L = L;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of S) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    this.elev = S.some(p => p.y > 0.3);
    this.box = { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
    // сетка для быстрого поиска ближайшей точки осевой
    this.grid = new Map(); const C = 16;
    for (const p of S) { const key = Math.floor(p.x / C) * 10007 + Math.floor(p.z / C); let a = this.grid.get(key); if (!a) this.grid.set(key, a = []); a.push(p.i); }
  }
  near(x, z, hint = -1) {
    const C = 16, gx = Math.floor(x / C), gz = Math.floor(z / C); let b = -1, bd = 1e18;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const a = this.grid.get((gx + dx) * 10007 + gz + dz); if (!a) continue;
      for (const i of a) { if (hint >= 0) { const di = Math.abs(i - hint), d2 = Math.min(di, this.n - di); if (d2 > 80) continue; } const p = this.S[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = i; } } }
    if (b < 0) { if (hint >= 0) return this.near(x, z); for (const p of this.S) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; b = p.i; } } }
    const p = this.S[b], dx = x - p.x, dz = z - p.z, along = dx * p.tx + dz * p.tz;
    return { i: b, p, lat: dx * p.rx + dz * p.rz, s: (p.s + along + this.L) % this.L, d: Math.sqrt(bd) };
  }
  // ---------- отбойники: снаружи поворотов дальше (зона безопасности), не залезают на соседние участки трассы ----------
  walls() {
    const S = this.S, n = this.n, R = new Float32Array(n), Lf = new Float32Array(n);
    for (let i = 0; i < n; i++) { const k = S[i].k, a = Math.min(1, Math.abs(k) * 55); const b0 = this.hw + 3, out = b0 + 15 * a, inn = b0 + 1.5 * a; if (k > 0) { R[i] = inn; Lf[i] = out; } else { R[i] = out; Lf[i] = inn; } }
    const smooth = (A, r, f) => { const B = A.slice(); for (let i = 0; i < n; i++) { let v = f === 'max' ? 0 : 0; for (let j = -r; j <= r; j++) { const x = A[(i + j + n) % n]; v = f === 'max' ? Math.max(v, x) : v + x; } B[i] = f === 'max' ? v : v / (2 * r + 1); } return B; };
    let WR = smooth(smooth(R, 14, 'max'), 8), WL = smooth(smooth(Lf, 14, 'max'), 8);
    // соседние участки трассы: стена не дальше середины между осевыми
    for (let i = 0; i < n; i++) { const p = S[i], C = 16, gx = Math.floor(p.x / C), gz = Math.floor(p.z / C);
      for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) { const a = this.grid.get((gx + dx) * 10007 + gz + dz); if (!a) continue;
        for (const j of a) { const di = Math.abs(i - j); if (Math.min(di, n - di) < 45) continue; const q = S[j], ddx = q.x - p.x, ddz = q.z - p.z, al = ddx * p.tx + ddz * p.tz; if (Math.abs(al) > 30 || Math.abs(q.y - p.y) > 5) continue;
          const lat = ddx * p.rx + ddz * p.rz, lim = Math.max(this.hw + 1.6, Math.abs(lat) / 2 - 0.6); if (lat > 0) WR[i] = Math.min(WR[i], lim); else WL[i] = Math.min(WL[i], lim); } } }
    for (let i = 0; i < n; i++) if (S[i].y > 0.25) { const lim = this.hw + 1.4 + Math.max(0, 1 - S[i].y / 1.5) * 8; WR[i] = Math.min(WR[i], lim); WL[i] = Math.min(WL[i], lim); }   // на мосту и подъёмах — узкие бортики
    for (const [a, b] of this.tight || []) for (let i = a; i <= b; i++) { const j = (i + n) % n; WR[j] = Math.min(WR[j], 12); WL[j] = Math.min(WL[j], 12); }
    this.WR = smooth(WR, 3); this.WL = smooth(WL, 3);
  }
  // ---------- постройка ----------
  build(renderer) {
    if (this.built) return; this.built = true; const t0 = performance.now(); seed = 11;
    this.centerline();
    if (this.yas) { this.hotelI = this.near(-110, 252).i; this.tight = [[this.hotelI - 40, this.hotelI + 40]]; }
    this.walls();
    this.buildSurface(); this.buildWalls(); this.buildGround(); if (this.yas) this.buildHotel(); this.buildStands(); if (this.clearAt(this.n - 70, this.n + 90, 1, 36)) this.buildPits(); this.buildPoles(); if (this.elev) this.buildBridges(); this.buildPalms(); this.buildSkyline(); if (this.yas) this.buildMarina();
    this.lines = [{ pts: this.S.filter((p, i) => i % 4 === 0).flatMap(p => [p.x, p.z]), closed: true, name: this.def.name }];
    const st = this.S[this.n - 6]; this.marina = { x: st.x, z: st.z };
    const lab = (i, name, kind = 'poi') => { const p = this.S[(i + this.n) % this.n]; return { name, x: p.x, z: p.z, kind }; };
    this.labels = [lab(0, 'Старт / финиш')];
    if (this.yas) this.labels.push(lab(this.hotelI, 'Отель над трассой'), lab(this.near(-400, 160).i, 'Шпилька'), { name: 'Марина', x: this.marinaC.x, z: this.marinaC.z, kind: 'lake' });
    this.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
    this.ms = performance.now() - t0;
  }
  mat(o) { const m = new THREE.MeshStandardMaterial(o); return m; }
  // свободно ли место сбоку от участка i0..i1 (на расстоянии до w м за отбойником) — не залезет ли постройка на другой участок трассы
  clearAt(i0, i1, sd, w) {
    const n = this.n;
    for (let i = i0; i <= i1; i += 4) { const j = ((i % n) + n) % n, p = this.S[j]; if (p.y > 0.2) return false;
      for (const e of [2, w * 0.5, w]) { const l = sd * ((sd > 0 ? this.WR : this.WL)[j] + e), q = this.near(p.x + p.rx * l, p.z + p.rz * l), di = Math.abs(q.i - j); if (Math.min(di, n - di) > 25 && q.d < this.hw + 4 + w) return false; } }
    return true;
  }
  buildSurface() {
    const S = this.S, n = this.n, all = range(0, n), G = this.group, HW = this.hw;
    // асфальт трассы: тёмный, мелкое зерно, белые линии по краям
    const at = canvasTex(256, 1024, (g, w, h) => { g.fillStyle = '#2e2f33'; g.fillRect(0, 0, w, h); grain(g, w, h, 26000, 0.13); for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(w * 0.3 + Math.random() * w * 0.4, Math.random() * h, 2 + Math.random() * 8, 30 + Math.random() * 120); } g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(w * 0.42, 0, w * 0.16, h);
      g.fillStyle = '#e8e8e4'; g.fillRect(w * 0.012, 0, w * 0.022, h); g.fillRect(w * 0.966, 0, w * 0.022, h); });
    const po = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
    const tm = this.mat({ map: at, roughness: 0.82, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.35, 0.35), ...po });
    G.add(new THREE.Mesh(ribbon(S, all, () => -HW, () => HW, Y0, Y0, 24), tm));
    // зоны безопасности: светлее асфальт, мировые координаты
    const rt = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#55565a'; g.fillRect(0, 0, w, h); grain(g, w, h, 30000, 0.12); });
    const rm = this.mat({ map: rt, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    G.add(new THREE.Mesh(mergeGeometries([ribbon(S, all, () => HW - 0.05, i => this.WR[i % n] - 0.2, Y0 - 0.012, Y0 - 0.012, 1, 9), ribbon(S, all, i => -this.WL[i % n] + 0.2, () => -HW + 0.05, Y0 - 0.012, Y0 - 0.012, 1, 9)]), rm));
    // поребрики: красно-белые, в поворотах, с двух сторон
    const kt = canvasTex(64, 256, (g, w, h) => { for (let j = 0; j < 4; j++) { g.fillStyle = j % 2 ? '#f2f2ee' : '#d2151b'; g.fillRect(0, j * h / 4, w, h / 4); } grain(g, w, h, 3000, 0.08); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, w * 0.12, h); });
    const km = this.mat({ map: kt, roughness: 0.6, ...po }), kg = [];
    let i = 0; while (i < n) { if (Math.abs(S[i].k) < 1 / 240) { i++; continue; } let j = i; while (j < n && Math.abs(S[j].k) >= 1 / 240) j++; const a = i - 7, b = j + 7;
      kg.push(ribbon(S, range(a + n, b + n), () => HW - 0.1, () => HW + 1.3, Y0 + 0.012, Y0 + 0.05, 6), ribbon(S, range(a + n, b + n), () => -HW - 1.3, () => -HW + 0.1, Y0 + 0.05, Y0 + 0.012, 6)); i = j + 1; }
    if (kg.length) G.add(new THREE.Mesh(mergeGeometries(kg), km));
    // старт/финиш: клетчатая линия и стартовая решётка
    const ct = canvasTex(256, 32, (g, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 16, y * 16, 16, 16); } });
    ct.wrapS = ct.wrapT = THREE.ClampToEdgeWrapping;
    const sf = ribbon(S, [n - 1, n], () => -HW, () => HW, Y0 + 0.02, Y0 + 0.02, 2); const uvA = sf.attributes.uv; for (let q = 0; q < uvA.count; q++) uvA.setY(q, q < 2 ? 0 : 1);
    G.add(new THREE.Mesh(sf, this.mat({ map: ct, roughness: 0.7, ...po })));
    const gt = canvasTex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#f0f0ec'; g.fillRect(8, 6, w - 16, 10); g.fillRect(8, 6, 10, 60); g.fillRect(w - 18, 6, 10, 60); }); gt.wrapS = gt.wrapT = THREE.ClampToEdgeWrapping;
    const slots = []; for (let q = 0; q < 12; q++) { const p = S[n - 5 - q * 4], lat = (q % 2 ? 1 : -1) * Math.min(3.4, HW * 0.46), gq = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2).rotateY(Math.atan2(p.tx, p.tz) + Math.PI); gq.translate(p.x + p.rx * lat, Y0 + 0.022, p.z + p.rz * lat); slots.push(gq); }
    G.add(new THREE.Mesh(mergeGeometries(slots), this.mat({ map: gt, transparent: true, alphaTest: 0.4, roughness: 0.7, ...po })));
    this.grid0 = [...Array(12)].map((_, q) => ({ i: n - 5 - q * 4 - 1, lat: (q % 2 ? 1 : -1) * Math.min(3.4, HW * 0.46) }));
  }
  buildWalls() {
    const S = this.S, n = this.n, all = range(0, n), G = this.group;
    // бетонный отбойник: на внутренней стороне — рекламные щиты игры
    const ads = this.yas ? [['ШАШКОМАНИЯ', '#d2151b'], ['ЯС-МАРИНА', '#0d3b66'], ['АБУ-ДАБИ', '#1a1a1a'], ['ШАШКИ МАНИЯ', '#e85d04']] : [['ШАШКОМАНИЯ', '#d2151b'], [this.def.name.toUpperCase().slice(0, 16), '#0d3b66'], ['ОНЛАЙН-ГОНКИ', '#1a1a1a'], ['ШАШКИ МАНИЯ', '#e85d04']];
    const wt = canvasTex(2048, 64, (g, w, h) => { g.fillStyle = '#b9b6ae'; g.fillRect(0, 0, w, h); grain(g, w, h, 9000, 0.12);
      ads.forEach(([t, c], k) => { const x0 = k * w / 4 + 20, ww = w / 4 - 40; g.fillStyle = c; g.fillRect(x0, 8, ww, h - 16); g.fillStyle = '#fff'; g.font = 'italic 900 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x0 + ww / 2, h / 2 + 1); }); });
    const cm = this.mat({ map: wt, roughness: 0.85 }), ct = this.mat({ color: 0x9d9a92, roughness: 0.9 });
    const faces = [], tops = [], fence = [];
    for (const sd of [1, -1]) {
      const W = i => (sd > 0 ? this.WR : this.WL)[i % n];
      // внутренняя грань (к трассе), верх, наружная грань
      const inner = ribbon(S, all, i => sd * W(i), i => sd * W(i), Y0 - 0.05, Y0 + 1.05, 80);
      { const p = inner.attributes.position, u = inner.attributes.uv; for (let q = 0; q < u.count; q++) { const r = Math.floor(q / 2); u.setXY(q, sd * -r * STEP / 80, q % 2); } if (sd < 0) { const ix = inner.index.array; for (let q = 0; q < ix.length; q += 3) { const t = ix[q]; ix[q] = ix[q + 1]; ix[q + 1] = t; } inner.computeVertexNormals(); } }
      faces.push(inner);
      tops.push(ribbon(S, all, i => sd > 0 ? W(i) : -W(i) - 0.5, i => sd > 0 ? W(i) + 0.5 : -W(i), Y0 + 1.05, Y0 + 1.05, 4));
      fence.push(ribbon(S, all, i => sd * (W(i) + 0.25), i => sd * (W(i) + 0.25), Y0 + 1.05, Y0 + 4.2, 1));
    }
    const wm = new THREE.Mesh(mergeGeometries(faces), cm); wm.castShadow = true; G.add(wm);
    G.add(new THREE.Mesh(mergeGeometries(tops), ct));
    // сетка-забор: ромбы, прозрачность по альфа-тесту
    const ft = canvasTex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(70,74,80,1)'; g.lineWidth = 3; for (let k = -2; k < 6; k++) { g.beginPath(); g.moveTo(k * 32, 0); g.lineTo(k * 32 + 128, 128); g.stroke(); g.beginPath(); g.moveTo(k * 32 + 128, 0); g.lineTo(k * 32, 128); g.stroke(); } g.fillStyle = 'rgba(60,64,70,1)'; g.fillRect(0, 0, w, 5); });
    const fg = mergeGeometries(fence); { const u = fg.attributes.uv, p = fg.attributes.position; for (let q = 0; q < u.count; q++) u.setXY(q, Math.floor((q % ((n + 1) * 2)) / 2) * STEP / 1.2, q % 2 ? 3.15 / 1.2 : 0); }
    G.add(new THREE.Mesh(fg, this.mat({ map: ft, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 })));
    // стойки сетки
    const pg = new THREE.CylinderGeometry(0.05, 0.06, 3.2, 6); pg.translate(0, Y0 + 1.05 + 1.6, 0);
    const cnt = Math.floor(n / 2.5) * 2, posts = new THREE.InstancedMesh(pg, this.mat({ color: 0x5a5e64, metalness: 0.6, roughness: 0.4 }), cnt), M = new THREE.Matrix4(); let c = 0;
    for (let i = 0; i < n && c < cnt - 1; i += 2.5) { const p = S[Math.floor(i)]; for (const sd of [1, -1]) { const w = sd * ((sd > 0 ? this.WR : this.WL)[Math.floor(i)] + 0.25); M.makeTranslation(p.x + p.rx * w, p.y, p.z + p.rz * w); posts.setMatrixAt(c++, M); } }
    posts.count = c; G.add(posts);
  }
  // ---------- земля: остров вокруг трассы, марина, море ----------
  // расстояние до осевой: рядом — точно, вдали — по каждой 6-й точке
  dist(x, z) { const C = 16, gx = Math.floor(x / C), gz = Math.floor(z / C); let hit = false; for (let dx = -2; dx <= 2 && !hit; dx++) for (let dz = -2; dz <= 2; dz++) if (this.grid.has((gx + dx) * 10007 + gz + dz)) { hit = true; break; }
    if (hit) return this.near(x, z).d; let b = 1e18; for (let i = 0; i < this.n; i += 6) { const p = this.S[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < b) b = d; } return Math.sqrt(b); }
  groundH(x, z) {
    const d = this.dist(x, z);
    let land = 1 - ss(380, 470, d + 40 * Math.sin(x * 0.006) * Math.cos(z * 0.005));
    if (!this.yas) return SEA_Y - 3.5 + (Y0 - 0.06 - SEA_Y + 3.5) * land;
    land = Math.max(land, 1 - ss(330, 420, Math.hypot((x - 900) * 0.9, z + 620)));   // парк развлечений на северо-востоке
    const mc = this.marinaC, me = Math.hypot((x - mc.x) / mc.ax, (z - mc.z) / mc.az);
    const wet = (1 - ss(0.85, 1.05, me)) * ss(26, 40, d);
    land = Math.min(land, 1 - wet);
    return SEA_Y - 3.5 + (Y0 - 0.06 - SEA_Y + 3.5) * land;
  }
  buildGround() {
    // марина — в свободном месте у отеля, между секциями трассы
    if (this.yas) { let best = null; for (let k = 0; k < 400; k++) { const x = -260 + rnd() * 260, z = 260 + rnd() * 220, d = this.dist(x, z); if (!best || d > best.d) best = { x, z, d }; }
      this.marinaC = { x: best.x, z: best.z, ax: Math.max(40, best.d + 20), az: Math.max(30, best.d) }; }
    const B = this.box, [X0, X1, Z0, Z1] = this.yas ? [-1500, 1600, -1700, 1500] : [B.x0 - 600, B.x1 + 600, B.z0 - 600, B.z1 + 600], C = this.yas ? 12 : 10, nx = Math.round((X1 - X0) / C), nz = Math.round((Z1 - Z0) / C);
    const g = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, nx, nz).rotateX(-Math.PI / 2); g.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let q = 0; q < p.count; q++) { const x = p.getX(q), z = p.getZ(q); p.setY(q, this.groundH(x, z)); uv.setXY(q, x / 16, z / 16); }
    g.computeVertexNormals();
    const grass = !this.yas && this.key === 'trkday' && PHOTO.grass_d, gm = grass ? PHOTO.grass_d.clone() : null; if (gm) { gm.wrapS = gm.wrapT = THREE.RepeatWrapping; gm.needsUpdate = true; }
    const m = grass ? this.mat({ map: gm, color: 0xc8d8a8, roughness: 0.95 }) : this.mat({ map: PHOTO.sand_d || null, normalMap: PHOTO.sand_n || null, color: 0xf0dcc0, roughness: 0.95 });
    const mesh = new THREE.Mesh(g, m); this.group.add(mesh);
  }
  // ---------- отель над трассой: две башни, мост, сетчатый купол с подсветкой ----------
  facade(w, h, d, tile = 43) {
    // коробка без низа, uv в метрах / размер плитки фасада
    const pos = [], uv = [], idx = []; let k = 0;
    const quad = (a, b, c, e, uw, vh) => { pos.push(...a, ...b, ...c, ...e); uv.push(0, 0, uw / tile, 0, uw / tile, vh / tile, 0, vh / tile); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); k += 4; };
    const x = w / 2, z = d / 2;
    quad([-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z], w, h); quad([x, 0, -z], [-x, 0, -z], [-x, h, -z], [x, h, -z], w, h);
    quad([x, 0, z], [x, 0, -z], [x, h, -z], [x, h, z], d, h); quad([-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z], d, h);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  buildHotel() {
    const p = this.S[this.hotelI], H = new THREE.Group(); H.position.set(p.x, Y0, p.z); H.rotation.y = Math.atan2(p.tx, p.tz); this.group.add(H);
    const fm = this.mat({ map: PHOTO.fac4_d || TEX.facade, normalMap: PHOTO.fac4_n || null, emissiveMap: PHOTO.fac4_e || TEX.facadeLit, emissive: 0xffd8a0, emissiveIntensity: 0.9, metalnessMap: PHOTO.fac4_m || null, metalness: PHOTO.fac4_m ? 1 : 0.3, roughness: 0.35, envMapIntensity: 1.2 });
    const tw = [], roof = [];
    for (const sd of [1, -1]) { const g = this.facade(22, 44, 96); g.translate(sd * 33, 0, 0); tw.push(g); const r = new THREE.BoxGeometry(22, 0.6, 96); r.translate(sd * 33, 44.3, 0); roof.push(r); }
    const br = this.facade(44, 9, 24, 21); br.translate(0, 15, 0); tw.push(br); const bb = new THREE.BoxGeometry(44, 0.5, 24); bb.translate(0, 15, 0); roof.push(bb); const bt = new THREE.BoxGeometry(44, 0.5, 24); bt.translate(0, 24, 0); roof.push(bt);
    const tm = new THREE.Mesh(mergeGeometries(tw), fm); tm.castShadow = true; H.add(tm);
    H.add(new THREE.Mesh(mergeGeometries(roof), this.mat({ color: 0xd8d8d4, roughness: 0.6 })));
    // сетчатая оболочка из ромбов: две «капли» над башнями и свод над мостом
    const lat = canvasTex(256, 256, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w / 2, 0); g.lineTo(w, h / 2); g.lineTo(w / 2, h); g.closePath(); g.stroke(); });
    const shell = [];
    const lobe = (cx, rb, ra, hh, nu = 40, nv = 64) => { const pos = [], uv = [], idx = [];
      for (let j = 0; j <= nv; j++) { const ph = -Math.PI / 2 + Math.PI * j / nv, r = Math.pow(Math.max(0, Math.cos(ph)), 0.45);
        for (let i = 0; i <= nu; i++) { const th = Math.PI * i / nu; pos.push(cx + rb * Math.cos(th) * r, hh * Math.pow(Math.sin(th), 0.8) * r, ra * Math.sin(ph)); uv.push(i / nu * 14, j / nv * 34); } }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    shell.push(lobe(33, 17.5, 64, 58), lobe(-33, 17.5, 64, 58));
    { const pos = [], uv = [], idx = [], nu = 24, nv = 8; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const x = -18 + 36 * i / nu, z = -16 + 32 * j / nv; pos.push(x, 26 + 9 * (1 - (x / 18) ** 2) * (1 - 0.3 * (z / 16) ** 2), z); uv.push(i / nu * 8, j / nv * 8); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); shell.push(g); }
    const sg = mergeGeometries(shell);
    const led = this.mat({ map: lat, emissiveMap: lat, color: 0xc8ccd2, emissive: 0x3a6bff, emissiveIntensity: 1.6, metalness: 0.7, roughness: 0.3, alphaTest: 0.5, side: THREE.DoubleSide });
    const glass = this.mat({ color: 0x223044, metalness: 0.9, roughness: 0.08, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
    H.add(new THREE.Mesh(sg, led)); const gm = new THREE.Mesh(sg, glass); gm.renderOrder = 2; H.add(gm);
    const hsl = { h: 0 }; this.anim.push((dt, t) => { led.emissive.setHSL(0.6 + 0.12 * Math.sin(t * 0.13) + 0.05 * Math.sin(t * 0.41), 0.85, 0.5); });
  }
  // ---------- трибуны со зрителями ----------
  buildStands() {
    const S = this.S, n = this.n, crowd = canvasTex(512, 64, (g, w, h) => { g.fillStyle = '#2a2d33'; g.fillRect(0, 0, w, h);
      const C = ['#d2151b', '#f2f2ee', '#1c4fa0', '#f5b700', '#111', '#2e8b57', '#e85d04', '#ff6fa8']; for (let i = 0; i < 1400; i++) { g.fillStyle = C[Math.random() * C.length | 0]; const x = Math.random() * w, y = Math.random() * h; g.fillRect(x, y, 3, 4); g.fillStyle = '#d9a77a'; g.fillRect(x + 0.5, y - 2, 2, 2); } });
    const seat = [], roof = [], back = [];
    const stand = (i0, i1, sd, rows = 16) => { const off = i => (sd > 0 ? this.WR : this.WL)[(i + n) % n] + 3.5;
      for (let r = 0; r < rows; r++) { const l0 = i => sd * (off(i) + r * 0.85), l1 = i => sd * (off(i) + (r + 1) * 0.85), y = Y0 + 0.6 + r * 0.48;
        const tread = ribbon(S, range(i0, i1), sd > 0 ? l0 : l1, sd > 0 ? l1 : l0, y + 0.48, y + 0.48, 6); seat.push(tread);
        const riser = ribbon(S, range(i0, i1), l0, l0, y, y + 0.48, 6); if (sd < 0) { const ix = riser.index.array; for (let q = 0; q < ix.length; q += 3) { const t = ix[q]; ix[q] = ix[q + 1]; ix[q + 1] = t; } riser.computeVertexNormals(); } seat.push(riser); }
      const top = Y0 + 0.6 + rows * 0.48, lb = i => sd * (off(i) + rows * 0.85);
      const bw = ribbon(S, range(i0, i1), lb, lb, Y0, top + 5.5, 6); if (sd > 0) { const ix = bw.index.array; for (let q = 0; q < ix.length; q += 3) { const t = ix[q]; ix[q] = ix[q + 1]; ix[q + 1] = t; } bw.computeVertexNormals(); } back.push(bw);
      roof.push(ribbon(S, range(i0, i1), sd > 0 ? i => off(i) - 1.5 : i => -(off(i) + rows * 0.85), sd > 0 ? i => off(i) + rows * 0.85 : i => -(off(i) - 1.5), top + 5.5, top + 5.5, 6));
    };
    const at = (x, z) => this.near(x, z).i;
    if (!this.yas) {   // своя трасса: главная трибуна у старта (напротив боксов) и трибуны снаружи самых крутых поворотов, где есть место
      const used = []; const tryStand = (i0, i1, sd, rows) => { if (used.some(([a, b]) => i1 > a - 30 && i0 < b + 30)) return false; if (!this.clearAt(i0, i1, sd, rows * 0.85 + 8)) return false; stand(i0, i1, sd, rows); used.push([i0, i1]); return true; };
      tryStand(n - 80, n + 50, -1, 16) || tryStand(n - 60, n + 30, -1, 10);
      const cand = []; for (let i = 0; i < n; i += 10) cand.push(i); cand.sort((p, q) => Math.abs(S[q].k) - Math.abs(S[p].k));
      let c = 0; for (const i of cand) { if (c >= 3 || Math.abs(S[i].k) < 1 / 300) break; if (tryStand(i - 35, i + 35, -Math.sign(S[i].k) || 1, 12)) c++; }
      if (!seat.length) return;
    } else {
    const a = at(120, -12); stand(a - 80, a + 50, -1, 18);                 // главная трибуна напротив боксов
    const hp = at(-400, 160), ks = Math.sign(S[hp].k) || 1; stand(hp - 30, hp + 26, -ks, 14);   // у шпильки
    const bs = at(-190, -560); stand(bs - 70, bs + 70, 1, 14);             // на длинной прямой
    const t1 = at(250, -120); stand(t1 - 40, t1 + 30, -Math.sign(S[t1].k) || 1, 12);
    }
    for (const g of seat) { const u = g.attributes.uv; for (let q = 0; q < u.count; q++) u.setXY(q, Math.floor(q / 2) * STEP / 10, q % 2); }
    const sm = new THREE.Mesh(mergeGeometries(seat), this.mat({ map: crowd, roughness: 0.85, side: THREE.DoubleSide })); this.group.add(sm);
    const bm = new THREE.Mesh(mergeGeometries(back), this.mat({ color: 0xe8e6e0, roughness: 0.8, side: THREE.DoubleSide })); bm.castShadow = true; this.group.add(bm);
    const rm = new THREE.Mesh(mergeGeometries(roof), this.mat({ color: 0xf4f4f2, roughness: 0.5, side: THREE.DoubleSide })); rm.castShadow = true; this.group.add(rm);
  }
  // ---------- боксы: пит-лейн, гаражи, башня дирекции ----------
  buildPits() {
    this.pits = true; const S = this.S, n = this.n, i0 = n - 70, i1 = n + 90, sd = 1, off = i => this.WR[i % n];
    const pl = this.mat({ color: 0x4a4b50, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    this.group.add(new THREE.Mesh(ribbon(S, range(i0, i1), i => off(i) + 0.5, i => off(i) + 13, Y0 - 0.01, Y0 - 0.01, 1, 8), pl));
    const gt = canvasTex(1024, 128, (g, w, h) => { g.fillStyle = '#e9e9e6'; g.fillRect(0, 0, w, h); for (let k = 0; k < 8; k++) { const x = k * 128 + 10; g.fillStyle = '#25272c'; g.fillRect(x, 40, 108, 88); g.fillStyle = '#3a3d44'; for (let y = 44; y < 128; y += 8) g.fillRect(x + 4, y, 100, 3); g.fillStyle = '#d2151b'; g.fillRect(x, 26, 108, 10); g.fillStyle = '#fff'; g.font = '700 16px system-ui'; g.fillText(String(k + 1), x + 4, 22); } g.fillStyle = '#5c7891'; g.fillRect(0, 0, w, 18); });
    const fr = ribbon(S, range(i0, i1), i => off(i) + 14, i => off(i) + 14, Y0, Y0 + 11, 1); { const u = fr.attributes.uv; for (let q = 0; q < u.count; q++) u.setXY(q, Math.floor(q / 2) * STEP / 32, q % 2); }
    const fm = this.mat({ map: gt, roughness: 0.6 }); const fmesh = new THREE.Mesh(fr, fm); fmesh.castShadow = true; this.group.add(fmesh);
    this.group.add(new THREE.Mesh(ribbon(S, range(i0, i1), i => off(i) + 13, i => off(i) + 34, Y0 + 11, Y0 + 11, 1, 10), this.mat({ color: 0xf2f2ef, roughness: 0.7, side: THREE.DoubleSide })));
    // башня дирекции гонки
    const p = S[(i1 - 6) % n], w = off(i1 - 6) + 24, tw = this.facade(12, 30, 12, 21); tw.rotateY(Math.atan2(p.tx, p.tz)); tw.translate(p.x + p.rx * w, Y0, p.z + p.rz * w);
    const tm = new THREE.Mesh(tw, this.mat({ map: PHOTO.fac1_d || TEX.facade, emissiveMap: PHOTO.fac1_e || TEX.facadeLit, emissive: 0xffe0b0, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 })); tm.castShadow = true; this.group.add(tm);
  }
  // ---------- мачты освещения вдоль трассы ----------
  buildPoles() {
    const S = this.S, n = this.n, list = [];
    for (let i = 0, sd = 1; i < n; i += 26, sd = -sd) { if (S[i].y > 0.2 || S[(i + 6) % n].y > 0.2 || S[(i - 6 + n) % n].y > 0.2) continue; const w = sd * ((sd > 0 ? this.WR : this.WL)[i] + 2.2), p = S[i]; list.push([p.x + p.rx * w, p.z + p.rz * w, Math.atan2(p.tx, p.tz) + (sd > 0 ? -Math.PI / 2 : Math.PI / 2)]); }
    const pg = new THREE.CylinderGeometry(0.16, 0.24, 18, 8); pg.translate(0, Y0 + 9, 0);
    const hg = new THREE.BoxGeometry(2.4, 0.7, 0.5); hg.translate(0, Y0 + 18, 0.6);
    const pm = new THREE.InstancedMesh(pg, this.mat({ color: 0x8a8e94, metalness: 0.7, roughness: 0.35 }), list.length), hm = new THREE.InstancedMesh(hg, this.mat({ color: 0x222, emissive: 0xfff2dc, emissiveIntensity: 2.2 }), list.length);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3(1, 1, 1);
    list.forEach(([x, z, r], k) => { M.compose(V.set(x, 0, z), Q.setFromAxisAngle(U, r), O); pm.setMatrixAt(k, M); hm.setMatrixAt(k, M); });
    pm.castShadow = true; this.group.add(pm, hm);
  }
  buildPalms() {
    const kit = this.road.palmKit?.(); if (!kit) return;
    const S = this.S, n = this.n, list = [];
    if (this.pits) for (let i = n - 70; i < n + 90; i += 9) { const p = S[i % n], w = this.WR[i % n] + 38 + rnd() * 6; list.push([p.x + p.rx * w, p.z + p.rz * w]); }
    if (this.yas) for (let i = this.hotelI - 60; i < this.hotelI + 60; i += 7) for (const sd of [1, -1]) { const p = S[(i + n) % n], w = sd * (48 + rnd() * 10); list.push([p.x + p.rx * w, p.z + p.rz * w]); }
    for (let k = 0; k < 200; k++) { const i = Math.floor(rnd() * n), sd = rnd() < 0.5 ? 1 : -1, p = S[i], w = sd * ((sd > 0 ? this.WR : this.WL)[i] + 8 + rnd() * 30), x = p.x + p.rx * w, z = p.z + p.rz * w, q = this.near(x, z); if (q.d < (q.lat > 0 ? this.WR[q.i] : this.WL[q.i]) + 5) continue; if (this.groundH(x, z) < Y0 - 0.2) continue; list.push([x, z]); }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3();
    for (const [g, m] of kit) { const im = new THREE.InstancedMesh(g, m, list.length); list.forEach(([x, z], k) => { const s = 0.9 + ((k * 7919) % 100) / 250; M.compose(V.set(x, Y0 - 0.05, z), Q.setFromAxisAngle(U, k * 2.3), O.set(s, s, s)); im.setMatrixAt(k, M); }); im.castShadow = true; this.group.add(im); }
  }
  // ---------- город на горизонте и парк развлечений ----------
  buildSkyline() {
    const list = [];
    if (this.yas) { for (let k = 0; k < 90; k++) { const a = rr(-0.4, 1.9) + Math.PI, r = rr(2300, 4600); list.push([Math.sin(a) * r * 1.1 - 600, Math.cos(a) * r + 900, rr(14, 34), rr(50, k % 7 ? 160 : 290)]); }
      for (let k = 0; k < 30; k++) { const a = rr(-1.2, 0.3), r = rr(1700, 2600); list.push([Math.sin(a) * r, -Math.cos(a) * r - 300, rr(16, 30), rr(30, 90)]); } }
    else { const B = this.box; for (let k = 0; k < 110; k++) { const a = rr(-1.3, 1.3) + 0.8, r = B.r + rr(1400, 3600); list.push([B.cx + Math.sin(a) * r, B.cz + Math.cos(a) * r, rr(14, 34), rr(40, k % 7 ? 150 : 260)]); } }
    const g = this.facade(1, 1, 1, 0.12); const m = this.mat({ map: TEX.facade, emissiveMap: TEX.facadeLit, emissive: 0xffd9a8, emissiveIntensity: 0.55, roughness: 0.5, metalness: 0.4 });
    const im = new THREE.InstancedMesh(g, m, list.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3();
    list.forEach(([x, z, w, h], k) => { M.compose(V.set(x, SEA_Y, z), Q.setFromAxisAngle(U, rr(0, 3)), O.set(w, h, w * rr(0.7, 1.3))); im.setMatrixAt(k, M); }); this.group.add(im);
    if (!this.yas) return;
    // красная крыша огромного парка развлечений на северо-востоке
    const rg = new THREE.SphereGeometry(1, 64, 16, 0, Math.PI * 2, 0, Math.PI / 2); rg.scale(330, 42, 210); rg.translate(900, Y0 - 2, -620);
    const fg = new THREE.CylinderGeometry(40, 6, 60, 32, 1, true); fg.translate(900, Y0 + 40, -620);
    this.group.add(new THREE.Mesh(mergeGeometries([rg, fg].map(q => q.toNonIndexed ? q.toNonIndexed() : q).map(q => { q.deleteAttribute('uv'); return q; })), this.mat({ color: 0xc4161c, metalness: 0.45, roughness: 0.35, side: THREE.DoubleSide })));
  }
  buildMarina() {
    const c = this.marinaC, hull = new THREE.BoxGeometry(4.2, 1.4, 15, 1, 1, 4), pz = hull.attributes.position;
    for (let q = 0; q < pz.count; q++) { const z = pz.getZ(q); if (z > 4) pz.setX(q, pz.getX(q) * (1 - (z - 4) / 12)); if (pz.getY(q) < 0) pz.setX(q, pz.getX(q) * 0.75); }
    hull.computeVertexNormals(); const cab = new THREE.BoxGeometry(3, 1.5, 6); cab.translate(0, 1.4, -1.5);
    const boats = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2 + rr(-0.2, 0.2), r = rr(0.35, 0.75), x = c.x + Math.cos(a) * c.ax * r, z = c.z + Math.sin(a) * c.az * r; if (this.groundH(x, z) > SEA_Y - 1) continue;
      const ry = rr(0, 6.28); for (const g of [hull, cab]) { const q = g.clone(); q.rotateY(ry); q.translate(x, SEA_Y + 0.5, z); boats.push(q); } }
    if (boats.length) this.group.add(new THREE.Mesh(mergeGeometries(boats), this.mat({ color: 0xf4f4f2, roughness: 0.4, metalness: 0.1 })));
  }
  // ---------- мосты и подъёмы: плита снизу, борта, опоры (не встают на трассу внизу) ----------
  buildBridges() {
    const S = this.S, n = this.n, el = i => S[(i + n) % n].y > 0.12, rows = [];
    for (let i = 0; i < n; i++) if (el(i) || el(i - 2) || el(i + 2)) rows.push(i);
    if (!rows.length) return;
    // непрерывные участки
    const runs = []; let a = rows[0], b = rows[0]; for (const i of rows.slice(1)) { if (i === b + 1) b = i; else { runs.push([a, b]); a = b = i; } } runs.push([a, b]);
    const W = (i, sd) => (sd > 0 ? this.WR : this.WL)[(i + n) % n] + 0.5, conc = this.mat({ map: PHOTO.concrete_d || null, color: 0xb4b0a8, roughness: 0.85, side: THREE.DoubleSide }), G = [];
    for (const [i0, i1] of runs) { const r = range(i0, i1);
      G.push(ribbon(S, r, i => -W(i, -1), i => W(i, 1), Y0 - 1.1, Y0 - 1.1, 8));   // низ плиты
      for (const sd of [1, -1]) { const lat = i => sd * W(i, sd), bot = i => { const y = S[i].y; return Y0 - 0.06 - y + Math.max(0, Math.min(1, (y - 2.5) / 1.5)) * (y - 1.04); };
        G.push(ribbon(S, r, lat, lat, bot, Y0 + 1.05, 8)); }   // борт: на низких участках до земли, выше — только край плиты
    }
    const m = new THREE.Mesh(mergeGeometries(G), conc); m.castShadow = true; this.group.add(m);
    // опоры каждые ~18 м там, где мост выше 3 м; не ставим на другую трассу внизу
    const pg = new THREE.CylinderGeometry(0.75, 0.9, 1, 14); pg.translate(0, 0.5, 0); const cap = new THREE.BoxGeometry(1, 0.9, 2.2); cap.translate(0, -0.45, 0);
    const list = [];
    for (let i = 0; i < n; i += 9) { const p = S[i]; if (p.y < 3) continue;
      for (const lat of [-this.hw * 0.55, this.hw * 0.55]) { const x = p.x + p.rx * lat, z = p.z + p.rz * lat, q = this.near(x, z), di = Math.abs(q.i - i), other = Math.min(di, n - di) > 30 && S[q.i].y < 2;
        let clash = other && q.d < this.hw + 3; if (!clash) for (let j = 0; j < n; j += 3) { const o = S[j], dj = Math.abs(j - i); if (Math.min(dj, n - dj) < 30 || o.y > 2) continue; if ((o.x - x) ** 2 + (o.z - z) ** 2 < (this.hw + 3) ** 2) { clash = true; break; } }
        if (!clash) list.push([x, z, p.y, Math.atan2(p.tx, p.tz)]); } }
    if (!list.length) return;
    const pm = new THREE.InstancedMesh(pg, conc, list.length), cm = new THREE.InstancedMesh(cap, conc, list.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3();
    list.forEach(([x, z, y, r], k) => { M.compose(V.set(x, Y0 - 0.06, z), Q.setFromAxisAngle(U, r), O.set(1, y - 1.1 + 0.06, 1)); pm.setMatrixAt(k, M); M.compose(V.set(x, Y0 + y - 1.1, z), Q.setFromAxisAngle(U, r), O.set(2.2, 1, 1)); cm.setMatrixAt(k, M); });
    pm.castShadow = cm.castShadow = true; this.group.add(pm, cm);
  }
  // ---------- интерфейс открытого мира ----------
  // высота осевой в точке (мост, подъёмы); hint держит «свой» уровень там, где трасса проходит над собой
  yAt(x, z, hint) {
    const q = this.near(x, z, hint ?? -1), a = q.p; if (!this.elev) return { q, y: 0, g: 0 };
    const b = this.S[(q.i + 1) % this.n], c = this.S[(q.i - 1 + this.n) % this.n], al = (x - a.x) * a.tx + (z - a.z) * a.tz, f = al >= 0 ? Math.min(1, al / STEP) : Math.min(1, -al / STEP);
    return { q, y: al >= 0 ? a.y + (b.y - a.y) * f : a.y + (c.y - a.y) * f, g: (b.y - c.y) / (2 * STEP) };
  }
  frame(P, o) {
    const x = -P.u, z = P.s, h = this.yAt(x, z, P._th); P._th = h.q.i; P._y = h.y;
    const dir = Math.sin(P.psi || 0) * h.q.p.tx + Math.cos(P.psi || 0) * h.q.p.tz;
    o.x = 0; o.z = z; o.y = Y0 + h.y; o.h = 0; o.fx = 0; o.fz = 1; o.rx = -1; o.rz = 0; o.k = 0; o.grade = h.g * dir; o.roll = 0; o.tun = false; o.br = false; o.off = 0; o.riv = 0; o.road = true; o.sand = 0;
    return o;
  }
  height(x, z) { return Y0 + (this.elev ? this.yAt(x, z, this.hint).y : 0); }
  collide(P, len, wid) {
    let x = -P.u, z = P.s, hit = 0;
    const fx = Math.sin(P.psi), fz = Math.cos(P.psi), rad = wid * 0.5;
    let Vx = P.vx * fx + P.vy * Math.cos(P.psi), Vz = P.vx * fz - P.vy * Math.sin(P.psi);
    const push = (nx, nz, pen) => { x += nx * pen; z += nz * pen; const vn = Vx * nx + Vz * nz; if (vn < 0) { hit = Math.max(hit, -vn); Vx -= 1.3 * vn * nx; Vz -= 1.3 * vn * nz; Vx *= 0.9; Vz *= 0.9; } };
    for (const off of [len * 0.32, -len * 0.32]) {
      const cx = x + fx * off, cz = z + fz * off, q = this.near(cx, cz, this.hint ?? -1), W = (q.lat > 0 ? this.WR : this.WL)[q.i] - rad, al = Math.abs(q.lat);
      if (al > W) { const sg = Math.sign(q.lat); push(-q.p.rx * sg, -q.p.rz * sg, al - W); }
    }
    for (const c of this.cars || []) { if (c === P) continue; const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), m = 2.1; if (d < m && d > 1e-3) { push(dx / d, dz / d, m - d); c.bump = (c.bump || 0) + 1; } }
    if (hit) { P.u = -x; P.s = z; P.vx = Vx * fx + Vz * fz; P.vy = Vx * Math.cos(P.psi) - Vz * Math.sin(P.psi); P.r *= 0.6; }
    return hit;
  }
  update(dt, t, x, z, P) { for (const f of this.anim) f(dt, t); }
  show(v) { this.group.visible = v; }
  mapMode() {}
  nearestSample(x, z) { return this.near(x, z).p; }
  travel(P, p) { P.u = -p.x; P.s = p.z; P.psi = Math.atan2(p.tx, p.tz); Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0, sink: 0 }); this.hint = -1; P._th = -1; }
  // старт: позиция на решётке (0 — поул)
  spawn(P, slot = 0) { const g = this.grid0[slot], p = this.S[(g.i + this.n) % this.n]; P.u = -(p.x + p.rx * g.lat); P.s = p.z + p.rz * g.lat; P.psi = Math.atan2(p.tx, p.tz); this.hint = -1; P._th = -1; }
}
