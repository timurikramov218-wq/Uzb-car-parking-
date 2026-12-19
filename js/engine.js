// Синтез звука мотора (свой, без записей): физическая модель «цилиндры → выпуск».
// Каждый цилиндр в свой момент цикла (720° коленвала, по реальному порядку работы) выбрасывает импульс давления —
// короткий удар с шумом сгорания. Импульсы идут в «трубу» своего ряда (волновод с отражением от открытого конца:
// резонансы трубы), ряды сходятся в общий выпуск, дальше — сатурация (жёсткость звука под нагрузкой).
// Глушитель, «гул» кузова и салон делаются фильтрами Web Audio уже снаружи.
// Отличия моторов: V8 с крестовым валом даёт неровные промежутки в каждом ряду — то самое американское/AMG «бульканье»;
// V8 с плоским валом (Ferrari) и рядная шестёрка — ровные и звонкие; V12 — частый плотный вой.

// порядок работы: углы вспышек (°) и ряд (0/1) каждой вспышки
const ev = (step, banks) => banks.map((b, k) => [k * step, b]);
export const LAYOUT = {
  v8x: ev(90, [0, 1, 0, 1, 1, 0, 1, 0]),     // крестовой V8 (AMG M177/M178: 1-5-4-8-6-3-7-2): в ряду 180-270-180-90
  v8b: ev(90, [0, 1, 1, 0, 0, 1, 1, 0]),     // крестовой V8 BMW S63/S68 — тоже неровно, но по-своему
  v8f: ev(90, [0, 1, 0, 1, 0, 1, 0, 1]),     // плоский вал (Ferrari): ряды строго по очереди
  i6: ev(120, [0, 1, 0, 1, 0, 1]),           // рядная шестёрка BMW (1-5-3-6-2-4), двойной выпуск 1-3 / 4-6
  f6: ev(120, [0, 1, 0, 1, 0, 1]),           // оппозитная шестёрка Porsche
  v10: ev(72, [0, 1, 0, 1, 0, 1, 0, 1, 0, 1]),   // V10 Lamborghini: ровные 72°, высокий визг
  v12: ev(60, [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]),
};

// настройки звука машин: мотор, длины труб (м), глушитель (Гц), гул кузова (Гц), «злость», разброс цилиндров, масштаб оборотов
const BASE = { lay: 'v8x', pipes: [2.2, 2.6], muff: 2600, drone: 100, drive: 2, vary: 0.1, jit: 0.1, scale: 1, vol: 1, refl: -0.58 };
export const ENGINE = {
  porsche: { lay: 'f6', pipes: [1.5, 1.55], muff: 5200, drone: 170, drive: 1.5, vary: 0.05, jit: 0.05, scale: 1.24 },
  sf90: { lay: 'v8f', pipes: [1.2, 1.25], muff: 3600, drone: 150, drive: 1.9, vary: 0.05, jit: 0.05, scale: 1.1 },
  f812: { lay: 'v12', pipes: [1.4, 1.45], muff: 6200, drone: 190, drive: 1.5, vary: 0.03, jit: 0.04, scale: 1.26 },
  bmw: { lay: 'i6', pipes: [1.9, 2.05], muff: 3000, drone: 125, drive: 2, vary: 0.07, jit: 0.07 },
  e63: { pipes: [2.1, 2.7], muff: 2700, drone: 95, drive: 2.4, vary: 0.13, jit: 0.13 },
  brabus: { pipes: [2.2, 2.8], muff: 2500, drone: 90, drive: 2.3, vary: 0.12, jit: 0.12 },
  g63: { pipes: [1.6, 2.1], muff: 2900, drone: 85, drive: 2.5, vary: 0.15, jit: 0.15 },
  gle: { pipes: [2.3, 2.8], muff: 2400, drone: 90, drive: 2.1, vary: 0.11, jit: 0.11 },
  m6: { lay: 'v8b', pipes: [2.3, 2.45], muff: 2500, drone: 100, drive: 2, vary: 0.08 },
  m5: { lay: 'v8b', pipes: [2.3, 2.45], muff: 2600, drone: 100, drive: 2.1, vary: 0.08 },
  m5cs: { lay: 'v8b', pipes: [2.2, 2.35], muff: 2900, drone: 105, drive: 2.3, vary: 0.09 },
  x7: { lay: 'v8b', pipes: [2.6, 2.75], muff: 2100, drone: 85, drive: 1.8, vary: 0.07, vol: 0.85 },
  batur: { lay: 'v12', pipes: [2.5, 2.6], muff: 2300, drone: 85, drive: 1.3, vary: 0.04, jit: 0.04, vol: 0.85 },
  bentayga: { pipes: [2.8, 3], muff: 1800, drone: 80, drive: 1.4, vary: 0.06, jit: 0.06, vol: 0.75 },
  maybach: { pipes: [3, 3.1], muff: 1300, drone: 70, drive: 1.1, vary: 0.04, jit: 0.04, vol: 0.5 },
  smaybach: { lay: 'v12', pipes: [3, 3.1], muff: 1200, drone: 70, drive: 1.05, vary: 0.02, jit: 0.02, vol: 0.45 },
  vantage: { pipes: [1.9, 2.3], muff: 3100, drone: 105, drive: 2.3, vary: 0.12, jit: 0.12 },
  cayenne: { pipes: [2.2, 2.5], muff: 2800, drone: 95, drive: 2.1, vary: 0.09, jit: 0.09, vol: 0.9 },
  dbx: { pipes: [2.0, 2.4], muff: 2900, drone: 95, drive: 2.4, vary: 0.12, jit: 0.12 },
  urus: { lay: 'v8f', pipes: [1.8, 2.0], muff: 3300, drone: 110, drive: 2.2, vary: 0.07, jit: 0.07, scale: 1.05 },
  sterrato: { lay: 'v10', pipes: [1.3, 1.35], muff: 5600, drone: 160, drive: 1.8, vary: 0.04, jit: 0.04, scale: 1.2 },
  m4csl: { lay: 'i6', pipes: [1.7, 1.85], muff: 3400, drone: 130, drive: 2.3, vary: 0.08, jit: 0.08, scale: 1.05 },
  puro: { lay: 'v12', pipes: [1.5, 1.55], muff: 5800, drone: 175, drive: 1.5, vary: 0.03, jit: 0.04, scale: 1.22 },
  // электромотор: не цилиндры, а тональный вой (rpm здесь — обороты ротора от скорости)
  rr: { motor: true, pipes: [1, 1], muff: 9000, drone: 55, drive: 1, vol: 0.55 },
};
export const engineCfg = id => { const c = { ...BASE, ...(ENGINE[id] || ENGINE.e63) }; c.ev = LAYOUT[c.lay]; return c; };
export const isMotor = id => !!ENGINE[id]?.motor;

// сам синтез; класс самодостаточен — его исходник уходит в AudioWorklet как есть
export class EngineDSP {
  constructor(sr) { this.sr = sr; this.ph = 0; this.rpm = 900; this.load = 0; this.seed = 22222; this.dcx = 0; this.dcy = 0; this.sm = 0; this.nf = 0; this.nf2 = 0; this.c = null; }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  cfg(c) {
    this.c = c; const n = this.n = c.ev.length;
    this.off = c.ev.map(e => e[0] / 720); this.bk = c.ev.map(e => e[1]);
    this.seed = 1234 + n * 77;
    this.cg = this.off.map(() => 1 + (this.rnd() * 2 - 1) * c.vary);   // цилиндры чуть разные — «живой» неровный ход
    this.pa = new Float32Array(n); this.pn = new Float32Array(n); this.pt = new Float32Array(n).fill(1e9); this.pd = new Float32Array(n).fill(1);
    this.pipe = c.pipes.map(L => { const D = Math.max(8, Math.round(2 * L / 343 * this.sr)); return { buf: new Float32Array(D), D, i: 0, lp: 0 }; });
  }
  fire(i, rpm, er, load, cut, pop, nos) {
    const c = this.c, idle = Math.max(0, 1 - rpm / 2600);
    let a = this.cg[i] * (0.2 + 0.8 * Math.pow(load, 0.8)) * (1 + 0.35 * nos) * (1 + (this.rnd() * 2 - 1) * c.jit * (0.35 + idle * 1.3)), nz = 0.22 + 0.5 * load + 0.3 * nos, len = 1;
    if (cut > 0.5) a *= 0.05;                                      // отсечка / переключение: зажигание прерывается
    else if (load < 0.06 && rpm > 1500) {
      // сброс газа: топливо почти не подаётся — вспышки слабые, часть пропадает («бульканье»),
      // а несгоревшая смесь догорает в выпуске: нерегулярный треск и редкие громкие выстрелы
      const hi = Math.min(1, (rpm - 1500) / 3000);
      a = this.rnd() < 0.22 + 0.2 * hi ? 0.03 : this.cg[i] * (0.17 + 0.1 * this.rnd()); nz = 0.75; len = 1.3;
      const rate = er / 120 * this.n;                              // вспышек в секунду
      if (pop > 0 && this.rnd() < pop * 11 / rate) {
        if (this.rnd() < 0.2) { a = 1.8 + this.rnd(); nz = 1.9; len = 2.4; }   // «выстрел»
        else { a = 0.5 + this.rnd() * 0.7; nz = 1.5; len = 1.5; }            // треск
      }
    }
    this.pa[i] = a; this.pn[i] = nz; this.pt[i] = 0; this.pd[i] = Math.max(14, 38 / er * this.sr * len);   // выпускной клапан открыт ~230° коленвала
  }
  pipe1(p, x) { const j = p.i, d = p.buf[j]; p.lp += 0.38 * (d - p.lp); const y = x + this.c.refl * p.lp; p.buf[j] = y; p.i = j + 1 === p.D ? 0 : j + 1; return y; }
  // электромотор: гармоники полюсов ротора, свист инвертора под нагрузкой, тихий вой рекуперации на сбросе
  runEV(A, B, rpmT, loadT) {
    const n = A.length, c = this.c, r0 = this.rpm, l0 = this.load, sr = this.sr;
    this.p1 = this.p1 || 0; this.p2 = this.p2 || 0; this.p3 = this.p3 || 0; this.p4 = this.p4 || 0;
    for (let s = 0; s < n; s++) {
      const k = (s + 1) / n, rpm = r0 + (rpmT - r0) * k, load = l0 + (loadT - l0) * k, f = 18 + rpm / 60 * 4, sp = Math.min(1, rpm / 2500);
      this.p1 = (this.p1 + f / sr) % 1; this.p2 = (this.p2 + f * 2.01 / sr) % 1; this.p3 = (this.p3 + f * 6.5 / sr) % 1; this.p4 = (this.p4 + (2600 + f * 1.4) / sr) % 1;
      const T = 2 * Math.PI, drive = 0.25 + 0.75 * load, regen = (1 - load) * sp * 0.45;
      this.nf += 0.2 * ((this.rnd() * 2 - 1) - this.nf);
      const y = sp * (Math.sin(T * this.p1) * 0.5 + Math.sin(T * this.p2) * 0.28 * drive + Math.sin(T * this.p3) * 0.12 * load) * (drive + regen)
        + Math.sin(T * this.p4) * 0.05 * load * sp;
      A[s] = y * 0.5 * c.vol; B[s] = this.nf * 0.02 * sp * (0.3 + load) * c.vol;
    }
    this.rpm = rpmT; this.load = loadT;
  }
  run(A, B, rpmT, loadT, cutT, popT, nos = 0) {
    const n = A.length, c = this.c; if (!c) { A.fill(0); B.fill(0); return; }
    if (c.motor) { this.runEV(A, B, rpmT, loadT); return; }
    const r0 = this.rpm, l0 = this.load, sr = this.sr, N = this.n;
    for (let s = 0; s < n; s++) {
      const k = (s + 1) / n, rpm = r0 + (rpmT - r0) * k, load = l0 + (loadT - l0) * k, er = rpm * c.scale;
      const prev = this.ph; let ph = prev + er / 120 / sr; const wrap = ph >= 1; if (wrap) ph -= 1; this.ph = ph;
      for (let i = 0; i < N; i++) { const o = this.off[i]; if (wrap ? (o >= prev || o < ph) : (o >= prev && o < ph)) this.fire(i, rpm, er, load, cutT, popT, nos); }
      // шум сгорания — «рокочущий», без шипения: дважды сглаженный белый шум
      this.nf += 0.3 * ((this.rnd() * 2 - 1) - this.nf); this.nf2 += 0.3 * (this.nf - this.nf2); const nz = this.nf2 * 3.2;
      let b0 = 0, b1 = 0, env = 0;
      for (let i = 0; i < N; i++) {
        if (this.pt[i] >= this.pd[i]) continue;
        const x = this.pt[i] / this.pd[i], e = x < 0.05 ? x / 0.05 : Math.exp(-(x - 0.05) * 5.2);
        const v = this.pa[i] * e * (1 + nz * this.pn[i]);
        if (this.bk[i]) b1 += v; else b0 += v; env += e * this.pa[i]; this.pt[i]++;
      }
      const y = (this.pipe1(this.pipe[0], b0) + this.pipe1(this.pipe[1], b1)) * 0.5;
      const hp = y - this.dcx + 0.996 * this.dcy; this.dcx = y; this.dcy = hp;      // убираем постоянную составляющую
      const dr = c.drive * (0.55 + 0.6 * load) * (1 + 0.35 * nos);
      A[s] = Math.tanh(hp * dr) / Math.tanh(dr) * 0.55 * c.vol;
      // впуск и механика: шум, «дышащий» в такт вспышкам
      this.sm += (env - this.sm) * 0.02;
      B[s] = (this.rnd() * 2 - 1) * this.sm * (0.04 + 0.22 * load) * c.vol;
    }
    this.rpm = rpmT; this.load = loadT;
  }
}

// код для AudioWorklet (поток звука отдельно от игры — без щелчков при подвисаниях кадров)
export const workletSrc = () => `const EngineDSP = (${EngineDSP.toString()});
class EngineProc extends AudioWorkletProcessor {
  static get parameterDescriptors() { return ['rpm', 'load', 'cut', 'pop', 'on', 'nos'].map(name => ({ name, defaultValue: name === 'rpm' ? 900 : 0, automationRate: 'k-rate' })); }
  constructor() { super(); this.d = new EngineDSP(sampleRate); this.port.onmessage = e => this.d.cfg(e.data); }
  process(_, out, p) { const o = out[0], A = o[0], B = o[1] || new Float32Array(A.length);
    if (p.on[0] < 0.5) { A.fill(0); B.fill(0); return true; }
    this.d.run(A, B, p.rpm[0], p.load[0], p.cut[0], p.pop[0], p.nos[0]); return true; }
}
registerProcessor('engine-synth', EngineProc);`;
