import * as THREE from 'three';
import { fogHook } from './sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIOMES, biomeAt } from './biomes.js';
import { TEX, ROAD } from './textures.js';

// Бесконечная трасса: центральная линия строится шагами по 2 м (плавная кривизна и уклон),
// вокруг неё кусками по 120 м собираются дорога, рельеф, отбойники, фонари, тоннели, мосты и декор биома.
const STEP = 2, CH = 120, AHEAD = 1700, BEHIND = 160;
export const SEA_Y = -1.5;
const BASE_Y = { city: 0, desert: 14, canyon: 40, mountains: 120, pass: 140, forest: 36, snow: 150, coast: 5 };

// детерминированный шум
function h2(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let SEED = 1;
const rnd = () => ((SEED = (SEED * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + rnd() * (b - a);

export class Road {
  constructor(scene, order) {
    this.scene = scene; this.order = order;
    this.pts = []; this.chunks = new Map();
    this.state = { x: 0, y: 0, z: 0, h: 0, k: 0, kt: 0, g: 0, next: 400, tunnelEnd: -1, bridgeEnd: -1 };
    this.makeMaterials(); this.makeProtos();
    this.extend(AHEAD + 400);
  }

  // ---------- центральная линия ----------
  extend(until) {
    const P = this.pts, S = this.state;
    while (!P.length || P[P.length - 1].s < until) {
      const s = P.length * STEP, bi = biomeAt(s, this.order), { a, b: nb, t } = bi, B = BIOMES[a];
      const inTun = s < S.tunnelEnd, inBr = s < S.bridgeEnd;
      if (s >= S.next) {
        S.kt = rnd() < 0.25 ? 0 : (rnd() * 2 - 1) * B.curve;
        S.next = s + rr(160, 480);
        if (B.pass) { S.kt = (S.kt >= 0 ? 1 : -1) * B.curve * rr(0.6, 1); S.side = -Math.sign(S.kt) || 1; S.next = s + rr(140, 260); }   // серпантин: поворот за поворотом
        if (B.tunnels && t === 0 && rnd() < 0.45) { S.tunnelEnd = s + rr(280, 620); S.kt *= 0.3; }
        if (B.sea && t === 0 && rnd() < 0.35) { S.bridgeEnd = s + rr(300, 520); S.kt *= 0.2; }
      }
      S.k += (S.kt - S.k) * 0.012;
      S.h += S.k * STEP;
      // высота тянется к уровню биома (подъёмы на перевалы, спуск к морю), но не круче лимита
      let base = BASE_Y[a] + (BASE_Y[nb] - BASE_Y[a]) * t;
      if (B.pass) { const ph = Math.min(1, bi.f / (bi.L * 0.9)); base += 0.07 * bi.L * 0.45 * Math.sin(Math.PI * ph); }   // подъём на перевал и спуск
      const mg = B.maxGrade || 0.065;
      const gt = Math.max(-mg, Math.min(mg, (base - S.y) * (B.pass ? 0.007 : 0.004) + (fbm(s * 0.004, 3.1) - 0.5) * B.grade * 2));
      S.g += ((inTun || inBr ? 0 : gt) - S.g) * 0.01;
      S.y += S.g * STEP;
      S.x += Math.sin(S.h) * STEP; S.z += Math.cos(S.h) * STEP;
      S.cliff = (S.cliff ?? 1) + ((S.side || 1) - (S.cliff ?? 1)) * 0.012;      // сторона скалы меняется плавно
      P.push({ s, x: S.x, y: S.y, z: S.z, h: S.h, k: S.k, tun: inTun, br: inBr, cliff: S.cliff });
    }
  }
  // кадр в точке s: позиция, направление вперёд и вправо
  frame(s, o = {}) {
    const P = this.pts, f = Math.max(0, s / STEP), i = Math.min(P.length - 2, Math.floor(f)), t = f - i, a = P[i], b = P[i + 1];
    const h = a.h + (b.h - a.h) * t;
    o.x = a.x + (b.x - a.x) * t; o.y = a.y + (b.y - a.y) * t; o.z = a.z + (b.z - a.z) * t; o.h = h;
    o.fx = Math.sin(h); o.fz = Math.cos(h); o.rx = -Math.cos(h); o.rz = Math.sin(h);
    o.k = a.k; o.grade = (b.y - a.y) / STEP; o.tun = a.tun; o.br = a.br;
    return o;
  }
  pos(s, u, o = {}) { const f = this.frame(s, o); o.x = f.x + f.rx * u; o.z = f.z + f.rz * u; return o; }

  // ---------- материалы и заготовки ----------
  makeMaterials() {
    const M = this.M = {};
    M.road = new THREE.MeshStandardMaterial({ map: TEX.road, normalMap: TEX.roadN, normalScale: new THREE.Vector2(0.75, 0.75), roughnessMap: TEX.roadR, roughness: 1, metalness: 0 });
    // крупные пятна тона (без видимого повтора) и лужи на мокрой дороге — блестят в свете фар и фонарей
    M.road.userData.wet = { value: 0 };
    M.road.onBeforeCompile = sh => {
      fogHook(sh);
      sh.uniforms.macroMap = { value: TEX.macro }; sh.uniforms.uWet = M.road.userData.wet;
      sh.fragmentShader = 'uniform sampler2D macroMap; uniform float uWet; float puddle = 0.0;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          float mac = texture2D(macroMap, vMapUv * vec2(0.8, 0.09) + vec2(0.17, 0.0)).r, mac2 = texture2D(macroMap, vMapUv * vec2(0.27, 0.023) + vec2(0.5, 0.3)).r;
          diffuseColor.rgb *= mix(0.8, 1.16, mac * 0.55 + mac2 * 0.45);
          puddle = smoothstep(0.56, 0.66, mac * 0.45 + mac2 * 0.55) * uWet;
          diffuseColor.rgb *= 1.0 - puddle * 0.3 - uWet * 0.06;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor *= mix(1.0, 0.42, uWet); roughnessFactor = mix(roughnessFactor, 0.04, puddle);`);
    };
    M.catEye = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 0.2, roughness: 0.2 });
    M.catEyeY = new THREE.MeshStandardMaterial({ color: 0xffc23a, emissive: 0xffa800, emissiveIntensity: 0.2, roughness: 0.2 });
    M.ground = new THREE.MeshStandardMaterial({ vertexColors: true, map: TEX.noise, normalMap: TEX.noiseN, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.95 });
    M.ground.map.colorSpace = THREE.NoColorSpace;
    M.rail = new THREE.MeshStandardMaterial({ color: 0xb8bec6, metalness: 0.85, roughness: 0.32, side: THREE.DoubleSide });
    M.post = new THREE.MeshStandardMaterial({ color: 0x8d949c, metalness: 0.7, roughness: 0.45 });
    M.concrete = new THREE.MeshStandardMaterial({ color: 0xb7b2a8, roughness: 0.85, map: TEX.noise, normalMap: TEX.noiseN });
    M.tunnel = new THREE.MeshStandardMaterial({ color: 0x8e8a83, roughness: 0.7, map: TEX.noise, normalMap: TEX.noiseN, side: THREE.BackSide });
    M.lampOn = new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd9a0, emissiveIntensity: 0 });
    M.tunLight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 4 });
    M.pool = new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0xffcf8a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    M.tunPool = new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0xfff0d0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    M.facade = new THREE.MeshStandardMaterial({ map: TEX.facade, emissiveMap: TEX.facadeLit, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.35, metalness: 0.45 });
    M.roof = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.8 });
    M.neon = new THREE.MeshBasicMaterial({ map: TEX.neon, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    M.rock = new THREE.MeshStandardMaterial({ map: TEX.rock, normalMap: TEX.rockN, roughness: 0.92, vertexColors: true });
    M.bark = new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 0.95 });
    M.leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    M.cactus = new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.75 });
    M.house = new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.85 });
    M.roofRed = new THREE.MeshStandardMaterial({ color: 0x8a3a2a, roughness: 0.7 });
    M.palmLeaf = new THREE.MeshStandardMaterial({ color: 0x4a7a2c, roughness: 0.8, side: THREE.DoubleSide });
  }
  // заготовки декора (одна геометрия на тип, внутри куска — InstancedMesh)
  makeProtos() {
    const P = this.proto = {};
    const col = (g, f) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const [r, gg, b] = f(p.getX(i), p.getY(i), p.getZ(i)); c.set([r, gg, b], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
    const ni = g => (g.index ? g.toNonIndexed() : g);
    // ель: ствол и ярусы конусов, снизу темнее
    const pineG = (snow) => {
      const parts = [];
      for (let i = 0; i < 4; i++) { const r = 2.4 - i * 0.5, h = 3.4 - i * 0.4, y = 2 + i * 2.1; const c = new THREE.ConeGeometry(r, h, 9, 1); c.translate(0, y + h / 2, 0); parts.push(ni(c)); }
      const g = mergeGeometries(parts);
      return col(g, (x, y, z) => { const top = snow && (y - 2) % 2.1 > 1.2; const v = 0.55 + y / 22; return top ? [0.92, 0.95, 1] : [0.12 * v + 0.05, 0.32 * v + 0.08, 0.16 * v + 0.05]; });
    };
    P.pine = pineG(false); P.pineSnow = pineG(true);
    P.trunk = new THREE.CylinderGeometry(0.22, 0.32, 2.4, 7).translate(0, 1.2, 0);
    // лиственное дерево: несколько шаров кроны
    { const parts = []; for (const [x, y, z, r] of [[0, 5.2, 0, 2.4], [1.3, 4.6, 0.5, 1.8], [-1.2, 4.7, -0.4, 1.9], [0.2, 6.3, -0.8, 1.6]]) { const s = new THREE.IcosahedronGeometry(r, 1); s.translate(x, y, z); parts.push(ni(s)); }
      P.crown = col(mergeGeometries(parts), (x, y) => { const v = 0.6 + (y - 3) / 8; return [0.2 * v, 0.42 * v, 0.14 * v]; }); }
    P.trunk2 = new THREE.CylinderGeometry(0.25, 0.4, 4.4, 7).translate(0, 2.2, 0);
    // камень
    { const g = new THREE.DodecahedronGeometry(1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.75 + 0.5 * h2(Math.round(p.getX(i) * 50), Math.round(p.getY(i) * 50 + p.getZ(i) * 30)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k); } g.computeVertexNormals(); P.rock = col(ni(g), () => [1, 1, 1]); }
    // кактус сагуаро
    { const parts = [ni(new THREE.CylinderGeometry(0.35, 0.42, 5.5, 10).translate(0, 2.75, 0))];
      for (const sd of [-1, 1]) { const arm = new THREE.CylinderGeometry(0.25, 0.28, 1.4, 8); arm.rotateZ(sd * Math.PI / 2); arm.translate(sd * 0.7, 2.4 + (sd > 0 ? 0.4 : 0), 0); parts.push(ni(arm)); const up = new THREE.CylinderGeometry(0.24, 0.26, 1.8, 8); up.translate(sd * 1.35, 3.25 + (sd > 0 ? 0.4 : 0), 0); parts.push(ni(up)); }
      P.cactus = mergeGeometries(parts); }
    // пальма: изогнутый ствол и листья
    { const parts = []; for (let i = 0; i < 8; i++) { const c = new THREE.CylinderGeometry(0.2 - i * 0.008, 0.24 - i * 0.008, 1.2, 7); c.translate(i * i * 0.025, 0.6 + i * 1.15, 0); parts.push(ni(c)); }
      P.palmTrunk = mergeGeometries(parts);
      const leaves = []; for (let k = 0; k < 8; k++) { const l = new THREE.PlaneGeometry(0.9, 4.2, 1, 4); const p = l.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 2.1; p.setXYZ(i, p.getX(i) * (1 - y / 5), y, -0.12 * y * y); } l.rotateX(-0.25); l.rotateY(k / 8 * Math.PI * 2); l.translate(1.6, 9.4, 0); leaves.push(ni(l)); }
      P.palmLeaf = mergeGeometries(leaves); }
    // домик с крышей
    P.house = new THREE.BoxGeometry(8, 5, 10).translate(0, 2.5, 0);
    { const r = new THREE.CylinderGeometry(0.01, 7, 3.2, 4, 1); r.rotateY(Math.PI / 4); r.scale(1.2, 1, 1.5); r.translate(0, 6.6, 0); P.roof = r; }
    P.post = new THREE.BoxGeometry(0.12, 1.0, 0.18).translate(0, 0.5, 0);
    // фонарь: столб, консоль, плафон
    P.lampPole = mergeGeometries([ni(new THREE.CylinderGeometry(0.12, 0.18, 11, 8).translate(0, 5.5, 0)), ni(new THREE.BoxGeometry(0.12, 0.12, 3.2).translate(0, 10.9, 1.5))]);
    P.lampHead = new THREE.BoxGeometry(0.42, 0.14, 0.9).translate(0, 10.82, 2.9);
  }

  // ---------- рельеф по сторонам ----------
  // высота над/под уровнем дороги на расстоянии d от края полотна; side +1 справа, -1 слева
  sideH(key, s, d, side, pt) {
    const n = fbm(s * 0.006 + side * 13, d * 0.012, 4), n2 = fbm(s * 0.02 + 7, d * 0.05 + side * 5, 3);
    switch (key) {
      case 'city': return -0.25 + sstep(220, 600, d) * n * 40;
      case 'desert': return -0.4 + sstep(8, 60, d) * (n2 * 10 + n * 22) + sstep(500, 900, d) * 120 * sstep(0.55, 0.62, n);
      case 'canyon': return -0.4 + sstep(10, 40, d) * (50 + n * 60) * sstep(0.25, 0.4, n * 0.6 + 0.25) + sstep(40, 120, d) * 30 * n2;
      case 'mountains': return -0.5 + sstep(9, 30, d) * (d - 9) * (0.7 + n * 0.9) + n2 * 6 * sstep(5, 20, d);
      case 'pass': {
        // с одной стороны скала вверх, с другой — обрыв в долину (стороны меняются на поворотах серпантина)
        const wall = -0.5 + sstep(7, 24, d) * (d - 7) * (1.0 + n * 0.8) + n2 * 5 * sstep(4, 16, d);
        const drop = -0.6 - sstep(6, 70, d) * Math.min(260, (d - 6) * (1.1 + n * 0.6)) + sstep(200, 600, d) * 140 * n;
        const w = sstep(-0.6, 0.6, side * (pt.cliff ?? 1)); return drop + (wall - drop) * w;
      }
      case 'forest': return -0.3 + sstep(15, 120, d) * (n * 26 - 6) + n2 * 1.5 * sstep(4, 12, d);
      case 'snow': return -0.4 + sstep(10, 80, d) * (n * 55) + sstep(80, 300, d) * 140 * n;
      case 'coast': {
        if (pt.br) return SEA_Y - 6 - pt.y + sstep(200, 400, d) * 30 * n;            // мост: вода с обеих сторон
        if (side < 0) return Math.max(SEA_Y - 4 - pt.y, -0.4 - sstep(6, 40, d) * (pt.y - SEA_Y + 3));   // слева спуск к морю
        return -0.3 + sstep(10, 90, d) * (n * 30) + n2 * 2;
      }
    }
    return 0;
  }
  groundColor(key, h, d, n, c) {
    const B = BIOMES[key], g = B.ground;
    c.setHex(g[0]).lerp(new THREE.Color(g[1]), n);
    if (key === 'pass') { c.lerp(new THREE.Color(g[2]), sstep(4, 20, Math.abs(h))); c.lerp(new THREE.Color(0xf4f6fa), sstep(260, 320, h + (this._py || 0))); }
    if (key === 'mountains' || key === 'canyon') { const rock = sstep(6, 26, h); c.lerp(new THREE.Color(g[2]), rock); if (key === 'mountains') c.lerp(new THREE.Color(0xf4f6fa), sstep(70, 110, h)); }
    if (key === 'snow') c.lerp(new THREE.Color(0x9aa3ad), sstep(0.62, 0.8, n) * 0.4);
    if (key === 'coast' && h < 1.5) c.setHex(0xe2cc9c);
    if (key === 'forest') c.lerp(new THREE.Color(g[2]), sstep(0.55, 0.7, fbm(d * 0.05, h * 0.1, 2)) * 0.6 * sstep(20, 40, d));
    return c;
  }

  // ---------- сборка куска ----------
  buildChunk(ci) {
    const s0 = ci * CH, s1 = s0 + CH, group = new THREE.Group(), add = (g, m, sh = true) => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = sh; mesh.receiveShadow = true; group.add(mesh); return mesh; };
    const F = s => this.frame(s);
    const { a: ka, b: kb, t: bt } = biomeAt((s0 + s1) / 2, this.order), key = bt > 0.5 ? kb : ka, B = BIOMES[key];
    // дорога
    {
      const pos = [], uv = [], idx = []; let n = 0;
      for (let s = s0; s <= s1 + 0.01; s += STEP) {
        const f = F(s);
        for (const [u, tu] of [[ROAD.left, 0], [ROAD.right, 1]]) { pos.push(f.x + f.rx * u, f.y + 0.02, f.z + f.rz * u); uv.push(tu, s / 24); }
        if (n) { const k = (n - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } n++;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      add(g, this.M.road, false);
      // катафоты на разметке: каждые 12 м
      const geo = this.catGeo || (this.catGeo = new THREE.BoxGeometry(0.12, 0.025, 0.1)), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      for (const [lines, mat] of [[[-7, -3.5, 3.5, 7, 10.5], this.M.catEye], [[0], this.M.catEyeY]]) {
        const n = Math.floor(CH / 12) * lines.length, im = new THREE.InstancedMesh(geo, mat, n); let i = 0;
        for (let s = s0 + 6; s < s1 && i < n; s += 12) { const f = F(s); for (const u of lines) { if (i >= n) break; im.setMatrixAt(i++, m4.compose(p.set(f.x + f.rx * u, f.y + 0.03, f.z + f.rz * u), q.setFromEuler(e.set(0, f.h, 0)), one)); } }
        im.count = i; im.frustumCulled = true; im.computeBoundingSphere(); group.add(im);
      }
    }
    // рельеф
    {
      const Ds = [0, 1.2, 3, 6, 10, 15, 22, 31, 43, 58, 78, 104, 140, 190, 260, 360, 520, 760];
      const pos = [], cols = [], uv = [], idx = [], c = new THREE.Color(); let row = 0;
      for (let s = s0; s <= s1 + 0.01; s += 4) {
        const f = F(s), Rmax = f.k ? 0.75 / Math.abs(f.k) : 1e9;
        const cols0 = [];
        for (const side of [-1, 1]) {
          const list = side < 0 ? [...Ds].reverse() : Ds;
          for (const d0 of list) {
            const inner = Math.sign(f.k) === side, d = inner ? Math.min(d0, Rmax) : d0, edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * d;
            const ha = this.sideH(ka, s, d, side, f), hb = bt ? this.sideH(kb, s, d, side, f) : ha, h = ha + (hb - ha) * bt;
            pos.push(f.x + f.rx * u, f.y + h, f.z + f.rz * u); uv.push(u / 9, s / 9);
            const nn = fbm(s * 0.03 + side, d * 0.03, 2); this._py = f.y; this.groundColor(key, h, d, nn, c); cols.push(c.r, c.g, c.b);
          }
        }
        const per = Ds.length * 2;
        if (row) for (let k = 0; k < per - 1; k++) { if (k === Ds.length - 1) continue; const a = (row - 1) * per + k, b = row * per + k; idx.push(a, a + 1, b, a + 1, b + 1, b); }
        row++;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      add(g, this.M.ground, false);
    }
    // отбойники: стойки и волнистая балка
    const tun0 = F(s0).tun || F(s1).tun, br = F(s0).br || F(s1).br;
    if (B.rails || br) {
      const posts = [], beam = [], bidx = []; let n = 0;
      for (let s = s0; s <= s1 + 0.01; s += 4) {
        const f = F(s);
        for (const u of [ROAD.right - 0.25, ROAD.left + 0.25]) { const g = this.proto.post.clone(); g.rotateY(f.h); g.translate(f.x + f.rx * u, f.y, f.z + f.rz * u); posts.push(g); }
      }
      for (const u of [ROAD.right - 0.4, ROAD.left + 0.4]) {
        const base = beam.length / 3; let k = 0;
        for (let s = s0; s <= s1 + 0.01; s += STEP) { const f = F(s); for (const y of [0.55, 0.9]) beam.push(f.x + f.rx * u, f.y + y, f.z + f.rz * u); if (k) { const a = base + (k - 1) * 2; bidx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } k++; }
      }
      add(mergeGeometries(posts), this.M.post);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(beam, 3)); g.setIndex(bidx); g.computeVertexNormals(); add(g, this.M.rail);
    }
    // мост: настил снизу, опоры в воду
    if (br) {
      const piers = [];
      for (let s = Math.ceil(s0 / 40) * 40; s < s1; s += 40) { const f = F(s); if (!f.br) continue; for (const u of [-4, 8]) { const h = f.y - SEA_Y + 4; const g = new THREE.CylinderGeometry(1.1, 1.3, h, 12); g.translate(f.x + f.rx * u, f.y - h / 2 - 0.6, f.z + f.rz * u); piers.push(g.toNonIndexed()); } }
      const slab = []; let n = 0; const sidx = [];
      for (let s = s0; s <= s1 + 0.01; s += STEP) { const f = F(s); for (const u of [ROAD.left - 0.6, ROAD.right + 0.6]) slab.push(f.x + f.rx * u, f.y - 1.2, f.z + f.rz * u); if (n) { const a = (n - 1) * 2; sidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } n++; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(slab, 3)); g.setIndex(sidx); g.computeVertexNormals(); add(g, this.M.concrete);
      if (piers.length) add(mergeGeometries(piers), this.M.concrete);
    }
    // тоннель: свод, лампы на потолке, световые пятна, порталы
    if (tun0) this.buildTunnel(group, s0, s1, add);
    // фонари
    if (B.lamps && !tun0) {
      const poles = [], heads = [], pools = [];
      for (let s = Math.ceil(s0 / B.lamps) * B.lamps; s < s1; s += B.lamps) {
        const f = F(s);
        for (const [u, rot] of [[ROAD.right + 0.6, -1], [ROAD.left - 0.6, 1]]) {
          const tf = m => { m.rotateY(f.h + (rot > 0 ? -Math.PI / 2 : Math.PI / 2)); m.translate(f.x + f.rx * u, f.y, f.z + f.rz * u); return m; };
          poles.push(tf(this.proto.lampPole.clone()).toNonIndexed()); heads.push(tf(this.proto.lampHead.clone()).toNonIndexed());
          const pu = u - rot * -2.9 * (rot > 0 ? -1 : 1), pg = new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2); pg.translate(f.x + f.rx * (u + (rot > 0 ? 3.6 : -3.6)), f.y + 0.06, f.z + f.rz * (u + (rot > 0 ? 3.6 : -3.6))); pools.push(pg);
        }
      }
      if (poles.length) { add(mergeGeometries(poles), this.M.post); add(mergeGeometries(heads), this.M.lampOn, false); const pm = add(mergeGeometries(pools), this.M.pool, false); pm.renderOrder = 2; }
    }
    // декор биома
    this.decorate(group, key, s0, s1, F, add);
    this.scene.add(group);
    return group;
  }

  buildTunnel(group, s0, s1, add) {
    const F = s => this.frame(s), arch = [], aidx = [], lights = [], pools = [];
    const prof = []; const W0 = ROAD.left - 1.2, W1 = ROAD.right + 1.2, cx = (W0 + W1) / 2, rx = (W1 - W0) / 2;
    for (let i = 0; i <= 16; i++) { const a = Math.PI * i / 16; prof.push([cx - Math.cos(a) * rx, i === 0 || i === 16 ? 0 : 2.2 + Math.sin(a) * 6.2]); }
    prof.unshift([W0, -0.2]); prof.push([W1, -0.2]);
    let n = 0;
    for (let s = s0; s <= s1 + 0.01; s += STEP) {
      const f = F(s); if (!f.tun) { n = 0; continue; }
      for (const [u, y] of prof) arch.push(f.x + f.rx * u, f.y + y, f.z + f.rz * u);
      if (n) { const per = prof.length, b = arch.length / 3 - per, a = b - per; for (let k = 0; k < per - 1; k++) aidx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k); }
      n++;
      if (Math.round(s) % 12 === 0) for (const u of [cx - 3.5, cx + 3.5]) { const l = new THREE.BoxGeometry(0.5, 0.1, 2.6); l.rotateY(f.h); l.translate(f.x + f.rx * u, f.y + 8.2, f.z + f.rz * u); lights.push(l.toNonIndexed()); const p = new THREE.PlaneGeometry(9, 12).rotateX(-Math.PI / 2); p.rotateY(f.h); p.translate(f.x + f.rx * u, f.y + 0.07, f.z + f.rz * u); pools.push(p); }
    }
    if (aidx.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arch, 3)); g.setIndex(aidx); g.computeVertexNormals();
      const uvA = new Float32Array(arch.length / 3 * 2); for (let i = 0; i < uvA.length / 2; i++) { uvA[i * 2] = arch[i * 3] / 6; uvA[i * 2 + 1] = arch[i * 3 + 2] / 6; } g.setAttribute('uv', new THREE.BufferAttribute(uvA, 2)); add(g, this.M.tunnel, false); }
    if (lights.length) add(mergeGeometries(lights), this.M.tunLight, false);
    if (pools.length) { const m = add(mergeGeometries(pools), this.M.tunPool, false); m.renderOrder = 2; }
    // порталы на входе и выходе
    for (let s = s0; s < s1; s += STEP) {
      const a = F(s), b = F(s + STEP);
      if (a.tun === b.tun) continue;
      const f = a.tun ? a : b, g = new THREE.BoxGeometry(ROAD.right - ROAD.left + 12, 6, 2.5); g.rotateY(f.h); g.translate(f.x + f.rx * cx, f.y + 11, f.z + f.rz * cx); add(g, this.M.concrete);
      for (const u of [W0 - 2.5, W1 + 2.5]) { const p = new THREE.BoxGeometry(5, 14, 2.5); p.rotateY(f.h); p.translate(f.x + f.rx * u, f.y + 7, f.z + f.rz * u); add(p, this.M.concrete); }
    }
  }

  // расстановка декора: InstancedMesh на тип в пределах куска
  decorate(group, key, s0, s1, F, add) {
    SEED = (Math.floor(s0) * 7919 + 13) % 2147483646 + 1;
    const inst = new Map(), put = (geo, mat, x, y, z, ry, sx, sy = sx, sz = sx) => { const k = geo.uuid + mat.uuid; if (!inst.has(k)) inst.set(k, { geo, mat, list: [] }); inst.get(k).list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz))); };
    const P = this.proto, M = this.M;
    // точка на склоне сбоку дороги
    const spot = (s, side, d) => { const f = F(s); const edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * d; const h = this.sideH(key, s, d, side, f); return { x: f.x + f.rx * u, y: f.y + h, z: f.z + f.rz * u, f, h }; };
    const tun = F(s0).tun || F(s1).tun;
    if (key === 'city') this.cityBlocks(group, s0, s1, F, add);
    const dens = { desert: 10, canyon: 8, mountains: 26, pass: 22, forest: 70, snow: 40, coast: 18 }[key] || 0;
    for (let i = 0; i < dens; i++) {
      const s = rr(s0, s1), side = rnd() < 0.5 ? -1 : 1, d = key === 'forest' ? rr(6, 140) : rr(8, 160), p = spot(s, side, d);
      if (p.f.tun || p.f.br) continue;
      const ry = rnd() * 6.28;
      switch (key) {
        case 'desert': if (rnd() < 0.6) put(P.cactus, M.cactus, p.x, p.y - 0.2, p.z, ry, rr(0.8, 1.4)); else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(0.6, 2.4)); break;
        case 'canyon': put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(0.8, 3.5), rr(0.6, 2.5)); break;
        case 'mountains': if (p.h < 60 && rnd() < 0.7) { put(P.pine, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.5)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1); } else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(1, 4)); break;
        case 'forest': {
          if (d < 9) break;
          const r = rnd(); if (r < 0.5) { put(P.pine, M.leaf, p.x, p.y, p.z, ry, rr(0.9, 1.6)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1.1); }
          else if (r < 0.92) { put(P.crown, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.3)); put(P.trunk2, M.bark, p.x, p.y, p.z, 0, 1); }
          else if (d > 30) { put(P.house, M.house, p.x, p.y, p.z, p.f.h + (side > 0 ? 0 : Math.PI), 1); put(P.roof, M.roofRed, p.x, p.y, p.z, p.f.h, 1); }
          break;
        }
        case 'pass': if (side * (p.f.cliff ?? 1) < 0 && d < 14) break; if (p.f.y + p.h > 280) put(P.pineSnow, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.4)); else if (rnd() < 0.65) put(P.pine, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.5)); else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(1, 3.5)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1); break;
        case 'snow': put(P.pineSnow, M.leaf, p.x, p.y, p.z, ry, rr(0.9, 1.7)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1.1); break;
        case 'coast': if (side > 0 || p.h > 0.3) { put(P.palmTrunk, M.bark, p.x, p.y, p.z, ry, rr(0.9, 1.2)); put(P.palmLeaf, M.palmLeaf, p.x, p.y, p.z, ry, rr(0.9, 1.2)); } break;
      }
    }
    for (const { geo, mat, list } of inst.values()) {
      const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((mm, i) => m.setMatrixAt(i, mm));
      m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); group.add(m);
    }
  }

  // ночной город: башни с окнами, крыши, неоновые вывески
  cityBlocks(group, s0, s1, F, add) {
    const boxes = [], roofs = [], signs = [];
    for (const side of [-1, 1]) {
      let s = s0 + rr(0, 10);
      while (s < s1) {
        const w = rr(18, 40), d = rr(18, 34), hgt = rnd() < 0.15 ? rr(110, 190) : rr(24, 90), off = rr(16, 40);
        const f = F(s + w / 2), edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * (off + d / 2);
        if (!f.tun && !f.br) {
          const g = new THREE.BoxGeometry(w, hgt, d), uvs = g.attributes.uv, nrm = g.attributes.normal;
          for (let i = 0; i < uvs.count; i++) { const ax = Math.abs(nrm.getX(i)) > 0.5 ? d : w; uvs.setXY(i, uvs.getX(i) * ax / 16, uvs.getY(i) * hgt / 40); }
          g.translate(0, hgt / 2 - 0.3, 0); g.rotateY(f.h); g.translate(f.x + f.rx * u, f.y, f.z + f.rz * u); boxes.push(g.toNonIndexed());
          const r = new THREE.BoxGeometry(w * rr(0.3, 0.6), rr(2, 6), d * rr(0.3, 0.6)); r.translate(0, hgt + 1, 0); r.rotateY(f.h); r.translate(f.x + f.rx * u, f.y, f.z + f.rz * u); roofs.push(r.toNonIndexed());
          if (rnd() < 0.55) {            // неоновая вывеска на фасаде к дороге
            const k = Math.floor(rnd() * 8), sw = Math.min(w * 0.8, 14), sg = new THREE.PlaneGeometry(sw, sw / 4), uv = sg.attributes.uv, u0 = (k % 2) / 2, v0 = 1 - (Math.floor(k / 2) + 1) / 4;
            for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / 2, v0 + uv.getY(i) / 4);
            sg.rotateY(f.h + (side > 0 ? -Math.PI / 2 : Math.PI / 2)); const fu = u - side * (d / 2 + 0.2), sy = rr(8, Math.min(hgt - 4, 30));
            sg.translate(f.x + f.rx * fu, f.y + sy, f.z + f.rz * fu); signs.push(sg);
          }
        }
        s += w + rr(4, 14);
      }
    }
    if (boxes.length) add(mergeGeometries(boxes), this.M.facade);
    if (roofs.length) add(mergeGeometries(roofs), this.M.roof);
    if (signs.length) { const m = add(mergeGeometries(signs), this.M.neon, false); m.renderOrder = 3; }
  }

  update(sPlayer) {
    this.extend(sPlayer + AHEAD + 300);
    const c0 = Math.floor((sPlayer - BEHIND) / CH), c1 = Math.floor((sPlayer + AHEAD) / CH);
    for (const [ci, g] of this.chunks) if (ci < c0 || ci > c1) { this.scene.remove(g); g.traverse(o => { if (o.geometry && o.geometry !== this.catGeo && !Object.values(this.proto).includes(o.geometry)) o.geometry.dispose(); }); this.chunks.delete(ci); }
    let built = 0;
    for (let ci = Math.max(0, c0); ci <= c1 && built < 2; ci++) if (!this.chunks.has(ci)) { this.chunks.set(ci, this.buildChunk(ci)); built++; }
    return built;
  }
  // мгновенно построить всё вокруг (старт заезда)
  prime(s) { for (let i = 0; i < 40; i++) if (!this.update(s)) break; }
}
