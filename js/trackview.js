// 3D-просмотр трассы для меню трасс и конструктора: лёгкая модель (асфальт с белыми краями, поребрики в поворотах,
// мосты на опорах, старт с аркой) на тёмном «столе» с тонкой сеткой. Камера облетает трассу или управляется пальцами.
// Модель пересобирается за миллисекунды, поэтому конструктор показывает трассу сразу после каждого куска.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { trackPoints, sampleLoop, layPieces, closeLoop } from './tracks.js';

const BG = 0x0b0d10, RES = 1.5;
function canvasTex(w, h, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = o.an || 8; return t;
}
// точки ломаной → образцы осевой: касательная, нормаль вправо, кривизна, длина от старта
export function polySamples(pts, ys, closed) {
  const n = pts.length / 2, S = [];
  for (let i = 0; i < n; i++) S.push({ x: pts[i * 2], z: pts[i * 2 + 1], y: ys ? ys[i] || 0 : 0, i, s: 0 });
  for (let i = 1; i < n; i++) S[i].s = S[i - 1].s + Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z);
  const at = i => closed ? S[(i + n) % n] : S[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n; i++) { const a = at(i - 1), b = at(i + 1), tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1, p = S[i]; p.tx = tx / l; p.tz = tz / l; p.rx = -p.tz; p.rz = p.tx; }
  for (let i = 0; i < n; i++) { const a = at(i - 3), b = at(i + 3), d = Math.hypot(b.x - a.x, b.z - a.z) || 1; S[i].k = -(a.tx * b.tz - a.tz * b.tx) / d; }
  return S;
}
// полоса вдоль осевой: rows — индексы образцов (по кругу), u0/u1 — сдвиг вправо, y0/y1 — высота над осевой
function ribbon(S, rows, u0, u1, y0, y1, rep) {
  const n = S.length, pos = [], uv = [], idx = []; let k = 0;
  for (const r of rows) {
    const p = S[((r % n) + n) % n], a = typeof u0 === 'function' ? u0(p) : u0, b = typeof u1 === 'function' ? u1(p) : u1, s = r >= n ? p.s + S.L : p.s;
    for (const [u, t, y] of [[a, 0, y0], [b, 1, y1]]) { pos.push(p.x + p.rx * u, (typeof y === 'function' ? y(p) : y) + p.y, p.z + p.rz * u); uv.push(t, s / rep); }
    if (k) { const q = (k - 1) * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } k++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };
// участки подряд, где test(i) верно: [[a, b], ...] (по кругу для замкнутой)
function runs(S, test, closed) {
  const n = S.length, out = []; let i = 0, end = n;
  if (closed && n && test(S[0]) && test(S[n - 1])) { let a = n - 1; while (a > 0 && test(S[a - 1])) a--; if (a === 0) return [[0, n]]; let b = 0; while (test(S[b + 1])) b++; out.push([a, b + n]); i = b + 1; end = a; }
  for (; i < end; i++) { if (!test(S[i])) continue; let j = i; while (j + 1 < end && test(S[j + 1])) j++; out.push([i, j]); i = j; }
  return out;
}

export class TrackView {
  constructor() {
    const sc = this.scene = new THREE.Scene(); sc.background = new THREE.Color(BG); sc.fog = new THREE.Fog(BG, 800, 6000);
    sc.add(new THREE.HemisphereLight(0xdde6f2, 0x15171b, 1.15));
    const sun = this.sun = new THREE.DirectionalLight(0xfff4e6, 2.3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
    sc.add(sun, sun.target);
    // стол: тёмная земля с тонкой сеткой 50 м (каждая пятая линия ярче)
    const grid = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#121418'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.055)'; for (let k = 0; k < 5; k++) { g.fillRect(k * w / 5, 0, 2, h); g.fillRect(0, k * h / 5, w, 2); } g.fillStyle = 'rgba(255,255,255,0.11)'; g.fillRect(0, 0, 3, h); g.fillRect(0, 0, w, 3); }, { an: 16 });
    grid.repeat.set(24000 / 250, 24000 / 250);
    const gnd = new THREE.Mesh(new THREE.PlaneGeometry(24000, 24000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grid, roughness: 1 })); gnd.receiveShadow = true; gnd.position.y = -0.02; sc.add(gnd);
    // материалы
    const asph = canvasTex(256, 512, (g, w, h) => { g.fillStyle = '#3a3d43'; g.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = 40 + Math.random() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(w * 0.36, 0, w * 0.28, h); g.fillStyle = '#eceeef'; g.fillRect(w * 0.015, 0, w * 0.03, h); g.fillRect(w * 0.955, 0, w * 0.03, h); });
    const kerb = canvasTex(64, 256, (g, w, h) => { for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? '#f1f1ef' : '#c8202a'; g.fillRect(0, k * h / 4, w, h / 4); } });
    const chk = canvasTex(256, 64, (g, w, h) => { const q = h / 4; for (let x = 0; x < w / q; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * q, y * q, q, q); } });
    this.M = {
      road: new THREE.MeshStandardMaterial({ map: asph, roughness: 0.92 }),
      verge: new THREE.MeshStandardMaterial({ color: 0x24272c, roughness: 1 }),
      kerb: new THREE.MeshStandardMaterial({ map: kerb, roughness: 0.7 }),
      conc: new THREE.MeshStandardMaterial({ color: 0xa9adb4, roughness: 0.85, side: THREE.DoubleSide }),
      wall: new THREE.MeshStandardMaterial({ color: 0xe9eaec, roughness: 0.6, side: THREE.DoubleSide }),
      chk: new THREE.MeshStandardMaterial({ map: chk, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ghost: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false }),
      dash: new THREE.LineDashedMaterial({ color: 0xffb340, dashSize: 6, gapSize: 6, transparent: true, opacity: 0.9 }),
      sel: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false }),
      selE: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }),
      bad: new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.55, depthWrite: false }),
      cur: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide }),
    };
    this.group = new THREE.Group(); this.over = new THREE.Group(); sc.add(this.group, this.over);
    // курсор: куда прицепится следующий кусок — стрелка на асфальте и кольцо
    const cur = this.cursor = new THREE.Group(), sh = new THREE.Shape(); sh.moveTo(9, 0); sh.lineTo(-3, -5.5); sh.lineTo(-0.5, 0); sh.lineTo(-3, 5.5); sh.closePath();
    const arrow = new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateX(Math.PI / 2), this.M.cur); arrow.position.set(6, 0.35, 0);
    const ring = this.ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.9, 40).rotateX(-Math.PI / 2), this.M.cur); ring.position.y = 0.35;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 14, 6), this.M.cur); post.position.y = 7.3;
    cur.add(arrow, ring, post); cur.renderOrder = 5; cur.visible = false; sc.add(cur);
    this.S = null; this.part = null; this.box = null; this.ghostFrom = -1;
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 30000);
    this.cam = { x: 0, z: 0, y: 0, d: 900, yaw: 0.6, pitch: 0.75 }; this.goal = { ...this.cam }; this.auto = 0; this.offX = 0; this.offY = 0; this.t = 0; this.idle = 0;
  }
  clear(G = this.group) { for (const o of [...G.children]) { G.remove(o); o.geometry?.dispose(); } }
  // ---- трасса из описания: готовая (точки) или своя (куски) ----
  showDef(def, o = {}) {
    if (def.pieces) { const lay = layPieces(def.pieces, RES), c = closeLoop(lay, RES); this.build(polySamples(c.pts, c.ys, true), { hw: def.hw || 9, parts: lay.parts, ghostFrom: o.ghost && c.auto > 4 ? c.autoFrom : -1 }); }
    else { const r = trackPoints(def), q = sampleLoop(r.pts, 2, r.ys); this.build(q.S.map(p => ({ ...p })), { hw: def.hw || 9 }); }
  }
  // пустой конструктор: только старт
  showEmpty(hw = 9) { this.clear(); this.clear(this.over); this.S = null; this.part = null; this.parts = null; this.hw = hw; const S = polySamples([-24, 0, 0, 0, 14, 0], null, false); S.L = 38; this.start(S, 1, hw); this.box = { x0: -50, x1: 110, z0: -60, z1: 60, cx: 30, cz: 0, r: 100 }; this.setCursor(0, 0, 0, 0); }
  build(S, o) {
    this.clear(); this.clear(this.over); const n = S.length, hw = this.hw = o.hw, G = this.group; S.L = n ? S[n - 1].s + Math.hypot(S[0].x - S[n - 1].x, S[0].z - S[n - 1].z) : 0;
    this.S = S; this.parts = o.parts || null; this.ghostFrom = o.ghostFrom ?? -1;
    // какому куску принадлежит каждая точка (-2 — авто-соединение со стартом)
    const part = this.part = new Int16Array(n).fill(-2); if (o.parts) o.parts.forEach(([a, b], k) => { for (let i = a; i <= Math.min(b, n - 1); i++) part[i] = k; });
    const gf = this.ghostFrom, real = gf > 0 ? [[0, gf]] : [[0, n]], add = (g, m, sh = true) => { const x = new THREE.Mesh(g, m); x.castShadow = sh; x.receiveShadow = true; G.add(x); return x; };
    const roadG = [], vergeG = [], kerbG = [], concG = [], wallG = [];
    for (const [a, b] of real) roadG.push(ribbon(S, range(a, b), -hw, hw, 0.06, 0.06, 18));
    // обочина: тёмная полоса по краям (только на земле)
    for (const [c, d] of runs(S, p => p.y < 0.4 && (gf < 0 || p.i < gf), gf < 0)) { const r = range(c, d + 1); vergeG.push(ribbon(S, r, hw, hw + 4, 0.02, 0.02, 10), ribbon(S, r, -hw - 4, -hw, 0.02, 0.02, 10)); }
    // поребрики в поворотах — с внешней и внутренней стороны
    for (const [a, b] of runs(S, p => Math.abs(p.k) > 1 / 85 && (gf < 0 || p.i < gf), gf < 0)) { if (b - a < 4) continue; const r = range(a - 2, b + 2);
      kerbG.push(ribbon(S, r, hw - 0.2, hw + 1.3, 0.09, 0.14, 8), ribbon(S, r, -hw - 1.3, -hw + 0.2, 0.14, 0.09, 8)); }
    // мосты и подъёмы: бетонные борта, низ, отбойники, опоры
    for (const [a, b] of runs(S, p => p.y > 0.35 && (gf < 0 || p.i < gf), gf < 0)) {
      const r = range(a - 1, b + 1), low = p => p.y < 2.6 ? -p.y : -1.1;
      concG.push(ribbon(S, r, hw + 0.8, hw + 0.8, low, 0.05, 20), ribbon(S, r, -hw - 0.8, -hw - 0.8, 0.05, low, 20), ribbon(S, r, -hw - 0.8, hw + 0.8, -1.1, -1.1, 20));
      wallG.push(ribbon(S, r, hw + 0.3, hw + 0.3, 0.05, 1.0, 20), ribbon(S, r, hw + 0.8, hw + 0.8, 1.0, 0.05, 20), ribbon(S, r, hw + 0.3, hw + 0.8, 1.0, 1.0, 20),
        ribbon(S, r, -hw - 0.3, -hw - 0.3, 1.0, 0.05, 20), ribbon(S, r, -hw - 0.8, -hw - 0.8, 0.05, 1.0, 20), ribbon(S, r, -hw - 0.8, -hw - 0.3, 1.0, 1.0, 20));
      let last = -1e9; for (let i = a; i <= b; i++) { const p = S[i % n]; if (p.y < 3 || p.s - last < 18 && p.s > last) continue; last = p.s;
        const h = p.y - 1.1, bx = new THREE.BoxGeometry(2.4, h, 1.6); bx.rotateY(-Math.atan2(p.tz, p.tx)); bx.translate(p.x, h / 2, p.z); concG.push(bx); }
    }
    const m = (list, mat) => { if (list.length) add(mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g).map(g => { if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; })), mat); };
    m(roadG, this.M.road); m(vergeG, this.M.verge); m(kerbG, this.M.kerb); m(concG, this.M.conc); m(wallG, this.M.wall);
    for (const x of G.children) if (x.material === this.M.road || x.material === this.M.verge) x.castShadow = false;
    // авто-соединение: полупрозрачная полоса и оранжевый пунктир по оси
    if (gf > 0) { const r = range(gf, n); const gm = new THREE.Mesh(ribbon(S, r, -hw, hw, 0.08, 0.08, 18), this.M.ghost); G.add(gm);
      const lg = new THREE.BufferGeometry().setFromPoints(r.map(i => { const p = S[i % n]; return new THREE.Vector3(p.x, p.y + 0.4, p.z); })); const ln = new THREE.Line(lg, this.M.dash); ln.computeLineDistances(); G.add(ln); }
    this.start(S, n, hw);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y1 = 0; for (const p of S) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); y1 = Math.max(y1, p.y); }
    this.box = { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.max(120, Math.hypot(x1 - x0, z1 - z0) / 2) };
  }
  // старт: клетчатая полоса и тонкая арка над трассой
  start(S, n, hw) {
    const p = S[0], a = Math.atan2(p.tz, p.tx), G = this.group;
    if (!this.S) { const pad = new THREE.Mesh(ribbon(S, range(0, S.length - 1), -hw, hw, 0.06, 0.06, 18), this.M.road); pad.receiveShadow = true; G.add(pad); }
    const q = new THREE.PlaneGeometry(3, hw * 2).rotateX(-Math.PI / 2); q.rotateY(-a); q.translate(p.x + p.tx * 1.5, p.y + 0.1, p.z + p.tz * 1.5); G.add(new THREE.Mesh(q, this.M.chk));
    const parts = []; for (const sd of [-1, 1]) { const b = new THREE.BoxGeometry(0.7, 8, 0.7); b.translate(0, 4, sd * (hw + 2.2)); parts.push(b); }
    const beam = new THREE.BoxGeometry(1.2, 1.4, hw * 2 + 5.8); beam.translate(0, 8.4, 0); parts.push(beam);
    const g = mergeGeometries(parts); g.rotateY(-a); g.translate(p.x, p.y, p.z); const mm = new THREE.Mesh(g, this.M.wall); mm.castShadow = true; G.add(mm);
  }
  // подсветка: выбранный кусок (белая рамка) и места с ошибками (красные)
  marks(sel, bad) {
    this.clear(this.over); const S = this.S; if (!S) return; const n = S.length, hw = this.hw, O = this.over;
    if (sel >= 0) for (const [a, b] of runs(S, p => this.part[p.i] === sel, false)) { const r = range(a, b + 1 > n - 1 ? b : b + 1);
      O.add(new THREE.Mesh(ribbon(S, r, -hw - 0.6, hw + 0.6, 0.22, 0.22, 10), this.M.sel), new THREE.Mesh(ribbon(S, r, hw + 0.6, hw + 1.3, 0.24, 0.24, 10), this.M.selE), new THREE.Mesh(ribbon(S, r, -hw - 1.3, -hw - 0.6, 0.24, 0.24, 10), this.M.selE)); }
    if (bad?.size) for (const [a, b] of runs(S, p => bad.has(p.i), true)) O.add(new THREE.Mesh(ribbon(S, range(a - 2, b + 2), -hw - 2, hw + 2, 0.26, 0.26, 10), this.M.bad));
    for (const x of O.children) x.renderOrder = 4;
  }
  setCursor(x, y, z, a) { const c = this.cursor; c.visible = true; c.position.set(x, y, z); c.rotation.y = -a; }
  hideCursor() { this.cursor.visible = false; }
  // ---- камера ----
  fit(o = {}) {
    const B = this.box; if (!B) return; const g = this.goal, asp = o.asp || 1.5, f = Math.tan(20 * Math.PI / 180), R = Math.hypot((B.x1 - B.x0) / 2 + 40, (B.z1 - B.z0) / 2 + 40);
    g.x = B.cx; g.z = B.cz; g.y = 0; g.pitch = o.pitch ?? 0.95; g.d = Math.max(150, R / f * (o.k || 0.8) / Math.min(1, asp * (o.fill || 1))); if (o.yaw != null) g.yaw = o.yaw;
    if (o.snap) Object.assign(this.cam, g);
  }
  // кадр: плавно к цели; в меню — медленный облёт
  update(dt, W, H) {
    const camera = this.camera; camera.aspect = W / H;
    this.t += dt; const c = this.cam, g = this.goal;
    if (this.auto > 0) g.yaw += dt * this.auto;
    const k = 1 - Math.exp(-dt * 5); for (const key of ['x', 'z', 'y', 'd', 'pitch']) c[key] += (g[key] - c[key]) * k;
    let dy = g.yaw - c.yaw; c.yaw += dy * k;
    const cp = Math.cos(c.pitch), px = c.x + Math.sin(c.yaw) * cp * c.d, pz = c.z + Math.cos(c.yaw) * cp * c.d, py = c.y + Math.sin(c.pitch) * c.d;
    camera.near = Math.max(0.5, c.d * 0.01); camera.position.set(px, py, pz); camera.lookAt(c.x, c.y, c.z);
    if (this.offX || this.offY) camera.setViewOffset(W, H, -this.offX, this.offY, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    this.scene.fog.near = c.d * 1.2; this.scene.fog.far = c.d * 4 + 2500;
    // тень: солнце сбоку-сверху, рамка теней — вокруг того, что видно
    const r = Math.min(2600, Math.max(200, c.d * 0.9)), s = this.sun; s.position.set(c.x + 0.45 * r * 2, r * 1.6, c.z + 0.3 * r * 2); s.target.position.set(c.x, 0, c.z);
    const sc = s.shadow.camera; if (sc.right !== r) { sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.near = 1; sc.far = r * 6; sc.updateProjectionMatrix(); }
    if (this.cursor.visible) { const p = 1 + 0.18 * Math.sin(this.t * 4.5); this.ring.scale.set(p, 1, p); this.M.cur.opacity = 0.75 + 0.25 * Math.sin(this.t * 4.5); }
  }
  // сдвиг цели вдоль земли на dx, dy пикселей
  pan(dx, dy, H) { const c = this.goal, m = 2 * this.cam.d * Math.tan(20 * Math.PI / 180) / H, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw); c.x -= (dx * cy + dy * sy / Math.max(0.35, Math.sin(c.pitch))) * m; c.z -= (-dx * sy + dy * cy / Math.max(0.35, Math.sin(c.pitch))) * m; this.cam.x = c.x; this.cam.z = c.z; }
}
