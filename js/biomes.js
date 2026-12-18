import * as THREE from 'three';

// Биомы трассы. Для каждого: свет и небо, туман, цвета земли, как гнётся дорога и что стоит по сторонам.
// sun: высота и азимут солнца в градусах; night: ночь — светятся окна, фонари, фары.
export const BIOMES = {
  city: {
    name: 'Ночной город', clouds: [0.55, 0.2], pollution: 0x2a170a, night: true, sun: [-8, 200], sunColor: 0x9fb4ff, sunI: 0.25, hemi: [0x3c4c80, 0x2a2018, 0.75],
    fog: [0x0a0e1c, 160, 1100], sky: { turbidity: 2, rayleigh: 0.2 }, exposure: 0.9, bloom: 0.7,
    ground: [0x2b2d33, 0x23252b, 0x1d1f24], wet: 0.22, curve: 0.006, grade: 0.015, traffic: 1.3, lamps: 28, rails: true, wind: true, works: true,
  },
  desert: {
    name: 'Пустыня', clouds: [0.12, 0.45], night: false, sun: [11, 250], sunColor: 0xffc58a, sunI: 3.2, hemi: [0xffe0b8, 0x8a6a45, 0.7],
    fog: [0xe8c7a0, 250, 2600], sky: { turbidity: 8, rayleigh: 1.6 }, exposure: 0.85, bloom: 0.25,
    ground: [0xd9b585, 0xc99a63, 0xe2c494], wet: 0.85, curve: 0.0012, grade: 0.012, traffic: 0.7, lamps: 0, rails: false,
  },
  canyon: {
    name: 'Каньон', clouds: [0.3, 0.35], night: false, sun: [24, 210], sunColor: 0xffd7a8, sunI: 3.0, hemi: [0xffd9b5, 0x7a3e22, 0.65],
    fog: [0xdba57e, 220, 2200], sky: { turbidity: 6, rayleigh: 1.2 }, exposure: 0.85, bloom: 0.2,
    ground: [0xb4552e, 0x8e3f22, 0xcf7a46], wet: 0.85, curve: 0.004, grade: 0.03, traffic: 0.8, lamps: 0, rails: true,
  },
  mountains: {
    name: 'Горы и тоннели', clouds: [0.5, 0.3], night: false, sun: [42, 160], sunColor: 0xfff4e2, sunI: 3.4, hemi: [0xcfe3ff, 0x4d5446, 0.75],
    fog: [0xb9cde0, 260, 2400], sky: { turbidity: 2.5, rayleigh: 0.9 }, exposure: 0.8, bloom: 0.2,
    ground: [0x5f6b4a, 0x6e6a63, 0x8a867e], wet: 0.8, curve: 0.006, grade: 0.045, traffic: 0.9, lamps: 0, rails: true, tunnels: true,
  },
  pass: {
    name: 'Горный перевал', clouds: [0.45, 0.4], night: false, sun: [34, 190], sunColor: 0xfff2dc, sunI: 3.3, hemi: [0xd4e6ff, 0x55604c, 0.75],
    fog: [0xc4d6e8, 320, 3200], sky: { turbidity: 2.2, rayleigh: 0.8 }, exposure: 0.8, bloom: 0.2,
    ground: [0x5d6a48, 0x6f6b64, 0x8c877f], wet: 0.8, curve: 0.011, grade: 0.05, maxGrade: 0.09, traffic: 0.75, lamps: 0, rails: true, pass: true, len: 5200,
  },
  forest: {
    name: 'Лес и поля', clouds: [0.42, 0.25], night: false, sun: [22, 120], sunColor: 0xfff0d2, sunI: 3.0, hemi: [0xd8ecff, 0x46603a, 0.8],
    fog: [0xc6d8e4, 200, 2000], sky: { turbidity: 3.5, rayleigh: 1.3 }, exposure: 0.85, bloom: 0.2,
    ground: [0x4f7a33, 0x6d8f3c, 0x9a9a4a], wet: 0.8, curve: 0.003, grade: 0.02, traffic: 1.0, lamps: 0, rails: true,
  },
  snow: {
    name: 'Заснеженный перевал', clouds: [0.78, 0.2], night: false, sun: [16, 150], sunColor: 0xeef3ff, sunI: 2.4, hemi: [0xe8f0ff, 0x9aa6b8, 0.9],
    fog: [0xdfe7f0, 150, 1400], sky: { turbidity: 4, rayleigh: 0.6 }, exposure: 0.8, bloom: 0.25,
    ground: [0xf2f5fa, 0xe3e9f2, 0xc8d2de], wet: 0.5, curve: 0.004, grade: 0.03, traffic: 0.7, lamps: 0, rails: true, snowfall: true,
  },
  coast: {
    name: 'Побережье на закате', clouds: [0.38, 0.6], night: false, sun: [5, 275], sunColor: 0xffa060, sunI: 2.6, hemi: [0xffc7a0, 0x3a4a60, 0.7],
    fog: [0xf0a27a, 260, 2600], sky: { turbidity: 4, rayleigh: 2.4 }, exposure: 0.76, bloom: 0.3,   // солнце низко в кадре — меньше дымки-ореола и свечения
    ground: [0xd8c39b, 0x7f9a52, 0xc9b28a], wet: 0.6, curve: 0.0025, grade: 0.01, traffic: 0.9, lamps: 22, rails: true, sea: true,
  },
  // новые биомы: рельеф и растительность берут у «родственного» (like), свои — свет, небо, слои земли (gl), густота (dens)
  nightway: {
    name: 'Ночная трасса', like: 'forest', dens: 34, clouds: [0.4, 0.2], pollution: 0x1a120a, night: true, sun: [-10, 220], sunColor: 0x9fb4ff, sunI: 0.25, hemi: [0x3a4a78, 0x201e18, 0.7],
    fog: [0x0b1020, 180, 1500], sky: { turbidity: 2, rayleigh: 0.2 }, exposure: 0.9, bloom: 0.6,
    ground: [0x2f3a26, 0x3a4228, 0x4a4a3a], wet: 0.3, curve: 0.003, grade: 0.015, traffic: 1.1, lamps: 30, rails: true,
  },
  steppe: {
    name: 'Степь', like: 'forest', dens: 12, gl: ['dryground', 'grass', 'sand', 'rocks'], tint: 0xf0d8a8, clouds: [0.22, 0.55], night: false, sun: [46, 140], sunColor: 0xfff1d8, sunI: 3.4, hemi: [0xd6e6ff, 0x7a6a40, 0.75],
    fog: [0xd9d2bf, 300, 3000], sky: { turbidity: 4, rayleigh: 1.1 }, exposure: 0.82, bloom: 0.2,
    ground: [0xc9b06a, 0xb59a55, 0xd8c48a], wet: 0.85, curve: 0.0015, grade: 0.012, traffic: 0.8, lamps: 0, rails: false,
  },
  autumn: {
    name: 'Осенний лес', like: 'forest', autumn: true, dens: 120, tint: 0xe8c49a, clouds: [0.5, 0.35], night: false, sun: [17, 235], sunColor: 0xffd2a0, sunI: 2.8, hemi: [0xe0d6c8, 0x5a4430, 0.75],
    fog: [0xd8c2a8, 180, 1900], sky: { turbidity: 5, rayleigh: 1.4 }, exposure: 0.84, bloom: 0.25,
    ground: [0x8a6a35, 0x9a7a40, 0x7a6a45], wet: 0.7, curve: 0.0045, grade: 0.025, traffic: 0.9, lamps: 0, rails: true,
  },
  rain: {
    name: 'Ливень', like: 'forest', rain: true, dens: 70, tint: 0xb8c0b0, clouds: [0.97, 0.1], night: false, sun: [30, 200], sunColor: 0xc8d4e0, sunI: 0.3, hemi: [0x9aa8b8, 0x3a4038, 1.15],
    fog: [0x7d8893, 90, 1100], sky: { turbidity: 6, rayleigh: 0.5 }, exposure: 0.9, bloom: 0.22,
    ground: [0x4a6a33, 0x5d7a3c, 0x7a7a4a], wet: 1.0, curve: 0.004, grade: 0.02, traffic: 0.9, lamps: 0, rails: true,
  },
  cityday: {
    name: 'Дневной город', like: 'city', clouds: [0.4, 0.3], night: false, sun: [40, 150], sunColor: 0xfff2dc, sunI: 3.3, hemi: [0xd6e6ff, 0x5a5650, 0.8],
    fog: [0xbfcad6, 260, 2300], sky: { turbidity: 3, rayleigh: 1.1 }, exposure: 0.82, bloom: 0.22,
    ground: [0x2b2d33, 0x23252b, 0x1d1f24], wet: 0.8, curve: 0.006, grade: 0.015, traffic: 1.3, lamps: 28, rails: true, wind: true, works: true,
  },
  tropics: {
    name: 'Тропики', like: 'coast', tropic: true, dens: 120, tint: 0xd2efb0, clouds: [0.45, 0.25], night: false, sun: [55, 200], sunColor: 0xfff4dc, sunI: 3.5, hemi: [0xcfeaff, 0x3f6a38, 0.85],
    fog: [0xbfe2ea, 280, 2800], sky: { turbidity: 3, rayleigh: 1.1 }, exposure: 0.82, bloom: 0.22,
    ground: [0x3f8a2e, 0x5fa33a, 0xe8dcb0], wet: 0.75, curve: 0.003, grade: 0.012, traffic: 0.9, lamps: 0, rails: true, sea: true, seaColor: 0x0a5a8c,
  },
  ocean: {
    name: 'Мост через океан', like: 'coast', ocean: true, dens: 6, clouds: [0.35, 0.5], night: false, sun: [26, 235], sunColor: 0xfff0d8, sunI: 3.2, hemi: [0xcfe2ff, 0x2f4a66, 0.8],
    fog: [0x9dbdd8, 400, 4200], sky: { turbidity: 2.2, rayleigh: 1.3 }, exposure: 0.82, bloom: 0.22,
    ground: [0xd8c39b, 0x7f9a52, 0xc9b28a], wet: 0.6, curve: 0.0016, grade: 0.008, traffic: 1.0, lamps: 36, rails: true, sea: true, seaColor: 0x0b3a62, len: 3200,
  },
  savanna: {
    name: 'Саванна на закате', like: 'forest', savanna: true, dens: 52, gl: ['dryground', 'grass', 'redsoil', 'rocks'], tint: 0xf4d494, clouds: [0.3, 0.65], night: false, sun: [7, 255], sunColor: 0xff9448, sunI: 2.4, hemi: [0xffc08c, 0x6a4626, 0.78],
    fog: [0xeba673, 320, 3400], sky: { turbidity: 7, rayleigh: 2.6 }, exposure: 0.78, bloom: 0.3,
    ground: [0xb88a4a, 0xa87a3a, 0x9a5a30], wet: 0.85, curve: 0.0018, grade: 0.008, traffic: 0.7, lamps: 0, rails: false,
  },
  volcano: {
    name: 'Вулкан', like: 'canyon', volcano: true, gl: ['rocks', 'cliff', 'rockface', 'rockface'], tint: 0x6a625e, clouds: [0.9, 0.12], pollution: 0x2a0e04, night: false, sun: [3, 225], sunColor: 0xff6a38, sunI: 1.5, hemi: [0xa47c6a, 0x3a1a10, 0.72],
    fog: [0x5e4036, 160, 2000], sky: { turbidity: 10, rayleigh: 0.9 }, exposure: 0.95, bloom: 0.5,
    ground: [0x2a2624, 0x3a3430, 0x1e1a18], wet: 0.7, curve: 0.0022, grade: 0.025, traffic: 0.6, lamps: 0, rails: true, len: 2800,
  },
  // открытый мир (не входит в ORDER): Альпы, ясный летний день
  yas: {
    name: 'Яс-Марина', like: 'coast', clouds: [0.12, 0.45], night: false, sun: [5, 252], sunColor: 0xff8f52, sunI: 2.3, hemi: [0xb4b6e8, 0x5c4a3c, 0.9],
    fog: [0xe0a888, 650, 5200], sky: { turbidity: 5.5, rayleigh: 2.3 }, exposure: 0.82, bloom: 0.38, gl: ['sand', 'dryground', 'concrete', 'rocks'], tint: 0xe8d0a8,
    ground: [0xc8a878, 0xb89868, 0xa88858], wet: 0, seaColor: 0x1d6a78, traffic: 0, lamps: 0, rails: false,
  },
  // гоночные трассы днём: ясное небо, мягкое солнце, зелёная трава вокруг
  trkday: {
    name: 'Гоночная трасса', like: 'coast', clouds: [0.25, 0.4], night: false, sun: [48, 200], sunColor: 0xfff2de, sunI: 3.3, hemi: [0xcfe4ff, 0x56603e, 0.85],
    fog: [0xc4d8ea, 700, 5400], sky: { turbidity: 2.4, rayleigh: 1.3 }, exposure: 0.84, bloom: 0.2, gl: ['grass', 'dryground', 'concrete', 'rocks'], tint: 0xd2ebb0,
    ground: [0x7f9a52, 0x8a9a5a, 0x6f8a48], wet: 0, seaColor: 0x2a8796, traffic: 0, lamps: 0, rails: false,
  },
  world: {
    name: 'Альпы', like: 'coast', clouds: [0.3, 0.42], night: false, sun: [40, 215], sunColor: 0xfff4e2, sunI: 3.4, hemi: [0xd4e8ff, 0x4f5a3a, 0.85],
    fog: [0xc6d9ea, 700, 5200], sky: { turbidity: 2.2, rayleigh: 1.25 }, exposure: 0.84, bloom: 0.2, gl: ['grass', 'grassrock', 'snow', 'rocks'], tint: 0xd2ebb0,
    ground: [0xd8c39b, 0x7f9a52, 0xc9b28a], wet: 0.7, traffic: 0, lamps: 0, rails: false, sea: true, seaColor: 0x2a8796,
  },
};
export const ORDER = ['city', 'nightway', 'desert', 'savanna', 'canyon', 'volcano', 'steppe', 'mountains', 'pass', 'autumn', 'forest', 'rain', 'snow', 'cityday', 'coast', 'tropics', 'ocean'];
export const baseKey = k => BIOMES[k]?.like || k;
export const BIOME_LEN = 2400, BLEND = 320;          // обычная длина биома и зона перехода, м
export const blen = k => (BIOMES[k]?.len || BIOME_LEN);

// какой биом на расстоянии s, доля перехода к следующему и где внутри биома (f — метры от начала)
export function biomeAt(s, order) {
  const cyc = order.reduce((a, k) => a + blen(k), 0), loop = Math.floor(s / cyc);
  let r = s - loop * cyc, i = 0;
  while (r >= blen(order[i])) { r -= blen(order[i]); i++; }
  const a = order[i], b = order[(i + 1) % order.length], L = blen(a);
  const t = r > L - BLEND ? (r - (L - BLEND)) / BLEND : 0;
  return { a, b, t: t * t * (3 - 2 * t), index: loop * order.length + i, f: r, L, start: s - r };
}

// смешанные параметры освещения в точке трассы
const ca = new THREE.Color(), cb = new THREE.Color();
const mixC = (x, y, t) => ca.setHex(x).lerp(cb.setHex(y), t).getHex();
const mixN = (x, y, t) => x + (y - x) * t;
export function lightingAt(s, order) {
  const { a, b, t } = biomeAt(s, order), A = BIOMES[a], B = BIOMES[b];
  return {
    sunEl: mixN(A.sun[0], B.sun[0], t), sunAz: mixN(A.sun[1], B.sun[1], t), sunColor: mixC(A.sunColor, B.sunColor, t), sunI: mixN(A.sunI, B.sunI, t),
    hemiSky: mixC(A.hemi[0], B.hemi[0], t), hemiGround: mixC(A.hemi[1], B.hemi[1], t), hemiI: mixN(A.hemi[2], B.hemi[2], t),
    fogColor: mixC(A.fog[0], B.fog[0], t), fogNear: mixN(A.fog[1], B.fog[1], t), fogFar: mixN(A.fog[2], B.fog[2], t),
    turbidity: mixN(A.sky.turbidity, B.sky.turbidity, t), rayleigh: mixN(A.sky.rayleigh, B.sky.rayleigh, t),
    exposure: mixN(A.exposure, B.exposure, t), bloom: mixN(A.bloom, B.bloom, t),
    night: mixN(A.night ? 1 : 0, B.night ? 1 : 0, t), wet: mixN(A.wet, B.wet, t), snow: mixN(A.snowfall ? 1 : 0, B.snowfall ? 1 : 0, t), rain: mixN(A.rain ? 1 : 0, B.rain ? 1 : 0, t),
    cover: mixN(A.clouds[0], B.clouds[0], t), cirrus: mixN(A.clouds[1], B.clouds[1], t), pollution: mixC(A.pollution || 0, B.pollution || 0, t),
    name: t > 0.5 ? B.name : A.name, key: t > 0.5 ? b : a,
  };
}
