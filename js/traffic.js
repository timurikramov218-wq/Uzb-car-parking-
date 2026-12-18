import * as THREE from 'three';
import { buildCar, buildNPC, pickNPC, NPC_SPECS, MODELS, PAINTS, TRAFFIC_TYPES } from './cars.js';
import { ROAD } from './textures.js';
import { biomeAt, baseKey } from './biomes.js';
import { launch, flyStep, flyPose } from './flight.js';

// Поток машин в координатах трассы (s — вдоль, u — поперёк). Попутные едут медленнее игрока
// и иногда перестраиваются; встречные едут навстречу по своим двум полосам.
export class Traffic {
  constructor(scene, road) {
    this.scene = scene; this.road = road; this.cars = []; this.group = new THREE.Group(); scene.add(this.group);
    this.pool = []; this.nid = 0;                // готовые машины, чтобы не собирать заново
    this.f = {};
  }
  reset() { for (const c of this.cars) this.release(c); this.cars = []; }
  take(s = 0, want) {
    const useNPC = MODELS.has('npc');
    const type = want || (useNPC ? pickNPC(baseKey(biomeAt(s, this.road.order).a) === 'city') : TRAFFIC_TYPES[Math.floor(Math.random() * TRAFFIC_TYPES.length)]);
    const i = this.pool.findIndex(m => m.userData.pkey === type);
    let m;
    if (i >= 0) m = this.pool.splice(i, 1)[0];
    else { m = (useNPC && NPC_SPECS[type] && buildNPC(type)) || buildCar(useNPC && NPC_SPECS[type] ? 'sedan' : (NPC_SPECS[type] ? 'sedan' : type), PAINTS[Math.floor(Math.random() * PAINTS.length)]); m.userData.pkey = type; if (!m.userData.type) m.userData.type = type; }
    m.visible = true; m.rotation.order = 'YXZ'; this.group.add(m); return m;
  }
  release(c) { c.mesh.visible = false; this.group.remove(c.mesh); this.pool.push(c.mesh); }
  // сильный удар: машина взлетает и кувыркается (vs — скорость вдоль +s, vu — поперёк)
  knock(c, vs, vu, vh, wp, wr, wy) {
    const F = launch(c, vh, wp, wr, wy); F.vs = vs; F.vu = vu;
    c.blink = 0; c.next = undefined; c.wsp = Math.abs(c.v) / (c.mesh.userData.R || 0.33); c.hitT = 99;
    return F;
  }
  flyCar(c, dt, night) {
    const F = c.fly, d = c.mesh.userData, H = d.hgt || 1.5;
    const g = flyStep(F, dt, c.wid, H, c.len);
    if (g) { const up = Math.cos(F.roll) * Math.cos(F.pitch), k = Math.exp(-dt * (up > 0.7 ? 0.8 : 2.6)); F.vs *= k; F.vu *= k; }   // на колёсах катится, на крыше/боку скребёт
    c.s += F.vs * dt; c.u += F.vu * dt;
    const lo = ROAD.left + 1.0, hi = ROAD.right - 1.0;   // отбойники
    if ((c.u < lo && F.vu < 0) || (c.u > hi && F.vu > 0)) { F.vu = -F.vu * 0.3; F.vs *= 0.8; F.wy += (Math.random() - 0.5) * 1.5; }
    c.u = Math.max(lo - 0.3, Math.min(hi + 0.3, c.u)); c.v = F.vs * c.dir;
    const f = this.road.frame(c.s, this.f), m = c.mesh;
    m.position.set(f.x + f.rx * c.u, f.y + 0.02, f.z + f.rz * c.u);
    m.rotation.set(-Math.atan(f.grade) * c.dir + F.pitch, f.h + (c.dir < 0 ? Math.PI : 0) + F.yaw, F.roll);
    flyPose(m, F, H);
    c.wsp = (c.wsp || 0) * Math.exp(-dt * (g ? 1.5 : 0.4));
    for (const w of d.wheels) { w.spin.rotation.x += Math.min(0.32, c.wsp * dt); if (w.steer) w.steer.rotation.y *= 0.95; }
    const br = d.brake; if (br.isSpriteMaterial) br.opacity = 0.12 + night * 0.55;
    // аварийка: мигают оба поворотника
    if (d.sig) { const ph = (c.bt = (c.bt || 0) + dt * 1.5) % 1, on = ph < 0.5 ? 1.6 + night * 0.4 : 0; d.sig[0].opacity = d.sig[1].opacity = on; }
  }
  // игрок мигнул дальним: попутная машина впереди в его полосе включает поворотник и уступает
  yieldTo(ps, pu) {
    let best = null;
    for (const c of this.cars) {
      if (c.dir < 0 || c.fly || c.hitT > 0 || c.next !== undefined) continue;
      const ds = c.s - ps; if (ds < 3 || ds > 110 || Math.abs(c.u - pu) > 1.9) continue;
      if (!best || ds < best.s - ps) best = c;
    }
    if (!best) return false;
    const j = ROAD.ours.indexOf(best.ut), side = best.u >= pu ? 1 : -1;
    for (const nj of [j + side, j - side]) {
      if (nj < 0 || nj >= ROAD.ours.length || !this.laneFree(1, ROAD.ours[nj], best.s, 14)) continue;
      best.next = ROAD.ours[nj]; best.blink = Math.sign(best.next - best.u); best.sig = 0.45 + Math.random() * 0.3; best.bt = 0; best.change = 9 + Math.random() * 6; best.yld = true;
      return true;
    }
    return false;
  }
  laneFree(dir, u, s, gap) { return !this.cars.some(c => c.dir === dir && Math.abs(c.u - u) < 2 && Math.abs(c.s - s) < gap); }
  spawn(sp, near, ps) {
    const ahead = (near < 4 ? 70 : 200) + Math.random() * 420,   // в начале заезда — сразу недалеко впереди
          s = sp + ahead, onc = Math.random() < 0.38;
    const lanes = onc ? ROAD.oncoming : ROAD.ours, u = lanes[Math.floor(Math.random() * lanes.length)];
    if (!this.laneFree(onc ? -1 : 1, u, s, 30)) return;
    const mesh = this.take(s), d = mesh.userData;
    const v = (onc ? 62 + Math.random() * 38 : 52 + Math.random() * 48) / 3.6 * (d.type === 'truck' || d.type === 'semi' ? 0.82 : d.type === 'van' ? 0.92 : 1);
    // машина, появившаяся позади игрока (её позвал второй игрок), обгоном не считается
    this.cars.push({ id: ++this.nid, s, u, ut: u, dir: onc ? -1 : 1, v, v0: v, mesh, len: d.len, wid: d.wid, blink: 0, change: 4 + Math.random() * 10, passed: ps !== undefined && s < ps });
  }
  // anchors — точки, вокруг которых держим поток (игрок и, в сетевой игре, друг)
  update(dt, player, density, night, more) {
    const A = player ? [player.s] : []; if (more) A.push(...more);
    if (!A.length) return;
    const sp = Math.min(...A);
    // сколько машин держим впереди: плотность растёт с расстоянием
    const want = Math.round(11 * density * (1 + Math.min(0.8, (sp - (this.s0 || 0)) / 12000)));   // поток плотнее, со временем ещё гуще
    for (let k = 0; k < 3; k++) {
      let a = -1, n = 1e9;
      for (const x of A) { let m = 0; for (const c of this.cars) if (c.s > x - 90 && c.s < x + 900) m++; if (m < n) { n = m; a = x; } }
      if (n >= want || this.cars.length >= want * A.length) break;
      this.spawn(a, n, player ? player.s : undefined);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (!A.some(x => c.s > x - 90 && c.s < x + 900)) { this.release(c); this.cars.splice(i, 1); continue; }
      if (c.fly) { this.flyCar(c, dt, night); continue; }
      // держим дистанцию до впереди идущего в своей полосе
      let lead = null;
      for (const o of this.cars) if (o !== c && o.dir === c.dir && Math.abs(o.u - c.u) < 2.2) { const ds = (o.s - c.s) * c.dir; if (ds > 0 && ds < 45 && (!lead || ds < lead.ds)) lead = { o, ds }; }
      let vt = c.v0;
      if (lead) vt = Math.min(vt, lead.o.v + (lead.ds - 14) * 0.25);
      // после удара: машину несёт по инерции, водитель приходит в себя не сразу
      if (c.hitT > 0) c.hitT -= dt;
      const hit = c.hitT > 0;
      if (lead && lead.o.fly) {
        c.change = Math.min(c.change, 0.6);   // впереди авария — объезжаем
        if (lead.ds < (c.len + lead.o.len) / 2 + 0.1 && c.v > lead.o.v) {
          const rel = c.v - lead.o.v;
          if (rel > 5) { this.knock(c, c.dir * (lead.o.v + rel * 0.3), (Math.random() - 0.5) * 2, 0.8 + rel * 0.12, c.dir * rel * 0.05, (Math.random() - 0.5) * rel * 0.12, (Math.random() - 0.5) * rel * 0.06); lead.o.fly.vs += c.dir * rel * 0.6; lead.o.fly.vh += rel * 0.08; continue; }
          c.v = Math.max(0, lead.o.v);
        }
      } else if (lead && lead.ds < (c.len + lead.o.len) / 2 + 0.1 && c.v > lead.o.v) { const av = (c.v + lead.o.v) / 2; c.v = lead.o.v = av; lead.o.hitT = Math.max(lead.o.hitT || 0, 0.8); }   // толкнутая машина упирается в переднюю
      // перестроение попутных
      c.change -= dt;
      if (c.dir > 0 && c.change < 0) {
        c.change = 5 + Math.random() * 12;
        const j = ROAD.ours.indexOf(c.ut), nj = j + (Math.random() < 0.5 ? -1 : 1);
        // сначала поворотник, перестроение — через секунду с небольшим, если полоса всё ещё свободна
        if (!c.blink && nj >= 0 && nj < ROAD.ours.length && this.laneFree(1, ROAD.ours[nj], c.s, 26)) { c.next = ROAD.ours[nj]; c.blink = Math.sign(c.next - c.u); c.sig = 1.1 + Math.random() * 0.6; c.bt = Math.random(); }
      }
      if (c.next !== undefined && (c.sig -= dt) <= 0) {
        if (this.laneFree(1, c.next, c.s, c.yld ? 12 : 18)) c.ut = c.next; else c.blink = 0; c.yld = false;   // передумал — выключил поворотник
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
      c.brk = braking; this.pose(c, dt, night);
    }
  }
  // поза машины на дороге: положение, курс по реальному движению, руль, поворотники, стоп-сигналы
  pose(c, dt, night) {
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
    const br = m.userData.brake; if (br.isSpriteMaterial) br.opacity = c.brk ? 1 : 0.12 + night * 0.55; else br.emissiveIntensity = c.brk ? 6 : 1 + night * 1.4;
  }
  // ---- сетевая игра: поток считает хост, гость повторяет его по снимкам ----
  snap() {
    const r = x => Math.round(x * 100) / 100, q = x => Math.round(x * 1000) / 1000, out = [];
    for (const c of this.cars) {
      const row = [c.id, c.mesh.userData.pkey, r(c.s), r(c.u), c.dir, r(c.v), r(c.vu || 0), c.blink || 0, c.brk ? 1 : 0, r(c.yawK || 0)];
      if (c.fly) { const m = c.mesh; row.push(r(m.position.x), r(m.position.y), r(m.position.z), q(m.quaternion.x), q(m.quaternion.y), q(m.quaternion.z), q(m.quaternion.w)); }
      out.push(row);
    }
    return out;
  }
  // гость: применить снимок хоста (age — сколько секунд ему уже)
  apply(rows, age, ps) {
    const by = new Map(this.cars.map(c => [c.id, c])), seen = new Set();
    for (const w of rows) {
      const [id, type, s, u, dir, v, vu, blink, brk, yawK] = w; seen.add(id);
      let c = by.get(id);
      if (!c) {
        const mesh = this.take(s, type), d = mesh.userData;
        c = { id, s, u, ut: u, dir, v, v0: v, vu, mesh, len: d.len, wid: d.wid, blink: 0, ts: s, tu: u, passed: s < ps }; this.cars.push(c);
      }
      if (c.local) continue;   // её сбил я — дальше её полёт считаю сам
      if (c.own > 0) continue;  // только что толкнул: даём хосту узнать об этом
      c.ts = s + v * dir * age; c.tu = u + vu * age; c.v = v; c.vu = vu; c.dir = dir; c.brk = !!brk; c.yawK = yawK;
      if (blink !== c.blink) { c.blink = blink; c.bt = 0; }
      if (w.length > 10) { if (!c.fp) c.fp = { p: new THREE.Vector3(w[10], w[11], w[12]), q: new THREE.Quaternion() }; c.fp.p.set(w[10], w[11], w[12]); c.fp.q.set(w[13], w[14], w[15], w[16]).normalize(); c.fly = c.fly || { stub: 1, h: 0, vh: 0, pitch: 0, roll: 0, yaw: 0, wp: 0, wr: 0, wy: 0, ground: true, rest: 0, vs: v * dir, vu: 0 }; }
      else { c.fp = null; if (c.fly && c.fly.stub) c.fly = null; }
    }
    for (let i = this.cars.length - 1; i >= 0; i--) { const c = this.cars[i]; if (c.local ? (c.s < ps - 120 || c.s > ps + 1000) : !seen.has(c.id)) { this.release(c); this.cars.splice(i, 1); } }
    this.lastSnap = performance.now();
  }
  // гость: между снимками машины едут сами и мягко подтягиваются к позиции хоста
  follow(dt, night) {
    const k = Math.min(1, dt * 4), ku = Math.min(1, dt * 6);
    for (const c of this.cars) {
      if (c.own > 0) c.own -= dt;
      if (c.local) { if (c.fly) this.flyCar(c, dt, night); continue; }
      if (c.fp) {
        const m = c.mesh; m.position.lerp(c.fp.p, Math.min(1, dt * 10)); m.quaternion.slerp(c.fp.q, Math.min(1, dt * 10));
        c.s += (c.ts - c.s) * k; c.u += (c.tu - c.u) * ku; continue;
      }
      if (c.ts === undefined) { c.ts = c.s; c.tu = c.u; }
      c.ts += c.v * c.dir * dt; c.tu += (c.vu || 0) * dt;
      c.s += c.v * c.dir * dt;
      if (!(c.own > 0)) { c.s += (c.ts - c.s) * k; c.u += (c.tu - c.u) * ku; } else { c.ts = c.s; c.tu = c.u; }
      if (c.hitT > 0) c.hitT -= dt;
      this.pose(c, dt, night);
    }
  }
}
