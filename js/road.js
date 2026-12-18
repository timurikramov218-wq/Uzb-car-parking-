import * as THREE from 'three';
import { fogHook } from './sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BIOMES, biomeAt, BLEND, baseKey } from './biomes.js';
import { TEX, ROAD, PHOTO, FACADES } from './textures.js';
import { MODELS } from './cars.js';

export const WIND = { value: 0 };
// уличные фонари: свет считается в шейдере от каждого фонаря (столбы через sp метров с двух сторон, головы на высоте 10.8 м),
// соседние фонари перекрываются — освещена вся дорога, без отдельных кругов
export const LAMP = { value: 0 };
export const NIGHT = { value: 0 };
const LAMP_GLSL = `uniform float uLamp;
  float streetLight(float s, float u, float sp) {
    if (sp < 1.0 || uLamp < 0.001) return 0.0;
    float k0 = floor(s / sp), E = 0.0;
    for (int i = -2; i <= 2; i++) {
      float dx = s - (k0 + float(i)) * sp;
      for (int j = 0; j < 2; j++) {
        float du = u - (j == 0 ? ${(-9 + 2.3).toFixed(2)} : ${(12.5 - 2.3).toFixed(2)});
        float d2 = dx * dx + du * du + 116.6;
        E += 1259.7 / (d2 * sqrt(d2));
      }
    }
    return E * uLamp;
  }
`;

const LAT = 48;          // дальше этого от дороги деревья всегда плоские (импосторы)

// Бесконечная трасса: центральная линия строится шагами по 2 м (плавная кривизна и уклон),
// вокруг неё кусками по 120 м собираются дорога, рельеф, отбойники, фонари, тоннели, мосты и декор биома.
const STEP = 2, CH = 120, AHEAD = 1700, BEHIND = 320;
export const SEA_Y = -1.5;
const BASE_Y = { city: 0, nightway: 10, desert: 14, canyon: 40, steppe: 30, mountains: 120, pass: 140, autumn: 70, forest: 36, rain: 45, snow: 150, cityday: 20, coast: 5, tropics: 5, ocean: 9, savanna: 12, volcano: 30 };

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
    this.pts = []; this.chunks = new Map(); this.shared = new Set(); this.lodNear = 170;
    this.state = { seed: 1, x: 0, y: 0, z: 0, h: 0, k: 0, kt: 0, g: 0, next: 400, tunnelEnd: -1, bridgeEnd: -1 };
    this.makeMaterials(); this.makeProtos();
    this.extend(AHEAD + 400);
  }

  // ---------- центральная линия ----------
  extend(until) {
    // свой генератор у центральной линии: трасса одинакова у всех игроков, как бы ни строился декор
    const P = this.pts, S = this.state;
    const crnd = () => ((S.seed = (S.seed * 16807) % 2147483647) / 2147483647), crr = (a, b) => a + crnd() * (b - a);
    while (!P.length || P[P.length - 1].s < until) {
      const s = P.length * STEP, bi = biomeAt(s, this.order), { a, b: nb, t } = bi, B = BIOMES[a];
      // океан: почти весь биом — мост над водой (въезд и съезд по берегу)
      const inTun = s < S.tunnelEnd, inBr = s < S.bridgeEnd || (B.ocean && bi.f > 160 && bi.L - bi.f > 130);
      if (s >= S.next) {
        S.kt = crnd() < 0.25 ? 0 : (crnd() * 2 - 1) * B.curve;
        S.next = s + crr(160, 480);
        if (B.pass) {   // серпантин: повороты строго по очереди влево/вправо и не круче ~80°, иначе дорога закручивается в петлю и склон соседнего витка встаёт на трассу
          S.pSign = -(S.pSign || 1); S.kt = S.pSign * B.curve * crr(0.6, 1); S.side = -S.pSign;
          S.next = s + Math.max(60, crr(0.75, 1.4) / Math.abs(S.kt));
        }
        if (B.wind) { S.kt = (crnd() < 0.5 ? -1 : 1) * B.curve * crr(0.45, 1); S.next = s + crr(130, 280); }   // город: плавные изгибы без длинных прямых
        if (S.ev) S.kt *= S.ev.kind === 'br' ? 0 : 0.4;
        if (B.tunnels && t === 0 && crnd() < 0.45) { S.tunnelEnd = s + crr(280, 620); S.kt *= 0.3; }
        if (B.sea && !B.ocean && t === 0 && crnd() < 0.35) { S.bridgeEnd = s + crr(300, 520); S.kt *= 0.2; }
      }
      // город: подземный тоннель (спуск под землю) и мост над рекой (подъём на эстакаду)
      let off = 0, riv = 0, ea = 0, eb = 0;
      if (B.works && t === 0 && !S.ev && s >= (S.evNext ?? 420)) {
        const kind = (S.evK ?? (crnd() < 0.5 ? 1 : 0)) ? 'tun' : 'br', R = 180, mid = kind === 'tun' ? crr(240, 380) : 300;   // мост — ровно под вантовую модель
        if (bi.L - bi.f > R * 2 + mid + BLEND + 20) { S.evK = kind === 'tun' ? 0 : 1; S.ev = { kind, a: s, b: s + R * 2 + mid, R, H: kind === 'tun' ? -10.5 : 9 }; S.kt *= kind === 'br' ? 0 : 0.3; }
      }
      if (S.ev) {
        const E = S.ev, x = s - E.a, L = E.b - E.a;
        if (x >= L) { S.ev = null; S.evNext = s + crr(160, 320); }
        else { off = E.H * sstep(0, E.R, x) * (1 - sstep(L - E.R, L, x)); ea = E.a + E.R; eb = E.b - E.R;
          if (E.kind === 'br') riv = sstep(E.R + 8, E.R + 45, x) * (1 - sstep(L - E.R - 45, L - E.R - 8, x)); }
      }
      S.k += (S.kt - S.k) * (S.ev?.kind === 'br' ? 0.03 : 0.012);   // мост прямой и ровный
      S.h += S.k * STEP;
      // высота тянется к уровню биома (подъёмы на перевалы, спуск к морю), но не круче лимита
      let base = BASE_Y[a] + (BASE_Y[nb] - BASE_Y[a]) * t;
      if (B.pass) { const ph = Math.min(1, bi.f / (bi.L * 0.9)); base += 0.07 * bi.L * 0.45 * Math.sin(Math.PI * ph); }   // подъём на перевал и спуск
      const mg = B.maxGrade || 0.065;
      const gt = Math.max(-mg, Math.min(mg, (base - S.y) * (B.pass ? 0.007 : 0.004) + (fbm(s * 0.004, 3.1) - 0.5) * B.grade * 2));
      S.g += ((inTun || inBr || S.ev ? 0 : gt) - S.g) * (S.ev?.kind === 'br' ? 0.03 : 0.01);
      S.y += S.g * STEP;
      S.x += Math.sin(S.h) * STEP; S.z += Math.cos(S.h) * STEP;
      S.cliff = (S.cliff ?? 1) + ((S.side || 1) - (S.cliff ?? 1)) * 0.012;      // сторона скалы меняется плавно
      P.push({ s, x: S.x, y: S.y + off, z: S.z, h: S.h, k: S.k, tun: inTun || off < -9.4, br: inBr || riv > 0.02, cliff: S.cliff, off, riv, ea, eb });
    }
  }
  // кадр в точке s: позиция, направление вперёд и вправо
  frame(s, o = {}) {
    const P = this.pts, f = Math.max(0, s / STEP), i = Math.min(P.length - 2, Math.floor(f)), t = f - i, a = P[i], b = P[i + 1];
    const h = a.h + (b.h - a.h) * t;
    o.x = a.x + (b.x - a.x) * t; o.y = a.y + (b.y - a.y) * t; o.z = a.z + (b.z - a.z) * t; o.h = h;
    o.fx = Math.sin(h); o.fz = Math.cos(h); o.rx = -Math.cos(h); o.rz = Math.sin(h);
    o.k = a.k; o.grade = (b.y - a.y) / STEP; o.tun = a.tun; o.br = a.br; o.off = a.off + (b.off - a.off) * t; o.riv = a.riv; o.ea = a.ea; o.eb = a.eb;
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
      sh.uniforms.macroMap = { value: TEX.macro }; sh.uniforms.uWet = M.road.userData.wet; sh.uniforms.uLamp = LAMP;
      sh.vertexShader = 'attribute float lampSp; varying vec3 vLampSU;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
 vLampSU = vec3(uv.y * 24.0, mix(${ROAD.left.toFixed(1)}, ${ROAD.right.toFixed(1)}, uv.x), lampSp);`);
      sh.fragmentShader = 'uniform sampler2D macroMap; uniform float uWet; float puddle = 0.0; varying vec3 vLampSU;\n' + LAMP_GLSL + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          float mac = texture2D(macroMap, vMapUv * vec2(0.8, 0.09) + vec2(0.17, 0.0)).r, mac2 = texture2D(macroMap, vMapUv * vec2(0.27, 0.023) + vec2(0.5, 0.3)).r;
          diffuseColor.rgb *= mix(0.8, 1.16, mac * 0.55 + mac2 * 0.45);
          puddle = smoothstep(0.56, 0.66, mac * 0.45 + mac2 * 0.55) * uWet;
          diffuseColor.rgb *= 1.0 - puddle * 0.3 - uWet * 0.06;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor *= mix(1.0, 0.42, uWet); roughnessFactor = mix(roughnessFactor, 0.04, puddle);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.32 + puddle * 0.5));   // солнце на асфальте у горизонта давало слепящее пятно
          { float E = streetLight(vLampSU.x, vLampSU.y, vLampSU.z); vec3 lc = vec3(1.0, 0.78, 0.5) * E;
            reflectedLight.directDiffuse += diffuseColor.rgb * lc * 1.6;
            reflectedLight.directSpecular += lc * pow(1.0 - roughnessFactor, 2.0) * 0.9; }`);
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
    M.tunPool = new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0xfff0d0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    M.facade = new THREE.MeshStandardMaterial({ map: TEX.facade, emissiveMap: TEX.facadeLit, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.35, metalness: 0.45 });
    M.roof = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.8 });
    M.neon = new THREE.MeshBasicMaterial({ map: TEX.neon, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    M.rock = new THREE.MeshStandardMaterial({ map: TEX.rock, normalMap: TEX.rockN, roughness: 0.92, vertexColors: true });
    M.bark = new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 0.95 });
    M.leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    M.cactus = new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.75 });
    M.house = new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.85 });
    // детальные дома: штукатурка и черепица красятся по экземпляру (instanceColor)
    M.hWall = new THREE.MeshStandardMaterial({ map: TEX.plaster, normalMap: TEX.plasterN, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.92 });
    M.hRoof = new THREE.MeshStandardMaterial({ map: TEX.tiles, normalMap: TEX.tilesN, roughness: 0.75 });
    M.hTrim = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.55 });
    M.hDark = new THREE.MeshStandardMaterial({ color: 0x3b3a38, roughness: 0.6, metalness: 0.3 });
    M.hWood = new THREE.MeshStandardMaterial({ map: TEX.wood, roughness: 0.7 });
    M.hBrick = new THREE.MeshStandardMaterial({ map: TEX.brick, normalMap: TEX.brickN, roughness: 0.9 });
    M.hStone = new THREE.MeshStandardMaterial({ color: 0x9a958c, map: TEX.rock, normalMap: TEX.rockN, roughness: 0.95 });
    M.hGlass = new THREE.MeshStandardMaterial({ color: 0x7d8c99, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.2, emissive: 0xffc27a, emissiveIntensity: 0 });
    M.hGlassLit = M.hGlass.clone(); M.hGlassLit.color = new THREE.Color(0x2a2620);
    M.shop = new THREE.MeshStandardMaterial({ map: TEX.shop, emissiveMap: TEX.shopLit, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.15, metalness: 0.5 });
    M.ledge = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.7, map: TEX.noise, normalMap: TEX.noiseN });
    M.redLight = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false });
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
    this.houses = [this.buildHouse(0), this.buildHouse(1), this.buildHouse(2), this.buildHouse(3)];
    // фонарь: столб, консоль, плафон
    P.lampPole = mergeGeometries([ni(new THREE.CylinderGeometry(0.12, 0.18, 11, 8).translate(0, 5.5, 0)), ni(new THREE.BoxGeometry(0.12, 0.12, 3.2).translate(0, 10.9, 1.5))]);
    P.lampHead = new THREE.BoxGeometry(0.42, 0.14, 0.9).translate(0, 10.82, 2.9);
  }

  // ---------- рельеф по сторонам ----------
  // высота над/под уровнем дороги на расстоянии d от края полотна; side +1 справа, -1 слева
  // высота склона с учётом перехода биомов. Подъём новых гор нарастает постепенно: чем дальше от дороги, тем позже
  // (иначе дальние рёбра гор торчат из соседней локации тонкими «лентами» в небо)
  landH(s, d, side, f, bi = biomeAt(s, this.order)) {
    const up = (h, x) => h > 0 ? h * sstep(0, 1, (x + 80) / (80 + d * 1.1)) : h;
    const ha = up(this.sideH(bi.a, s, d, side, f), bi.f + BLEND);
    if (!bi.t) return ha;
    return ha + (up(this.sideH(bi.b, s, d, side, f), bi.f - (bi.L - BLEND)) - ha) * bi.t;
  }
  sideH(key, s, d, side, pt) {
    const BK = BIOMES[key];
    if (BK?.ocean && pt.br) return Math.max(SEA_Y - 8 - pt.y, this.isle(s, d, side, 260) - pt.y);   // открытый океан, вдали — острова
    if (BK?.savanna) {   // саванна: ровная равнина, пологие увалы, вдали — плосковерхие столовые горы
      const n = fbm(s * 0.004 + side * 13, d * 0.008, 4), n2 = fbm(s * 0.02 + 7, d * 0.05 + side * 5, 3);
      return -0.3 + sstep(18, 160, d) * (n * 10 - 3) + n2 * 1.2 * sstep(6, 20, d) + sstep(380, 620, d) * 95 * sstep(0.5, 0.56, n);
    }
    if (BK?.volcano) {   // вулкан: чёрные базальтовые холмы; справа — конус вулкана с кратером
      const n = fbm(s * 0.006 + side * 13, d * 0.012, 4), n2 = fbm(s * 0.02 + 7, d * 0.05 + side * 5, 3);
      let h = -0.4 + sstep(10, 50, d) * (n * (side > 0 ? 14 : 30) + n2 * 9) + sstep(120, 400, d) * (side > 0 ? 12 : 70) * n;   // справа ниже — конус виден издалека
      if (side > 0) { const r = this.coneR(s, d); if (r < 600) { const k = 1 - r / 600; let c = 430 * Math.pow(k, 1.45); if (r < 80) c -= 55 * (1 - (r / 80) ** 2); h = Math.max(h, c + n2 * 6 * k); } }
      return h;
    }
    if (BK?.tropic && side < 0 && pt.br) return Math.max(SEA_Y - 4 - pt.y, this.isle(s, d, side, 110) - pt.y);   // под мостом — то же мелкое дно лагуны (без уступа, он виден сквозь прозрачную воду)
    if (BK?.tropic && side < 0 && !pt.br) return Math.max(SEA_Y - 4 - pt.y, -0.4 - sstep(6, 40, d) * (pt.y - SEA_Y + 3), this.isle(s, d, side, 110) - pt.y);   // лагуна с островами
    key = baseKey(key);
    const n = fbm(s * 0.006 + side * 13, d * 0.012, 4), n2 = fbm(s * 0.02 + 7, d * 0.05 + side * 5, 3);
    switch (key) {
      case 'city': return -0.25 - (pt.off || 0) + sstep(220, 600, d) * n * 40 * (1 - (pt.riv || 0)) - (pt.riv || 0) * (7 + n * 2);
      case 'desert': return -0.4 + sstep(8, 60, d) * (n2 * 10 + n * 22) + sstep(500, 900, d) * 120 * sstep(0.55, 0.62, n);
      case 'canyon': return -0.4 + sstep(10, 40, d) * (50 + n * 60) * sstep(0.25, 0.4, n * 0.6 + 0.25) + sstep(40, 120, d) * 30 * n2;
      case 'mountains': return -0.5 + sstep(9, 30, d) * (d - 9) * (0.7 + n * 0.9) + n2 * 6 * sstep(5, 20, d);
      case 'pass': {
        // с одной стороны скала вверх, с другой — обрыв в долину (стороны меняются на поворотах серпантина)
        const w0 = sstep(7, 24, d) * (d - 7) * (1.0 + n * 0.8), wall = -0.5 + 170 * Math.tanh(w0 / 170) + n2 * 5 * sstep(4, 16, d);   // склон выполаживается к ~170 м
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
  // расстояние (в координатах s, d) до оси конуса вулкана: конус — в середине каждого участка «Вулкан», в 640 м справа
  coneS(s) { const bi = biomeAt(s, this.order); return s - bi.f + bi.L * 0.55; }
  coneR(s, d) { return Math.hypot((s - this.coneS(s)) * 0.9, d - 640); }
  // абсолютная высота острова в море (ниже воды — острова нет): пятна шума, пологий пляж и холм с пальмами
  isle(s, d, side, d0) {
    const m = fbm(s * 0.0028 + side * 31 + 5, d * 0.0042, 3), k = sstep(0.56, 0.7, m) * sstep(d0, d0 + 70, d);
    if (k <= 0) return SEA_Y - 30;
    const n = fbm(s * 0.011 + 3, d * 0.013 + side, 3);
    return SEA_Y - 3 + k * 5 + sstep(0.35, 1, k) * (4 + n * 26);
  }
  // веса слоёв фототекстур в цвете вершины: r — доп. скала, g — третий слой (снег/пляж/камни), b — второй слой
  groundMix(key, h, d, n, side, f) {
    const BK = BIOMES[key];
    if (BK?.savanna) { const m = fbm(d * 0.03 + side * 3, (f.x + f.z) * 0.004, 2); return [sstep(6, 22, h) * 0.7, sstep(0.52, 0.68, m) * 0.75 + (1 - sstep(3, 7, d)) * 0.5, sstep(0.3, 0.62, n) * sstep(4, 14, d)]; }
    if (BK?.volcano) {   // g — лава: реки в низинах (вдали от дороги) и потоки по склону конуса
      const v = fbm((f.x + f.z) * 0.005 + side * 7, d * 0.009, 3), riv = (1 - sstep(0.035, 0.075, Math.abs(v - 0.5))) * sstep(16, 32, d) * (1 - sstep(10, 30, h));
      const cone = side > 0 ? sstep(0.62, 0.72, fbm((f.x + f.z) * 0.02, d * 0.004 + 3, 2)) * sstep(90, 160, d) * sstep(40, 120, h) : 0;
      return [sstep(6, 26, h) * 0.6, Math.min(1, riv + cone), sstep(0.4, 0.62, n) * 0.6];
    }
    key = baseKey(key);
    const m = fbm(d * 0.05 + side * 3, h * 0.1 + (f.x + f.z) * 0.01, 2);
    switch (key) {
      case 'city': return [0, 0, sstep(0.45, 0.62, n) * sstep(10, 30, d)];
      case 'desert': return [sstep(10, 30, h) * 0.6, 0, Math.max(sstep(0.42, 0.6, n), 1 - sstep(6, 16, d))];
      case 'canyon': return [sstep(6, 26, h), (1 - sstep(4, 10, d)) * 0.8, sstep(0.4, 0.6, n)];
      case 'mountains': return [sstep(30, 80, h) * 0.5, sstep(70, 110, h), Math.min(1, sstep(0.4, 0.65, n) + sstep(15, 50, h))];
      case 'pass': return [sstep(4, 20, Math.abs(h)) * 0.6, sstep(260, 320, h + f.y), Math.min(1, sstep(0.4, 0.65, n) + sstep(15, 50, Math.abs(h)))];
      case 'forest': return [0, sstep(0.6, 0.75, m) * 0.5, Math.min(1, sstep(18, 45, d) * 0.6 + sstep(0.55, 0.7, n) * 0.5)];
      case 'snow': return [0, sstep(0.62, 0.8, n) * 0.55, m];
      case 'coast': return [0, d > 100 ? (f.y + h < SEA_Y + 2.4 ? 1 : 0) : h < 1.5 || (side < 0 && h < 3) ? 1 : 0, sstep(0.4, 0.6, n)];
    }
    return [0, 0, 0];
  }
  // материал рельефа биома: 4 фото-слоя (основной, второй, третий, скала на склонах — трипланарно)
  groundMat(key) {
    this.gm = this.gm || {};
    if (this.gm[key]) return this.gm[key];
    const GL = BIOMES[key].gl || { city: ['concrete', 'grass', 'grass', 'rockface'], desert: ['sand', 'dryground', 'dryground', 'cliff'], canyon: ['redsoil', 'dryground', 'sand', 'cliff'], mountains: ['grass', 'grassrock', 'snow', 'rocks'], pass: ['grass', 'grassrock', 'snow', 'rocks'], forest: ['leaves', 'grass', 'grassrock', 'rocks'], snow: ['snow', 'snow', 'rocks', 'rockface'], coast: ['grass', 'grassrock', 'beach', 'rockface'] }[baseKey(key)] || ['grass', 'grass', 'grass', 'rocks'];
    const SC = { grass: 5, leaves: 6, concrete: 6, snow: 8, redsoil: 7, dryground: 6, grassrock: 22, rocks: 18, sand: 28, beach: 26, rockface: 9, cliff: 12 };
    if (!PHOTO[GL[0] + '_d']) return this.M.ground;          // фототекстуры не загрузились — старая земля
    const T = n => PHOTO[n + '_d'], N = n => PHOTO[n + '_n'];
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, map: T(GL[0]), normalMap: N(GL[0]), normalScale: new THREE.Vector2(1, 1), roughness: key === 'snow' ? 0.7 : 0.95 });
    const U = { tB: { value: T(GL[1]) }, tC: { value: T(GL[2]) }, tR: { value: T(GL[3]) }, nB: { value: N(GL[1]) }, nC: { value: N(GL[2]) }, nR: { value: N(GL[3]) }, macro: { value: TEX.macro },
      uS: { value: new THREE.Vector4(...GL.map(n => 1 / SC[n])) } };
    if (key === 'world') Object.assign(U, { tS: { value: T('beach') || T('sand') }, nS: { value: N('beach') || N('sand') }, tL: { value: T('leaves') }, nL: { value: N('leaves') } });   // мир: пляж и осенняя листва
    m.onBeforeCompile = sh => {
      fogHook(sh); Object.assign(sh.uniforms, U);
      sh.uniforms.uLamp = LAMP;
      sh.vertexShader = 'varying vec3 vWP; varying vec3 vON;\n' + (key === 'world' ? 'attribute vec3 aExt; varying vec3 vExt;\n' : '') + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vON = normal;' + (key === 'world' ? ' vExt = aExt;' : ''));
      if (BIOMES[key].volcano) sh.uniforms.uWind = WIND;
      sh.fragmentShader = LAMP_GLSL + (BIOMES[key].volcano ? 'uniform float uWind; vec3 lavaE = vec3(0.0);\n' : '') + (key === 'world' ? 'uniform sampler2D tS, nS, tL, nL; varying vec3 vExt;\n' : '') + `uniform sampler2D tB, tC, tR, nB, nC, nR, macro; uniform vec4 uS; varying vec3 vWP; varying vec3 vON;
        float wR, wC, wB; vec2 G;
        vec3 tri(sampler2D t, float s) { vec3 w = pow(abs(normalize(vON)), vec3(4.0)); w /= (w.x + w.y + w.z); return texture2D(t, vWP.zy * s).rgb * w.x + texture2D(t, vWP.xz * s).rgb * w.y + texture2D(t, vWP.xy * s).rgb * w.z; }
        vec3 anti(sampler2D t, float s) { float k = smoothstep(0.35, 0.65, texture2D(macro, G * 0.004).r); return mix(texture2D(t, G * s).rgb, texture2D(t, G * s * 0.37 + 0.31).rgb, k); }
        ` + sh.fragmentShader
        .replace('#include <map_fragment>', `G = vMapUv * 9.0; float nY = normalize(vON).y;
          wR = max(vColor.r, 1.0 - smoothstep(0.5, 0.82, nY)); wC = vColor.g; wB = vColor.b;
          vec3 gc = mix(mix(mix(anti(map, uS.x), anti(tB, uS.y), wB), anti(tC, uS.z), wC), tri(tR, uS.w), wR);
          float mac = texture2D(macro, G * 0.011).r; gc *= mix(0.82, 1.12, mac);
          ${key === 'world' ? `float wL = vExt.y * (1.0 - wC) * (1.0 - wR), wS = vExt.x * (1.0 - wC);
          gc *= mix(vec3(1.0), vec3(1.16, 0.93, 0.6), vExt.z * (1.0 - wC) * (1.0 - wR));   // осень: трава выгорела
          gc = mix(gc, anti(tL, 0.16), wL); gc = mix(gc, anti(tS, 0.038), wS);` : ''}
          ${key === 'world' ? `{ // вдали — без повторяющегося рисунка: средний цвет слоёв + крупные пятна
            float fd = smoothstep(90.0, 600.0, distance(vWP, cameraPosition));
            vec3 av = mix(mix(mix(texture2D(map, G * uS.x, 9.0).rgb, texture2D(tB, G * uS.y, 9.0).rgb, wB), texture2D(tC, G * uS.z, 9.0).rgb, wC), texture2D(tR, G * uS.w, 9.0).rgb, wR);
            float m1 = texture2D(macro, vWP.xz * 0.0011).r, m2 = texture2D(macro, vWP.xz * 0.0043 + 0.5).r;
            av *= vec3(mix(1.0, 1.16, vExt.z * (1.0 - wC)), mix(1.0, 0.93, vExt.z * (1.0 - wC)), mix(1.0, 0.6, vExt.z * (1.0 - wC))); av = mix(av, texture2D(tL, G * 0.16, 9.0).rgb, wL); av = mix(av, texture2D(tS, G * 0.038, 9.0).rgb, wS);
            av *= mix(0.72, 1.2, m1) * mix(0.88, 1.08, m2);
            gc = mix(gc, av, fd * 0.85);
            vec3 TT = vec3(${new THREE.Color(BIOMES[key].tint || 0xffffff).toArray().map(v => v.toFixed(3)).join(', ')});
            gc *= mix(TT, vec3(1.0), max(max(wC, wR * 0.7), max(wS, max(wL, vExt.z * 0.85)))); }` : ''}   // тон травы — только траве: снег белый, скалы серые
          ${BIOMES[key].volcano ? `{ // лава: тёмная корка с трещинами, сквозь которые светится расплав; медленно течёт
            float lm = wC, cr = texture2D(macro, vWP.xz * 0.05).r, fl = texture2D(macro, vWP.xz * 0.013 + vec2(uWind * 0.0035, uWind * 0.002)).r;
            float hot = smoothstep(0.35, 0.75, lm + (cr - 0.5) * 0.9) * lm;
            vec3 lc = mix(vec3(0.95, 0.16, 0.02), vec3(1.0, 0.66, 0.16), smoothstep(0.35, 0.8, fl));
            gc = mix(gc, vec3(0.03, 0.026, 0.024), lm);
            lavaE = lc * hot * (0.7 + 1.8 * smoothstep(0.45, 0.85, fl)); }` : ''}
          diffuseColor.rgb *= gc;`)
        .replace('#include <color_fragment>', '')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.78, 0.5) * 1.6 * streetLight(G.y, G.x, ${(BIOMES[key].lamps || 0).toFixed(1)});${BIOMES[key].volcano ? '\n totalEmissiveRadiance += lavaE * 2.4;' : ''}`)
        .replace('#include <normal_fragment_maps>', `vec3 mapN = mix(mix(mix(texture2D(normalMap, G * uS.x).xyz, texture2D(nB, G * uS.y).xyz, wB), texture2D(nC, G * uS.z).xyz, wC), texture2D(nR, G * uS.w).xyz, wR) * 2.0 - 1.0;
          ${key === 'world' ? 'mapN = mix(mapN, texture2D(nL, G * 0.16).xyz * 2.0 - 1.0, wL); mapN = mix(mapN, texture2D(nS, G * 0.038).xyz * 2.0 - 1.0, wS);' : ''}
          mapN.xy *= normalScale; normal = normalize(tbn * mapN);`);
    };
    if (BIOMES[key].tint && key !== 'world') m.color.setHex(BIOMES[key].tint);
    m.customProgramCacheKey = () => 'ground-photo-' + (BIOMES[key].lamps || 0) + (key === 'world' ? '-w' : '') + (BIOMES[key].volcano ? '-v' : '');
    return (this.gm[key] = m);
  }
  groundColor(key, h, d, n, c) {
    key = baseKey(key);
    const B = BIOMES[key], g = B.ground;
    c.setHex(g[0]).lerp(new THREE.Color(g[1]), n);
    if (key === 'pass') { c.lerp(new THREE.Color(g[2]), sstep(4, 20, Math.abs(h))); c.lerp(new THREE.Color(0xf4f6fa), sstep(260, 320, h + (this._py || 0))); }
    if (key === 'mountains' || key === 'canyon') { const rock = sstep(6, 26, h); c.lerp(new THREE.Color(g[2]), rock); if (key === 'mountains') c.lerp(new THREE.Color(0xf4f6fa), sstep(70, 110, h)); }
    if (key === 'snow') c.lerp(new THREE.Color(0x9aa3ad), sstep(0.62, 0.8, n) * 0.4);
    if (key === 'coast' && h < 1.5) c.setHex(0xe2cc9c);
    if (key === 'forest') c.lerp(new THREE.Color(g[2]), sstep(0.55, 0.7, fbm(d * 0.05, h * 0.1, 2)) * 0.6 * sstep(20, 40, d));
    return c;
  }

  // предельная длина «рёбер» рельефа слева/справа: на внутренней стороне поворота соседние поперечники
  // сходятся на расстоянии Δs/Δh — дальше треугольники выворачиваются и висят в воздухе «простынями» с дырами
  ribMax(s) {
    // сглаживаем по соседним поперечникам (наклон не круче 0.6 м/м) — иначе края склона образуют иглы и веера с дырами
    const o = [1e9, 1e9, null, null], b = Math.round(s / 4) * 4;
    for (let ds = -96; ds <= 96; ds += 4) { const r = this.ribRaw(b + ds), a = Math.abs(ds) * 0.6;
      for (const i of [0, 1]) if (r[i] + a < o[i]) { o[i] = r[i] + a; o[i + 2] = r[i + 2]; } }
    return o;
  }
  // у границы с соседним витком склон плавно сводится к средней высоте между двумя дорогами — без стен и просветов
  edgeH(h, d, R, i, f) {
    if (R[i + 2] == null) return h;
    const w = sstep(0.3, 1, d / R[i]); return h + ((R[i + 2] - f.y) * 0.5 - h) * w;
  }
  ribRaw(s) {
    const C = this._rib || (this._rib = new Map()); if (C.has(s)) return C.get(s);
    if (C.size > 4000) C.clear();
    // точки дороги берём прямо из массива (шаг STEP, s кратно 4) — без интерполяции и лишних объектов
    const P = this.pts, n = P.length - 2, at = i => P[Math.max(0, Math.min(n, i))], i0 = Math.round(s / STEP), p0 = at(i0), h0 = p0.h;
    let L = 1e9, Rr = 1e9, yL = null, yR = null;
    for (let k = -160; k <= 160; k += 4) {
      if (!k) continue;
      const rate = (at(i0 + k).h - h0) / (k * STEP);                 // >0 — поворот влево
      if (rate > 1e-5) L = Math.min(L, 0.8 / rate - ROAD.right); else if (rate < -1e-5) Rr = Math.min(Rr, -0.8 / rate - ROAD.right);
    }
    // соседние витки серпантина: склон заканчивается там, где ближе другой участок дороги
    const rx = -Math.cos(h0), rz = Math.sin(h0);
    for (let k = -700; k <= 450; k += 4) {
      const i = i0 + k; if (k > -30 && k < 30 || i < 0 || i > n) continue;
      const g = P[i], dx = g.x - p0.x, dz = g.z - p0.z, t = dx * rx + dz * rz, a = t < 0 ? -t : t;
      if (a < 1) continue;
      const lim = (dx * dx + dz * dz) / (2 * a) - ROAD.right - 3;
      if (t > 0) { if (lim < Rr) { Rr = lim; yR = g.y; } } else if (lim < L) { L = lim; yL = g.y; }
    }
    const r = [Math.max(8, L), Math.max(8, Rr), yL, yR]; C.set(s, r); return r;
  }

  // ---------- сборка куска ----------
  buildChunk(ci) {
    const s0 = ci * CH, s1 = s0 + CH, group = new THREE.Group(), add = (g, m, sh = true) => { const mesh = new THREE.Mesh(g, m); mesh.castShadow = sh; mesh.receiveShadow = true; group.add(mesh); return mesh; };
    const F = s => this.frame(s);
    const { a: ka, b: kb, t: bt } = biomeAt((s0 + s1) / 2, this.order), key = bt > 0.5 ? kb : ka, B = BIOMES[key];
    // дорога
    {
      const pos = [], uv = [], idx = [], lsp = []; let n = 0;
      for (let s = s0; s <= s1 + 0.01; s += STEP) {
        const f = F(s), sp = B.lamps && !f.tun ? B.lamps : 0;
        for (const [u, tu] of [[ROAD.left, 0], [ROAD.right, 1]]) { pos.push(f.x + f.rx * u, f.y + 0.02, f.z + f.rz * u); uv.push(tu, s / 24); lsp.push(sp); }
        if (n) { const k = (n - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } n++;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('lampSp', new THREE.Float32BufferAttribute(lsp, 1)); g.setIndex(idx); g.computeVertexNormals();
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
      // у моря с островами — частая сетка вдали, иначе острова «проваливаются» между узлами
      const Ds = B.tropic || B.ocean ? [0, 1.2, 3, 6, 10, 15, 22, 31, 43, 58, 78, 104, ...Array.from({ length: 41 }, (_, i) => 120 + i * 16)] : [0, 1.2, 3, 6, 10, 15, 22, 31, 43, 58, 78, 104, 140, 170, 200, 240, 280, 330, 390, 460, 560, 760];
      const pos = [], cols = [], uv = [], idx = [], c = new THREE.Color(); let row = 0;
      for (let s = s0; s <= s1 + 0.01; s += 4) {
        const f = F(s), R = this.ribMax(s), bi = biomeAt(s, this.order);   // переход биомов — по каждому ряду, иначе куски в переходе на разной высоте и между ними щели
        for (const side of [-1, 1]) {
          const list = side < 0 ? [...Ds].reverse() : Ds;
          for (const d0 of list) {
            // за пределом поперечник не продлевается вбок, а уходит стеной вверх/вниз — края склона без просветов
            // за пределом поперечник продолжается, но круто уходит под землю соседа (а не обрывается в воздухе)
            const si = side < 0 ? 0 : 1, rm = R[si], d = d0, edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * d;
            const H = dd => this.edgeH(this.landH(s, dd, side, f, bi), Math.min(dd, rm), R, si, f);
            const h = d0 > rm ? H(rm) - (d0 - rm) * 2.5 : H(d0);
            pos.push(f.x + f.rx * u, f.y + h, f.z + f.rz * u); uv.push(u / 9, s / 9);
            const nn = fbm(s * 0.03 + side, d * 0.03, 2); const w = this.groundMix(key, h, d, nn, side, f); cols.push(d0 > rm ? 1 : w[0], w[1], w[2]);   // отвес — скала
          }
        }
        const per = Ds.length * 2;
        if (row) for (let k = 0; k < per - 1; k++) { if (k === Ds.length - 1) continue; const a = (row - 1) * per + k, b = row * per + k; idx.push(a, a + 1, b, a + 1, b + 1, b); }
        row++;
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      add(g, this.groundMat(key), false).userData.ground = true;   // рельеф — по нему вода узнаёт глубину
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
      for (let s = Math.ceil(s0 / 40) * 40; s < s1; s += 40) { const f = F(s); if (!f.br) continue; if (this.propKit() && f.ea && Math.abs(s - (f.ea + f.eb) / 2) < (f.eb - f.ea) / 4 + 8) continue; for (const u of [-4, 8]) { const h = f.off ? f.off + 8 : f.y - SEA_Y + 4; const g = new THREE.CylinderGeometry(1.1, 1.3, h, 12); g.translate(f.x + f.rx * u, f.y - h / 2 - 0.6, f.z + f.rz * u); piers.push(g.toNonIndexed()); } }
      const slab = []; let n = 0; const sidx = [];
      for (let s = s0; s <= s1 + 0.01; s += STEP) { const f = F(s); for (const u of [ROAD.left - 0.6, ROAD.right + 0.6]) slab.push(f.x + f.rx * u, f.y - 1.2, f.z + f.rz * u); if (n) { const a = (n - 1) * 2; sidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } n++; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(slab, 3)); g.setIndex(sidx); g.computeVertexNormals(); add(g, this.M.concrete);
      if (piers.length) add(mergeGeometries(piers), this.M.concrete);
    }
    if (B.works) this.cityWorks(s0, s1, add);
    // тоннель: свод, лампы на потолке, световые пятна, порталы
    if (tun0) this.buildTunnel(group, s0, s1, add);
    // фонари
    if (B.lamps && !tun0 && !(B.works && this.propKit())) {
      const poles = [], heads = [], pools = [];
      for (let s = Math.ceil(s0 / B.lamps) * B.lamps; s < s1; s += B.lamps) {
        const f = F(s);
        for (const [u, rot] of [[ROAD.right + 0.6, -1], [ROAD.left - 0.6, 1]]) {
          const tf = m => { m.rotateY(f.h + (rot > 0 ? -Math.PI / 2 : Math.PI / 2)); m.translate(f.x + f.rx * u, f.y, f.z + f.rz * u); return m; };
          poles.push(tf(this.proto.lampPole.clone()).toNonIndexed()); heads.push(tf(this.proto.lampHead.clone()).toNonIndexed());
          const pu = u - rot * -2.9 * (rot > 0 ? -1 : 1), pg = new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2); pg.translate(f.x + f.rx * (u + (rot > 0 ? 3.6 : -3.6)), f.y + 0.06, f.z + f.rz * (u + (rot > 0 ? 3.6 : -3.6))); pools.push(pg);
        }
      }
      if (poles.length) { add(mergeGeometries(poles), this.M.post); add(mergeGeometries(heads), this.M.lampOn, false);  }
    }
    // декор биома
    this.decorate(group, key, s0, s1, F, add);
    return group;
  }

  // город: подпорные стены рамп, перекрытие над тоннелем (улица сверху), река под мостом, арки моста
  cityWorks(s0, s1, add) {
    const F = s => this.frame(s), M = this.M;
    if (!M.wall) {
      M.wall = new THREE.MeshStandardMaterial({ color: 0x9d9a94, roughness: 0.85, map: TEX.noise, normalMap: TEX.noiseN, side: THREE.DoubleSide });
      M.river = new THREE.MeshStandardMaterial({ color: 0x1b3140, roughness: 0.12, metalness: 0.2, emissive: 0x06121c, emissiveIntensity: 1, normalMap: TEX.noiseN.clone(), normalScale: new THREE.Vector2(0.3, 0.3), envMapIntensity: 1.4 });
      M.river.normalMap.repeat.set(40, 40); M.river.normalMap.wrapS = M.river.normalMap.wrapT = THREE.RepeatWrapping; M.river.normalMap.needsUpdate = true;
      M.steel = new THREE.MeshStandardMaterial({ color: 0x8a939c, roughness: 0.5, metalness: 0.6, emissive: 0x6fb4ff, emissiveIntensity: 0 });
    }
    const strip = (rows, mat, sh = true) => {   // rows: [[x,y,z,x,y,z] | null] вдоль s, полоса из пар точек
      const pos = [], idx = []; let prev = -1;
      for (const r of rows) { if (!r) { prev = -1; continue; } const k = pos.length / 3; pos.push(...r); if (prev >= 0) idx.push(prev, prev + 1, k, prev + 1, k + 1, k); prev = k; }
      if (!idx.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const uv = new Float32Array(pos.length / 3 * 2); for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = (pos[i * 3] + pos[i * 3 + 2]) / 8; uv[i * 2 + 1] = pos[i * 3 + 1] / 8; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      add(g, mat, sh);
    };
    const P = (f, u, y) => [f.x + f.rx * u, f.y + y, f.z + f.rz * u];
    const walls = [[], []], deck = [], deckE = [[], []], water = [], arch = [[], []], hang = [];
    let any = false;
    for (let s = s0; s <= s1 + 0.01; s += STEP) {
      const f = F(s), o = f.off || 0; if (Math.abs(o) > 0.05 || f.riv) any = true;
      // стены рамп: от дороги до уровня улицы (над водой и в тоннеле не нужны)
      [ROAD.left - 0.7, ROAD.right + 0.7].forEach((u, i) => walls[i].push(Math.abs(o) > 0.3 && !f.tun && f.riv < 0.02 ? [...P(f, u, Math.min(0, -o) - 0.3), ...P(f, u, Math.max(0, -o) + (o < 0 ? 0.9 : 0))] : null));
      // перекрытие над тоннелем на уровне улицы
      const top = -o - 0.15;
      deck.push(f.tun ? [...P(f, ROAD.left - 1.5, top), ...P(f, ROAD.right + 1.5, top)] : null);
      [ROAD.left - 1.5, ROAD.right + 1.5].forEach((u, i) => deckE[i].push(f.tun ? [...P(f, u, 8.4), ...P(f, u, top)] : null));
      // река
      water.push(f.riv > 0.02 ? [...P(f, -900, -o - 4.6), ...P(f, 900, -o - 4.6)] : null);
      // арки моста над рекой
      if (!this.propKit() && f.ea && f.eb && s > f.ea + 40 && s < f.eb - 40 && F((f.ea + f.eb) / 2).riv > 0.5) {   // только у моста (у тоннеля тоже есть границы события)
        const a = Math.sin(Math.PI * (s - f.ea - 40) / (f.eb - f.ea - 80)) * 16;
        [ROAD.left - 1.1, ROAD.right + 1.1].forEach((u, i) => arch[i].push([...P(f, u - 0.35, a + 0.6), ...P(f, u + 0.35, a + 0.6)], [...P(f, u, a + 0.25), ...P(f, u, a + 1.0)]));
        if (Math.round(s) % 8 === 0 && a > 1.5) for (const u of [ROAD.left - 1.1, ROAD.right + 1.1]) { const g = new THREE.BoxGeometry(0.16, a, 0.16); g.translate(0, a / 2 + 0.5, 0); g.rotateY(f.h); g.translate(...P(f, u, 0)); hang.push(g); }
      } else for (const i of [0, 1]) arch[i].push(null, null);
    }
    if (!any) return;
    for (const w of walls) strip(w, M.wall);
    strip(deck, M.wall); for (const e of deckE) strip(e, M.wall);
    strip(water, M.river, false);
    for (const a of arch) { strip(a.filter((_, k) => k % 2 === 0), M.steel); strip(a.filter((_, k) => k % 2 === 1), M.steel); }
    if (hang.length) add(mergeGeometries(hang), M.steel);
    this.steel = M.steel;
  }

  // тоннель: облицовка плиткой внизу и окрашенный бетон свода, тротуары с бордюром в жёлто-чёрную полосу,
  // сплошные LED-линии и светильники на потолке, струйные вентиляторы, кабельные лотки, зелёные эвакуационные
  // огни, ниши SOS с табличками, катафоты на стенах, световые пятна на асфальте, порталы
  buildTunnel(group, s0, s1, add) {
    const F = s => this.frame(s), M = this.M;
    if (!M.tunTile) {
      const tt = TEX.tiles.clone(); tt.needsUpdate = true;
      M.tunTile = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.25, metalness: 0.05, map: tt, normalMap: TEX.tilesN, normalScale: new THREE.Vector2(0.6, 0.6), side: THREE.BackSide, envMapIntensity: 1.2 });
      M.tunnel.color.setHex(0x6a6d72); M.tunnel.emissive = new THREE.Color(0x2a2824); M.tunnel.emissiveIntensity = 1;
      M.tunLed = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 1.1 });
      M.tunTile.emissive = new THREE.Color(0xfff4e4); M.tunTile.emissiveMap = tt; M.tunTile.emissiveIntensity = 0.16;
      M.tunWalk = new THREE.MeshStandardMaterial({ color: 0x9c9890, roughness: 0.8, map: TEX.noise, normalMap: TEX.noiseN });
      const hz = document.createElement('canvas'); hz.width = 128; hz.height = 16; const g = hz.getContext('2d'); for (let x = 0; x < 128; x += 32) { g.fillStyle = '#f2c200'; g.fillRect(x, 0, 16, 16); g.fillStyle = '#151515'; g.fillRect(x + 16, 0, 16, 16); }
      const ht = new THREE.CanvasTexture(hz); ht.colorSpace = THREE.SRGBColorSpace; ht.wrapS = ht.wrapT = THREE.RepeatWrapping;
      M.tunCurb = new THREE.MeshStandardMaterial({ map: ht, roughness: 0.6, emissiveMap: ht, emissive: 0xffffff, emissiveIntensity: 0.08 });
      M.tunMetal = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.45, metalness: 0.75 });
      M.tunGreen = new THREE.MeshBasicMaterial({ color: 0x29ff7a });
      M.tunAmber = new THREE.MeshBasicMaterial({ color: 0xffa21a });
      const sc = document.createElement('canvas'); sc.width = 256; sc.height = 128; const c = sc.getContext('2d');
      c.fillStyle = '#0f5fd0'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#fff'; c.font = 'bold 52px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SOS', 64, 66);
      c.fillStyle = '#0c9a3c'; c.fillRect(128, 0, 128, 128); c.fillStyle = '#fff'; c.font = 'bold 30px sans-serif'; c.fillText('ВЫХОД', 192, 40); c.font = 'bold 54px sans-serif'; c.fillText('→', 192, 92);
      const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
      M.tunSign = new THREE.MeshBasicMaterial({ map: st });
    }
    const W0 = ROAD.left - 1.2, W1 = ROAD.right + 1.2, cx = (W0 + W1) / 2, rx = (W1 - W0) / 2, TOP = 8.4;
    const prof = [[W0, -0.2]]; for (let i = 0; i <= 24; i++) { const a = Math.PI * i / 24; prof.push([cx - Math.cos(a) * rx, i === 0 || i === 24 ? 0.28 : 2.6 + Math.sin(a) * (TOP - 2.6)]); } prof.push([W1, -0.2]);
    const arcL = [0]; for (let i = 1; i < prof.length; i++) arcL.push(arcL[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
    const P = (f, u, y) => [f.x + f.rx * u, f.y + y, f.z + f.rz * u];
    const arch = [], auv = [], low = [], high = [], walk = [], curb = [], led = [], parts = { light: [], metal: [], green: [], amber: [], sign: [] }, pools = [];
    const box = (k, f, w, h, d, u, y, rot = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rot) g.rotateZ(rot); g.rotateY(f.h); g.translate(...P(f, u, y)); parts[k].push(g.toNonIndexed()); };
    const strips = { walk: [], curb: [], led: [] };
    let n = 0;
    for (let s = s0; s <= s1 + 0.01; s += STEP) {
      const f = F(s); if (!f.tun) { n = 0; for (const k in strips) strips[k].push(null); continue; }
      for (let i = 0; i < prof.length; i++) { arch.push(...P(f, prof[i][0], prof[i][1])); auv.push(s / 3, arcL[i] / 3); }
      if (n) { const per = prof.length, b = arch.length / 3 - per, a = b - per; for (let k = 0; k < per - 1; k++) { const L = (prof[k][1] + prof[k + 1][1]) / 2 < 3.4 ? low : high; L.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k); } }
      n++;
      // тротуары (верх) и бордюр (вертикаль) с обеих сторон
      strips.walk.push([[...P(f, W0, 0.28), ...P(f, ROAD.left - 0.02, 0.28)], [...P(f, ROAD.right + 0.02, 0.28), ...P(f, W1, 0.28)]]);
      strips.curb.push([[...P(f, ROAD.left - 0.02, 0.28), ...P(f, ROAD.left - 0.02, 0.0)], [...P(f, ROAD.right + 0.02, 0.0), ...P(f, ROAD.right + 0.02, 0.28)]]);
      strips.led.push([[...P(f, cx - 3.7, TOP - 0.25), ...P(f, cx - 3.4, TOP - 0.22)], [...P(f, cx + 3.4, TOP - 0.22), ...P(f, cx + 3.7, TOP - 0.25)]]);
      const sr = Math.round(s);
      if (sr % 6 === 0) for (const u of [cx - 3.55, cx + 3.55]) box('light', f, 0.42, 0.08, 2.2, u, TOP - 0.32);
      if (sr % 12 === 0) for (const u of [cx - 3.5, cx + 3.5]) { const p = new THREE.PlaneGeometry(8, 11).rotateX(-Math.PI / 2); p.rotateY(f.h); p.translate(...P(f, u, 0.07)); pools.push(p); }
      // кабельные лотки
      if (sr % 4 === 0) for (const u of [W0 + 0.9, W1 - 0.9]) box('metal', f, 0.35, 0.12, 4, u, 5.2);
      // эвакуационные огни и катафоты
      if (sr % 24 === 0) for (const u of [W0 + 0.2, W1 - 0.2]) box('green', f, 0.08, 0.22, 0.22, u, 0.9);
      if (sr % 10 === 0) for (const u of [W0 + 0.15, W1 - 0.15]) box('amber', f, 0.06, 0.12, 0.12, u, 1.35);
      // струйные вентиляторы парами
      if (sr % 90 === 30) for (const u of [cx - 3.2, cx + 3.2]) { const c = new THREE.CylinderGeometry(0.62, 0.62, 3.6, 16, 1, true).rotateX(Math.PI / 2); c.rotateY(f.h); c.translate(...P(f, u, TOP - 1.35)); parts.metal.push(c.toNonIndexed());
        for (const dz of [-1.5, 1.5]) { const r = new THREE.TorusGeometry(0.64, 0.06, 6, 16); r.translate(0, 0, dz); r.rotateY(f.h); r.translate(...P(f, u, TOP - 1.35)); parts.metal.push(r.toNonIndexed()); }
        box('metal', f, 0.12, 0.7, 0.12, u, TOP - 0.55); }
      // ниши SOS с табличками и ВЫХОД
      if (sr % 150 === 70) for (const [u, side] of [[W0 + 0.12, 1], [W1 - 0.12, -1]]) {
        for (const [k, du] of [[0, 1.2], [1, -1.2]]) { const g = new THREE.PlaneGeometry(1.1, 0.55); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + k * 0.5); g.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2); g.translate(0, 0, du); g.rotateY(f.h); g.translate(...P(f, u, 2.3)); parts.sign.push(g.toNonIndexed()); }
        box('metal', f, 0.1, 2.1, 1.4, u, 1.33);
      }
    }
    if (low.length || high.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arch, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(auv, 2));
      g.setIndex([...low, ...high]); g.addGroup(0, low.length, 0); g.addGroup(low.length, high.length, 1); g.computeVertexNormals();
      add(g, [M.tunTile, M.tunnel], false);
    }
    const strip = (rows, mat, i, uvs = 4) => { const pos = [], uv = [], idx = []; let prev = -1, sAcc = 0;
      for (const r of rows) { if (!r) { prev = -1; continue; } const k = pos.length / 3; pos.push(...r[i]); uv.push(sAcc / uvs, 0, sAcc / uvs, 1); sAcc += STEP; if (prev >= 0) idx.push(prev, prev + 1, k, prev + 1, k + 1, k); prev = k; }
      if (!idx.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); add(g, mat, false); };
    for (const i of [0, 1]) { strip(strips.walk, M.tunWalk, i); strip(strips.curb, M.tunCurb, i, 1); strip(strips.led, M.tunLed, i); }
    const PM = { light: M.tunLed, metal: M.tunMetal, green: M.tunGreen, amber: M.tunAmber, sign: M.tunSign };
    for (const k in parts) if (parts[k].length) add(mergeGeometries(parts[k]), PM[k], k === 'metal');
    if (pools.length) { const m = add(mergeGeometries(pools), M.tunPool, false); m.renderOrder = 2; }
    // порталы на входе и выходе: бетонная стена во всю ширину склона с аркой точно по своду тоннеля
    // и выступающее обрамление арки; низ уходит под землю, края — в склоны
    if (!this.portalGeo) {
      const arch = prof.slice(1, -1), ring = (k) => arch.map(([u, y]) => [cx + (u - cx) * (rx + k) / rx, y < 2.6 ? y : 2.6 + (y - 2.6) * (TOP + k - 2.6) / (TOP - 2.6)]);
      const path = (pts, sh) => { pts.forEach(([u, y], i) => i ? sh.lineTo(cx - u, y) : sh.moveTo(cx - u, y)); return sh; };
      const hole = (pts) => { const h = new THREE.Path(); h.moveTo(cx - pts[0][0], -0.4); pts.forEach(([u, y]) => h.lineTo(cx - u, y)); h.lineTo(cx - pts[pts.length - 1][0], -0.4); h.closePath(); return h; };
      const L = W0 - 16, R = W1 + 16, T = TOP + 6.5;
      const wall = path([[L, -4], [R, -4], [R, T - 3], [R - 7, T], [L + 7, T], [L, T - 3]], new THREE.Shape()); wall.holes.push(hole(arch));
      const gw = new THREE.ExtrudeGeometry(wall, { depth: 1.4, bevelEnabled: false, curveSegments: 1 }); gw.translate(0, 0, -1.4);
      const out = ring(1.1), rs = new THREE.Shape(); rs.moveTo(cx - out[0][0], -0.4); out.forEach(([u, y]) => rs.lineTo(cx - u, y)); rs.lineTo(cx - out[out.length - 1][0], -0.4); rs.closePath(); rs.holes.push(hole(arch));
      const gr = new THREE.ExtrudeGeometry(rs, { depth: 2.4, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 1, curveSegments: 1 }); gr.translate(0, 0, -1.8);
      // карниз поверху стены
      const gc = new THREE.BoxGeometry(R - L - 13.6, 0.5, 2.0); gc.translate(cx - (L + R) / 2, T + 0.25, -0.6);
      const uvW = g => { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) / 6, p.getY(i) / 6); return g; };
      this.portalGeo = [uvW(gw), uvW(gr), uvW(gc.toNonIndexed())];
      const ph = n => PHOTO[n + '_d'] ? [PHOTO[n + '_d'], PHOTO[n + '_n']] : [TEX.noise, TEX.noiseN], [cd, cn] = ph('concrete'), [rd, rn] = ph('rockface');
      M.portal = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, map: cd, normalMap: cn, emissive: 0x1c1a17 });
      M.portalRing = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.9, map: cd, normalMap: cn, emissive: 0x141210 });
    }
    for (let s = s0; s < s1; s += STEP) {
      const a = F(s), b = F(s + STEP);
      if (a.tun === b.tun) continue;
      const f = a.tun ? a : b, dir = a.tun ? 1 : -1;   // стена — снаружи, лицом от тоннеля
      [M.portal, M.portalRing, M.portal].forEach((mat, i) => {
        const g = this.portalGeo[i].clone(); if (dir > 0) g.rotateY(Math.PI); g.rotateY(f.h);
        g.translate(f.x + f.rx * cx, f.y, f.z + f.rz * cx); add(g, mat);
      });
    }
    // гора над тоннелем: скальный горб от склона до склона, портал врезан в него (у городских подземных — нет)
    if (!(F(s0).off || F(s1).off)) {
      const L = W0 - 16, R = W1 + 16, T = TOP + 6.5, half = (R - L) / 2 + 26, N = 18, pos = [], col = [], uv = [], idx = []; let rows = 0;
      const key = biomeAt((s0 + s1) / 2, this.order).a;
      for (let s = s0; s <= s1 + 0.01; s += 4) {
        const f = F(s); if (!f.tun) { rows = 0; continue; }
        for (let i = 0; i <= N; i++) {
          const u = cx - half + 2 * half * i / N, e = Math.abs(u - cx) / half, n = fbm(s * 0.02 + u * 0.03, u * 0.05, 3);
          const y = (e < 0.55 ? T + 3 - 4 * e * e : T + 1.8 + (2 - T - 1.8) * sstep(0.55, 1, e)) + (n - 0.5) * 6 * Math.min(1, e * 3 + 0.3);
          pos.push(f.x + f.rx * u, f.y + y, f.z + f.rz * u); col.push(1, 0, 0); uv.push(u * 0.06, s * 0.06);
        }
        if (rows) { const b = pos.length / 3 - 2 * (N + 1); for (let i = 0; i < N; i++) { const a = b + i, c = a + N + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); } }
        rows++;
      }
      if (idx.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); add(g, this.groundMat(key)); }
    }
  }

  // ----- детальный загородный дом: фундамент, стены, окна с рамами и подоконниками, дверь с козырьком,
  // двускатная крыша из черепицы со свесами, труба, водостоки, забор палисадника. Возвращает [геометрия, материал].
  buildHouse(v) {
    const M = this.M, parts = new Map(), add = (mat, g) => { if (!parts.has(mat)) parts.set(mat, []); parts.get(mat).push(g.index ? g.toNonIndexed() : g); };
    const uvs = (g, su, sv) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; };
    const box = (w, h, d, x, y, z, mat, su = 1, sv = 1) => { const g = uvs(new THREE.BoxGeometry(w, h, d), su, sv); g.translate(x, y, z); add(mat, g); return g; };
    const cfg = [
      { W: 9, D: 7.5, floors: 1, pitch: 0.62, porch: true, chim: 1 },
      { W: 8, D: 8.5, floors: 2, pitch: 0.7, porch: false, chim: -1, balcony: true },
      { W: 12, D: 7.5, floors: 1, pitch: 0.55, porch: true, chim: 1, garage: true },
      { W: 7, D: 7, floors: 2, pitch: 0.85, porch: true, chim: 0 },
    ][v];
    const { W, D } = cfg, FH = 3.0, H = cfg.floors * FH, base = 0.6;
    // фундамент (уходит в землю на склоне)
    box(W + 0.3, base + 2, D + 0.3, 0, base / 2 - 1, 0, M.hStone, W / 3, 1);
    // стены
    box(W, H, D, 0, base + H / 2, 0, M.hWall, W / 3, H / 3);
    // межэтажный пояс и цоколь-карниз
    if (cfg.floors > 1) box(W + 0.12, 0.18, D + 0.12, 0, base + FH, 0, M.hTrim);
    // фронтоны (треугольники стен под крышей) — на торцах по ширине D
    const rh = D / 2 * Math.tan(cfg.pitch), gable = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, rh)]);
    for (const sx of [-1, 1]) { const g = new THREE.ExtrudeGeometry(gable, { depth: 0.01, bevelEnabled: false }); g.rotateY(Math.PI / 2); g.translate(sx * W / 2 - 0.005, base + H, 0); uvs(g, 0.33, 0.33); add(M.hWall, g); }
    // крыша: два ската со свесами + конёк
    const ov = 0.55, slant = (D / 2 + ov) / Math.cos(cfg.pitch), L = W + ov * 2;
    for (const sz of [-1, 1]) {
      const g = uvs(new THREE.BoxGeometry(L, 0.16, slant), L / 2.2, slant / 2.2);
      g.translate(0, 0, sz * slant / 2); g.rotateX(sz * cfg.pitch); g.translate(0, base + H + rh + 0.08, 0);
      // сдвиг: верх ската — в коньке
      add(M.hRoof, g);
      const fascia = new THREE.BoxGeometry(L, 0.22, 0.05); fascia.translate(0, base + H - ov * Math.tan(cfg.pitch) - 0.02, sz * (D / 2 + ov)); add(M.hTrim, fascia);
      // водосток
      const gut = new THREE.CylinderGeometry(0.07, 0.07, L, 8); gut.rotateZ(Math.PI / 2); gut.translate(0, base + H - ov * Math.tan(cfg.pitch) - 0.08, sz * (D / 2 + ov + 0.06)); add(M.hDark, gut);
      const pipe = new THREE.CylinderGeometry(0.05, 0.05, H + base, 6); pipe.translate(W / 2 - 0.15, (H + base) / 2, sz * (D / 2 + 0.12)); add(M.hDark, pipe);
    }
    box(L, 0.14, 0.3, 0, base + H + rh + 0.12, 0, M.hRoof, L / 2.2, 0.2);
    // труба
    if (cfg.chim !== 0) { const cx = cfg.chim * W * 0.28; box(0.7, rh + 1.4, 0.7, cx, base + H + rh / 2 + 0.5, -D * 0.12, M.hBrick, 0.7, 2); box(0.85, 0.12, 0.85, cx, base + H + rh + 1.25, -D * 0.12, M.hStone); }
    // окна: рама, стекло, переплёт, подоконник, ставни
    let wi = 0;
    const win = (x, y, z, face, w = 1.2, h = 1.4) => {
      const n = face, r = [n[2], 0, -n[0]];     // нормаль и вектор «вправо» по стене
      const at = (dx, dy, dn) => [x + r[0] * dx + n[0] * dn, y + dy, z + r[2] * dx + n[2] * dn];
      const B = (bw, bh, bd, dx, dy, dn, mat) => { const g = new THREE.BoxGeometry(Math.abs(r[0]) * bw + Math.abs(n[0]) * bd, bh, Math.abs(r[2]) * bw + Math.abs(n[2]) * bd); const p = at(dx, dy, dn); g.translate(p[0], p[1], p[2]); add(mat, g); };
      B(w, h, 0.04, 0, 0, 0.01, (wi++ * 7 + v) % 3 === 0 ? M.hGlassLit : M.hGlass);
      for (const s of [-1, 1]) { B(0.1, h + 0.2, 0.14, s * (w / 2 + 0.05), 0, 0.05, M.hTrim); B(w + 0.2, 0.1, 0.14, 0, s * (h / 2 + 0.05), 0.05, M.hTrim); }
      B(0.06, h, 0.08, 0, 0, 0.05, M.hTrim); B(w, 0.06, 0.08, 0, h * 0.12, 0.05, M.hTrim);
      B(w + 0.35, 0.07, 0.28, 0, -h / 2 - 0.12, 0.12, M.hTrim);
      if (v % 2 === 0) for (const s of [-1, 1]) B(w * 0.5, h + 0.1, 0.05, s * (w * 0.78), 0, 0.06, M.hWood);
    };
    for (let f = 0; f < cfg.floors; f++) {
      const y = base + f * FH + 1.55, nx = Math.max(2, Math.floor(W / 2.6));
      for (let i = 0; i < nx; i++) {
        const x = -W / 2 + (i + 0.5) * W / nx;
        if (f === 0 && i === Math.floor(nx / 2) && !cfg.garage) continue;          // место двери
        if (cfg.garage && f === 0 && x > W / 2 - 3.6) continue;
        win(x, y, D / 2 + 0.01, [0, 0, 1]); win(x, y, -D / 2 - 0.01, [0, 0, -1]);
      }
      for (const sx of [-1, 1]) win(sx * (W / 2 + 0.01), y, 0, [sx, 0, 0], 1.0, 1.3);
    }
    // дверь
    const dx = cfg.garage ? -W * 0.12 : (Math.floor(Math.max(2, Math.floor(W / 2.6)) / 2) + 0.5) * W / Math.max(2, Math.floor(W / 2.6)) - W / 2;
    box(1.05, 2.15, 0.08, dx, base + 1.07, D / 2 + 0.03, M.hWood, 1, 2);
    box(1.3, 0.12, 0.16, dx, base + 2.22, D / 2 + 0.06, M.hTrim); for (const s of [-1, 1]) box(0.12, 2.25, 0.16, dx + s * 0.58, base + 1.1, D / 2 + 0.06, M.hTrim);
    box(0.06, 0.06, 0.08, dx + 0.38, base + 1.05, D / 2 + 0.09, M.hDark);
    box(1.8, 0.2, 1.2, dx, base - 0.1, D / 2 + 0.6, M.hStone); box(1.8, 0.2, 0.6, dx, base - 0.3, D / 2 + 1.3, M.hStone);
    if (cfg.porch) {       // козырёк на столбиках
      const g = uvs(new THREE.BoxGeometry(2.6, 0.12, 1.8), 1.2, 0.8); g.rotateX(-0.18); g.translate(dx, base + 2.75, D / 2 + 0.95); add(M.hRoof, g);
      for (const s of [-1, 1]) box(0.14, 2.7, 0.14, dx + s * 1.15, base + 1.35, D / 2 + 1.7, M.hTrim);
    }
    if (cfg.balcony) { box(3.2, 0.15, 1.2, 0, base + FH + 0.05, D / 2 + 0.6, M.hStone); box(3.2, 0.9, 0.05, 0, base + FH + 0.55, D / 2 + 1.18, M.hDark); for (const s of [-1, 1]) box(0.05, 0.9, 1.2, s * 1.6, base + FH + 0.55, D / 2 + 0.6, M.hDark); }
    if (cfg.garage) { box(2.8, 2.3, 0.08, W / 2 - 1.8, base + 1.15, D / 2 + 0.03, M.hTrim, 1, 6); box(3.1, 0.15, 0.16, W / 2 - 1.8, base + 2.38, D / 2 + 0.06, M.hTrim); }
    // палисадник: штакетник перед фасадом
    const fz = D / 2 + 4.2, fw = W + 3;
    for (let x = -fw / 2; x <= fw / 2; x += 0.22) if (Math.abs(x - dx) > 0.7) box(0.08, 1.0, 0.04, x, 0.5, fz, M.hTrim);
    for (const y of [0.3, 0.8]) for (const [a, b] of [[-fw / 2, dx - 0.7], [dx + 0.7, fw / 2]]) box(b - a, 0.07, 0.05, (a + b) / 2, y, fz - 0.04, M.hTrim);
    const out = [];
    for (const [mat, list] of parts) { const g = mergeGeometries(list); g.computeBoundingSphere(); this.shared.add(g); out.push([g, mat]); }
    return out;
  }
  // поставить дом лицом к дороге, со случайным цветом стен и крыши
  house(put, p, side, tintSet) {
    const H = this.houses[Math.floor(rnd() * this.houses.length)];
    const ry = Math.atan2(-side * p.f.rx, -side * p.f.rz) + (rnd() - 0.5) * 0.3;
    const wall = new THREE.Color().setHSL([0.1, 0.12, 0.08, 0.55, 0.0, 0.14][Math.floor(rnd() * 6)], rr(0.15, 0.45), rr(0.72, 0.9));
    const roof = new THREE.Color().setHSL([0.02, 0.03, 0.6, 0.07][Math.floor(rnd() * 4)], rr(0.3, 0.6), rr(0.22, 0.4));
    for (const [g, m] of H) put(g, m, p.x, p.y, p.z, ry, 1, 1, 1, m === this.M.hWall ? wall : m === this.M.hRoof ? roof : null);
  }

  // деревья из GLB (EZ-Tree): ствол + листва вблизи, «импостор» (две скрещённые картинки) вдали
  treeKit() {
    if (this.trees !== undefined) return this.trees;
    const root = MODELS.get('trees'); if (!root) return (this.trees = null);
    // осень: листва перекрашивается по яркости в жёлто-оранжево-красную гамму, у каждого дерева свой оттенок
    const AUT = `float aL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); vec3 aC = mix(mix(vec3(2.3, 1.55, 0.3), vec3(2.4, 0.95, 0.22), smoothstep(0.2, 0.6, vAut)), vec3(2.0, 0.55, 0.2), smoothstep(0.65, 0.95, vAut)); diffuseColor.rgb = aL * aC;`;
    const sway = (m, snow) => {
      m.onBeforeCompile = sh => {
        fogHook(sh); sh.uniforms.uWind = WIND;
        if (snow === 'autumn') { sh.vertexShader = 'varying float vAut;\n' + sh.vertexShader; sh.fragmentShader = 'varying float vAut;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + AUT); }
        else if (snow) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), 0.55);');
        sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
          #else
            float ph = 0.0;
          #endif
          float hh = max(position.y - 1.5, 0.0);
          transformed.x += sin(uWind * 1.3 + ph) * hh * 0.01 + sin(uWind * 3.7 + ph * 2.0 + position.y * 0.7) * hh * 0.004;
          transformed.z += cos(uWind * 1.1 + ph) * hh * 0.007;` + (snow === 'autumn' ? '\n vAut = fract(sin(ph * 12.9898) * 43758.5453);' : ''));
      };
      m.customProgramCacheKey = () => snow === 'autumn' ? 'sway-aut' : snow ? 'sway-snow' : 'sway';
    };
    const T = {};
    // свой набор саванны (акации-зонтики и баобабы, EZ-Tree) — в отдельном файле
    const SRC = [[root, ['oakA', 'oakB', 'ash', 'birch', 'pineA', 'pineB', 'pineC', 'bush']], [MODELS.get('savanna'), ['acaciaA', 'acaciaB', 'acaciaC', 'baobabA', 'baobabB']]];
    for (const [root, names] of SRC) for (const name of names) {
      if (!root) continue;
      const bark = root.getObjectByName(name + '_bark'), leaf = root.getObjectByName(name + '_leaf'), imp = root.getObjectByName('imp_' + name);
      if (!bark || !leaf || !imp) continue;
      // сжатые (квантованные) вершины → обычные float, с учётом масштаба узла
      root.updateMatrixWorld(true);
      for (const o of [bark, leaf, imp]) {
        const g = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(o.geometry.attributes)) { const n = a.count, sz = a.itemSize, arr = new Float32Array(n * sz); const gf = ['getX', 'getY', 'getZ', 'getW']; for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arr[i * sz + c] = a[gf[c]](i); g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
        if (o.geometry.index) g.setIndex(o.geometry.index.clone());
        g.applyMatrix4(o.matrixWorld); if (g.attributes.normal) g.normalizeNormals(); g.computeBoundingSphere();
        o.geometry = g; this.shared.add(g);
      }
      const lm = leaf.material; lm.roughness = 0.78; lm.envMapIntensity = 0.45; lm.side = THREE.DoubleSide; sway(lm);
      bark.material.envMapIntensity = 0.4;
      const im = imp.material; im.envMapIntensity = 0.35; im.roughness = 0.9;
      // заснеженный вариант: светлая хвоя
      const ls = lm.clone(); sway(ls, true);
      const is = im.clone(); is.color = new THREE.Color(0xdde4ec);
      const la = lm.clone(); sway(la, 'autumn');
      const ia = im.clone(); ia.onBeforeCompile = sh => { fogHook(sh);
        sh.vertexShader = 'varying float vAut;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n #ifdef USE_INSTANCING\n vAut = fract(sin((instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17) * 12.9898) * 43758.5453);\n #else\n vAut = 0.5;\n #endif');
        sh.fragmentShader = 'varying float vAut;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + AUT); };
      ia.customProgramCacheKey = () => 'imp-aut';
      T[name] = { bark: [bark.geometry, bark.material], leaf: [leaf.geometry, lm], leafS: ls, leafA: la, imp: [imp.geometry, im], impS: is, impA: ia };
    }
    return (this.trees = Object.keys(T).length ? T : null);
  }

  // кокосовая пальма (модель evolveduk, CC BY 4.0): части по материалам, листья с прозрачностью и лёгким ветром
  palmKit() {
    if (this.palms !== undefined) return this.palms;
    const root = MODELS.get('palm'); if (!root) return (this.palms = null);
    root.updateMatrixWorld(true);
    const out = [], gf = ['getX', 'getY', 'getZ', 'getW'];
    root.traverse(o => {
      if (!o.isMesh) return;
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(o.geometry.attributes)) { const n = a.count, sz = a.itemSize, arr = new Float32Array(n * sz); for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arr[i * sz + c] = a[gf[c]](i); g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
      if (o.geometry.index) g.setIndex(o.geometry.index.clone());
      g.applyMatrix4(o.matrixWorld); if (g.attributes.normal) g.normalizeNormals(); g.computeBoundingSphere(); this.shared.add(g);
      const m = o.material, leaf = m.alphaTest > 0 || m.transparent;
      m.envMapIntensity = 0.45; m.roughness = 0.8; if (!leaf && !m.userData.tinted) { m.color.multiply(new THREE.Color(0xb8a68c)); m.userData.tinted = 1; }   // ствол без голубого отлива от неба
      if (leaf) { m.side = THREE.DoubleSide; m.alphaTest = 0.5; m.transparent = false; }
      m.onBeforeCompile = sh => { fogHook(sh); sh.uniforms.uWind = WIND;
        if (leaf) sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
          #else
            float ph = 0.0;
          #endif
          float hh = max(position.y - 4.0, 0.0);
          transformed.x += sin(uWind * 1.4 + ph) * hh * 0.05 + sin(uWind * 4.1 + ph * 2.0 + position.x) * hh * 0.025;
          transformed.y += sin(uWind * 3.3 + ph + position.z) * hh * 0.02;
          transformed.z += cos(uWind * 1.2 + ph) * hh * 0.04;`); };
      m.customProgramCacheKey = () => leaf ? 'palm-leaf' : 'palm';
      out.push([g, m]);
    });
    this.palms = out.length ? out : null;
    if (this.palms) this.palmImp = this.bakePalm(out);
    return this.palms;
  }
  // дальняя пальма: снимок настоящей модели сбоку (без света, только цвет) на три скрещённые плоскости
  bakePalm(parts) {
    const r = this.renderer; if (!r) return null;
    const box = new THREE.Box3(); for (const [g] of parts) { g.computeBoundingBox(); box.union(g.boundingBox); }
    const sc = new THREE.Scene(), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const W = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 1.02, H = (box.max.y - box.min.y) * 1.02, cy = (box.min.y + box.max.y) / 2;
    for (const [g, m] of parts) sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: m.map, color: m.color, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: !!m.vertexColors, fog: false })));
    const RW = 256, RH = Math.min(1024, Math.pow(2, Math.round(Math.log2(RW * H / W))));
    const rt = new THREE.WebGLRenderTarget(RW, RH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 200); cam.position.set(cx, cy, cz + 80); cam.lookAt(cx, cy, cz);
    const old = r.getRenderTarget(), oc = r.getClearColor(new THREE.Color()), oa = r.getClearAlpha();
    r.setRenderTarget(rt); r.setClearColor(0x3d4a24, 0); r.clear(); r.render(sc, cam);
    r.setRenderTarget(old); r.setClearColor(oc, oa);
    for (const o of sc.children) o.material.dispose();
    // по две плоскости на каждый угол (лицом в обе стороны), нормали вверх — освещение ровное со всех сторон
    const qs = [];
    for (const a of [0, Math.PI / 3, Math.PI * 2 / 3]) for (const flip of [0, Math.PI]) {
      const g = new THREE.PlaneGeometry(W, H).toNonIndexed(); if (flip) { g.rotateY(flip); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
      g.translate(0, cy, 0).rotateY(a); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); qs.push(g);
    }
    const g = mergeGeometries(qs); g.translate(cx, 0, cz); g.computeBoundingSphere(); this.shared.add(g);
    const m = new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.5, roughness: 0.9, envMapIntensity: 0.35 });
    return [g, m];
  }

  // фотосканы Poly Haven (скалы, утёсы, валуны, дерево колчанное): высокая и низкая детализация
  rockKit() {
    if (this.rocks !== undefined) return this.rocks;
    const root = MODELS.get('nature'); if (!root) return (this.rocks = null);
    root.updateMatrixWorld(true);
    const flat = node => {
      const parts = new Map();
      node.traverse(o => { if (!o.isMesh) return;
        const g = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'uv']) { const a = o.geometry.attributes[k]; if (!a) continue; const n = a.count, sz = a.itemSize, arr = new Float32Array(n * sz), gf = ['getX', 'getY', 'getZ', 'getW']; for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arr[i * sz + c] = a[gf[c]](i); g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
        if (o.geometry.index) g.setIndex(o.geometry.index.clone());
        g.applyMatrix4(o.matrixWorld); if (g.attributes.normal) g.normalizeNormals();
        const k = o.material.uuid; if (!parts.has(k)) parts.set(k, { mat: o.material, list: [] }); parts.get(k).list.push(g.index ? g : g);
      });
      return [...parts.values()].map(({ mat, list }) => [list.length > 1 ? mergeGeometries(list) : list[0], mat]);
    };
    const snowify = m => { const c = m.clone(); c.onBeforeCompile = sh => { fogHook(sh);
      sh.vertexShader = 'varying float vUp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vUp = normal.y;');
      sh.fragmentShader = 'varying float vUp;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.97), smoothstep(0.35, 0.7, vUp));'); };
      c.customProgramCacheKey = () => 'rock-snow'; return c; };
    const R = {};
    for (const node of root.children) {
      if (node.name.endsWith('_lo')) continue;
      const lo = root.getObjectByName(node.name + '_lo') || node;
      const hi = flat(node), low = lo === node ? hi : flat(lo);
      const box = new THREE.Box3(); for (const [g] of hi) { g.computeBoundingBox(); box.union(g.boundingBox); }
      const c = box.getCenter(new THREE.Vector3());
      for (const [g] of new Set([...hi, ...low])) { g.translate(-c.x, -box.min.y, -c.z); g.computeBoundingSphere(); this.shared.add(g); }
      for (const [, m] of [...hi, ...low]) { m.envMapIntensity = 0.5; m.roughness = 0.92; }
      R[node.name] = { hi, lo: low, size: box.getSize(new THREE.Vector3()), snowHi: hi.map(([g, m]) => [g, snowify(m)]), snowLo: low.map(([g, m]) => [g, snowify(m)]) };
    }
    return (this.rocks = Object.keys(R).length ? R : null);
  }

  // магазины первого этажа: пристройка-подиум глубиной 3.4 м перед фасадом. Внутри видна обстановка (атлас
  // интерьеров), стекло витрин, рамы и импосты, дверь с ручкой, световые линии на потолке, вывеска с названием,
  // маркизы, бра на простенках. Координаты: x вдоль фасада, +z наружу (к дороге), y вверх. Возвращает {ведро: [геом.]}.
  storefront(W, out) {
    const M = this.M;
    if (!M.stInt) {
      M.stClad = new THREE.MeshStandardMaterial({ color: 0x45484d, roughness: 0.55, map: TEX.noise, normalMap: TEX.noiseN });
      M.stFrame = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.35, metalness: 0.7 });
      M.stGlass = new THREE.MeshStandardMaterial({ color: 0xb4c6d4, roughness: 0.04, metalness: 0.9, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6 });
      M.stInt = new THREE.MeshStandardMaterial({ map: TEX.store, emissiveMap: TEX.store, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.85 });
      M.stLight = new THREE.MeshBasicMaterial({ color: 0xfff1d0 });
      M.stSign = new THREE.MeshStandardMaterial({ map: TEX.storeSign, emissiveMap: TEX.storeSign, emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.4 });
      M.stAwn = new THREE.MeshStandardMaterial({ map: TEX.awning, roughness: 0.9, side: THREE.DoubleSide });
    }
    const B = k => (out[k] || (out[k] = []));
    const box = (k, w, h, d, x, y, z) => B(k).push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const quad = (k, p, uv) => {          // p: 4 угла против часовой (вид спереди), uv: 4 пары
      const pos = [], u = [], ix = [0, 1, 2, 0, 2, 3]; for (const i of ix) { pos.push(...p[i]); u.push(...uv[i]); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.computeVertexNormals(); B(k).push(g);
    };
    const tile = (t, a, b) => [((t % 4) + a) / 4, 1 - (Math.floor(t / 4) + 1) / 2 + b / 2];   // локальные (a,b) в тайле интерьера
    const D = 3.4, H = 5.2, top = 4.0, bot = 0.45, n = Math.max(1, Math.round(W / 7.5)), uw = W / n;
    // каркас подиума
    box('clad', W + 0.4, H - top, 0.5, 0, (top + H) / 2, D - 0.15);
    box('clad', W + 0.5, 0.3, D + 0.7, 0, H + 0.15, D / 2 + 0.15);
    box('clad', W, bot, 0.4, 0, bot / 2, D - 0.1);
    for (const sx of [-1, 1]) box('clad', 0.3, H, D, sx * W / 2, H / 2, D / 2);
    let last = -1;
    for (let i = 0; i < n; i++) {
      const cx = -W / 2 + uw * (i + 0.5), a = cx - uw / 2 + 0.28, b = cx + uw / 2 - 0.28, ow = b - a;
      let t = Math.floor(rnd() * 8); if (t === last) t = (t + 3) % 8; last = t;
      box('clad', 0.56, top, 0.5, cx - uw / 2, top / 2, D - 0.1);
      if (i === n - 1) box('clad', 0.56, top, 0.5, cx + uw / 2, top / 2, D - 0.1);
      // интерьер: задняя стена с обстановкой, пол, потолок, боковые стены
      const zb = 0.12, zf = D - 0.2;
      quad('int', [[a, bot, zb], [b, bot, zb], [b, top, zb], [a, top, zb]], [tile(t, 0, 0.04), tile(t, 1, 0.04), tile(t, 1, 0.97), tile(t, 0, 0.97)]);
      quad('int', [[a, bot, zf], [b, bot, zf], [b, bot, zb], [a, bot, zb]], [tile(t, 0.1, 0.03), tile(t, 0.9, 0.03), tile(t, 0.9, 0.06), tile(t, 0.1, 0.06)]);
      quad('int', [[a, top, zb], [b, top, zb], [b, top, zf], [a, top, zf]], [tile(t, 0.1, 0.96), tile(t, 0.9, 0.96), tile(t, 0.9, 0.99), tile(t, 0.1, 0.99)]);
      quad('int', [[a, bot, zf], [a, bot, zb], [a, top, zb], [a, top, zf]], [tile(t, 0.0, 0.1), tile(t, 0.08, 0.1), tile(t, 0.08, 0.95), tile(t, 0.0, 0.95)]);
      quad('int', [[b, bot, zb], [b, bot, zf], [b, top, zf], [b, top, zb]], [tile(t, 0.92, 0.1), tile(t, 1.0, 0.1), tile(t, 1.0, 0.95), tile(t, 0.92, 0.95)]);
      for (const z of [0.9, 2.1]) box('light', ow * 0.7, 0.05, 0.22, cx, top - 0.04, z);
      // витрина: стекло, рама, импосты, фрамуга, дверь
      quad('glass', [[a, bot, D - 0.06], [b, bot, D - 0.06], [b, top, D - 0.06], [a, top, D - 0.06]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      const zr = D - 0.04;
      box('frame', ow, 0.1, 0.14, cx, bot + 0.05, zr); box('frame', ow, 0.1, 0.14, cx, top - 0.05, zr);
      box('frame', 0.1, top - bot, 0.14, a + 0.05, (top + bot) / 2, zr); box('frame', 0.1, top - bot, 0.14, b - 0.05, (top + bot) / 2, zr);
      box('frame', ow, 0.08, 0.12, cx, 3.25, zr);
      const doorL = rnd() < 0.5, dx0 = doorL ? a + 0.1 : b - 1.3, dx1 = dx0 + 1.2;
      box('frame', 0.09, 3.25 - bot, 0.13, doorL ? dx1 : dx0, (3.25 + bot) / 2, zr);
      box('frame', 1.2, 0.08, 0.13, (dx0 + dx1) / 2, 2.6, zr);
      box('frame', 0.05, 0.7, 0.08, doorL ? dx1 - 0.18 : dx0 + 0.18, 1.45, zr + 0.08);
      const rest0 = doorL ? dx1 : a, rest1 = doorL ? b : dx0, nm = Math.max(0, Math.round((rest1 - rest0) / 2.2) - 1);
      for (let k = 1; k <= nm; k++) box('frame', 0.07, 3.25 - bot, 0.12, rest0 + (rest1 - rest0) * k / (nm + 1), (3.25 + bot) / 2, zr);
      // вывеска: короб с подсвеченным лицом
      const sw = Math.min(uw * 0.82, 9), sv = [1 - (t + 1) / 8, 1 - t / 8];
      box('frame', sw + 0.2, 0.86, 0.22, cx, 4.6, D + 0.2);
      quad('sign', [[cx - sw / 2, 4.2, D + 0.32], [cx + sw / 2, 4.2, D + 0.32], [cx + sw / 2, 5.0, D + 0.32], [cx - sw / 2, 5.0, D + 0.32]], [[0, sv[0]], [1, sv[0]], [1, sv[1]], [0, sv[1]]]);
      // маркиза
      if (rnd() < 0.5) {
        const c = Math.floor(rnd() * 4), v0 = 1 - (c + 1) / 4 + 0.02, v1 = 1 - c / 4 - 0.02, ua = a / 1.2, ub = b / 1.2;
        quad('awn', [[a, 3.35, D + 1.5], [b, 3.35, D + 1.5], [b, 3.98, D + 0.02], [a, 3.98, D + 0.02]], [[ua, v0], [ub, v0], [ub, v1], [ua, v1]]);
        quad('awn', [[a, 3.05, D + 1.5], [b, 3.05, D + 1.5], [b, 3.35, D + 1.5], [a, 3.35, D + 1.5]], [[ua, v0], [ub, v0], [ub, v0 + 0.06], [ua, v0 + 0.06]]);
      }
      // бра на простенке
      box('light', 0.16, 0.34, 0.12, cx - uw / 2, 3.3, D + 0.22); box('frame', 0.24, 0.06, 0.3, cx - uw / 2, 3.5, D + 0.12);
    }
    return out;
  }

  // небоскрёбы из GLB (models/buildings.glb): единый вид материалов и ночные огни в окнах
  bldKit() {
    if (this.blds !== undefined) return this.blds;
    const root = MODELS.get('buildings'); if (!root) return (this.blds = null);
    root.updateMatrixWorld(true);
    const GLASS = /^(atlanta:(Windows|Glass|Glass_Lobby)|singapore:(GLASS_BUILDING|Emmsive|material_0)|wtc3:color_(2980276|2327737|22160)|boc:material_2|ztower:(03_-_Default|Solid_Glass)|zres:(Ceramic|Material_10))$/;
    const TEXWIN = /^(hirise:hirise2|lowrise:AIT01W2W2|atlanta:Material|boc:material_(5|35|31|32))$/;
    const U = { uNight: NIGHT }, done = new Map();
    const harmonize = m0 => {
      if (done.has(m0)) return done.get(m0);
      const m = m0.clone(), n = m0.name, glass = GLASS.test(n), texwin = TEXWIN.test(n);
      m.side = THREE.FrontSide; m.transparent = false;
      if (glass) {                         // стекло: одинаково тёмное, гладкое, отражает небо
        const c = m.color, l = (c.r + c.g + c.b) / 3; if (l > 0.45) c.multiplyScalar(0.45 / l);
        c.lerp(new THREE.Color(0.16, 0.22, 0.28), 0.35);
        m.metalness = m.map ? 0.6 : 0.9; m.roughness = m.map ? 0.22 : 0.1; m.envMapIntensity = 1.1;
      } else { m.roughness = Math.max(m.roughness, 0.5); m.metalness = Math.min(m.metalness, 0.3); m.envMapIntensity = 0.8; }
      if (m.emissiveMap) { m.emissive.set(0xffffff); m.userData.nightE = true; m.emissiveIntensity = 0; }
      {
        m.onBeforeCompile = sh => {
          fogHook(sh); Object.assign(sh.uniforms, U);
          sh.vertexShader = 'varying vec3 vBWP; varying vec3 vBWN;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n mat4 bM = modelMatrix;\n#ifdef USE_INSTANCING\n bM = modelMatrix * instanceMatrix;\n#endif\n vBWP = (bM * vec4(transformed, 1.0)).xyz; vBWN = normalize(mat3(bM) * objectNormal);');
          sh.fragmentShader = 'uniform float uNight; varying vec3 vBWP; varying vec3 vBWN;\nfloat bh(vec2 p) { p = mod(p, 997.0); vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            {
              vec3 bn = normalize(vBWN); float side = 1.0 - smoothstep(0.6, 0.8, abs(bn.y));
              vec3 bt = normalize(cross(vec3(0.0, 1.0, 0.0), bn) + 1e-5);
              vec2 q = vec2(dot(vBWP, bt) / 3.0, vBWP.y / 3.5), cell = floor(q), fr = fract(q);
              float h = bh(cell + floor(vBWP.xz * 0.02) * 13.0), h2 = bh(cell + 5.1);
              float lit = step(0.72, h);
              float win = step(0.1, fr.x) * step(fr.x, 0.9) * step(0.2, fr.y) * step(fr.y, 0.86);
              vec3 lamp = mix(vec3(1.0, 0.7, 0.4), vec3(0.8, 0.86, 1.0), step(0.75, h2)) * (0.35 + 0.4 * h2);
              float mask = ${glass ? '1.0' : texwin ? 'clamp((0.38 - dot(diffuseColor.rgb, vec3(0.333))) * 4.0, 0.0, 1.0)' : '0.0'};
              totalEmissiveRadiance += lamp * lit * win * mask * side * uNight;
              totalEmissiveRadiance += diffuseColor.rgb * vec3(0.9, 0.8, 0.7) * 0.07 * uNight * (1.0 - mask * 0.7);   // подсветка города снизу — видна архитектура
            }`);
        };
        m.customProgramCacheKey = () => 'bld-' + (glass ? 'g' : texwin ? 't' : 'o');
      }
      done.set(m0, m); return m;
    };
    const flat = node => {
      const parts = new Map();
      node.traverse(o => { if (!o.isMesh) return;
        const g = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'uv']) { const a = o.geometry.attributes[k]; if (!a) continue; const n = a.count, sz = a.itemSize, arr = new Float32Array(n * sz), gf = ['getX', 'getY', 'getZ', 'getW']; for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arr[i * sz + c] = a[gf[c]](i); g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
        if (o.geometry.index) g.setIndex(o.geometry.index.clone());
        g.applyMatrix4(o.matrixWorld); if (g.attributes.normal) g.normalizeNormals();
        // KHR_texture_transform: GLTFLoader кладёт его в map.offset/repeat — запекаем в UV, чтобы материалы не зависели от него
        const t = o.material.map || o.material.emissiveMap;
        if (t && g.attributes.uv && (t.offset.x || t.offset.y || t.repeat.x !== 1 || t.repeat.y !== 1)) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * t.repeat.x + t.offset.x, uv.getY(i) * t.repeat.y + t.offset.y); }
        const m = harmonize(o.material);
        for (const k of ['map', 'emissiveMap', 'normalMap', 'metalnessMap', 'roughnessMap']) if (m[k]) { m[k] = m[k].clone(); m[k].offset.set(0, 0); m[k].repeat.set(1, 1); m[k].rotation = 0; m[k].wrapS = m[k].wrapT = THREE.RepeatWrapping; m[k].needsUpdate = true; }
        if (!parts.has(m.uuid)) parts.set(m.uuid, { mat: m, list: [] }); parts.get(m.uuid).list.push(g);
      });
      return [...parts.values()].map(({ mat, list }) => [list.length > 1 ? mergeGeometries(list) : list[0], mat]);
    };
    const R = {};
    for (const node of root.children) {
      if (node.name.endsWith('_lo')) continue;
      const lo = root.getObjectByName(node.name + '_lo');
      const hi = flat(node), low = lo ? flat(lo) : null;
      const box = new THREE.Box3(); for (const [g] of hi) { g.computeBoundingBox(); box.union(g.boundingBox); }
      for (const [g] of [...hi, ...(low || [])]) { g.computeBoundingSphere(); this.shared.add(g); }
      R[node.name] = { hi, lo: low, size: box.getSize(new THREE.Vector3()) };
    }
    this.bm = [...done.values()].filter(m => m.userData.nightE);
    return (this.blds = Object.keys(R).length ? R : null);
  }

  // реквизит города из props.glb: мост (пилоны и ванты), отбойники с сеткой, блоки, фонари, светофоры, остановки
  propKit() {
    if (this.props !== undefined) return this.props;
    const root = MODELS.get('props'); if (!root) return (this.props = null);
    root.updateMatrixWorld(true);
    const mats = new Map(), R = {};
    const fix = m0 => {
      if (mats.has(m0)) return mats.get(m0);
      const m = m0.clone(), n = m0.name;
      if (/Steel/i.test(n)) { m.color.setHex(0x5d636a); m.metalness = 0.75; m.roughness = 0.4; }
      if (/Scene_-_Root/.test(n)) { m.color.setHex(0xe8ecef); m.roughness = 0.45; m.metalness = 0.2; m.emissive.setHex(0xa9c6ff); m.emissiveIntensity = 0; this.M.bridgeLit = m; }   // белые пилоны и ванты, ночью — архитектурная подсветка
      if (/chain/.test(n)) { m.alphaTest = 0.4; m.transparent = false; m.side = THREE.DoubleSide; }
      if (/glass/i.test(n)) { m.transparent = true; m.opacity = 0.35; m.roughness = 0.05; m.depthWrite = false; }
      if (/traffic_light/.test(n)) {   // горит только зелёный (по цвету текстуры), днём и ночью
        m.onBeforeCompile = sh => { fogHook(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { float gm = smoothstep(0.08, 0.22, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)); totalEmissiveRadiance += vec3(0.25, 1.0, 0.55) * gm * 3.5; }`); };
        m.customProgramCacheKey = () => 'tlight-green';
      }
      mats.set(m0, m); return m;
    };
    for (const node of root.children) {
      const list = []; node.traverse(o => { if (!o.isMesh) return; const g = new THREE.BufferGeometry();   // квантованные атрибуты -> float, иначе трансформ обрежется до [-1,1]
        for (const k of ['position', 'normal', 'uv']) { const a = o.geometry.attributes[k]; if (!a) continue; const n = a.count, sz = a.itemSize, arr = new Float32Array(n * sz), gf = ['getX', 'getY', 'getZ', 'getW']; for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arr[i * sz + c] = a[gf[c]](i); g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
        if (o.geometry.index) g.setIndex(o.geometry.index.clone()); g.applyMatrix4(o.matrixWorld); if (g.attributes.normal) g.normalizeNormals(); g.computeBoundingSphere(); this.shared.add(g); list.push([g, fix(o.material)]); });
      const box = new THREE.Box3(); for (const [g] of list) { g.computeBoundingBox(); box.union(g.boundingBox); }
      R[node.name] = { parts: list, box };
    }
    // стекло плафонов фонаря: светится ночью (M.lampOn)
    if (R.lamp) { const b = R.lamp.box, gl = []; for (const zz of [-1, 1]) gl.push(new THREE.BoxGeometry(0.34, 0.07, 0.9).translate(0, b.max.y - 0.32, zz * (b.max.z - 0.55)));
      const g = mergeGeometries(gl); this.shared.add(g); R.lamp.parts.push([g, this.M.lampOn]); }
    if (!this.M.zebra) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); x.clearRect(0, 0, 256, 64);
      for (let i = 0; i < 8; i++) { x.fillStyle = 'rgba(238,238,232,0.92)'; x.fillRect(i * 32 + 4, 0, 20, 64); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
      this.M.zebra = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0x8a8a84, emissiveIntensity: 0.45, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });   // светоотражающая краска
    }
    return (this.props = R);
  }

  cityProps(s0, s1, F, add, put) {
    const K = this.propKit(); if (!K) return;
    const B = BIOMES.city, PI = Math.PI;
    const one = (name, x, y, z, ry, sx = 1, sy = sx, sz = sx, rz = 0) => { for (const [g, m] of K[name].parts) put(g, m, x, y, z, ry, sx, sy, sz, null, rz); };
    const at = (f, u) => [f.x + f.rx * u, f.z + f.rz * u];
    const clear = (s, a = 0) => [F(s - a), F(s), F(s + a)].every(q => !q.tun && !q.br && !(q.riv > 0) && Math.abs(q.off || 0) < 0.05);
    // вантовый мост: половина с пилоном — в том куске, где стоит пилон
    const fm = F((s0 + s1) / 2);
    for (const fq of [F(s0), fm, F(s1)]) {
      if (!fq.ea || !(F((fq.ea + fq.eb) / 2).riv > 0.5)) continue;
      const c = (fq.ea + fq.eb) / 2, sx = (fq.eb - fq.ea) / 56, uc = (ROAD.left + ROAD.right) / 2, sz = 300 / 56;   // поперёк модель уже в метрах/(300/56): ноги пилонов за кромкой
      for (const [nm, sp] of [['bridgeA', c - 14 * sx], ['bridgeB', c + 14 * sx]]) {
        if (sp < s0 || sp >= s1) continue;
        const f = F(sp), [x, z] = at(f, uc); one(nm, x, f.y, z, f.h - PI / 2, sx, sx, sz);
      }
      break;
    }
    // отбойники с сеткой: на мосту и вдоль рамп (у тоннеля — на уровне улицы над стеной)
    const JL = 7.3;
    for (let s = Math.ceil(s0 / JL) * JL; s < s1; s += JL) {
      const f = F(s), o = f.off || 0; if (f.tun || (Math.abs(o) < 0.4 && !f.br)) continue;
      const fa = F(s - JL / 2), fb = F(s + JL / 2), ya = o < 0 ? fa.y - (fa.off || 0) : fa.y, yb = o < 0 ? fb.y - (fb.off || 0) : fb.y, rz = Math.atan2(yb - ya, JL);
      for (const side of [-1, 1]) { const u = side > 0 ? ROAD.right + (o < 0 ? 1.4 : 0.55) : ROAD.left - (o < 0 ? 1.4 : 0.55), [x, z] = at(f, u); one('jersey', x, (ya + yb) / 2 - 0.02, z, f.h - PI / 2, 1, 1, 1, rz); }
    }
    // фонари: двойные, по обе стороны (на мосту и рампах — за отбойником)
    for (let s = Math.ceil(s0 / B.lamps) * B.lamps; s < s1; s += B.lamps) {
      const f = F(s), o = f.off || 0; if (f.tun) continue;
      const far = f.br || Math.abs(o) > 0.4, low = far && o < 0, y = low ? f.y - o : f.y;   // у тоннеля — на улице за стеной, на мосту — на отбойнике
      if (f.ea && f.br && Math.abs(Math.abs(s - (f.ea + f.eb) / 2) - (f.eb - f.ea) / 4) < 8) continue;   // у пилонов
      for (const side of [-1, 1]) { const d = low ? 2.4 : far ? 0.55 : 0.7, u = side > 0 ? ROAD.right + d : ROAD.left - d, [x, z] = at(f, u); one('lamp', x, y, z, f.h - PI / 2); }
    }
    // пешеходные переходы со светофорами
    const CW = 230;
    for (let s = Math.ceil((s0 - 60) / CW) * CW + 60; s < s1; s += CW) {
      if (s < s0 || !clear(s, 14) || Math.abs(F(s).k) > 0.004) continue;
      const f = F(s), pos = [], uv = [], idx = [];
      for (let i = 0; i <= 4; i++) { const q = F(s - 2.5 + i * 1.25); for (const u of [ROAD.left + 0.4, ROAD.right - 0.4]) { pos.push(q.x + q.rx * u, q.y + 0.03, q.z + q.rz * u); uv.push((u - ROAD.left) / 8, i / 4); } if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }   // лицом вверх
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const zm = add(g, this.M.zebra, false); zm.receiveShadow = true; zm.renderOrder = 1;
      let q = F(s - 4), [x, z] = at(q, ROAD.right + 1.1); one('tlight', x, q.y, z, q.h);
      q = F(s + 4); [x, z] = at(q, ROAD.left - 1.1); one('tlight', x, q.y, z, q.h + PI);
      q = F(s + 3.2); [x, z] = at(q, ROAD.right + 1.1); one('plight', x, q.y, z, q.h + PI / 2);
      q = F(s - 3.2); [x, z] = at(q, ROAD.left - 1.1); one('plight', x, q.y, z, q.h - PI / 2);
    }
    // остановки: открытой стороной к дороге
    const BS = 330;
    for (let s = Math.ceil((s0 - 170) / BS) * BS + 170; s < s1; s += BS) {
      for (const side of [1, -1]) { const ss = s + (side < 0 ? 140 : 0); if (ss < s0 || ss >= s1 || !clear(ss, 8)) continue;
        const f = F(ss), [x, z] = at(f, side > 0 ? ROAD.right + 3.4 : ROAD.left - 3.4); one('busstop', x, f.y - 0.05, z, f.h + side * PI / 2, 1.9); }
    }
    // ремонт тротуара: ряд бетонных блоков
    for (let s = Math.ceil(s0 / 410) * 410 + 95; s < s1; s += 410) {
      if (!clear(s, 10)) continue; const side = Math.floor(s / 410) % 2 ? 1 : -1, nm = ['block0', 'block2', 'block4'][Math.floor(s / 410) % 3];
      for (let i = 0; i < 4; i++) { const q = F(s + i * (nm === 'block4' ? 1.6 : 2.8)), [x, z] = at(q, side > 0 ? ROAD.right + 1.6 : ROAD.left - 1.6); one(nm, x, q.y - 0.05, z, q.h - PI / 2); }
    }
  }

  // расстановка декора: InstancedMesh на тип в пределах куска
  decorate(group, key, s0, s1, F, add) {
    const BK = BIOMES[key], autumn = !!BK.autumn; key = baseKey(key);
    SEED = (Math.floor(s0) * 7919 + 13) % 2147483646 + 1;
    let tag = '';
    const inst = new Map(), put = (geo, mat, x, y, z, ry, sx, sy = sx, sz = sx, col = null, rz = 0) => { const k = geo.uuid + mat.uuid + tag; if (!inst.has(k)) inst.set(k, { geo, mat, list: [], tag, cols: col ? [] : null }); const e = inst.get(k); if (e.cols) e.cols.push(col || new THREE.Color(1, 1, 1)); e.list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz))); };
    const P = this.proto, M = this.M;
    // точка на склоне сбоку дороги
    const spot = (s, side, d) => { const R = this.ribMax(s), si = side < 0 ? 0 : 1; if (d > R[si] - 3) return null; const f = F(s); const edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * d; const h = this.edgeH(this.landH(s, d, side, f), d, R, si, f); return { x: f.x + f.rx * u, y: f.y + h, z: f.z + f.rz * u, f, h }; };
    const tun = F(s0).tun || F(s1).tun, TK = this.treeKit();
    // дерево: вблизи — полная модель (видна в ближних кусках), вдали — импостор
    const tree = (name, snow, p, ry, sc, d) => {
      const t = TK[name], aut = autumn && !snow && !/pine/.test(name), imp = [t.imp[0], snow ? t.impS : aut ? t.impA : t.imp[1]];
      if (d > LAT) { tag = 'imp'; put(imp[0], imp[1], p.x, p.y - 0.1, p.z, ry, sc); tag = ''; return; }
      tag = 'near'; put(t.bark[0], t.bark[1], p.x, p.y - 0.15, p.z, ry, sc); put(t.leaf[0], snow ? t.leafS : aut ? t.leafA : t.leaf[1], p.x, p.y - 0.15, p.z, ry, sc);
      tag = 'far'; put(imp[0], imp[1], p.x, p.y - 0.1, p.z, ry, sc); tag = '';
    };
    const pick = a => a[Math.floor(rnd() * a.length)];
    // пальма: вблизи — настоящая модель, вдали — простая (меньше треугольников)
    const PK = this.palmKit();
    const palm = (p, ry, sc, d) => {
      if (!PK) { put(P.palmTrunk, M.bark, p.x, p.y, p.z, ry, sc); put(P.palmLeaf, M.palmLeaf, p.x, p.y, p.z, ry, sc); return; }
      const k = sc * 1.25;
      const PI = this.palmImp;
      const far = () => PI ? put(PI[0], PI[1], p.x, p.y - 0.1, p.z, ry, k) : (put(P.palmTrunk, M.bark, p.x, p.y, p.z, ry, sc), put(P.palmLeaf, M.palmLeaf, p.x, p.y, p.z, ry, sc));
      if (d > LAT) { tag = 'imp'; far(); tag = ''; return; }
      tag = 'near'; for (const [g, m] of PK) put(g, m, p.x, p.y - 0.1, p.z, ry, k);
      tag = 'far'; far(); tag = '';
    };
    if (key === 'city') this.cityBlocks(group, s0, s1, F, add, (b, x, y, z, ry, sc) => {
      if (!b.lo) { for (const [g, m] of b.hi) put(g, m, x, y, z, ry, sc); return; }
      tag = 'near'; for (const [g, m] of b.hi) put(g, m, x, y, z, ry, sc);
      tag = 'far'; for (const [g, m] of b.lo) put(g, m, x, y, z, ry, sc); tag = '';
    });
    if (key === 'city') this.cityProps(s0, s1, F, add, put);
    // фотосканы: name, точка, поворот, высота в метрах, утопить в землю (доля высоты), снег
    const RK = this.rockKit();
    const rock = (name, p, ry, hgt, sink = 0.2, snow = false, d = 0, col = null) => {
      const r = RK?.[name]; if (!r) return false;
      let sc = hgt / r.size.y;
      // скала не должна залезать на дорогу: половина её ширины меньше расстояния до края полотна
      if (d > 0) { const half = Math.max(r.size.x, r.size.z) * 0.5 * sc, room = d - 1.2; if (half > room) { if (room < 0.6) return false; sc *= room / half; hgt *= room / half; } }
      const y = p.y - hgt * sink;
      const hi = snow ? r.snowHi : r.hi, lo = snow ? r.snowLo : r.lo;
      if (d > LAT) { tag = 'imp'; for (const [g, m] of lo) put(g, m, p.x, y, p.z, ry, sc, sc, sc, col); tag = ''; return true; }
      tag = 'near'; for (const [g, m] of hi) put(g, m, p.x, y, p.z, ry, sc, sc, sc, col);
      tag = 'far'; for (const [g, m] of lo) put(g, m, p.x, y, p.z, ry, sc, sc, sc, col); tag = ''; return true;
    };
    const face = (p, side) => Math.atan2(-side * p.f.rx, -side * p.f.rz) + (rnd() - 0.5) * 0.7;
    const exotic = BK.savanna || BK.volcano;
    if (RK && !tun && !exotic) {
      const RN = { desert: 6, canyon: 9, mountains: 8, pass: 8, forest: 3, snow: 5, coast: 5 }[key] || 0;
      for (let i = 0; i < RN; i++) {
        const s = rr(s0, s1); let side = rnd() < 0.5 ? -1 : 1;
        if (key === 'coast') side = -1;
        const big = rnd() < 0.55, d = big ? rr(10, 34) : rr(5, 30);
        if (key === 'pass' && big && side * (this.frame(s).cliff ?? 1) < 0) side = -side;
        const p = spot(s, side, d); if (!p || p.f.tun || p.f.br) continue;
        const ry = rnd() * 6.28;
        switch (key) {
          case 'desert': rock(pick(['namaqualand_boulder_02', 'namaqualand_boulder_05', 'coast_rocks_05']), p, ry, rr(0.8, 3.5), 0.15, false, d); break;
          case 'canyon': if (big) rock(pick(['namaqualand_cliff_01', 'mountainside', 'rock_face_01']), p, face(p, side), rr(10, 22), 0.4, false, d); else rock(pick(['namaqualand_boulder_02', 'namaqualand_boulder_05']), p, ry, rr(1, 4), 0.15, false, d); break;
          case 'mountains': case 'pass': if (big && p.h > 2) rock(pick(['mountainside', 'rock_face_01', 'rock_face_02', 'namaqualand_cliff_01']), p, face(p, side), rr(9, 20), 0.4, key === 'pass' && p.f.y + p.h > 280, d); else rock(pick(['rock_moss_set_01', 'namaqualand_boulder_05', 'namaqualand_boulder_02']), p, ry, rr(1, 3), 0.2, false, d); break;
          case 'forest': if (d < 10) break; rock(pick(['rock_moss_set_01', 'dead_tree_trunk_02', 'rock_moss_set_01']), p, ry, rr(0.8, 1.8), 0.15, false, d); break;
          case 'snow': rock(pick(['rock_face_01', 'rock_face_02', 'mountainside', 'rock_moss_set_01']), p, big ? face(p, side) : ry, big ? rr(6, 18) : rr(1, 3), 0.3, true, d); break;
          case 'coast': rock(pick(['coast_rocks_05', 'coast_rocks_05', 'namaqualand_boulder_02']), p, ry, rr(1.2, 4), 0.25, false, d); break;
        }
      }
    }
    if (exotic && !tun) this.decorExotic(group, BK, s0, s1, F, spot, put, tree, rock, pick, TK, RK);
    const dens = exotic ? 0 : BK.dens ?? ({ desert: 10, canyon: 8, mountains: 30, pass: 26, forest: 110, snow: 46, coast: 22 }[key] || 0);
    for (let i = 0; i < dens; i++) {
      const s = rr(s0, s1), side = rnd() < 0.5 ? -1 : 1, d = key === 'forest' ? 6 + Math.pow(rnd(), 1.5) * 134 : 8 + Math.pow(rnd(), 1.3) * 152, p = spot(s, side, d);
      if (!p || p.f.tun || p.f.br) continue;
      const ry = rnd() * 6.28;
      switch (key) {
        case 'desert': if (RK && rnd() < 0.35) { rock('quiver_tree_02', p, ry, rr(3, 6), 0.02, false, d); break; } if (rnd() < 0.6) put(P.cactus, M.cactus, p.x, p.y - 0.2, p.z, ry, rr(0.8, 1.4)); else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(0.6, 2.4)); break;
        case 'canyon': put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(0.8, 3.5), rr(0.6, 2.5)); break;
        case 'mountains': if (TK && p.h < 60 && rnd() < 0.8) tree(pick(['pineA', 'pineB', 'pineC']), false, p, ry, rr(0.75, 1.2), d); else if (!TK && p.h < 60 && rnd() < 0.7) { put(P.pine, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.5)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1); } else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(1, 4)); break;
        case 'forest': {
          if (d < 9) break;
          if (TK) {
            const r = rnd();
            if (r < 0.24) tree(pick(['pineA', 'pineC']), false, p, ry, rr(0.75, 1.15), d);
            else if (r < 0.62) tree(pick(['oakA', 'oakB', 'ash']), false, p, ry, rr(0.8, 1.2), d);
            else if (r < 0.72) tree('birch', false, p, ry, rr(0.8, 1.15), d);
            else if (r < 0.92) { if (d < LAT) tree('bush', false, p, ry, rr(0.8, 1.8), d); }
            else if (d > 30) this.house(put, p, side);
            break;
          }
          const r = rnd(); if (r < 0.5) { put(P.pine, M.leaf, p.x, p.y, p.z, ry, rr(0.9, 1.6)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1.1); }
          else if (r < 0.92) { put(P.crown, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.3)); put(P.trunk2, M.bark, p.x, p.y, p.z, 0, 1); }
          else if (d > 30) { put(P.house, M.house, p.x, p.y, p.z, p.f.h + (side > 0 ? 0 : Math.PI), 1); put(P.roof, M.roofRed, p.x, p.y, p.z, p.f.h, 1); }
          break;
        }
        case 'pass': if (side * (p.f.cliff ?? 1) < 0 && d < 14) break; if (TK) { if (p.f.y + p.h > 280) tree(pick(['pineA', 'pineC']), true, p, ry, rr(0.7, 1.1), d); else if (rnd() < 0.65) tree(pick(['pineA', 'pineB', 'pineC']), false, p, ry, rr(0.75, 1.15), d); else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(1, 3.5)); break; } if (p.f.y + p.h > 280) put(P.pineSnow, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.4)); else if (rnd() < 0.65) put(P.pine, M.leaf, p.x, p.y, p.z, ry, rr(0.8, 1.5)); else put(P.rock, M.rock, p.x, p.y, p.z, ry, rr(1, 3.5)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1); break;
        case 'snow': if (TK) { tree(pick(['pineA', 'pineB', 'pineC']), true, p, ry, rr(0.7, 1.15), d); break; } put(P.pineSnow, M.leaf, p.x, p.y, p.z, ry, rr(0.9, 1.7)); put(P.trunk, M.bark, p.x, p.y, p.z, 0, 1.1); break;
        case 'coast': if (BK.tropic) {   // тропики: густые пальмы с обеих сторон, кусты и раскидистые деревья — джунгли
            if (p.y < SEA_Y + 0.8 || (side < 0 && p.h < 0.3 && rnd() < 0.6)) break;   // в воде пальмы не растут
            const r = rnd(), sc = rr(0.85, 1.35);
            if (r < 0.75 || !TK) palm(p, ry, sc, d);
            else if (d < LAT) tree('bush', false, p, ry, rr(1, 2.2), d);
            break;
          }
          if (p.y < SEA_Y + 0.8) break;
          if (TK && d < LAT && rnd() < 0.3) { tree('bush', false, p, ry, rr(0.8, 1.6), d); break; } if (TK && side > 0 && d > 26 && rnd() < 0.18) { this.house(put, p, side); break; } if (side > 0 || p.h > 0.3) palm(p, ry, rr(0.9, 1.2), d); break;
      }
    }
    // острова в море: пальмы и деревья на суше вдали от дороги
    if (BK.tropic || BK.ocean) for (let i = 0; i < (BK.tropic ? 90 : 60); i++) {
      const s = rr(s0, s1), side = BK.ocean && rnd() < 0.5 ? 1 : -1, d = rr(BK.tropic ? 120 : 270, 620), p = spot(s, side, d);
      if (!p || p.f.tun || p.y < SEA_Y + 2) continue;
      const ry = rnd() * 6.28;
      palm(p, ry, rr(1, 1.5), d);
    }
    group.userData.near = []; group.userData.far = [];
    for (const { geo, mat, list, tag: tg, cols } of inst.values()) {
      const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((mm, i) => m.setMatrixAt(i, mm));
      if (cols) cols.forEach((c, i) => m.setColorAt(i, c));
      m.castShadow = tg !== 'imp' && tg !== 'far'; m.receiveShadow = true; m.computeBoundingSphere(); group.add(m);
      if (tg === 'near') group.userData.near.push(m); else if (tg === 'far') { group.userData.far.push(m); m.visible = false; }
    }
  }

  // саванна и вулкан: свой декор
  decorExotic(group, BK, s0, s1, F, spot, put, tree, rock, pick, TK, RK) {
    if (BK.savanna) {
      for (let i = 0; i < BK.dens; i++) {
        const s = rr(s0, s1), side = rnd() < 0.5 ? -1 : 1, d = 9 + Math.pow(rnd(), 1.35) * 300, p = spot(s, side, d); if (!p || p.f.br) continue;
        const ry = rnd() * 6.28, r = rnd();
        if (TK?.acaciaA && r < 0.6) tree(pick(['acaciaA', 'acaciaB', 'acaciaC']), false, p, ry, rr(0.8, 1.25), d);
        else if (TK?.baobabA && r < 0.72 && d > 24) tree(pick(['baobabA', 'baobabB']), false, p, ry, rr(0.8, 1.2), d);
        else if (TK && r < 0.88) { if (d < LAT) tree('bush', false, p, ry, rr(0.6, 1.3), d); }
        else if (RK) rock(pick(['namaqualand_boulder_02', 'namaqualand_boulder_05']), p, ry, rr(1.2, 4.5), 0.2, false, d);
      }
      // стада вдали: жирафы, слоны, зебры
      const AK = this.animalKit();
      for (let hh = 0; hh < 3; hh++) {
        if (rnd() < 0.45) continue;
        const s = rr(s0, s1), side = rnd() < 0.5 ? -1 : 1, d = rr(55, 340), kind = pick(['giraffe', 'elephant', 'zebra', 'zebra']), n = kind === 'elephant' ? 2 + Math.floor(rnd() * 4) : 3 + Math.floor(rnd() * 6), dir = rnd() * 6.28;
        for (let k = 0; k < n; k++) { const p = spot(s + rr(-22, 22), side, d + rr(-18, 18)); if (!p) continue; const sc = k === n - 1 && n > 2 ? 0.6 : rr(0.88, 1.1); for (const [g, m] of AK[kind]) put(g, m, p.x, p.y - 0.05, p.z, dir + rr(-0.6, 0.6), sc); }
      }
      return;
    }
    // вулкан: тёмные глыбы и скалы, сухие стволы, пар из трещин, дым и зарево над кратером
    const dark = new THREE.Color(0x4e4846);
    for (let i = 0; i < 26; i++) {
      const s = rr(s0, s1), side = rnd() < 0.5 ? -1 : 1, big = rnd() < 0.4, d = big ? rr(12, 60) : rr(5, 120), p = spot(s, side, d); if (!p || p.f.br) continue;
      const ry = rnd() * 6.28;
      if (big) rock(pick(['rock_face_01', 'mountainside', 'namaqualand_cliff_01']), p, Math.atan2(-side * p.f.rx, -side * p.f.rz) + (rnd() - 0.5) * 0.7, rr(6, 16), 0.4, false, d, dark);
      else if (rnd() < 0.12) rock('dead_tree_trunk_02', p, ry, rr(1.5, 3), 0.1, false, d, new THREE.Color(0x3a3634));
      else rock(pick(['namaqualand_boulder_02', 'namaqualand_boulder_05', 'coast_rocks_05']), p, ry, rr(0.7, 3.2), 0.2, false, d, dark);
    }
    const SM = this.smokeMats();
    for (let i = 0; i < 2; i++) { const s = rr(s0, s1), side = rnd() < 0.5 ? -1 : 1, d = rr(20, 90), p = spot(s, side, d); if (!p) continue;
      for (let k = 0; k < 3; k++) { const sp = new THREE.Sprite(SM.steam); const sc = rr(10, 16) * (1 + k * 0.7); sp.scale.set(sc, sc, 1); sp.position.set(p.x + k * 1.5, p.y + 2 + k * 5, p.z); sp.material.rotation = rnd() * 6; group.add(sp); } }
    const sc = this.coneS(s0);
    if (sc >= s0 && sc < s1) {
      const f = F(sc), u = ROAD.right + 640, x = f.x + f.rx * u, z = f.z + f.rz * u, y = f.y + this.landH(sc, 640, 1, f) - 20;
      const glow = new THREE.Sprite(SM.glow); glow.scale.set(190, 80, 1); glow.position.set(x, y + 18, z); group.add(glow);
      for (let k = 0; k < 11; k++) { const sp = new THREE.Sprite(k < 3 ? SM.ashHot : SM.ash), w = 110 + k * 38; sp.scale.set(w, w, 1); sp.position.set(x + k * k * 2.6, y + 60 + k * 62, z - k * k * 1.2); group.add(sp); }
    }
  }
  smokeMats() {
    if (this.sm) return this.sm;
    const tex = (inner, outer, soft) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      for (let k = 0; k < 7; k++) { const x = 40 + Math.random() * 48, y = 40 + Math.random() * 48, r = 24 + Math.random() * 30, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, inner); gr.addColorStop(soft, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const M = (map, o) => new THREE.SpriteMaterial({ map, depthWrite: false, fog: true, ...o });
    this.sm = { ash: M(tex('rgba(44,38,35,0.8)', 'rgba(44,38,35,0)', 0.35)), ashHot: M(tex('rgba(150,70,40,0.55)', 'rgba(90,50,40,0)', 0.3)),
      steam: M(tex('rgba(120,112,106,0.13)', 'rgba(120,112,106,0)', 0.05)), glow: M(tex('rgba(255,120,40,0.9)', 'rgba(255,60,10,0)', 0.1), { blending: THREE.AdditiveBlending, fog: false }) };
    return this.sm;
  }
  // животные саванны из простых форм (видны издалека): жираф, слон, зебра; морда — по +z
  animalKit() {
    if (this.ak) return this.ak;
    const cv = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    const spots = cv(256, 256, (g, W, H) => { g.fillStyle = '#e3c48a'; g.fillRect(0, 0, W, H); for (let i = 0; i < 46; i++) { const x = Math.random() * W, y = Math.random() * H, r = 9 + Math.random() * 13; g.fillStyle = `rgb(${120 + Math.random() * 30},${62 + Math.random() * 20},${26})`; g.beginPath(); for (let a = 0; a < 7; a++) { const q = a / 7 * 6.283, rr2 = r * (0.75 + Math.random() * 0.4); g.lineTo(x + Math.cos(q) * rr2, y + Math.sin(q) * rr2); } g.fill(); } });
    spots.repeat.set(3, 3);
    const stripes = cv(256, 128, (g, W, H) => { g.fillStyle = '#ece8e0'; g.fillRect(0, 0, W, H); g.fillStyle = '#1b1a1a'; for (let x = 0; x < W; x += 16) { g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, H * 0.3, x - 6, H * 0.7, x + 3, H); g.lineTo(x + 9, H); g.bezierCurveTo(x, H * 0.7, x + 12, H * 0.3, x + 7, 0); g.fill(); } });
    const skin = cv(128, 128, (g, W, H) => { g.fillStyle = '#7a726c'; g.fillRect(0, 0, W, H); for (let i = 0; i < 400; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '40,36,34' : '150,142,136'},0.35)`; g.beginPath(); const x = Math.random() * W, y = Math.random() * H; g.moveTo(x, y); g.lineTo(x + Math.random() * 14 - 7, y + Math.random() * 3); g.stroke(); } });
    const mat = (map, rough = 0.9) => { const m = new THREE.MeshStandardMaterial({ map, roughness: rough }); m.onBeforeCompile = sh => fogHook(sh); return m; };
    const X = (g, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(sx, sy, sz)));
    const sph = (...a) => X(new THREE.SphereGeometry(1, 14, 10), ...a), cyl = (r0, r1, h, x, y, z, rx = 0, rz = 0) => X(new THREE.CylinderGeometry(r1, r0, h, 8, 1), x, y, z, 1, 1, 1, rx, rz);
    const legs = (r, h, w, l) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => cyl(r, r * 0.8, h, a * w, h / 2, b * l));
    const giraffe = mergeGeometries([sph(0, 2.55, 0, 0.5, 0.62, 1.05), ...legs(0.09, 2.2, 0.3, 0.62), cyl(0.2, 0.12, 2.5, 0, 3.75, 0.95, 0.5), sph(0, 4.85, 1.55, 0.17, 0.2, 0.42, 0.25), cyl(0.04, 0.03, 0.9, 0, 2.3, -1.1, -0.35)]);
    const ele = mergeGeometries([sph(0, 2.05, 0, 1.15, 1.2, 1.75), ...legs(0.36, 1.45, 0.62, 0.95), sph(0, 2.45, 1.7, 0.75, 0.8, 0.7), sph(0.78, 2.45, 1.45, 0.08, 0.75, 0.62), sph(-0.78, 2.45, 1.45, 0.08, 0.75, 0.62),
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.25, 2.25), new THREE.Vector3(0, 1.4, 2.6), new THREE.Vector3(0, 0.45, 2.45), new THREE.Vector3(0, 0.25, 2.6)]), 10, 0.15, 6)]);
    const tusk = mergeGeometries([-1, 1].map(a => X(new THREE.ConeGeometry(0.07, 0.8, 6), a * 0.32, 1.65, 2.25, 1, 1, 1, 1.9)));
    const zebra = mergeGeometries([sph(0, 1.2, 0, 0.36, 0.45, 0.85), ...legs(0.06, 0.95, 0.2, 0.5), cyl(0.15, 0.1, 0.8, 0, 1.55, 0.78, 0.75), sph(0, 1.75, 1.12, 0.12, 0.14, 0.32, 0.6)]);
    for (const g of [giraffe, ele, tusk, zebra]) { g.computeBoundingSphere(); this.shared?.add?.(g); }
    return (this.ak = { giraffe: [[giraffe, mat(spots)]], elephant: [[ele, mat(skin, 0.95)], [tusk, mat(null, 0.5)]], zebra: [[zebra, mat(stripes)]] });
  }

  // ночной город: башни с уступами, межэтажными карнизами, витринами и козырьками на первом этаже,
  // техникой на крышах (кондиционеры, баки, антенны с красными огнями) и неоновыми вывесками
  facadeMats() {
    if (this.fm) return this.fm;
    this.fm = FACADES.map((f, i) => {
      const P = k => PHOTO['fac' + i + '_' + k];
      if (!P('d')) return null;
      const m = new THREE.MeshStandardMaterial({ map: P('d'), normalMap: P('n'), emissiveMap: P('e'), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.55, metalness: f.m ? 1 : 0.2, metalnessMap: P('m') || null, envMapIntensity: 1.1 });
      m.userData.tile = f.t;
      if (f.m) this.interior(m, f);
      return m;
    }).filter(Boolean);
    return this.fm;
  }
  // «interior mapping»: за каждым окном — виртуальная комната (стены, пол, потолок, мебель, шторы) с параллаксом.
  // Луч от камеры продолжается внутрь стены; маска стекла — карта металличности фасада, свет в комнате — по ночной карте окон.
  interior(m, f) {
    const U = { uGrid: { value: new THREE.Vector2(f.c, f.r) }, uRoom: { value: new THREE.Vector3(f.t / f.c, f.t / f.r, Math.max(3.5, f.t / f.c)) }, uNight: NIGHT };
    m.onBeforeCompile = sh => {
      fogHook(sh); Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vIWP; varying vec3 vIWN;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vIWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vIWN = normalize(mat3(modelMatrix) * normal);');
      const IFN = `uniform vec2 uGrid; uniform vec3 uRoom; uniform float uNight; varying vec3 vIWP; varying vec3 vIWN;
        float ih(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec3 roomCol(vec2 cell, vec3 T, vec3 B, out float lit) {
          float h = ih(cell), h2 = ih(cell + 7.3), h3 = ih(cell + 3.1);
          vec3 N = normalize(vIWN);
          vec3 V = normalize(vIWP - cameraPosition);
          vec3 d = vec3(dot(V, T) / uRoom.x, dot(V, B) / uRoom.y, max(dot(V, -N), 1e-3) / uRoom.z);
          vec2 fr = fract(vMapUv * uGrid); vec3 p = vec3(fr, 0.0);
          vec3 tt = (step(0.0, d) - p) / d; float t = min(min(tt.x, tt.y), tt.z); vec3 q = p + d * t;
          vec3 wall = mix(vec3(0.82, 0.76, 0.66), vec3(0.62, 0.72, 0.78), step(0.6, h)); wall = mix(wall, vec3(0.78, 0.62, 0.55), step(0.85, h2));
          vec3 c;
          if (t == tt.z) {                       
            c = wall;
            if (q.y < 0.3 && abs(q.x - 0.25 - h3 * 0.5) < 0.22) c = mix(vec3(0.25, 0.2, 0.18), vec3(0.35, 0.38, 0.45), h2) * (0.8 + 0.2 * step(0.22, q.y));
            if (q.y > 0.45 && q.y < 0.68 && abs(q.x - 0.7 + h * 0.4) < 0.1) c = vec3(0.5, 0.35 + h3 * 0.3, 0.3);
          } else if (t == tt.y) {
            if (d.y < 0.0) { c = mix(vec3(0.42, 0.28, 0.17), vec3(0.55, 0.5, 0.45), step(0.7, h3)); c *= 0.85 + 0.15 * step(0.5, fract(q.x * 6.0)); }   
            else c = vec3(0.9, 0.88, 0.84) * (1.0 + 2.5 * smoothstep(0.18, 0.0, length(q.xz - vec2(0.5)))); 
          } else { c = wall * 0.85; if (q.y < 0.45 && q.z > 0.45 && h2 > 0.5) c = vec3(0.3, 0.24, 0.2); }   
          c *= mix(0.55, 1.0, q.y) * (1.0 - q.z * 0.35);
          
          float cur = step(0.5, h3) * (1.0 - smoothstep(0.1, 0.16, min(fr.x, 1.0 - fr.x)));
          c = mix(c, mix(vec3(0.75, 0.68, 0.55), vec3(0.4, 0.45, 0.6), h) * 0.8, cur);
          lit = step(0.62, h2 * 0.6 + h * 0.4);
          return c;
        }
      `;
      sh.fragmentShader = sh.fragmentShader.replace('#include <uv_pars_fragment>', '#include <uv_pars_fragment>\n' + IFN)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          float glass = 0.0;
          #ifdef USE_METALNESSMAP
            glass = smoothstep(0.35, 0.7, texture2D(metalnessMap, vMetalnessMapUv).b);
          #endif`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 dp1 = dFdx(vIWP), dp2 = dFdy(vIWP); vec2 du1 = dFdx(vMapUv), du2 = dFdy(vMapUv);
          float det = du1.x * du2.y - du1.y * du2.x; det = abs(det) < 1e-12 ? 1e-12 : det;
          vec3 iT = normalize((dp1 * du2.y - dp2 * du1.y) / det + 1e-6), iB = normalize((dp2 * du1.x - dp1 * du2.x) / det + 1e-6);
          if (glass > 0.0) {
            float lit; vec3 rc = roomCol(floor(vMapUv * uGrid) + floor(vIWP.xz * 0.05) * 17.0, iT, iB, lit);
            float on = lit;
            float hc = ih(floor(vMapUv * uGrid) + 9.7);
            vec3 lamp = mix(vec3(0.85, 0.62, 0.38), vec3(0.75, 0.78, 0.8), step(0.7, hc));
            vec3 tv = vec3(0.12, 0.18, 0.35) * (0.7 + 0.3 * sin(vIWP.y + hc * 40.0)) * step(0.92, ih(floor(vMapUv * uGrid) + 2.2));
            vec3 light = mix(vec3(0.28, 0.3, 0.32), mix(vec3(0.012) + tv, lamp, on), uNight);
            vec3 fresnelV = normalize(vIWP - cameraPosition); float fr = pow(1.0 - abs(dot(fresnelV, normalize(vIWN))), 4.0);
            totalEmissiveRadiance = mix(totalEmissiveRadiance, rc * light * (1.0 - fr * 0.8), glass);
            diffuseColor.rgb *= mix(1.0, 0.25 + fr * 0.75, glass);
          }`);
    };
    m.customProgramCacheKey = () => 'facade-interior';
  }

  cityBlocks(group, s0, s1, F, add, glb) {
    const FM = this.facadeMats(), fboxes = FM.map(() => []), BK = this.bldKit(), BN = BK ? Object.keys(BK) : [];
    let lastB = '';
    // участок годится: не над рекой (тоннель под землёй строить не мешает)
    const ST = {}, shopRow = (W, f, fu, rot) => { const o = this.storefront(W, {}); for (const k in o) for (const g of o[k]) { g.rotateY(rot); (ST[k] || (ST[k] = [])).push(place(g, f, fu)); } };
    const okLot = (s, a, f) => ![F(s), f, F(s + a)].some(q => q.br || (q.tun && !q.off) || q.riv > 0);
    // на внутренней стороне поворота дуга короче — шаг больше, чтобы дома не налезали друг на друга
    const adv = (a, f, side, d) => Math.sign(f.k) === side ? a / Math.max(0.35, 1 - Math.abs(f.k) * d) : a;
    const boxes = [], roofs = [], signs = [], ledges = [], shops = [], dark = [], reds = [], balc = [], rails = [];
    const RESI = [1, 2, 3].filter(i => FM[i]), OFFI = FM.map((m, i) => i).filter(i => FM[i] && !RESI.includes(i));
    const place = (g, f, u, y = 0) => { g.rotateY(f.h); g.translate(f.x + f.rx * u, f.y + y, f.z + f.rz * u); return g.index ? g.toNonIndexed() : g; };
    let fi = -1, ox = 0, oy = 0;
    const tower = (lw, hgt, aw, y0) => {      // lw — поперёк дороги, aw — вдоль; окна в масштабе этажей
      const g = new THREE.BoxGeometry(lw, hgt, aw), uvs = g.attributes.uv, nrm = g.attributes.normal;
      const tw = fi >= 0 ? FM[fi].userData.tile : 16, th = fi >= 0 ? FM[fi].userData.tile : 40;
      for (let i = 0; i < uvs.count; i++) { const ax = Math.abs(nrm.getX(i)) > 0.5 ? aw : lw; uvs.setXY(i, uvs.getX(i) * ax / tw + ox, uvs.getY(i) * hgt / th + oy); }
      g.translate(0, y0 + hgt / 2, 0); return g;
    };
    for (const side of [-1, 1]) {
      let s = s0 + rr(0, 10);
      while (s < s1) {
        // настоящие здания из GLB — примерно каждое второе место в квартале
        if (BN.length && rnd() < 0.5) {
          let n = BN[Math.floor(rnd() * BN.length)]; if (n === lastB) n = BN[(BN.indexOf(n) + 1) % BN.length]; lastB = n;
          const b = BK[n], k = Math.floor(rnd() * 4), sc = rr(0.92, 1.08), swap = k % 2 === 1;
          const bl = (swap ? b.size.z : b.size.x) * sc, ba = (swap ? b.size.x : b.size.z) * sc, off = rr(14, 30);
          const f = F(s + ba / 2), edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * (off + bl / 2);
          if (okLot(s, ba, f)) { glb(b, f.x + f.rx * u, f.y - (f.off || 0) - 0.25, f.z + f.rz * u, f.h + k * Math.PI / 2, sc);
            if (rnd() < 0.75) shopRow(Math.min(ba * 0.85, 40), Object.assign({}, f, { y: f.y - (f.off || 0) }), u - side * (bl / 2 - 0.3), side > 0 ? Math.PI / 2 : -Math.PI / 2); }
          s += adv(ba + rr(6, 16), f, side, off + bl); continue;
        }
        const aw = rr(18, 40), lw = rr(18, 34), hgt = rnd() < 0.15 ? rr(110, 190) : rr(24, 90), off = rr(16, 40);
        const f0 = F(s + aw / 2), f = Object.assign({}, f0, { y: f0.y - (f0.off || 0) }), edge = side > 0 ? ROAD.right : ROAD.left, u = edge + side * (off + lw / 2);
        const resi = RESI.length && rnd() < 0.5;    // жилая высотка: «жилой» фасад и балконы на каждом этаже
        if (okLot(s, aw, f0)) {
          const tiered = hgt > 60 && rnd() < 0.65, h1 = tiered ? hgt * rr(0.5, 0.72) : hgt;
          fi = FM.length ? (resi ? RESI[Math.floor(rnd() * RESI.length)] : OFFI[Math.floor(rnd() * OFFI.length)]) : -1; ox = Math.floor(rnd() * 8) / 8; oy = Math.floor(rnd() * 4) / 4;
          const B = fi >= 0 ? fboxes[fi] : boxes;
          B.push(place(tower(lw, h1 + 0.3, aw, -0.3), f, u));
          let top = h1, tw = lw, ta = aw;
          if (tiered) {
            tw = lw * rr(0.55, 0.8); ta = aw * rr(0.55, 0.8);
            ledges.push(place(new THREE.BoxGeometry(lw + 0.6, 0.9, aw + 0.6).translate(0, h1 + 0.45, 0), f, u));
            B.push(place(tower(tw, hgt - h1, ta, h1 + 0.9), f, u)); top = hgt + 0.9;
          }
          if (resi && fi >= 0) {
            // балконы по рядам окон фасада (ряд = tile / rows метров), сплошной лентой вдоль длинных сторон, со стеклянным ограждением
            const F0 = FACADES[fi], rowH = F0.t / F0.r;
            for (let y = (Math.ceil((6 / F0.t + oy) * F0.r) / F0.r - oy) * F0.t; y < h1 - 3; y += rowH) {
              for (const sx of [-1, 1]) {
                balc.push(place(new THREE.BoxGeometry(1.6, 0.3, aw - 1.2).translate(sx * (lw / 2 + 0.8), y, 0), f, u));
                rails.push(place(new THREE.BoxGeometry(0.05, 1.05, aw - 1.2).translate(sx * (lw / 2 + 1.57), y + 0.66, 0), f, u));
              }
              if (Math.round(y / rowH) % 2 === 0) for (const sx of [-1, 1]) for (const sz of [-1, 1]) dark.push(place(new THREE.BoxGeometry(1.6, rowH - 0.2, 0.18).translate(sx * (lw / 2 + 0.8), y + rowH / 2, sz * (aw / 2 - 0.7)), f, u));   // боковые стенки лоджий
            }
          } else {
          // межэтажные карнизы
          const every = rr(14, 26);
          for (let y = 6 + every; y < h1 - 4; y += every) ledges.push(place(new THREE.BoxGeometry(lw + 0.5, 0.35, aw + 0.5).translate(0, y, 0), f, u));
          }
          ledges.push(place(new THREE.BoxGeometry(tw + 0.9, 1.0, ta + 0.9).translate(0, top + 0.5, 0), f, u));
          // крыша: парапет, кондиционеры, бак, антенна
          roofs.push(place(new THREE.BoxGeometry(tw * rr(0.3, 0.55), rr(2, 5), ta * rr(0.3, 0.55)).translate(rr(-2, 2), top + 2, rr(-2, 2)), f, u));
          for (let k = 0, n = 2 + Math.floor(rnd() * 4); k < n; k++) dark.push(place(new THREE.BoxGeometry(rr(1.5, 3), rr(1, 1.8), rr(1.5, 3)).translate(rr(-tw / 2 + 2, tw / 2 - 2), top + 1.5, rr(-ta / 2 + 2, ta / 2 - 2)), f, u));
          if (rnd() < 0.35) { const x = rr(-tw / 3, tw / 3), z = rr(-ta / 3, ta / 3); dark.push(place(new THREE.CylinderGeometry(1.8, 1.8, 3.2, 12).translate(x, top + 4.4, z), f, u)); for (const a of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) dark.push(place(new THREE.BoxGeometry(0.2, 2.8, 0.2).translate(x + a[0] * 1.2, top + 1.6, z + a[1] * 1.2), f, u)); }
          if (hgt > 90) { const mh = rr(10, 26); dark.push(place(new THREE.CylinderGeometry(0.18, 0.35, mh, 6).translate(0, top + 1 + mh / 2, 0), f, u)); reds.push(place(new THREE.SphereGeometry(0.55, 8, 6).translate(0, top + 1.2 + mh, 0), f, u)); }
          // первый этаж к дороге: витрины и козырёк
          const fu = u - side * (lw / 2 + 0.06), rot = side > 0 ? Math.PI / 2 : -Math.PI / 2;   // локальная +x после поворота — влево от дороги
          shopRow(aw * 0.94, f, fu, rot);
          if (rnd() < 0.55) {            // неоновая вывеска на фасаде к дороге
            const k = Math.floor(rnd() * 8), sw = Math.min(aw * 0.8, 14), sg = new THREE.PlaneGeometry(sw, sw / 4), uv = sg.attributes.uv, u0 = (k % 2) / 2, v0 = 1 - (Math.floor(k / 2) + 1) / 4;
            for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / 2, v0 + uv.getY(i) / 4);
            sg.rotateY(rot); sg.translate(0, rr(8, Math.min(h1 - 4, 30)), 0); signs.push(place(sg, f, u - side * (lw / 2 + 0.25)));
          }
        }
        s += adv(aw + rr(4, 14), f0, side, off + lw);
      }
    }
    if (balc.length) add(mergeGeometries(balc), this.M.balc || (this.M.balc = new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.8, map: TEX.noise, emissive: 0x8a6c4c, emissiveIntensity: 0 })));
    if (rails.length) add(mergeGeometries(rails), this.M.balcGlass || (this.M.balcGlass = new THREE.MeshStandardMaterial({ color: 0x8fa4b4, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.45, depthWrite: false, envMapIntensity: 1.3 })), false);
    if (boxes.length) add(mergeGeometries(boxes), this.M.facade);
    fboxes.forEach((b, i) => { if (b.length) add(mergeGeometries(b), FM[i]); });
    if (roofs.length) add(mergeGeometries(roofs), this.M.roof);
    if (ledges.length) add(mergeGeometries(ledges), this.M.ledge);
    if (dark.length) add(mergeGeometries(dark), this.M.hDark);
    const SM = { clad: this.M.stClad, frame: this.M.stFrame, int: this.M.stInt, light: this.M.stLight, sign: this.M.stSign, awn: this.M.stAwn, glass: this.M.stGlass };
    for (const k in ST) if (ST[k].length) { const m = add(mergeGeometries(ST[k]), SM[k], k === 'clad' || k === 'awn'); if (k === 'glass') m.renderOrder = 2; }
    if (reds.length) add(mergeGeometries(reds), this.M.redLight, false);
    if (signs.length) { const m = add(mergeGeometries(signs), this.M.neon, false); m.renderOrder = 3; }
  }

  update(sPlayer) {
    this.extend(sPlayer + AHEAD + 300);
    const c0 = Math.floor((sPlayer - BEHIND) / CH), c1 = Math.floor((sPlayer + AHEAD) / CH);
    for (const [ci, g] of this.chunks) if (ci < c0 || ci > c1) { this.scene.remove(g); g.traverse(o => { if (o.isInstancedMesh) o.dispose();   // буферы матриц экземпляров на GPU (иначе память копится и iPad теряет WebGL)
      if (o.geometry && !o.isSprite && o.geometry !== this.catGeo && !this.shared.has(o.geometry) && !Object.values(this.proto).includes(o.geometry)) o.geometry.dispose(); }); this.chunks.delete(ci); }
    // уровень детализации деревьев: полные модели только в ближних кусках
    for (const [ci, g] of this.chunks) {
      const near = Math.abs(ci * CH + CH / 2 - sPlayer) < this.lodNear, u = g.userData;
      if (u.lod !== near && u.near) { u.lod = near; for (const m of u.near) m.visible = near; for (const m of u.far) m.visible = !near; }
    }
    let built = 0;
    for (let ci = Math.max(0, c0); ci <= c1 && built < (this.burst || 1); ci++) if (!this.chunks.has(ci)) {
      const g = this.buildChunk(ci); this.chunks.set(ci, g); built++;
      // шейдеры новых материалов компилируются в фоне (KHR_parallel_shader_compile) — кусок появляется, когда готов, без рывка
      if (this.burst > 1 || !this.renderer?.compileAsync) this.scene.add(g);
      else this.renderer.compileAsync(g, this.camera, this.scene).catch(() => {}).then(() => { if (this.chunks.get(ci) === g) this.scene.add(g); });
    }
    return built;
  }
  // мгновенно построить всё вокруг (старт заезда)
  prime(s) { this.burst = 2; for (let i = 0; i < 40; i++) if (!this.update(s)) break; this.burst = 1; }
}
