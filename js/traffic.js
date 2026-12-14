import * as THREE from 'three';
import { buildCar, buildNPC, pickNPC, MODELS, PAINTS, TRAFFIC_TYPES } from './cars.js';
import { ROAD } from './textures.js';
import { biomeAt, baseKey } from './biomes.js';

// Поток машин в координатах трассы (s — вдоль, u — поперёк). Попутные едут медленнее игрока
// и иногда перестраиваются; встречные едут навстречу по своим двум полосам.
export class Traffic {
  constructor(scene, road) {
    this.scene = scene; this.road = road; this.cars = []; this.group = new THREE.Group(); scene.add(this.group);
    this.pool = [];                // готовые машины, чтобы не собирать заново
    this.f = {};
  }
  reset() { for (const c of this.cars) this.release(c); this.cars = []; }
  take(s = 0) {
    const useNPC = MODELS.has('npc');
    const type = useNPC ? pickNPC(baseKey(biomeAt(s, this.road.order).a) === 'city') : TRAFFIC_TYPES[Math.floor(Math.random() * TRAFFIC_TYPES.length)];
    const i = this.pool.findIndex(m => m.userData.pkey === type);
    let m;
    if (i >= 0) m = this.pool.splice(i, 1)[0];
    else { m = (useNPC && buildNPC(type)) || buildCar(useNPC ? 'sedan' : type, PAINTS[Math.floor(Math.random() * PAINTS.length)]); m.userData.pkey = type; if (!m.userData.type) m.userData.type = type; }
    m.visible = true; m.rotation.order = 'YXZ'; this.group.add(m); return m;
  }
  release(c) { c.mesh.visible = false; this.group.remove(c.mesh); this.pool.push(c.mesh); }
  laneFree(dir, u, s, gap) { return !this.cars.some(c => c.dir === dir && Math.abs(c.u - u) < 2 && Math.abs(c.s - s) < gap); }
  spawn(sp, density) {
    const ahead = 280 + Math.random() * 420, s = sp + ahead, onc = Math.random() < 0.38;
    const lanes = onc ? ROAD.oncoming : ROAD.ours, u = lanes[Math.floor(Math.random() * lanes.length)];
    if (!this.laneFree(onc ? -1 : 1, u, s, 30)) return;
    const mesh = this.take(s), d = mesh.userData;
    const v = (onc ? 62 + Math.random() * 38 : 52 + Math.random() * 48) / 3.6 * (d.type === 'truck' || d.type === 'semi' ? 0.82 : d.type === 'van' ? 0.92 : 1);
    this.cars.push({ s, u, ut: u, dir: onc ? -1 : 1, v, v0: v, mesh, len: d.len, wid: d.wid, blink: 0, change: 4 + Math.random() * 10 });
  }
  update(dt, player, density, night) {
    const sp = player.s;
    // сколько машин держим впереди: плотность растёт с расстоянием
    const want = Math.round(8 * density * (1 + Math.min(0.8, (sp - (this.s0 || 0)) / 12000)));   // поток реже, со временем чуть плотнее
    for (let k = 0; k < 3 && this.cars.length < want; k++) this.spawn(sp, density);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.s < sp - 90 || c.s > sp + 900) { this.release(c); this.cars.splice(i, 1); continue; }
      // держим дистанцию до впереди идущего в своей полосе
      let lead = null;
      for (const o of this.cars) if (o !== c && o.dir === c.dir && Math.abs(o.u - c.u) < 2.2) { const ds = (o.s - c.s) * c.dir; if (ds > 0 && ds < 45 && (!lead || ds < lead.ds)) lead = { o, ds }; }
      let vt = c.v0;
      if (lead) vt = Math.min(vt, lead.o.v + (lead.ds - 14) * 0.25);
      // после удара: машину несёт по инерции, водитель приходит в себя не сразу
      if (c.hitT > 0) c.hitT -= dt;
      const hit = c.hitT > 0;
      if (lead && lead.ds < (c.len + lead.o.len) / 2 + 0.1 && c.v > lead.o.v) { const av = (c.v + lead.o.v) / 2; c.v = lead.o.v = av; lead.o.hitT = Math.max(lead.o.hitT || 0, 0.8); }   // толкнутая машина упирается в переднюю
      // перестроение попутных
      c.change -= dt;
      if (c.dir > 0 && c.change < 0) {
        c.change = 5 + Math.random() * 12;
        const j = ROAD.ours.indexOf(c.ut), nj = j + (Math.random() < 0.5 ? -1 : 1);
        // сначала поворотник, перестроение — через секунду с небольшим, если полоса всё ещё свободна
        if (!c.blink && nj >= 0 && nj < ROAD.ours.length && this.laneFree(1, ROAD.ours[nj], c.s, 26)) { c.next = ROAD.ours[nj]; c.blink = Math.sign(c.next - c.u); c.sig = 1.1 + Math.random() * 0.6; c.bt = Math.random(); }
      }
      if (c.next !== undefined && (c.sig -= dt) <= 0) {
        if (this.laneFree(1, c.next, c.s, 18)) c.ut = c.next; else c.blink = 0;   // передумал — выключил поворотник
        c.next = undefined;
      }
      // боковое движение по S-образной траектории: плавно разгоняемся вбок и заранее выравниваемся
      const e = c.ut - c.u, vuD = Math.sign(e) * Math.min(1.7, Math.sqrt(2 * 0.8 * Math.abs(e)));
      c.vu = c.vu || 0;
      if (!hit) { c.vu += Math.max(-0.9 * dt, Math.min(0.9 * dt, vuD - c.vu)); c.u += c.vu * dt; } else c.vu *= Math.exp(-dt * 3);
      if (c.blink && c.next === undefined && Math.abs(e) < 0.12 && Math.abs(c.vu) < 0.15) c.blink = 0;
      const braking = vt < c.v - 0.3;
      c.v += hit ? Math.max(-2.5 * dt, Math.min(dt, vt * 0.6 - c.v)) : Math.max(-8 * dt, Math.min(2 * dt, vt - c.v));
      if (c.yawK) { c.yawK *= Math.exp(-dt * (hit ? 0.8 : 2.5)); if (Math.abs(c.yawK) < 0.002) c.yawK = 0; }
      c.s += c.v * c.dir * dt;
      // поза
      const f = this.road.frame(c.s, this.f), m = c.mesh;
      m.position.set(f.x + f.rx * c.u, f.y + 0.02, f.z + f.rz * c.u);
      // нос смотрит туда, куда машина реально едет (вдоль дороги + боковая скорость)
      const yawR = f.h + (c.dir < 0 ? Math.PI : 0), yawL = -c.dir * Math.atan2(c.vu, Math.max(c.v, 2));
      m.rotation.set(-Math.atan(f.grade) * c.dir, yawR + yawL + (c.yawK || 0), 0);
      // руль: на изгибах дороги — по велосипедной модели, при перестроении — заметно (реальные 2–3° на скорости не видно)
      let dr = c.yawR0 === undefined ? 0 : yawR - c.yawR0; dr -= Math.round(dr / (2 * Math.PI)) * 2 * Math.PI;
      const dl = c.yawL0 === undefined ? 0 : yawL - c.yawL0, idt = 1 / Math.max(dt, 1e-3); c.yawR0 = yawR; c.yawL0 = yawL;
      const st = Math.max(-0.45, Math.min(0.45, 2 * Math.atan(m.userData.base * dr * idt / Math.max(c.v, 3)) + 4.5 * dl * idt));
      c.steer = (c.steer || 0) + (st - (c.steer || 0)) * Math.min(1, dt * 8);
      for (const w of m.userData.wheels) { w.spin.rotation.x += Math.min(0.32, c.v * dt / m.userData.R); if (w.steer) w.steer.rotation.y = c.steer; }
      // поворотник: ~1.5 Гц, мягкие фронты как у лампы
      const sg = m.userData.sig;
      if (sg) {
        const side = -c.blink * c.dir > 0 ? 1 : 0, ph = c.blink ? ((c.bt = (c.bt || 0) + dt * 1.5) % 1) : 1, on = ph < 0.5 ? Math.min(1, ph * 14) : Math.max(0, 1 - (ph - 0.5) * 10);
        sg[side].opacity = on * (1.6 + night * 0.4); sg[1 - side].opacity = 0;
      }
      const br = m.userData.brake; if (br.isSpriteMaterial) br.opacity = braking ? 1 : 0.12 + night * 0.55; else br.emissiveIntensity = braking ? 6 : 1 + night * 1.4;
    }
  }
}
