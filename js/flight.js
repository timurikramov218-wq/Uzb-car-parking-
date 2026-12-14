// Полёт машины после сильного удара: твёрдый ящик (Ш×В×Д) с центром масс посередине.
// Высота над дорогой, тангаж/крен/рыскание и их скорости; гравитация, отскок от асфальта, трение,
// машина заваливается на ближайшую устойчивую сторону — на колёса или на крышу.
import * as THREE from 'three';

export function launch(o, vh, wp, wr, wy = 0) {
  const F = o.fly || (o.fly = { h: 0, vh: 0, pitch: 0, roll: 0, yaw: 0, wp: 0, wr: 0, wy: 0, ground: false, rest: 0 });
  F.vh = Math.max(F.vh, vh); F.wp += wp; F.wr += wr; F.wy += wy; F.ground = false; F.rest = 0;
  return F;
}

// шаг; возвращает true, если машина касается земли (вызывающий гасит скорость по дороге трением)
export function flyStep(F, dt, W, H, L) {
  F.vh -= 9.81 * dt; F.h += F.vh * dt;
  F.pitch += F.wp * dt; F.roll += F.wr * dt; F.yaw += F.wy * dt;
  // самая низкая вершина ящика относительно центра (рыскание на высоту не влияет)
  const cp = Math.cos(F.pitch), sp = Math.sin(F.pitch), cr = Math.cos(F.roll), sr = Math.sin(F.roll);
  let minY = Infinity;
  for (const x of [-W / 2, W / 2]) for (const y of [-H / 2, H / 2]) for (const z of [-L / 2, L / 2]) {
    const yy = (x * sr + y * cr) * cp - z * sp; if (yy < minY) minY = yy;
  }
  const pen = -(F.h + H / 2 + minY);
  F.ground = pen >= -0.02;
  if (pen > 0) {
    F.h += pen;
    if (F.vh < 0) {
      const imp = -F.vh;
      F.vh = imp > 2.2 ? imp * 0.28 : 0;                 // отскок, на малой скорости — просто легла
      const k = imp > 2.2 ? 0.55 : 0.85; F.wp *= k; F.wr *= k; F.wy *= 0.75;
      F.lastImp = imp;
    }
  }
  if (F.ground) {
    // гравитация опрокидывает к ближайшей устойчивой стороне (0 или π), трение гасит вращение
    const tr = Math.round(F.roll / Math.PI) * Math.PI, tp = Math.round(F.pitch / Math.PI) * Math.PI;
    F.wr += Math.sin(2 * (tr - F.roll)) * 9 * dt; F.wp += Math.sin(2 * (tp - F.pitch)) * 9 * dt;
    const d = Math.exp(-dt * 3.2); F.wr *= d; F.wp *= d; F.wy *= Math.exp(-dt * 2.2);
    if (Math.abs(F.wr) + Math.abs(F.wp) < 0.05 && Math.abs(F.vh) < 0.1) {
      F.roll += (tr - F.roll) * Math.min(1, dt * 4); F.pitch += (tp - F.pitch) * Math.min(1, dt * 4); F.rest += dt;
    } else F.rest = 0;
  }
  return F.ground;
}

// поставить меш: вращение вокруг центра ящика, а не вокруг точки между колёсами
const V = new THREE.Vector3();
export function flyPose(mesh, F, H) {
  V.set(0, H / 2, 0).applyEuler(mesh.rotation);
  mesh.position.x += -V.x; mesh.position.y += F.h + H / 2 - V.y; mesh.position.z += -V.z;
}
