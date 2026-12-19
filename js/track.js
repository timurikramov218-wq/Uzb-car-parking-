// Гоночная трасса «Яс-Марина» (Абу-Даби): настоящая схема 5,28 км (геоданные f1-circuits, Tomislav Bacinger, MIT),
// асфальт с разметкой, поребрики в поворотах, зоны безопасности, бетонные отбойники с сеткой, трибуны, боксы,
// отель над трассой с LED-сеткой, марина с яхтами, пальмы, город на горизонте.
// Интерфейс как у открытого мира (WM): frame / collide / height / update / spawn — физика в мировых координатах.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEX, PHOTO } from './textures.js';
import { SEA_Y } from './road.js';
import { STEP, sampleLoop, trackPoints, BRIDGE_H } from './tracks.js';
import { MODELS, buildNPC } from './cars.js';
// набор моделей трассы (models/trackkit.glb): Tecpro и шинные барьеры, трибуны, боксы, мачты света, щиты торможения, светофор старта
const KIT = {};
// объект → [[геометрия во float с запечённой матрицей, материал]] (атрибуты моделей сжаты — переводим во float до applyMatrix4)
function bake(obj, ok = () => true) {
  obj.updateMatrixWorld(true); const out = [], get = ['getX', 'getY', 'getZ', 'getW'];
  obj.traverse(o => { if (!o.isMesh || !o.visible || !ok(o)) return; const g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) { const A = g.attributes[k], f = new Float32Array(A.count * A.itemSize); for (let i = 0; i < A.count; i++) for (let c = 0; c < A.itemSize; c++) f[i * A.itemSize + c] = A[get[c]](i); g.setAttribute(k, new THREE.BufferAttribute(f, A.itemSize)); }
    g.applyMatrix4(o.matrixWorld); g.computeBoundingSphere(); out.push([g, o.material]); });
  return out;
}
// припаркованные машины / фуры: модели NPC (одна сборка на тип, дальше экземпляры)
const NPCB = {};
function npcParts(key) {
  if (key in NPCB) return NPCB[key]; const g = buildNPC(key); if (!g) return (NPCB[key] = null);
  return (NPCB[key] = bake(g, o => o.material.isMeshStandardMaterial && !o.material.isShaderMaterial));
}
function kitParts(name) {
  if (KIT[name]) return KIT[name]; const root = MODELS.get('trackkit'), node = root?.getObjectByName(name); if (!node) return null;
  root.updateMatrixWorld(true); const out = [];
  node.traverse(o => { if (!o.isMesh) return; const g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) { const A = g.attributes[k], f = new Float32Array(A.count * A.itemSize), get = ['getX', 'getY', 'getZ', 'getW'];   // сжатые (квантованные) атрибуты → float, иначе applyMatrix4 обрежет их до ±1
      for (let i = 0; i < A.count; i++) for (let c = 0; c < A.itemSize; c++) f[i * A.itemSize + c] = A[get[c]](i); g.setAttribute(k, new THREE.BufferAttribute(f, A.itemSize)); }
    g.applyMatrix4(o.matrixWorld); g.computeBoundingSphere(); o.material.envMapIntensity = 0.7; if (o.material.name === 'lights_glass') { o.material.color.set(0x2a0606); o.material.roughness = 0.15; o.material.metalness = 0.2; } if (name === 'garage' && !o.material.userData.tone) { o.material.userData.tone = 1; o.material.color.multiplyScalar(0.78); o.material.roughness = Math.max(o.material.roughness, 0.75); } out.push([g, o.material]); });
  return (KIT[name] = out);
}

const RAW = [-13.9,3.3,225.7,-29.1,238.3,-33.4,247.9,-43.3,254.4,-56.9,255.6,-70.5,252.1,-84.7,213.7,-247.7,207.2,-265.5,198.2,-278.7,183.2,-291.2,170.6,-297.4,102.7,-318.6,80.2,-330.0,63.4,-341.5,48.2,-355.8,36.7,-369.3,28.2,-380.5,17.9,-405.2,14.2,-424.0,13.9,-444.4,18.0,-468.7,25.7,-494.2,42.6,-559.0,48.6,-607.0,49.2,-641.1,46.2,-670.7,27.4,-822.8,15.0,-918.7,12.5,-929.8,10.2,-938.8,3.0,-948.0,-9.2,-958.2,-16.6,-960.7,-25.1,-961.6,-33.2,-960.3,-41.9,-956.8,-48.4,-950.3,-52.3,-944.2,-57.3,-933.9,-72.2,-889.7,-86.3,-825.6,-206.2,-468.4,-252.9,-330.0,-278.8,-252.9,-298.3,-193.0,-318.5,-118.8,-361.3,18.0,-402.1,141.2,-406.9,153.2,-408.1,162.2,-406.9,167.5,-402.3,172.7,-392.0,173.0,-353.8,168.5,-345.4,168.5,-338.6,176.6,-317.0,258.9,-312.5,274.3,-298.9,308.5,-286.4,332.9,-259.6,371.9,-229.0,407.5,-190.6,440.6,-27.5,569.2,9.6,599.3,38.9,620.2,77.9,645.5,111.4,664.8,165.6,691.0,215.1,713.2,288.6,748.0,320.1,760.7,337.8,760.8,356.6,757.0,373.7,747.1,382.8,738.3,388.8,729.7,394.9,716.9,398.4,704.4,400.4,692.9,398.8,673.7,394.9,659.8,389.4,646.4,381.4,634.4,370.1,623.5,356.0,614.0,341.2,607.5,319.5,604.3,147.9,590.6,126.7,587.8,117.6,585.8,108.0,582.3,15.8,524.7,6.5,517.7,0.2,509.7,-6.5,492.6,-27.9,392.2,-26.5,384.3,-21.6,379.0,-14.1,376.8,62.4,365.4,71.5,361.6,77.2,358.6,83.3,352.4,89.4,340.9,90.8,326.8,91.0,257.3,85.4,245.4,78.5,238.3,68.1,234.3,53.8,231.2,41.4,229.5,24.8,229.0,8.4,230.2,-151.3,254.7,-165.1,255.7,-182.6,255.1,-199.7,252.1,-211.4,248.2,-219.2,241.1,-227.3,232.4,-271.1,152.8,-293.8,116.2,-298.6,105.4,-301.9,91.1,-303.0,78.8,-303.2,64.2,-300.8,54.2,-294.9,46.9,-287.6,43.3,-270.9,40.3];
const Y0 = 0.45;
const BIOME_OK = k => (k === 'yas' || k === 'trkday' ? k : 'trkday');
// окружение трассы: какие деревья, насколько густой лес, высота холмов, горы на горизонте, город
const ENV = {
  forest: { trees: [['pineA', 3], ['pineB', 2], ['oakA', 2], ['ash', 1], ['birch', 1]], dens: 1, amp: 0.9, hills: 26, city: 0 },
  alpine: { trees: [['pineA', 3], ['pineB', 3], ['pineC', 3], ['birch', 1]], dens: 1.1, amp: 1.9, hills: 48, city: 0 },
  park: { trees: [['oakA', 3], ['oakB', 2], ['ash', 2], ['birch', 1]], dens: 0.85, amp: 0.3, hills: 6, city: 0 },
  flat: { trees: [['oakA', 2], ['ash', 2], ['birch', 2], ['bush', 2]], dens: 0.45, amp: 0.2, hills: 5, city: 0 },
  city: { trees: [['oakA', 2], ['ash', 2], ['bush', 2]], dens: 0.35, amp: 0.45, hills: 14, city: 1 },
};
const noise2 = (x, z) => 0.5 + 0.25 * Math.sin(x * 0.0061 + Math.cos(z * 0.0047) * 1.7) + 0.15 * Math.sin(z * 0.0113 - x * 0.0042 + 1.3) + 0.1 * Math.sin((x + z) * 0.021 + 0.4);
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
    this.env = this.yas ? 'yas' : ENV[def.env] ? def.env : 'forest'; this.E = ENV[this.env] || null; this.sea = this.yas; this.noRing = this.yas; this.ringAmp = this.E?.amp ?? 0.7;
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
    for (let i = 0; i < n; i++) { const k = S[i].k, a = Math.min(1, Math.abs(k) * 55); const b0 = this.hw + 3, out = b0 + (this.yas ? 15 : 21) * a, inn = b0 + 1.5 * a; if (k > 0) { R[i] = inn; Lf[i] = out; } else { R[i] = out; Lf[i] = inn; } }
    const smooth = (A, r, f) => { const B = A.slice(); for (let i = 0; i < n; i++) { let v = f === 'max' ? 0 : 0; for (let j = -r; j <= r; j++) { const x = A[(i + j + n) % n]; v = f === 'max' ? Math.max(v, x) : v + x; } B[i] = f === 'max' ? v : v / (2 * r + 1); } return B; };
    let WR = smooth(smooth(R, 14, 'max'), 8), WL = smooth(smooth(Lf, 14, 'max'), 8);
    // соседние участки трассы: стена не дальше середины между осевыми
    for (let i = 0; i < n; i++) { const p = S[i], C = 16, gx = Math.floor(p.x / C), gz = Math.floor(p.z / C);
      for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) { const a = this.grid.get((gx + dx) * 10007 + gz + dz); if (!a) continue;
        for (const j of a) { const di = Math.min(Math.abs(i - j), n - Math.abs(i - j)); if (di < 8) continue; const q = S[j], ddx = q.x - p.x, ddz = q.z - p.z, al = ddx * p.tx + ddz * p.tz; if (Math.abs(al) > 30 || Math.abs(q.y - p.y) > 5) continue;
          const lat = ddx * p.rx + ddz * p.rz; if (di < 45 && Math.abs(lat) < 1.5 * Math.abs(al) + 6) continue;   // второй участок той же шпильки — сбоку, а не впереди
          const lim = Math.max(this.hw + 1.6, Math.abs(lat) / 2 - 0.6); if (lat > 0) WR[i] = Math.min(WR[i], lim); else WL[i] = Math.min(WL[i], lim); } } }
    for (let i = 0; i < n; i++) if (S[i].y > 0.25) { const lim = this.hw + 1.4 + Math.max(0, 1 - S[i].y / 1.5) * 8; WR[i] = Math.min(WR[i], lim); WL[i] = Math.min(WL[i], lim); }   // на мосту и подъёмах — узкие бортики
    for (const [a, b] of this.tight || []) for (let i = a; i <= b; i++) { const j = (i + n) % n; WR[j] = Math.min(WR[j], 12); WL[j] = Math.min(WL[j], 12); }
    this.WR = smooth(WR, 3); this.WL = smooth(WL, 3);
    // гравийные ловушки: снаружи поворота — от ~24 м до него и до ~70 м после выхода, если есть место до отбойника
    const ks = smooth(Float32Array.from(S, p => p.k), 6), G = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) for (const [q, sd] of [[0, 1], [1, -1]]) { let I = 0; for (let j = i - 35; j <= i + 12; j += 1) { const k = ks[(j + n) % n]; if (k * sd < 0) I = Math.max(I, Math.abs(k)); }
      const W = (sd > 0 ? this.WR : this.WL)[i]; G[q][i] = this.yas || S[i].y > 0.2 ? 0 : ss(1 / 300, 1 / 120, I) * ss(5.5, 10, W - this.hw); }
    this.GR = smooth(G[0], 5); this.GL = smooth(G[1], 5); this.ks = ks;
    // столкновения: в ловушках перед отбойником стоят блоки-амортизаторы
    this.WRc = this.WR.map((w, i) => w - 1.3 * ss(0.3, 0.5, this.GR[i])); this.WLc = this.WL.map((w, i) => w - 1.3 * ss(0.3, 0.5, this.GL[i]));
  }
  // ---------- постройка ----------
  build(renderer) {
    if (this.built) return; this.built = true; const t0 = performance.now(); seed = 11;
    this.centerline();
    if (this.yas) { this.hotelI = this.near(-110, 252).i; this.tight = [[this.hotelI - 40, this.hotelI + 40]]; }
    this.walls(); this.busy = []; this.occ = [];
    this.buildSurface(); this.buildWalls(); this.buildGround(); if (this.yas) this.buildHotel(); this.buildStands(); if (this.clearAt(this.n - 70, this.n + 90, 1, 36)) this.buildPits(); this.buildPoles(); if (this.elev) this.buildBridges(); this.buildPalms(); this.buildSkyline(); if (this.yas) this.buildMarina();
    if (!this.yas) { this.buildRunoff(); this.buildRacingLine(); this.buildBarriers(); this.buildBoards(); this.buildGantries(); this.buildMarshals(); this.buildMarkings(); this.buildScenery(); this.buildTrees(); }
    this.lines = [{ pts: this.S.filter((p, i) => i % 4 === 0).flatMap(p => [p.x, p.z]), closed: true, name: this.def.name }];
    const st = this.S[this.n - 6]; this.marina = { x: st.x, z: st.z };
    const lab = (i, name, kind = 'poi') => { const p = this.S[(i + this.n) % this.n]; return { name, x: p.x, z: p.z, kind }; };
    this.labels = [lab(0, 'Старт / финиш')];
    if (this.yas) this.labels.push(lab(this.hotelI, 'Отель над трассой'), lab(this.near(-400, 160).i, 'Шпилька'), { name: 'Марина', x: this.marinaC.x, z: this.marinaC.z, kind: 'lake' });
    this.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
    this.ms = performance.now() - t0;
  }
  mat(o) { const m = new THREE.MeshStandardMaterial(o); return m; }
  get kit() { return !this.yas && MODELS.has('trackkit'); }
  // экземпляры модели из набора: list = [[x, y, z, yaw, s]]; кусками по 240 м, дальние куски скрываются (far, м)
  placeKit(name, list, far = 600, shadow = true) { return this.placeParts(kitParts(name), list, far, shadow); }
  placeParts(parts, list, far = 600, shadow = true) {
    if (!parts || !list.length) return false;
    const cells = new Map(); for (const it of list) { const k = Math.floor(it[0] / 240) * 10007 + Math.floor(it[2] / 240); let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(it); }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3();
    for (const L of cells.values()) { const grp = new THREE.Group(); let cx = 0, cz = 0; for (const it of L) { cx += it[0] / L.length; cz += it[2] / L.length; }
      for (const [g, m] of parts) { const im = new THREE.InstancedMesh(g, m, L.length); L.forEach(([x, y, z, a, sc = 1], k) => im.setMatrixAt(k, M.compose(V.set(x, y, z), Q.setFromAxisAngle(U, a), O.set(sc, sc, sc)))); im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); grp.add(im); }
      this.group.add(grp); (this.chunks || (this.chunks = [])).push({ grp, x: cx, z: cz, r2: (far + 120) ** 2 }); }
    return true;
  }
  // вдоль участка i0..i1 на боковом смещении lat(i): куски длиной len (по хорде), лицом (+Z модели) к трассе
  lineUp(i0, i1, lat, len, gap = 0.05) {
    const S = this.S, n = this.n, out = []; let st = null, sp = null;
    for (let i = i0; i <= i1; i++) { const j = ((i % n) + n) % n, p = S[j], l = lat(j), q = [p.x + p.rx * l, p.z + p.rz * l];
      if (!st) { st = q; sp = p; continue; }
      for (let d = Math.hypot(q[0] - st[0], q[1] - st[1]); d >= len + gap; d = Math.hypot(q[0] - st[0], q[1] - st[1])) {
        const ux = (q[0] - st[0]) / d, uz = (q[1] - st[1]) / d; let a = Math.atan2(-uz, ux); const sg = Math.sign(l) || 1;
        if (Math.sin(a) * p.rx * sg + Math.cos(a) * p.rz * sg > 0) a += Math.PI;
        out.push([st[0] + ux * len / 2, Y0 - 0.05 + (sp.y || 0), st[1] + uz * len / 2, a]); st = [st[0] + ux * (len + gap), st[1] + uz * (len + gap)]; sp = p; } }
    return out;
  }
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
    if (this.yas) G.add(new THREE.Mesh(mergeGeometries([ribbon(S, all, () => HW - 0.05, i => this.WR[i % n] - 0.2, Y0 - 0.012, Y0 - 0.012, 1, 9), ribbon(S, all, i => -this.WL[i % n] + 0.2, () => -HW + 0.05, Y0 - 0.012, Y0 - 0.012, 1, 9)]), rm));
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
    // баннеры из «Race Track Assets Pack» (Pirelli, Rolex, Fanatec) вперемешку со своими — сплошной лентой по отбойнику, 4,4 м каждый
    const ban = {}; if (this.kit) MODELS.get('trackkit').getObjectByName('banners')?.traverse(o => { if (o.isMesh && o.material.map?.image) ban[o.material.name.split('_')[0]] = o.material.map.image; });
    const slots = [ban.pirreli, ads[0], ban.rolex, ads[1], ban.fanatec, ads[2]], kitAds = Object.keys(ban).length === 3, rep = kitAds ? 26.4 : 80;
    const wt2 = kitAds && canvasTex(3072, 128, (g, w, h) => { g.fillStyle = '#b9b6ae'; g.fillRect(0, 0, w, h);
      slots.forEach((it, k) => { const x0 = k * 512 + 6, ww = 500; if (Array.isArray(it)) { g.fillStyle = it[1]; g.fillRect(x0, 6, ww, h - 12); g.fillStyle = '#fff'; g.font = 'italic 900 50px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(it[0], x0 + ww / 2, h / 2 + 2, ww - 30); }
        else { g.save(); g.translate(x0, h - 6); g.scale(1, -1); g.drawImage(it, 0, 0, ww, h - 12); g.restore(); } }); });
    if (wt2) wt.dispose(); const cm = this.mat({ map: wt2 || wt, roughness: 0.85 }), ct = this.mat({ color: 0x9d9a92, roughness: 0.9 });
    const faces = [], tops = [], fence = [];
    for (const sd of [1, -1]) {
      const W = i => (sd > 0 ? this.WR : this.WL)[i % n];
      // внутренняя грань (к трассе), верх, наружная грань
      const inner = ribbon(S, all, i => sd * W(i), i => sd * W(i), Y0 - 0.05, Y0 + 1.05, 80);
      { const p = inner.attributes.position, u = inner.attributes.uv; for (let q = 0; q < u.count; q++) { const r = Math.floor(q / 2); u.setXY(q, sd * -r * STEP / rep, q % 2); } if (sd < 0) { const ix = inner.index.array; for (let q = 0; q < ix.length; q += 3) { const t = ix[q]; ix[q] = ix[q + 1]; ix[q + 1] = t; } inner.computeVertexNormals(); } }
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
  groundH(x, z, dd) {
    const d = dd ?? this.dist(x, z);
    if (!this.yas) return Y0 - 0.06 + ss(480, 1300, d) * this.E.hills * (0.35 + noise2(x * 0.55, z * 0.55));
    let land = 1 - ss(380, 470, d + 40 * Math.sin(x * 0.006) * Math.cos(z * 0.005));
    if (!this.yas) return SEA_Y - 3.5 + (Y0 - 0.06 - SEA_Y + 3.5) * land;
    land = Math.max(land, 1 - ss(330, 420, Math.hypot((x - 900) * 0.9, z + 620)));   // парк развлечений на северо-востоке
    const mc = this.marinaC, me = Math.hypot((x - mc.x) / mc.ax, (z - mc.z) / mc.az);
    const wet = (1 - ss(0.85, 1.05, me)) * ss(26, 40, d);
    land = Math.min(land, 1 - wet);
    return SEA_Y - 3.5 + (Y0 - 0.06 - SEA_Y + 3.5) * land;
  }
  buildGround() {
    if (!this.yas) { this.buildLand(); return; }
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
      const kit = this.kit && kitParts('stadium') && kitParts('stand');
      // модели: главная — модули трибуны «Race Track Stadium» (29 м), у поворотов — «Viewing Stand» (14 м)
      const mod = (i0, i1, sd, rows) => { const big = rows !== 12, off = i => (sd > 0 ? this.WR : this.WL)[i] + 3.5; this.placeKit(big ? 'stadium' : 'stand', this.lineUp(i0, i1, i => sd * (off(i) + (big ? 4.6 : 3.1)), big ? 29.3 : 14.45, big ? 0.5 : 0.15), 1100); };
      const used = []; const tryStand = (i0, i1, sd, rows) => { if (used.some(([a, b]) => i1 > a - 30 && i0 < b + 30)) return false; if (!this.clearAt(i0, i1, sd, rows * 0.85 + 8)) return false; (kit ? mod : stand)(i0, i1, sd, rows); used.push([i0, i1]); this.busy.push([i0, i1, sd]); return true; };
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
    // модели боксов (гараж на два бокса, 59 м) — если за пит-лейном хватает места
    const gk = this.kit && kitParts('garage') && this.clearAt(i0, i1, 1, 54); this.gk = gk; this.busy.push([i0, i1, 1]);
    if (gk) this.placeKit('garage', this.lineUp(i0 + 4, i1 - 22, i => off(i) + 32, 58.85, 0.1), 1400);
    const fr = ribbon(S, range(i0, i1), i => off(i) + 14, i => off(i) + 14, Y0, Y0 + 11, 1); if (!gk) { { const u = fr.attributes.uv; for (let q = 0; q < u.count; q++) u.setXY(q, Math.floor(q / 2) * STEP / 32, q % 2); }
    const fm = this.mat({ map: gt, roughness: 0.6 }); const fmesh = new THREE.Mesh(fr, fm); fmesh.castShadow = true; this.group.add(fmesh);
    this.group.add(new THREE.Mesh(ribbon(S, range(i0, i1), i => off(i) + 13, i => off(i) + 34, Y0 + 11, Y0 + 11, 1, 10), this.mat({ color: 0xf2f2ef, roughness: 0.7, side: THREE.DoubleSide }))); }
    // башня дирекции гонки
    const p = S[(i1 - 6) % n], w = off(i1 - 6) + 24, tw = this.facade(12, 30, 12, 21); tw.rotateY(Math.atan2(p.tx, p.tz)); tw.translate(p.x + p.rx * w, Y0, p.z + p.rz * w);
    const tm = new THREE.Mesh(tw, this.mat({ map: PHOTO.fac1_d || TEX.facade, emissiveMap: PHOTO.fac1_e || TEX.facadeLit, emissive: 0xffe0b0, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 })); tm.castShadow = true; this.group.add(tm);
  }
  // ---------- мачты освещения вдоль трассы ----------
  buildPoles() {
    const S = this.S, n = this.n, list = [];
    if (this.kit && kitParts('mast')) {   // мачты освещения (модель): через ~120 м, по очереди с двух сторон
      const L = []; for (let i = 10, sd = 1; i < n; i += 60, sd = -sd) { const p = S[i]; if (p.y > 0.2 || S[(i + 6) % n].y > 0.2 || S[(i - 6 + n) % n].y > 0.2) continue; const w = sd * ((sd > 0 ? this.WR : this.WL)[i] + 3.2), x = p.x + p.rx * w, z = p.z + p.rz * w, q = this.near(x, z), di = Math.abs(q.i - i); if (Math.min(di, n - di) > 20) continue;
        L.push([x, Y0 - 0.05, z, Math.atan2(-p.rx * sd, -p.rz * sd), 1.25]); }
      this.placeKit('mast', L, 700); return;
    }
    for (let i = 0, sd = 1; i < n; i += 26, sd = -sd) { if (S[i].y > 0.2 || S[(i + 6) % n].y > 0.2 || S[(i - 6 + n) % n].y > 0.2) continue; const w = sd * ((sd > 0 ? this.WR : this.WL)[i] + 2.2), p = S[i]; list.push([p.x + p.rx * w, p.z + p.rz * w, Math.atan2(p.tx, p.tz) + (sd > 0 ? -Math.PI / 2 : Math.PI / 2)]); }
    const pg = new THREE.CylinderGeometry(0.16, 0.24, 18, 8); pg.translate(0, Y0 + 9, 0);
    const hg = new THREE.BoxGeometry(2.4, 0.7, 0.5); hg.translate(0, Y0 + 18, 0.6);
    const pm = new THREE.InstancedMesh(pg, this.mat({ color: 0x8a8e94, metalness: 0.7, roughness: 0.35 }), list.length), hm = new THREE.InstancedMesh(hg, this.mat({ color: 0x222, emissive: 0xfff2dc, emissiveIntensity: 2.2 }), list.length);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3(1, 1, 1);
    list.forEach(([x, z, r], k) => { M.compose(V.set(x, 0, z), Q.setFromAxisAngle(U, r), O); pm.setMatrixAt(k, M); hm.setMatrixAt(k, M); });
    pm.castShadow = true; this.group.add(pm, hm);
  }
  buildPalms() {
    if (!this.yas && this.env !== 'city') return; const kit = this.road.palmKit?.(); if (!kit) return;
    const S = this.S, n = this.n, list = [];
    if (this.pits) for (let i = n - 70; i < n + 90; i += 9) { const p = S[i % n], w = this.WR[i % n] + 38 + rnd() * 6; list.push([p.x + p.rx * w, p.z + p.rz * w]); }
    if (this.yas) for (let i = this.hotelI - 60; i < this.hotelI + 60; i += 7) for (const sd of [1, -1]) { const p = S[(i + n) % n], w = sd * (48 + rnd() * 10); list.push([p.x + p.rx * w, p.z + p.rz * w]); }
    for (let k = 0; k < 200; k++) { const i = Math.floor(rnd() * n), sd = rnd() < 0.5 ? 1 : -1, p = S[i], w = sd * ((sd > 0 ? this.WR : this.WL)[i] + 8 + rnd() * 30), x = p.x + p.rx * w, z = p.z + p.rz * w, q = this.near(x, z); if (q.d < (q.lat > 0 ? this.WR[q.i] : this.WL[q.i]) + 5) continue; if (this.groundH(x, z) < Y0 - 0.2) continue; list.push([x, z]); }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3();
    for (const [g, m] of kit) { const im = new THREE.InstancedMesh(g, m, list.length); list.forEach(([x, z], k) => { const s = 0.9 + ((k * 7919) % 100) / 250; M.compose(V.set(x, Y0 - 0.05, z), Q.setFromAxisAngle(U, k * 2.3), O.set(s, s, s)); im.setMatrixAt(k, M); }); im.castShadow = true; this.group.add(im); }
  }
  // ---------- город на горизонте и парк развлечений ----------
  buildSkyline() {
    const list = []; if (!this.yas && !this.E?.city) return;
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
  // ---------- земля вокруг обычной трассы: подстриженная трава у трассы, дальше поля и холмы до гор на горизонте ----------
  buildLand() {
    const B = this.box, R = B.r + 2700, xs = [], zs = [];
    // сетка: 10 м у трассы, дальше шаг растёт
    const axis = (a0, a1, c) => { const out = []; for (let v = a0; v <= a1; v += 10) out.push(v); let st = 10, v = a0; while (v > c - R) { st = Math.min(160, st * 1.18); v -= st; out.unshift(v); } st = 10; v = out.at(-1); while (v < c + R) { st = Math.min(160, st * 1.18); v += st; out.push(v); } return out; };
    xs.push(...axis(B.x0 - 500, B.x1 + 500, B.cx)); zs.push(...axis(B.z0 - 500, B.z1 + 500, B.cz));
    const nx = xs.length, nz = zs.length, pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), col = new Float32Array(nx * nz * 3), mow = new Float32Array(nx * nz), idx = [];
    const lush = new THREE.Color(1, 1, 1), dry = new THREE.Color(1.12, 1.03, 0.78), dark = new THREE.Color(0.78, 0.9, 0.74), c = new THREE.Color();
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const q = j * nx + i, x = xs[i], z = zs[j], d = this.dist(x, z);
      pos[q * 3] = x; pos[q * 3 + 1] = this.groundH(x, z, d); pos[q * 3 + 2] = z; uv[q * 2] = x / 16; uv[q * 2 + 1] = z / 16;
      const f = ss(160, 520, d), nn = noise2(x * 1.7, z * 1.7); c.copy(lush).lerp(nn > 0.55 ? dry : dark, f * Math.min(1, Math.abs(nn - 0.55) * 4)); col.set([c.r, c.g, c.b], q * 3); mow[q] = 1 - ss(90, 260, d);
      if (i && j) { const a = q - nx - 1, b = q - nx, e = q - 1; idx.push(a, e, b, b, e, q); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aMow', new THREE.BufferAttribute(mow, 1)); g.setIndex(idx); g.computeVertexNormals();
    const gm = PHOTO.grass_d ? PHOTO.grass_d.clone() : null; if (gm) { gm.wrapS = gm.wrapT = THREE.RepeatWrapping; gm.needsUpdate = true; }
    const m = this.mat({ map: gm, normalMap: PHOTO.grass_n || null, normalScale: new THREE.Vector2(0.6, 0.6), color: 0xc4d6a0, roughness: 0.95, vertexColors: true });
    // полосы стрижки газона, как на настоящих автодромах
    m.onBeforeCompile = sh => { sh.vertexShader = 'attribute float aMow; varying float vMow; varying vec2 vWp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vMow = aMow; vWp = position.xz;');
      sh.fragmentShader = 'varying float vMow; varying vec2 vWp;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= 1.0 + vMow * 0.085 * (step(0.5, fract(dot(vWp, vec2(0.0717, 0.0412)))) * 2.0 - 1.0);'); };
    m.customProgramCacheKey = () => 'trk-mow';
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; this.group.add(mesh); this.ringS = Math.max(1, (B.r + 1300) / 1500);
  }
  // ---------- за поребриком: полоса асфальта, зелёная краска и гравий снаружи поворотов ----------
  buildRunoff() {
    const S = this.S, n = this.n, all = range(0, n), HW = this.hw, G = this.group;
    const band = (i, sd) => S[i].y > 0.2 ? Math.max(0, Math.min(2.2, (sd > 0 ? this.WR : this.WL)[i] - HW - 0.4)) : 2.2;
    const at = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#4b4c50'; g.fillRect(0, 0, w, h); grain(g, w, h, 16000, 0.12); });
    const tarmac = [], green = [], gravel = [];
    for (const sd of [1, -1]) { const GG = sd > 0 ? this.GR : this.GL, W = i => (sd > 0 ? this.WR : this.WL)[i % n];
      const L = (a, b) => sd > 0 ? [a, b] : [i => -b(i), i => -a(i)];
      tarmac.push(ribbon(S, all, ...L(() => HW - 0.05, i => HW + band(i % n, sd)), Y0 - 0.01, Y0 - 0.01, 1, 9));
      const g0 = i => HW + 2.2, g1 = i => HW + 2.2 + 2.2 * Math.min(1, GG[i % n] * 3), gr1 = i => Math.max(g1(i), g1(i) + (W(i) - 1.4 - g1(i)) * GG[i % n]);
      green.push(ribbon(S, all, ...L(g0, g1), Y0 - 0.015, Y0 - 0.015, 1, 6));
      gravel.push(ribbon(S, all, ...L(g1, gr1), Y0 - 0.02, Y0 - 0.02, 1, 6)); }
    const po = k => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -2 * k });
    G.add(new THREE.Mesh(mergeGeometries(tarmac), this.mat({ map: at, roughness: 0.9, ...po(1) })));
    const gt = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#3e7a3c'; g.fillRect(0, 0, w, h); grain(g, w, h, 5000, 0.1); });
    G.add(new THREE.Mesh(mergeGeometries(green), this.mat({ map: gt, roughness: 0.8, ...po(1) })));
    const gv = mergeGeometries(gravel), pu = gv.attributes.position, uv = gv.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setXY(q, pu.getX(q) / 2.6, pu.getZ(q) / 2.6);
    const sd_ = PHOTO.sand_d ? PHOTO.sand_d.clone() : null; if (sd_) { sd_.wrapS = sd_.wrapT = THREE.RepeatWrapping; sd_.needsUpdate = true; }
    G.add(new THREE.Mesh(gv, this.mat({ map: sd_, normalMap: PHOTO.sand_n || null, color: 0xf0e6cc, roughness: 1, ...po(1) })));
  }
  // ---------- накатанная резина: тёмная полоса по траектории (снаружи — к апексу — снаружи) ----------
  buildRacingLine() {
    const S = this.S, n = this.n, ks = this.ks, A = this.hw - 2.2, u0 = new Float32Array(n);
    for (let i = 0; i < n; i++) u0[i] = A * Math.tanh(55 * (2 * ks[i] - ks[(i - 40 + n) % n] - ks[(i + 40) % n]) + 30 * ks[i]);
    const u = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = -18; j <= 18; j++) s += u0[(i + j + n) % n]; u[i] = s / 37; }
    const tex = canvasTex(64, 4, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#000'); gr.addColorStop(0.5, '#fff'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, { srgb: false });
    const m = new THREE.MeshBasicMaterial({ color: 0x050505, alphaMap: tex, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    this.group.add(new THREE.Mesh(ribbon(S, range(0, n), i => u[i % n] - 1.7, i => u[i % n] + 1.7, Y0 + 0.004, Y0 + 0.004, 6), m));
  }
  // ---------- блоки-амортизаторы перед отбойником в зонах вылета ----------
  buildBarriers() {
    const S = this.S, n = this.n, list = [];
    const tex = canvasTex(1024, 64, (g, w, h) => { const C = ['#c8202a', '#f2f2ee', '#1d4fbf', '#f2f2ee']; for (let k = 0; k < 8; k++) { g.fillStyle = C[k % 4]; g.fillRect(k * 128, 0, 128, h); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(k * 128, 0, 4, h); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(k * 128 + 6, 6, 116, 6); } grain(g, w, h, 4000, 0.08); });
    // модели: блоки TECPRO (Dylan Jade) и шинные стенки в ленте (Cherk) — по очереди в разных зонах вылета
    const kit = this.kit && kitParts('tecpro') && kitParts('tyres'), tp = [], ty = []; let zone = 0;
    for (const sd of [1, -1]) { const GG = sd > 0 ? this.GR : this.GL, W = sd > 0 ? this.WR : this.WL, Wc = sd > 0 ? this.WRc : this.WLc;
      let i = 0; while (i < n) { if (GG[i] < 0.45) { i++; continue; } let j = i; while (j < n - 1 && GG[j + 1] >= 0.45) j++; if (j - i > 6) {   // модели — вблизи; лента-упрощение внутри них видна только издалека
        if (!kit) {} else if (zone++ % 3 === 2) { ty.push(...this.lineUp(i, j, q => sd * (W[q] - 1.05), 5.06, 0.08)); for (let q = i; q <= j; q++) Wc[q] = Math.min(Wc[q], W[q] - 2.05); }
        else tp.push(...this.lineUp(i, j, q => sd * (W[q] - 1.0), 2.76, 0.03));
        const r = range(i, j), f = q => sd * (W[q % n] - (kit ? 0.95 : 1.3)), b = q => sd * (W[q % n] - 0.05);
        const face = ribbon(S, r, f, f, Y0, Y0 + 1.0, 2.8), top = ribbon(S, r, sd > 0 ? f : b, sd > 0 ? b : f, Y0 + 1.0, Y0 + 1.0, 2.8);
        if (sd < 0) { const ix = face.index.array; for (let q = 0; q < ix.length; q += 3) { const t = ix[q]; ix[q] = ix[q + 1]; ix[q + 1] = t; } face.computeVertexNormals(); }
        const uv = face.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setXY(q, Math.floor(q / 2) * STEP / 11.2, q % 2); list.push(face, top); } i = j + 1; } }
    if (kit) { this.placeKit('tecpro', tp, 260); this.placeKit('tyres', ty, 260); }
    if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list), this.mat({ map: tex, roughness: 0.55 })); m.castShadow = true; this.group.add(m);
  }
  // ---------- щиты 150 / 100 / 50 м перед торможением ----------
  buildBoards() {
    const S = this.S, n = this.n, ks = this.ks, picks = [];
    for (let i = 0; i < n; i++) { const a = Math.abs(ks[i]); if (a < 1 / 85) continue; let peak = true; for (let j = -40; j <= 40 && peak; j++) if (Math.abs(ks[(i + j + n) % n]) > a) peak = false; if (!peak) continue;
      let e = i; for (let k = 0; k < 150 && Math.abs(ks[(e - 1 + n) % n]) > 1 / 300; k++) e--; let ok = true; for (let k = 5; k < 80 && ok; k++) if (Math.abs(ks[(e - k + n) % n]) > 1 / 250) ok = false;
      if (ok && !picks.some(p => Math.abs(p.e - e) < 100)) picks.push({ e: (e + n) % n, sd: -Math.sign(ks[i]) || 1 }); }
    if (!picks.length) return;
    const mats = [150, 100, 50].map(v => this.mat({ map: canvasTex(128, 96, (g, w, h) => { g.fillStyle = '#1d4fbf'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect(6, 6, w - 12, h - 12); g.fillStyle = '#111'; g.font = '700 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(v, w / 2, h / 2 + 3); }), roughness: 0.6 }));
    const geo = [[], [], []], post = [], kit = this.kit && kitParts('b50'), kb = [[], [], []];
    for (const { e, sd } of picks) [25, 50, 75].forEach((d, k) => { const i = (e - d + n) % n, p = S[i]; if (p.y > 0.2) return; const W = (sd > 0 ? this.WR : this.WL)[i] + 0.7, x = p.x + p.rx * sd * W, z = p.z + p.rz * sd * W, a = Math.atan2(p.tx, p.tz) + Math.PI;
      if (kit) kb[2 - k].push([x, Y0 + 1.75, z, Math.atan2(-p.tx, -p.tz), 1.7]); else { const b = new THREE.PlaneGeometry(1.5, 1.1); b.rotateY(a); b.translate(x, Y0 + 2.4, z); geo[2 - k].push(b); }
      const pp = new THREE.BoxGeometry(0.1, 2, 0.1); pp.translate(x, Y0 + 1, z); post.push(pp); });
    geo.forEach((g, k) => { if (g.length) this.group.add(new THREE.Mesh(mergeGeometries(g), mats[k])); });
    if (kit) ['b50', 'b100', 'b150'].forEach((nm, k) => this.placeKit(nm, kb[k], 500, false));
    if (post.length) this.group.add(new THREE.Mesh(mergeGeometries(post), this.mat({ color: 0x6a6e74, metalness: 0.6, roughness: 0.4 })));
  }
  // ---------- арки над трассой: старт со светофором и рекламные на длинных прямых ----------
  buildGantries() {
    const S = this.S, n = this.n, ks = this.ks, spots = [[n - 1, 'start']];
    let best = null; for (let i = 0; i < n;) { if (Math.abs(ks[i]) > 1 / 400 || S[i].y > 0.2) { i++; continue; } let j = i; while (j < n - 1 && Math.abs(ks[j + 1]) <= 1 / 400 && S[j + 1].y <= 0.2) j++; if (!best || j - i > best[1] - best[0]) best = [i, j]; i = j + 1; }
    if (best && best[1] - best[0] > 120) { const m = (best[0] + best[1]) >> 1; if (Math.min(Math.abs(m - n), m) > 150) spots.push([m, 'ad']); }
    const steel = this.mat({ color: 0xd8dadd, metalness: 0.6, roughness: 0.35 }), parts = [], panels = [];
    const ad = this.mat({ map: canvasTex(1024, 128, (g, w, h) => { g.fillStyle = '#0d0f14'; g.fillRect(0, 0, w, h); g.fillStyle = '#d2151b'; g.fillRect(0, 0, 18, h); g.fillRect(w - 18, 0, 18, h); g.fillStyle = '#fff'; g.font = 'italic 900 76px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ШАШКОМАНИЯ', w / 2, h / 2 + 4); }), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.05 });
    const lights = this.mat({ map: canvasTex(512, 96, (g, w, h) => { g.fillStyle = '#121316'; g.fillRect(0, 0, w, h); for (let k = 0; k < 5; k++) for (let r = 0; r < 2; r++) { g.fillStyle = '#3a0808'; g.beginPath(); g.arc(60 + k * 98, 28 + r * 40, 15, 0, 7); g.fill(); g.strokeStyle = '#555'; g.lineWidth = 3; g.stroke(); } }), roughness: 0.4 });
    for (const [i, kind] of spots) { const p = S[i % n], a = Math.atan2(p.tx, p.tz), wl = this.WL[i % n] + 1.2, wr = this.WR[i % n] + 1.2, H = 8.2, cx = (wr - wl) / 2;
      const put = (g, lat, y) => { g.rotateY(a); g.translate(p.x + p.rx * lat, Y0 + y + p.y, p.z + p.rz * lat); return g; };
      parts.push(put(new THREE.BoxGeometry(0.7, H, 0.7), wr, H / 2), put(new THREE.BoxGeometry(0.7, H, 0.7), -wl, H / 2));
      const span = wr + wl + 0.7, beam = new THREE.BoxGeometry(span, 1.3, 0.9); beam.translate(0, 0, 0); parts.push(put(beam, cx, H));
      for (const f of [1, -1]) { const pg = new THREE.PlaneGeometry(kind === 'start' ? 6 : span - 1.2, kind === 'start' ? 1.15 : 1.15); if (f < 0) pg.rotateY(Math.PI); pg.translate(0, 0, -0.47 * f); panels.push([put(pg, cx, H), kind]); } }
    this.group.add(Object.assign(new THREE.Mesh(mergeGeometries(parts), steel), { castShadow: true }));
    const by = k => panels.filter(q => q[1] === k).map(q => q[0]);
    // светофор старта — модель (пять секций), иначе рисованная панель
    const sl = this.kit && kitParts('slights') && spots.filter(q => q[1] === 'start').map(([i]) => { const p = S[i % n], c = (this.WR[i % n] - this.WL[i % n]) / 2; return [p.x + p.rx * c, Y0 + p.y + 8.2 - 0.65 - 1.5 * 2.4 + 0.05, p.z + p.rz * c, Math.atan2(-p.tx, -p.tz), 2.4]; });
    if (sl?.length) this.placeKit('slights', sl, 900, false);
    else if (by('start').length) this.group.add(new THREE.Mesh(mergeGeometries(by('start')), lights));
    if (by('ad').length) this.group.add(new THREE.Mesh(mergeGeometries(by('ad')), ad));
  }
  // ---------- посты маршалов за отбойником ----------
  buildMarshals() {
    const S = this.S, n = this.n, list = [];
    for (let i = 60, sd = 1; i < n - 90; i += 150, sd = -sd) { const p = S[i]; if (p.y > 0.2) continue; const W = (sd > 0 ? this.WR : this.WL)[i] + 3, x = p.x + p.rx * sd * W, z = p.z + p.rz * sd * W, q = this.near(x, z), di = Math.abs(q.i - i); if (Math.min(di, n - di) > 20) continue; list.push([x, z, Math.atan2(p.tx, p.tz)]); }
    if (!list.length) return; const box = new THREE.BoxGeometry(2.2, 2.4, 1.8); box.translate(0, Y0 + 1.2, 0); const roof = new THREE.BoxGeometry(2.6, 0.18, 2.2); roof.translate(0, Y0 + 2.5, 0);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3(1, 1, 1);
    for (const [g, c] of [[box, 0xe8661a], [roof, 0xf2f2ef]]) { const im = new THREE.InstancedMesh(g, this.mat({ color: c, roughness: 0.6 }), list.length); list.forEach(([x, z, a], k) => { M.compose(V.set(x, 0, z), Q.setFromAxisAngle(U, a), O); im.setMatrixAt(k, M); }); im.castShadow = true; this.group.add(im); }
    if (this.kit) { const cs = []; for (const [x, z, a] of list) for (const d of [-2.2, -1.6, 2.0]) cs.push([x + Math.cos(a) * d, Y0 - 0.05, z - Math.sin(a) * d, rnd() * 6, 1]); this.placeKit('cone', cs, 250, false); }
  }
  // ---------- лес: силуэты деревьев вдали, рядом с машиной — полные 3D-деревья ----------
  buildTrees() {
    const kit = this.road.treeKit?.(), E = this.E; if (!kit || !E) return;
    const types = E.trees.filter(([k]) => kit[k]); if (!types.length) return; const tw = types.reduce((a, t) => a + t[1], 0);
    const B = this.box, R = B.r + 1200, N = Math.round(9000 * E.dens), per = types.map(() => []); let tries = 0;
    while (per.reduce((a, l) => a + l.length, 0) < N && tries++ < N * 4) {
      const x = B.cx + rr(-1, 1) * R, z = B.cz + rr(-1, 1) * R, d = this.dist(x, z); if (d < 64 || d > 1250) continue;
      const f = noise2(x, z), edge = d < 140 ? 0.35 : 0; if (rnd() > Math.max(edge, (f - 0.32) * 2.1)) continue; if (this.occ.some(([cx, cz, r]) => (x - cx) ** 2 + (z - cz) ** 2 < r * r)) continue;
      let w = rnd() * tw, t = 0; while (w > types[t][1]) w -= types[t++][1];
      per[t].push([x, this.groundH(x, z, d) - 0.15, z, 0.8 + rnd() * 0.55, rnd() * 6.28]); }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3();
    this.forest = types.map(([k], ti) => { const K = kit[k], L = per[ti]; if (!L.length) return null;
      const imp = new THREE.InstancedMesh(K.imp[0], K.imp[1], L.length); L.forEach(([x, y, z, s, a], q) => { M.compose(V.set(x, y, z), Q.setFromAxisAngle(U, a), O.set(s, s, s)); imp.setMatrixAt(q, M); }); this.group.add(imp);
      const cap = Math.ceil(54 / types.length), bark = new THREE.InstancedMesh(K.bark[0], K.bark[1], cap), leaf = new THREE.InstancedMesh(K.leaf[0], K.leaf[1], cap); bark.count = leaf.count = 0; bark.castShadow = leaf.castShadow = true; bark.frustumCulled = leaf.frustumCulled = false; this.group.add(bark, leaf);
      const grid = new Map(); L.forEach((t, q) => { const key = Math.floor(t[0] / 120) * 10007 + Math.floor(t[2] / 120); let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(q); });
      return { L, imp, bark, leaf, grid, cap, full: [] }; }).filter(Boolean);
  }
  treeLOD(x, z) {
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3(), Z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const T of this.forest) { const gx = Math.floor(x / 120), gz = Math.floor(z / 120), near = [];
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const q of T.grid.get((gx + dx) * 10007 + gz + dz) || []) { const t = T.L[q], d = (t[0] - x) ** 2 + (t[2] - z) ** 2; if (d < 170 * 170) near.push([d, q]); }
      near.sort((a, b) => a[0] - b[0]); const nw = near.slice(0, T.cap).map(a => a[1]), set = new Set(nw); let ch = false;
      for (const q of T.full) if (!set.has(q)) { const [tx, ty, tz, s, a] = T.L[q]; M.compose(V.set(tx, ty, tz), Q.setFromAxisAngle(U, a), O.set(s, s, s)); T.imp.setMatrixAt(q, M); ch = true; }
      const old = new Set(T.full); nw.forEach((q, k) => { const [tx, ty, tz, s, a] = T.L[q]; M.compose(V.set(tx, ty, tz), Q.setFromAxisAngle(U, a), O.set(s, s, s)); T.bark.setMatrixAt(k, M); T.leaf.setMatrixAt(k, M); if (!old.has(q)) { T.imp.setMatrixAt(q, Z); ch = true; } });
      T.full = nw; T.bark.count = T.leaf.count = nw.length; T.bark.instanceMatrix.needsUpdate = T.leaf.instanceMatrix.needsUpdate = true; if (ch) T.imp.instanceMatrix.needsUpdate = true; }
  }
  // ---------- разметка: следы торможений, заплатки, пит-лейн, линии DRS ----------
  buildMarkings() {
    const S = this.S, n = this.n, HW = this.hw, G = this.group, ks = this.ks;
    const po = k => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -2 * k });
    const along = g => { const u = g.attributes.uv, R = u.count / 2; for (let q = 0; q < u.count; q++) u.setY(q, Math.floor(q / 2) / Math.max(1, R - 1)); return g; };
    const flat = i => S[(i + n) % n].y < 0.2;
    // вершины поворотов (как у щитов торможения)
    const peaks = []; for (let i = 0; i < n; i++) { const a = Math.abs(ks[i]); if (a < 1 / 140) continue; let pk = true; for (let j = -40; j <= 40 && pk; j++) if (Math.abs(ks[(i + j + n) % n]) > a) pk = false; if (pk && !peaks.some(q => Math.abs(q - i) < 60)) peaks.push(i); }
    this.peaks = peaks;
    // следы шин: перед поворотом (торможение) и на выходе у внешнего края
    const skT = canvasTex(256, 512, (g, w, h) => { g.clearRect(0, 0, w, h);
      for (let k = 0; k < 120; k++) { const x = w * (0.08 + Math.random() * 0.84), l = h * (0.2 + Math.random() * 0.8), y = Math.random() * (h - l), a = 0.12 + Math.random() * 0.4, gr = g.createLinearGradient(0, y, 0, y + l);
        gr.addColorStop(0, 'rgba(8,8,8,0)'); gr.addColorStop(0.25, `rgba(8,8,8,${a})`); gr.addColorStop(0.8, `rgba(8,8,8,${a * 0.7})`); gr.addColorStop(1, 'rgba(8,8,8,0)'); g.fillStyle = gr; g.fillRect(x, y, 1.5 + Math.random() * 2.5, l); g.fillRect(x + 9 + Math.random() * 3, y + 4, 1.5 + Math.random() * 2, l * 0.9); } });
    const sk = [];
    for (const i of peaks) { if (!flat(i - 60) || !flat(i)) continue; const sd = Math.sign(ks[i]) || 1;
      sk.push(along(ribbon(S, range(i - 75, i - 8), () => -HW + 0.6, () => HW - 0.6, Y0 + 0.007, Y0 + 0.007, 1)));
      sk.push(along(ribbon(S, range(i + 4, i + 45), sd > 0 ? () => -HW + 0.2 : () => HW - 4.5, sd > 0 ? () => -HW + 4.5 : () => HW - 0.2, Y0 + 0.007, Y0 + 0.007, 1))); }
    if (sk.length) G.add(new THREE.Mesh(mergeGeometries(sk), this.mat({ map: skT, color: 0x222222, transparent: true, depthWrite: false, roughness: 0.95, ...po(4) })));
    // заплатки свежего и старого асфальта
    const paT = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.72); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); grain(g, w, h, 2500, 0.25); }, { srgb: false });
    const pa = [[], []];
    for (let k = 0; k < Math.round(n / 70); k++) { const i = Math.floor(rnd() * n), L = 3 + Math.floor(rnd() * 8); if (!flat(i) || !flat(i + L)) continue; const a = rr(-HW + 0.4, HW - 4.5), b = a + rr(2, 4.2); pa[k % 2].push(along(ribbon(S, range(i, i + L), () => a, () => b, Y0 + 0.005, Y0 + 0.005, 1))); }
    pa.forEach((L, k) => { if (L.length) G.add(new THREE.Mesh(mergeGeometries(L), this.mat({ color: k ? 0x18191c : 0x45464b, alphaMap: paT, transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.9, ...po(3) }))); });
    // DRS: две пунктирные линии поперёк самой длинной прямой
    let best = null; for (let i = 0; i < n;) { if (Math.abs(ks[i]) > 1 / 400 || !flat(i)) { i++; continue; } let j = i; while (j < n - 1 && Math.abs(ks[j + 1]) <= 1 / 400 && flat(j + 1)) j++; if (!best || j - i > best[1] - best[0]) best = [i, j]; i = j + 1; }
    const lines = [], txt = [];
    const dash = canvasTex(256, 8, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#f2f2ee'; for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 20, h); }, { srgb: false }); dash.wrapT = THREE.ClampToEdgeWrapping;
    if (best && best[1] - best[0] > 90) for (const i of [best[0] + 8, best[0] + 40]) { const p = S[i], g = new THREE.PlaneGeometry(2 * HW - 0.6, 0.3).rotateX(-Math.PI / 2).rotateY(Math.atan2(p.tx, p.tz) + Math.PI / 2); g.translate(p.x, Y0 + 0.008 + (p.y || 0), p.z); const u = g.attributes.uv; for (let q = 0; q < u.count; q++) u.setXY(q, u.getX(q) * (2 * HW) / 1.6, 0.5); lines.push(g); txt.push([i - 3, 'DRS']); }
    // пит-лейн: сплошная линия от трассы, пунктир между быстрой и рабочей полосой, боксы, «60»
    const lane = [], boxes = [];
    if (this.pits) { const i0 = n - 70, i1 = n + 90, off = i => this.WR[i % n];
      lane.push(ribbon(S, range(i0, i1), i => off(i) + 0.55, i => off(i) + 0.8, Y0 - 0.004, Y0 - 0.004, 1));
      const dl = ribbon(S, range(i0 + 4, i1 - 4), i => off(i) + 6.4, i => off(i) + 6.6, Y0 - 0.004, Y0 - 0.004, 1); { const u = dl.attributes.uv; for (let q = 0; q < u.count; q++) u.setXY(q, Math.floor(q / 2) * STEP / 6, 0.5); } lines.push(dl);
      for (let i = i0 + 12, k = 1; i < i1 - 14; i += 7, k++) boxes.push([along(ribbon(S, range(i, i + 4), i => off(i) + 7.1, i => off(i) + 12.6, Y0 - 0.003, Y0 - 0.003, 1)), k]);
      txt.push([i0 + 3, '60', off(i0 + 3) + 3.5], [i1 - 8, 'PIT', off(i1 - 8) + 3.5]); }
    if (lane.length) G.add(new THREE.Mesh(mergeGeometries(lane), this.mat({ color: 0xf2f2ee, roughness: 0.7, ...po(3) })));
    if (lines.length) { G.add(new THREE.Mesh(mergeGeometries(lines), this.mat({ map: dash, transparent: true, alphaTest: 0.4, roughness: 0.7, ...po(4) }))); }
    if (boxes.length) { const bt = canvasTex(256, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#f2c200'; g.lineWidth = 7; g.strokeRect(6, 6, w - 12, h - 12); g.strokeStyle = 'rgba(242,242,238,0.9)'; g.lineWidth = 3; g.strokeRect(36, 24, w - 72, h - 48); }); bt.wrapS = bt.wrapT = THREE.ClampToEdgeWrapping;
      G.add(new THREE.Mesh(mergeGeometries(boxes.map(b => b[0])), this.mat({ map: bt, transparent: true, alphaTest: 0.4, roughness: 0.7, ...po(4) }))); }
    // надписи на асфальте
    for (const [i, t, lat] of txt) { const p = S[(i + n) % n], c = canvasTex(256, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#f2f2ee'; g.font = '900 104px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, h / 2 + 6, w - 10); }); c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping;
      const gq = new THREE.PlaneGeometry(4.2, 2.1).rotateX(-Math.PI / 2).rotateY(Math.atan2(p.tx, p.tz) + Math.PI), l = lat ?? (t === 'DRS' ? HW - 2.6 : 0); gq.translate(p.x + p.rx * l, Y0 + 0.009 + (p.y || 0) - (lat ? 0.012 : 0), p.z + p.rz * l);
      G.add(new THREE.Mesh(gq, this.mat({ map: c, transparent: true, alphaTest: 0.4, roughness: 0.7, ...po(5) }))); }
  }
  // ---------- вокруг трассы: рекламные щиты, паддок с фурами и шатрами, парковки, зрители, телевышки, флаги, экран ----------
  buildScenery() {
    const S = this.S, n = this.n, ks = this.ks, G = this.group, W = (i, sd) => (sd > 0 ? this.WR : this.WL)[((i % n) + n) % n];
    const face = (p, sd) => Math.atan2(-p.tz, p.tx) + (sd > 0 ? Math.PI : 0);   // +Z модели — к трассе
    const busy = (i0, i1, sd, m = 20) => this.busy.some(([a, b, s]) => s === sd && i1 > a - m && i0 < b + m) || this.busy.some(([a, b, s]) => s === sd && i1 + n > a - m && i0 + n < b + m);
    const occ = (i0, i1, sd, l0, l1) => { for (let i = i0; i <= i1; i += 10) { const p = S[(i + n) % n], l = sd * (W(i, sd) + (l0 + l1) / 2); this.occ.push([p.x + p.rx * l, p.z + p.rz * l, (l1 - l0) / 2 + 14]); } };
    const steel = this.mat({ color: 0x8c9096, metalness: 0.6, roughness: 0.4 }), dark = this.mat({ color: 0x2b2d31, roughness: 0.7 }), white = this.mat({ color: 0xefefec, roughness: 0.75 });
    const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
    // --- рекламные щиты 12×3 м на опорах за отбойником на прямых ---
    const ban = {}; if (this.kit) MODELS.get('trackkit').getObjectByName('banners')?.traverse(o => { if (o.isMesh && o.material.map) ban[o.material.name.split('_')[0]] = o.material.map; });
    const adTex = (t, c, sub) => canvasTex(1024, 256, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'italic 900 128px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, sub ? h * 0.42 : h / 2 + 6, w - 60); if (sub) { g.font = '600 40px system-ui, sans-serif'; g.fillText(sub, w / 2, h * 0.8, w - 60); } });
    const ads = [ban.pirreli, ban.rolex, ban.fanatec, adTex('ШАШКОМАНИЯ', '#d2151b', 'ОНЛАЙН-ГОНКИ С ДРУЗЬЯМИ'), adTex(this.def.name.toUpperCase(), '#0d3b66', 'ГОНОЧНАЯ ТРАССА'), adTex('СВОИ ТРАССЫ', '#111318', 'СТРОЙ В КОНСТРУКТОРЕ')].filter(Boolean);
    const bbFrame = mergeGeometries([box(12.3, 3.3, 0.25, 0, 2.45, -0.14), box(0.25, 2.6, 0.25, -4, 0, -0.14), box(0.25, 2.6, 0.25, 4, 0, -0.14)]);
    const bbPanel = new THREE.PlaneGeometry(12, 3).translate(0, 4.1, 0);
    const bbs = ads.map(() => []); let ak = 0;
    for (let i = 20, sd = 1; i < n; i += 4) { if (Math.abs(ks[i]) > 1 / 500 || S[i].y > 0.2) continue; let ok = true; for (let j = -12; j <= 12 && ok; j++) if (Math.abs(ks[(i + j) % n] || 0) > 1 / 300) ok = false;
      if (!ok || busy(i - 8, i + 8, sd, 6) || !this.clearAt(i - 4, i + 4, sd, 9)) { sd = -sd; continue; }
      const p = S[i], l = sd * (W(i, sd) + 4.2); bbs[ak++ % ads.length].push([p.x + p.rx * l, Y0 - 0.05, p.z + p.rz * l, face(p, sd)]); i += 38; sd = -sd; }
    ads.forEach((t, k) => this.placeParts([[bbPanel, this.mat({ map: t, roughness: 0.55, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 })], [bbFrame, dark]], bbs[k], 900));
    // --- паддок за боксами: асфальт, фуры команд, шатры гостеприимства ---
    if (this.gk && this.clearAt(n - 70, n + 90, 1, 110)) { const i0 = n - 70, i1 = n + 90, off = i => this.WR[i % n];
      const pad = ribbon(S, range(i0, i1), i => off(i) + 50.5, i => off(i) + 104, Y0 - 0.03, Y0 - 0.03, 1, 9);
      G.add(new THREE.Mesh(pad, this.mat({ map: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#4a4b4f'; g.fillRect(0, 0, w, h); grain(g, w, h, 14000, 0.12); }), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })));
      const tr = { Scania: [], Tir: [] }; this.lineUp(i0 + 6, i1 - 24, i => off(i) + 61, 18.5, 0.6).forEach((it, k) => { it[3] += Math.PI / 2; tr[k % 2 ? 'Tir' : 'Scania'].push(it); });
      for (const k in tr) this.placeParts(npcParts(k), tr[k], 380);
      const vans = this.lineUp(i0 + 10, i1 - 30, i => off(i) + 72, 7.5, 1.5).filter(() => rnd() < 0.7); vans.forEach(it => it[3] += Math.PI / 2); this.placeParts(npcParts('Mb_Sprinter'), vans, 280);
      const tent = (() => { const sh = new THREE.Shape([new THREE.Vector2(-5, 0), new THREE.Vector2(5, 0), new THREE.Vector2(0, 2.4)]); const r = new THREE.ExtrudeGeometry(sh, { depth: 14, bevelEnabled: false }); r.rotateY(Math.PI / 2); r.translate(-7, 3.2, 0); return [[box(13.6, 3.2, 9.6), white], [r, this.mat({ color: 0xfafaf8, roughness: 0.6, side: THREE.DoubleSide })], [box(13.7, 0.5, 9.7, 0, 2.7), this.mat({ color: 0xd2151b, roughness: 0.6 })]]; })();
      this.placeParts(tent, this.lineUp(i0 + 8, i1 - 26, i => off(i) + 92, 15.5, 3), 900);
      occ(i0, i1, 1, 48, 106); }
    // --- парковки зрителей с машинами ---
    const carKeys = ['Bmw4', 'Clio', 'Cruze', 'Golf7', 'Kia_Ceed', 'Mazda2', 'Mazda3', 'Skoda_Octavia', 'Freelander', 'Ford_Transit'].filter(k => npcParts(k));
    let lots = 0; const lotTex = canvasTex(512, 64, (g, w, h) => { g.fillStyle = '#505155'; g.fillRect(0, 0, w, h); grain(g, w, h, 5000, 0.12); g.fillStyle = '#e8e8e4'; const m = x => x / 33 * w;
      for (const [a, b] of [[2, 7.6], [8.4, 14], [20.4, 26], [26.8, 32.4]]) g.fillRect(m(a), 0, m(b) - m(a), 3); for (const x of [8, 26.4]) g.fillRect(m(x) - 1, 0, 3, h); });
    for (let i = 30; i < n - 30 && lots < 3 && carKeys.length; i += 20) for (const sd of [1, -1]) { if (lots >= 3) break; let ok = true; for (let j = -34; j <= 34 && ok; j += 2) if (Math.abs(ks[(i + j + n) % n]) > 1 / 350 || S[(i + j + n) % n].y > 0.2) ok = false;
      if (!ok || busy(i - 34, i + 34, sd, 10) || !this.clearAt(i - 32, i + 32, sd, 64)) continue;
      const base = i => W(i, sd) + 23, L = (a, b) => sd > 0 ? [i => base(i) + a, i => base(i) + b] : [i => -base(i) - b, i => -base(i) - a];
      const lot = ribbon(S, range(i - 30, i + 30), ...L(0, 33), Y0 - 0.03, Y0 - 0.03, 1); { const u = lot.attributes.uv; for (let q = 0; q < u.count; q++) u.setXY(q, sd > 0 ? q % 2 : 1 - q % 2, Math.floor(q / 2) * STEP / 2.8); }
      G.add(new THREE.Mesh(lot, this.mat({ map: lotTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })));
      const per = Object.fromEntries(carKeys.map(k => [k, []]));
      const c0 = Math.ceil((i - 29) / 7) * 7; [[4.8, 0], [11.2, Math.PI], [23.2, 0], [29.6, Math.PI]].forEach(([d, r]) => this.lineUp(c0, i + 29, j => sd * (base(j) + d), 2.8, 0.02).forEach(it => { if (rnd() < 0.18) return; it[3] += r + rr(-0.04, 0.04); per[carKeys[Math.floor(rnd() * carKeys.length)]].push(it); }));
      for (const k in per) this.placeParts(npcParts(k), per[k], 340);
      this.busy.push([i - 34, i + 34, sd]); occ(i - 30, i + 30, sd, 20, 58); lots++; i += 80; }
    // --- зрители на травяных склонах снаружи поворотов (где нет трибун) ---
    const crowdT = canvasTex(1024, 128, (g, w, h) => { g.clearRect(0, 0, w, h); const C = ['#d2151b', '#f2f2ee', '#1c4fa0', '#f5b700', '#111', '#2e8b57', '#e85d04', '#ff6fa8', '#6b7a8f', '#7a4b2a'], Sk = ['#e9c39b', '#c99a6b', '#8d5a3b', '#f1d2b4'];
      for (let k = 0; k < 2; k++) for (let x = 6 + k * 13; x < w - 10; x += 22 + Math.random() * 10) { const y = 40 + k * 10 + Math.random() * 12, c = C[Math.random() * C.length | 0];
        g.fillStyle = c; g.fillRect(x - 9, y, 18, h - y); g.fillRect(x - 7, y - 4, 14, 6); g.fillStyle = Sk[Math.random() * Sk.length | 0]; g.beginPath(); g.arc(x, y - 12, 7.5, 0, 7); g.fill();
        if (Math.random() < 0.15) { g.fillStyle = c; g.fillRect(x + 7, y - 26, 5, 26); } if (Math.random() < 0.06) { g.fillStyle = C[Math.random() * C.length | 0]; g.fillRect(x + 8, y - 48, 26, 16); g.fillStyle = '#ddd'; g.fillRect(x + 7, y - 48, 2, 40); } } });
    const bank = [], crowd = [];
    let cz = 0; for (const i of [...(this.peaks || [])].sort((a, b) => Math.abs(ks[b]) - Math.abs(ks[a]))) { if (cz >= 5) break; const sd = -Math.sign(ks[i]) || 1, i0 = i - 28, i1 = i + 28;
      if (busy(i0, i1, sd, 8) || !this.clearAt(i0, i1, sd, 22)) continue;
      const b0 = j => W(j, sd) + 2.5, L = (a, b) => sd > 0 ? [j => b0(j) + a, j => b0(j) + b] : [j => -b0(j) - b, j => -b0(j) - a];
      const bk = ribbon(S, range(i0 - 6, i1 + 6), ...L(0, 15), sd > 0 ? Y0 - 0.05 : Y0 + 2.9, sd > 0 ? Y0 + 2.9 : Y0 - 0.05, 1, 12); bank.push(bk);
      for (let r = 0; r < 6; r++) { const l = j => sd * (b0(j) + 1.6 + r * 2.1), y = Y0 + (1.6 + r * 2.1) / 15 * 2.95 - 0.1, g = ribbon(S, range(i0 + r % 2 * 2, i1 - r % 3), l, l, y, y + 1.8, 1), u = g.attributes.uv, sh = rnd();
        for (let q = 0; q < u.count; q++) u.setXY(q, sh + Math.floor(q / 2) * STEP / 11, q % 2); crowd.push(g); }
      this.busy.push([i0, i1, sd]); occ(i0, i1, sd, 0, 18); cz++; }
    if (bank.length) G.add(new THREE.Mesh(mergeGeometries(bank), this.mat({ map: PHOTO.grass_d || null, color: PHOTO.grass_d ? 0xbfcf9a : 0x557a35, roughness: 1, side: THREE.DoubleSide })));
    if (crowd.length) G.add(new THREE.Mesh(mergeGeometries(crowd), this.mat({ map: crowdT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 })));
    // --- телевышки (леса, площадка, оператор с камерой, зонт) у поворотов ---
    const tower = [[mergeGeometries([box(0.12, 6, 0.12, -0.9, 0, -0.9), box(0.12, 6, 0.12, 0.9, 0, -0.9), box(0.12, 6, 0.12, -0.9, 0, 0.9), box(0.12, 6, 0.12, 0.9, 0, 0.9), box(1.9, 0.08, 0.08, 0, 2, -0.9), box(1.9, 0.08, 0.08, 0, 2, 0.9), box(0.08, 0.08, 1.9, -0.9, 4, 0), box(0.08, 0.08, 1.9, 0.9, 4, 0), box(0.12, 7.4, 0.12, -0.9, 0, -0.9).rotateZ(0)]), steel],
      [box(2.3, 0.15, 2.3, 0, 6), this.mat({ color: 0x5a4632, roughness: 0.9 })], [mergeGeometries([box(0.5, 0.9, 0.35, -0.2, 6.15, -0.3), box(0.36, 0.3, 0.3, -0.2, 7.05, -0.3)]), this.mat({ color: 0x1f3a6b, roughness: 0.8 })],
      [mergeGeometries([box(0.3, 0.32, 0.7, 0.35, 7.0, 0.05), new THREE.CylinderGeometry(0.11, 0.13, 0.3, 10).rotateX(Math.PI / 2).translate(0.35, 7.16, 0.5), box(0.06, 0.9, 0.06, 0.35, 6.15, -0.1)]), this.mat({ color: 0x18191b, roughness: 0.4, metalness: 0.4 })],
      [new THREE.ConeGeometry(1.4, 0.6, 12, 1, true).translate(0, 8.6, 0), this.mat({ color: 0xd2151b, roughness: 0.6, side: THREE.DoubleSide })], [box(0.05, 1.6, 0.05, 0, 7.1, 0), steel]];
    const tw = []; for (const i of this.peaks || []) { if (tw.length >= 7) break; const sd = Math.sign(ks[i]) || 1, p = S[i], l = sd * (W(i, sd) + 3.5); if (p.y > 0.2 || busy(i - 4, i + 4, sd, 4) || !this.clearAt(i - 2, i + 2, sd, 6)) continue; tw.push([p.x + p.rx * l, Y0 - 0.05, p.z + p.rz * l, face(p, sd)]); }
    this.placeParts(tower, tw, 700);
    // --- флаги на флагштоках вдоль стартовой прямой ---
    const flagT = ['#d2151b|#f2f2ee', '#0d3b66|#f5b700', '#111|#f2f2ee|chk', '#2e8b57|#f2f2ee', '#e85d04|#111'].map(s => { const [a, b, chk] = s.split('|'); return canvasTex(128, 80, (g, w, h) => { g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b; if (chk) { for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) if ((x + y) % 2) g.fillRect(x * 16, y * 16, 16, 16); } else g.fillRect(0, h / 3, w, h / 3); }); });
    const pole = box(0.09, 9, 0.09), flagG = new THREE.PlaneGeometry(2.1, 1.3, 6, 1); { const p = flagG.attributes.position; for (let q = 0; q < p.count; q++) { const x = p.getX(q) + 1.05; p.setZ(q, Math.sin(x * 2.2) * 0.12 * x); p.setX(q, x + 0.05); p.setY(q, p.getY(q) + 8.2); } flagG.computeVertexNormals(); }
    const fl = flagT.map(() => []); let fk = 0;
    for (const sd of [1, -1]) for (let i = n - 60; i < n + 40; i += 9) { const j = i % n; if (busy(j - 2, j + 2, sd, 0) && sd < 0) continue; const p = S[j], l = sd * (W(j, sd) + 1.3); fl[fk++ % fl.length].push([p.x + p.rx * l, Y0 - 0.05, p.z + p.rz * l, Math.atan2(p.tx, p.tz) - Math.PI / 2 + rr(-0.3, 0.3)]); }
    flagT.forEach((t, k) => this.placeParts([[pole, steel], [flagG, this.mat({ map: t, side: THREE.DoubleSide, roughness: 0.8 })]], fl[k], 600, false));
    // --- большой экран у первого поворота ---
    const p1 = (this.peaks || []).find(i => i > 40 && i < n * 0.4); if (p1 != null) { const sd = -Math.sign(ks[p1]) || 1, i = p1 - 30, p = S[i];
      if (p.y < 0.2 && !busy(i - 12, i + 12, sd, 4) && this.clearAt(i - 10, i + 10, sd, 16)) { const l = sd * (W(i, sd) + 7);
        const scr = canvasTex(1024, 576, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0b1a33'); gr.addColorStop(1, '#3a0a14'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
          g.fillStyle = '#fff'; g.font = 'italic 900 120px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('ШАШКОМАНИЯ', w / 2, 200, w - 80); g.font = '700 64px system-ui, sans-serif'; g.fillStyle = '#f5b700'; g.fillText(this.def.name.toUpperCase(), w / 2, 300, w - 80);
          const xs = S.map(q => q.x), zs = S.map(q => q.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), k = Math.min(500 / (x1 - x0 || 1), 220 / (z1 - z0 || 1));
          g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); S.forEach((q, j) => { if (j % 6) return; const X = w / 2 + (q.x - (x0 + x1) / 2) * k, Y = 445 + (q.z - (z0 + z1) / 2) * k; j ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.stroke(); });
        const sg = [[new THREE.PlaneGeometry(14, 7.9).translate(0, 8.6, 0.16), this.mat({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.9, roughness: 0.4 })], [mergeGeometries([box(14.6, 8.5, 0.3, 0, 4.35, 0), box(0.5, 4.4, 0.5, -4.5, 0, -0.3), box(0.5, 4.4, 0.5, 4.5, 0, -0.3)]), dark]];
        this.placeParts(sg, [[p.x + p.rx * l, Y0 - 0.05, p.z + p.rz * l, face(p, sd)]], 1500); this.busy.push([i - 12, i + 12, sd]); } }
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
    if (!this.yas && this.GR) { const i = h.q.i, al = Math.abs(h.q.lat), g = (h.q.lat > 0 ? this.GR : this.GL)[i]; if (al > this.hw + 2.4 && h.y < 0.3) { o.road = false; o.sand = g > 0.3 && al > this.hw + 4.2 ? 1 : 0; } }
    return o;
  }
  height(x, z) { return Y0 + (this.elev ? this.yAt(x, z, this.hint).y : 0); }
  collide(P, len, wid) {
    let x = -P.u, z = P.s, hit = 0;
    const fx = Math.sin(P.psi), fz = Math.cos(P.psi), rad = wid * 0.5;
    let Vx = P.vx * fx + P.vy * Math.cos(P.psi), Vz = P.vx * fz - P.vy * Math.sin(P.psi);
    const push = (nx, nz, pen) => { x += nx * pen; z += nz * pen; const vn = Vx * nx + Vz * nz; if (vn < 0) { hit = Math.max(hit, -vn); Vx -= 1.3 * vn * nx; Vz -= 1.3 * vn * nz; Vx *= 0.9; Vz *= 0.9; } };
    for (const off of [len * 0.32, -len * 0.32]) {
      const cx = x + fx * off, cz = z + fz * off, q = this.near(cx, cz, this.hint ?? -1), W = (q.lat > 0 ? this.WRc || this.WR : this.WLc || this.WL)[q.i] - rad, al = Math.abs(q.lat);
      if (al > W) { const sg = Math.sign(q.lat); push(-q.p.rx * sg, -q.p.rz * sg, al - W); }
    }
    for (const c of this.cars || []) { if (c === P) continue; const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), m = 2.1; if (d < m && d > 1e-3) { push(dx / d, dz / d, m - d); c.bump = (c.bump || 0) + 1; } }
    if (hit) { P.u = -x; P.s = z; P.vx = Vx * fx + Vz * fz; P.vy = Vx * Math.cos(P.psi) - Vz * Math.sin(P.psi); P.r *= 0.6; }
    return hit;
  }
  update(dt, t, x, z, P) { for (const f of this.anim) f(dt, t); if ((this.lodT = (this.lodT || 0) - dt) <= 0) { this.lodT = 0.3; if (this.forest) this.treeLOD(x, z); for (const c of this.chunks || []) c.grp.visible = (c.x - x) ** 2 + (c.z - z) ** 2 < c.r2; } }
  show(v) { this.group.visible = v; }
  mapMode() {}
  nearestSample(x, z) { return this.near(x, z).p; }
  travel(P, p) { P.u = -p.x; P.s = p.z; P.psi = Math.atan2(p.tx, p.tz); Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0, sink: 0 }); this.hint = -1; P._th = -1; }
  // старт: позиция на решётке (0 — поул)
  spawn(P, slot = 0) { const g = this.grid0[slot], p = this.S[(g.i + this.n) % this.n]; P.u = -(p.x + p.rx * g.lat); P.s = p.z + p.rz * g.lat; P.psi = Math.atan2(p.tx, p.tz); this.hint = -1; P._th = -1; }
}
