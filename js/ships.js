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

// кусок геометрии одного цвета (все — неиндексированные, с position/normal/uv/color)
function paint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.computeVertexNormals();
  C.set(hex); const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
const box = (w, h, d, x, y, z, hex) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const cyl = (r0, r1, h, x, y, z, hex, seg = 12) => paint(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), hex);

// корпус: контур сверху (нос к +z, корма тупая), выдавлен вверх от -draft до top
function hull(L, B, draft, top, hex, bow = 0.22, stern = 0.92) {
  const sh = new THREE.Shape(), h = L / 2, b = B / 2, nb = h - L * bow;
  // в координатах фигуры y = -z (после поворота)
  sh.moveTo(-b * stern, h); sh.lineTo(b * stern, h);
  sh.lineTo(b, h - L * 0.08); sh.lineTo(b, -nb);
  sh.quadraticCurveTo(b * 0.95, -h + L * 0.05, 0, -h);
  sh.quadraticCurveTo(-b * 0.95, -h + L * 0.05, -b, -nb);
  sh.lineTo(-b, h - L * 0.08); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: top + draft, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); g.translate(0, -draft, 0);
  return paint(g, hex);
}

function containerShip() {
  const L = 176, B = 27, P = [];
  P.push(hull(L, B, 6, 7.5, 0x1d2a44));
  P.push(hull(L * 0.995, B * 0.99, 6.2, -0.4, 0x8a2a22));               // красное днище у ватерлинии
  P.push(hull(L * 1.002, B * 1.004, -6.6, 7.6, 0xd8d8d0));              // белая полоса по фальшборту
  const cols = [0xb83a2e, 0x2d5f9a, 0x3d8a4a, 0xd9a227, 0xe0e0dc, 0x8a4c2a, 0x2a8a8a, 0xc45c1e, 0x6a6f78, 0x1e3f7a];
  for (let z = -52; z < 66; z += 12.8) {
    const tiers = 2 + Math.floor(rnd() * 4), wid = z > 52 ? 6 : 9;
    for (let c = 0; c < wid; c++) for (let t = 0; t < tiers; t++) {
      const x = (c - (wid - 1) / 2) * 2.55;
      P.push(box(2.42, 2.5, 12.1, x, 7.5 + 1.3 + t * 2.6, z, cols[Math.floor(rnd() * cols.length)]));
    }
  }
  // надстройка на корме: этажи, окна мостика, труба
  P.push(box(22, 15, 11, 0, 15, -70, 0xeeeeea));
  P.push(box(22.2, 1.4, 11.2, 0, 20.6, -70, 0x1a2430));
  P.push(box(30, 1.2, 4, 0, 21.8, -66, 0xeeeeea));                       // крылья мостика
  P.push(box(5, 9, 5, 0, 19, -80, 0x2a2a2e)); P.push(box(5.2, 1.6, 5.2, 0, 22.5, -80, 0xb83a2e));
  P.push(cyl(0.25, 0.25, 9, 0, 27, -70, 0xdddddd, 6));
  return { geo: mergeGeometries(P), L, B };
}

function cruiseShip() {
  const L = 230, B = 31, P = [];
  P.push(hull(L, B, 7, 11, 0xe4e4e0, 0.2));
  P.push(hull(L * 0.995, B * 0.99, 7.2, -0.6, 0x16325a, 0.2));
  P.push(hull(L * 1.003, B * 1.004, -3.4, 4.2, 0x16325a, 0.2));          // синяя полоса
  for (const y of [6.6, 9]) P.push(hull(L * 1.003, B * 1.004, -y + 0.5, y, 0x23303e, 0.2));   // ряды иллюминаторов
  // палубы надстройки ступенями, в каждой — полоса окон и балконов
  for (let i = 0; i < 7; i++) {
    const w = B - 2 - i * 0.6, l = L * (0.72 - i * 0.045), z = -L * 0.06 - i * 1.5, y = 11 + i * 3;
    P.push(box(w, 3, l, 0, y + 1.5, z, 0xe6e6e2));
    P.push(box(w + 0.15, 1.3, l - 4, 0, y + 1.6, z, i % 3 === 2 ? 0x3a6f8f : 0x26323e));
  }
  P.push(box(20, 3.5, 12, 0, 34.5, -10, 0xe6e6e2)); P.push(box(20.2, 1.5, 12.2, 0, 35, -10, 0x26323e));
  P.push(box(6, 8, 12, 0, 36, -58, 0x1d3a6a)); P.push(box(6.2, 2, 12.2, 0, 40, -58, 0xd23a2a));
  return { geo: mergeGeometries(P), L, B };
}

function motorYacht() {
  const L = 34, B = 7.4, P = [];
  P.push(hull(L, B, 1.6, 2.6, 0xe4e4e0, 0.3, 0.85));
  P.push(hull(L * 1.003, B * 1.005, -1.2, 1.6, 0x22303c, 0.3, 0.85));
  P.push(box(6.2, 2.4, 17, 0, 3.8, -2.5, 0xe4e4e0)); P.push(box(6.3, 1.1, 15, 0, 4, -2.3, 0x1b242c));
  P.push(box(5, 2.1, 9, 0, 6.1, -4, 0xe4e4e0)); P.push(box(5.1, 0.9, 7, 0, 6.3, -3, 0x1b242c));
  P.push(cyl(0.1, 0.1, 3, 0, 8.6, -4.5, 0xcccccc, 6));
  return { geo: mergeGeometries(P), L, B };
}

function sailYacht() {
  const L = 16, B = 4.4, P = [];
  P.push(hull(L, B, 1.1, 1.2, 0xe4e4e0, 0.35, 0.8));
  P.push(box(2.6, 0.9, 4.5, 0, 1.6, -1, 0xeeeeea)); P.push(box(2.7, 0.35, 3.6, 0, 1.7, -0.8, 0x1b242c));
  P.push(cyl(0.11, 0.13, 20, 0, 11, 1.2, 0xd8d8d8, 6));
  P.push(paint(new THREE.CylinderGeometry(0.07, 0.07, 6.5, 6).rotateX(Math.PI / 2).translate(0, 2.6, -1.9), 0xd8d8d8));
  // паруса: грот и стаксель — треугольники, видны с обеих сторон
  const tri = (pts, hex) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return paint(g, hex); };
  P.push(tri([0.05, 2.4, 1.1, 0.05, 20, 1.1, 0.05, 2.4, -4.8, -0.05, 2.4, 1.1, -0.05, 2.4, -4.8, -0.05, 20, 1.1], 0xcfcbbf));
  P.push(tri([0.05, 1.6, 7.6, 0.05, 19, 1.4, 0.05, 1.8, 1.6, -0.05, 1.6, 7.6, -0.05, 1.8, 1.6, -0.05, 19, 1.4], 0xc9c5b9));
  return { geo: mergeGeometries(P), L, B };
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

const TYPES = [
  { make: containerShip, v: [6, 9], d: [180, 650], w: 3 },
  { make: cruiseShip, v: [7, 10], d: [220, 700], w: 2 },
  { make: motorYacht, v: [9, 16], d: [60, 320], w: 3 },
  { make: sailYacht, v: [3, 5], d: [45, 260], w: 4 },
];

export class Ships {
  constructor(scene, road) {
    this.road = road; this.group = new THREE.Group(); scene.add(this.group);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide, envMapIntensity: 1.2 });
    const wmat = new THREE.MeshBasicMaterial({ map: wakeTex(), transparent: true, depthWrite: false, opacity: 0.75, fog: true });
    this.kinds = TYPES.map(t => ({ ...t, ...t.make() }));
    this.list = [];
    const plan = [0, 1, 2, 2, 3, 3, 3, 0, 2];
    for (const ki of plan) {
      const k = this.kinds[ki], m = new THREE.Mesh(k.geo, mat);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(k.B * 3.2, k.L * 2.6).rotateX(-Math.PI / 2).translate(0, 0.05, -k.L * 1.75), wmat);
      w.renderOrder = 1; m.add(w);
      m.visible = false; m.castShadow = false; m.receiveShadow = false; this.group.add(m);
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
