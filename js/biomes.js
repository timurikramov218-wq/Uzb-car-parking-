import * as THREE from 'three';

// Биомы трассы. Для каждого: свет и небо, туман, цвета земли, как гнётся дорога и что стоит по сторонам.
// sun: высота и азимут солнца в градусах; night: ночь — светятся окна, фонари, фары.
export const BIOMES = {
  city: {
    name: 'Ночной город', night: true, sun: [-8, 200], sunColor: 0x9fb4ff, sunI: 0.25, hemi: [0x2a3560, 0x0b0c12, 0.35],
    fog: [0x0a0e1c, 160, 1100], sky: { turbidity: 2, rayleigh: 0.2 }, exposure: 0.9, bloom: 0.7,
    ground: [0x2b2d33, 0x23252b, 0x1d1f24], wet: 0.22, curve: 0.0035, grade: 0.015, traffic: 1.3, lamps: 28, rails: true,
  },
  desert: {
    name: 'Пустыня', night: false, sun: [11, 250], sunColor: 0xffc58a, sunI: 3.2, hemi: [0xffe0b8, 0x8a6a45, 0.7],
    fog: [0xe8c7a0, 250, 2600], sky: { turbidity: 8, rayleigh: 1.6 }, exposure: 0.85, bloom: 0.25,
    ground: [0xd9b585, 0xc99a63, 0xe2c494], wet: 0.85, curve: 0.0012, grade: 0.012, traffic: 0.7, lamps: 0, rails: false,
  },
  canyon: {
    name: 'Каньон', night: false, sun: [24, 210], sunColor: 0xffd7a8, sunI: 3.0, hemi: [0xffd9b5, 0x7a3e22, 0.65],
    fog: [0xdba57e, 220, 2200], sky: { turbidity: 6, rayleigh: 1.2 }, exposure: 0.85, bloom: 0.2,
    ground: [0xb4552e, 0x8e3f22, 0xcf7a46], wet: 0.85, curve: 0.004, grade: 0.03, traffic: 0.8, lamps: 0, rails: true,
  },
  mountains: {
    name: 'Горы и тоннели', night: false, sun: [42, 160], sunColor: 0xfff4e2, sunI: 3.4, hemi: [0xcfe3ff, 0x4d5446, 0.75],
    fog: [0xb9cde0, 260, 2400], sky: { turbidity: 2.5, rayleigh: 0.9 }, exposure: 0.8, bloom: 0.2,
    ground: [0x5f6b4a, 0x6e6a63, 0x8a867e], wet: 0.8, curve: 0.006, grade: 0.045, traffic: 0.9, lamps: 0, rails: true, tunnels: true,
  },
  forest: {
    name: 'Лес и поля', night: false, sun: [22, 120], sunColor: 0xfff0d2, sunI: 3.0, hemi: [0xd8ecff, 0x46603a, 0.8],
    fog: [0xc6d8e4, 200, 2000], sky: { turbidity: 3.5, rayleigh: 1.3 }, exposure: 0.85, bloom: 0.2,
    ground: [0x4f7a33, 0x6d8f3c, 0x9a9a4a], wet: 0.8, curve: 0.003, grade: 0.02, traffic: 1.0, lamps: 0, rails: true,
  },
  snow: {
    name: 'Заснеженный перевал', night: false, sun: [16, 150], sunColor: 0xeef3ff, sunI: 2.4, hemi: [0xe8f0ff, 0x9aa6b8, 0.9],
    fog: [0xdfe7f0, 150, 1400], sky: { turbidity: 4, rayleigh: 0.6 }, exposure: 0.8, bloom: 0.25,
    ground: [0xf2f5fa, 0xe3e9f2, 0xc8d2de], wet: 0.5, curve: 0.004, grade: 0.03, traffic: 0.7, lamps: 0, rails: true, snowfall: true,
  },
  coast: {
    name: 'Побережье на закате', night: false, sun: [5, 275], sunColor: 0xffa060, sunI: 2.6, hemi: [0xffc7a0, 0x3a4a60, 0.7],
    fog: [0xf0a27a, 260, 2600], sky: { turbidity: 9, rayleigh: 2.4 }, exposure: 0.85, bloom: 0.45,
    ground: [0xd8c39b, 0x7f9a52, 0xc9b28a], wet: 0.6, curve: 0.0025, grade: 0.01, traffic: 0.9, lamps: 22, rails: true, sea: true,
  },
};
export const ORDER = ['city', 'desert', 'canyon', 'mountains', 'forest', 'snow', 'coast'];
export const BIOME_LEN = 2400, BLEND = 320;          // длина биома и зона перехода, м

// какой биом на расстоянии s и доля перехода к следующему
export function biomeAt(s, order) {
  const i = Math.floor(s / BIOME_LEN), f = s - i * BIOME_LEN;
  const a = order[i % order.length], b = order[(i + 1) % order.length];
  const t = f > BIOME_LEN - BLEND ? (f - (BIOME_LEN - BLEND)) / BLEND : 0;
  return { a, b, t: t * t * (3 - 2 * t), index: i };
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
    night: mixN(A.night ? 1 : 0, B.night ? 1 : 0, t), wet: mixN(A.wet, B.wet, t), snow: mixN(A.snowfall ? 1 : 0, B.snowfall ? 1 : 0, t),
    name: t > 0.5 ? B.name : A.name, key: t > 0.5 ? b : a,
  };
}
