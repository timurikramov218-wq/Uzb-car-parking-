// Физика машины игрока: «велосипедная» модель с шинами по формуле Пасейки,
// перераспределением веса при разгоне/торможении, кругом трения (газ в повороте срывает зад),
// задним приводом, 7-ступенчатым автоматом с кривой момента, ABS, трекшн-контролем,
// ручником и помощью в контррулении. Всё считается в координатах трассы:
// s — вдоль дороги, u — поперёк (вправо +), psi — угол машины к дороге (влево +).

export const SPEC = {
  m: 1680, Iz: 2050, a: 1.25, b: 1.38, h: 0.47, R: 0.345,     // масса, момент инерции, от ЦМ до осей, высота ЦМ, радиус колеса
  CdA: 0.47, Crr: 0.013,                                    // аэродинамика (0.5·ρ·Cd·A) и качение
  gears: [3.36, 2.09, 1.47, 1.1, 0.87, 0.71, 0.57], fd: 3.67, eff: 0.9,
  idle: 950, red: 7200, up: 6700, down: 2700,
  nitro: 2600,                                              // доп. тяга нитро, Н
};
const G = 9.81, L = SPEC.a + SPEC.b;

// настоящие характеристики машин: масса (кг), мощность (л.с.), момент (Н·м), макс. скорость (км/ч),
// разгон 0–100 (с), полный привод; tg — запас сцепления на старте (подобран так, чтобы 0–100 совпадал с реальным)
export const CAR_SPECS = {
  porsche:  { m: 1435, hp: 510, nm: 470,  vmax: 318, t100: 3.4, awd: 0, tg: 1.595 },
  bmw:      { m: 1780, hp: 510, nm: 650,  vmax: 290, t100: 3.5, awd: 1, tg: 1.086 },
  m6:       { m: 1850, hp: 560, nm: 680,  vmax: 305, t100: 4.2, awd: 0, tg: 1.248 },
  m5:       { m: 2435, hp: 727, nm: 1000, vmax: 305, t100: 3.5, awd: 1, tg: 1.023 },
  m5cs:     { m: 1825, hp: 635, nm: 750,  vmax: 305, t100: 3.0, awd: 1, tg: 1.326 },
  maybach:  { m: 2785, hp: 558, nm: 730,  vmax: 250, t100: 4.9, awd: 1, tg: 0.752 },
  g63:      { m: 2560, hp: 585, nm: 850,  vmax: 240, t100: 4.4, awd: 1, tg: 0.844 },
  smaybach: { m: 2355, hp: 612, nm: 900,  vmax: 250, t100: 4.5, awd: 1, tg: 0.758 },
  e63:      { m: 2000, hp: 800, nm: 1000, vmax: 300, t100: 3.0, awd: 1, tg: 1.181 },
  brabus:   { m: 2075, hp: 612, nm: 900, vmax: 300, t100: 3.5, awd: 1, tg: 1.095 },
  bentayga: { m: 2416, hp: 550, nm: 770,  vmax: 290, t100: 4.5, awd: 1, tg: 0.746 },
  gle:      { m: 2350, hp: 612, nm: 850,  vmax: 280, t100: 3.8, awd: 1, tg: 0.954 },
  x7:       { m: 2585, hp: 530, nm: 750,  vmax: 250, t100: 4.7, awd: 1, tg: 0.794 },
  vantage:  { m: 1530, hp: 510, nm: 625,  vmax: 314, t100: 4.0, awd: 0, tg: 1.299 },
  cayenne:  { m: 2220, hp: 640, nm: 850,  vmax: 300, t100: 3.3, awd: 1, tg: 1.206 },
  rr:       { m: 2800, hp: 550, nm: 850,  vmax: 210, t100: 4.6, awd: 1, tg: 0.874 },
  dbx:      { m: 2245, hp: 707, nm: 900,  vmax: 310, t100: 3.3, awd: 1, tg: 1.138 },
  urus:     { m: 2505, hp: 800, nm: 950,  vmax: 312, t100: 3.4, awd: 1, tg: 1.09 },
  sterrato: { m: 1470, hp: 610, nm: 560,  vmax: 260, t100: 3.4, awd: 1, tg: 1.008 },
  m4csl:    { m: 1625, hp: 550, nm: 650,  vmax: 307, t100: 3.7, awd: 0, tg: 1.421 },
  puro:     { m: 2033, hp: 725, nm: 716,  vmax: 310, t100: 3.3, awd: 1, tg: 1.089 },
  batur:    { m: 2470, hp: 740, nm: 1000, vmax: 336, t100: 3.4, awd: 1, tg: 1.009 },
  sf90:     { m: 1670, hp: 1000, nm: 800, vmax: 340, t100: 2.5, awd: 1, tg: 1.337 },
  f812:     { m: 1600, hp: 830, nm: 692, vmax: 340, t100: 2.85, awd: 0, tg: 1.777 },
};
const RATIOS = [4.71, 3.14, 2.11, 1.67, 1.29, 1.0, 0.84, 0.67];
// тюнинг: уровни по машинам { eng, tire, wt, gear } (0 — сток)
export const TUNE = {};
export const TUNE_K = {
  eng: [1, 1.08, 1.17, 1.28],          // мощность и момент
  tire: [1, 1.07, 1.14, 1.22],         // запас сцепления на разгоне
  tireLat: [1, 1.04, 1.08, 1.03],      // боковое сцепление (драг-слики в повороте хуже полусликов)
  wt: [0, 45, 90, 140],                // минус кг
  gear: [1, 0.9, 1.08],                // передачи: стандарт / короткие / длинные
};
// применить характеристики: момент «полкой», передачи под реальную макс. скорость, аэродинамика под мощность
export function applyCar(id, stock = false) {
  const C = CAR_SPECS[id] || CAR_SPECS.porsche, S = SPEC, T = (!stock && TUNE[id]) || {}, K = TUNE_K;
  const hk = K.eng[T.eng || 0], m = C.m - K.wt[T.wt || 0];
  const vmax0 = C.vmax / 3.6, Pw0 = C.hp * 745.7 * S.eff;
  // сопротивление воздуха: машина без ограничителя упирается в свою макс. скорость (по стоковой мощности — аэродинамика от тюнинга мотора не меняется)
  S.CdA = Math.max(C.m > 2300 ? 0.62 : 0.42, (Pw0 - S.Crr * C.m * G * vmax0 * 1.02) / Math.pow(vmax0 * 1.02, 3));
  const vmax = vmax0 * Math.cbrt(hk), hp = C.hp * hk;
  S.m = m; S.Iz = m * 1.22; S.awd = C.awd; S.tg = C.tg * K.tire[T.tire || 0]; S.muK = K.tireLat[T.tire || 0]; S.vmax = vmax; S.t100 = C.t100; S.hp = hp;
  S.Tp = hp * 745.7 / (6300 * Math.PI / 30); S.nm = Math.max(C.nm * hk, S.Tp);
  S.gears = RATIOS; S.fd = (S.red * Math.PI / 30) * S.R / (RATIOS[7] * vmax * K.gear[T.gear || 0] * 1.05);
}
// характеристики по симуляции (полный газ, автомат): 0–100, 0–200, ¼ мили, макс. скорость
export function perf(id, stock = false) {
  applyCar(id, stock); const P = newState(); P.vx = 0.1; let t = 0, t100 = null, t200 = null, tq = null; const dt = 1 / 60;
  while (t < 75) { step(P, { up: true }, { k: 0, grade: 0, mu: 1.06 }, dt); t += dt; const v = P.vx * 3.6;
    if (t100 === null && v >= 100) t100 = t; if (t200 === null && v >= 200) t200 = t; if (tq === null && P.s >= 402.3) tq = t; }
  return { t100, t200, tq, top: P.vx * 3.6, hp: Math.round(SPEC.hp), m: SPEC.m };
}
// момент двигателя: «полка» от 1900 до 4800 об/мин, дальше спад к пику мощности на 6300
export function torque(rpm) {
  const S = SPEC, T = S.nm || 700, Tp = S.Tp || 560;
  if (rpm < 1900) return T * (0.6 + (Math.max(rpm, 800) - 800) / 1100 * 0.4);
  if (rpm < 4800) return T;
  if (rpm < 6300) return T + (Tp - T) * (rpm - 4800) / 1500;
  return Math.max(0, Tp * (1 - (rpm - 6300) / 900 * 0.1));
}
// боковая сила шины (упрощённая формула Пасейки): пик около 7°, дальше плавный спад
const pac = (a, B = 14, C = 1.6, E = 0.3) => { const x = B * a; return Math.sin(C * Math.atan(x - E * (x - Math.atan(x)))); };

export function newState() {
  return { s: 0, u: 5.25, psi: 0, vx: 0, vy: 0, r: 0, steer: 0, gear: 1, rpm: SPEC.idle, shiftT: 0, ax: 0, ay: 0, slideF: 0, slideR: 0, spin: 0, lock: 0, v: 0, thr: 0, brk: 0 };
}

// один шаг; inp: { up, down, left, right, nitro, hand }, env: { k (кривизна дороги), grade, mu }
export function step(P, inp, env, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
  // входы: плавный газ/тормоз, руль с ограничением скорости поворота
  P.thr += ((inp.up ? 1 : 0) - P.thr) * Math.min(1, dt * 9);
  P.brk += ((inp.down ? 1 : 0) - P.brk) * Math.min(1, dt * 12);
  const v0 = Math.hypot(P.vx, P.vy);
  // угол руля: на скорости меньше (как у настоящей рулевой с переменным передаточным)
  const lock = 0.21 + 0.6 / (1 + v0 * v0 / 320);    // больше угол руля — машина поворотливее
  // плавный руль: нажатие «доворачивает» руль за ~0.3 с по S-кривой, отпускание — быстрее возвращает
  const tgt = (inp.left ? 1 : 0) - (inp.right ? 1 : 0), back = Math.abs(tgt) < Math.abs(P.sIn || 0) || tgt * (P.sIn || 0) < 0;
  P.sIn = (P.sIn || 0) + Math.max(-dt * (back ? 6 : 3.4), Math.min(dt * (back ? 6 : 3.4), tgt - (P.sIn || 0)));
  const ai = Math.abs(P.sIn), soft = Math.sign(P.sIn) * ai * ai * (3 - 2 * ai);
  const beta = v0 > 3 ? Math.atan2(P.vy, Math.abs(P.vx)) : 0;
  // дрифт: ручник на скорости с рулём срывает зад; дальше угол держат газом и рулём (контрруль),
  // заканчивается, когда машина выровнялась, сбросила скорость или нажат тормоз
  if (inp.hand && v0 > 11 && Math.abs(P.sIn || 0) > 0.25) { P.drift = 1; P.driftT = 0; }
  if (!inp.hand) { P.drift = 0; P.dd = 0; }   // занос — только пока ручник зажат: отпустил — машина сразу выравнивается
  if (P.drift) {
    P.driftT = (Math.abs(beta) < 0.07 || v0 < 7 || (P.brk > 0.5 && !inp.hand)) ? (P.driftT || 0) + dt : 0;
    if (P.driftT > 0.3) { P.drift = 0; P.dd = 0; }
  }
  const D = P.drift && !inp.hand;
  const want = D ? beta * 0.85 + soft * lock * 0.5 : soft * lock + beta * 0.55;    // + контрруление по углу заноса; в дрифте руль выворачивается больше
  const rate = 4.2 + 3.5 / (1 + v0 * 0.05);         // руль поворачивается быстрее
  P.steer += Math.max(-dt * rate, Math.min(dt * rate, want - P.steer));
  P.slideF = P.slideR = P.spin = P.lock = 0;
  for (let i = 0; i < n; i++) sub(P, inp, env, h);
  P.v = Math.hypot(P.vx, P.vy);
  P.slideF /= n; P.slideR /= n; P.spin /= n; P.lock /= n;
}

function sub(P, inp, env, h) {
  const S = SPEC, m = S.m, mu = env.mu * (S.muK || 1), d = P.steer;
  const vx = P.vx, vy = P.vy, r = P.r, v = Math.hypot(vx, vy);
  // нагрузка на оси с переносом веса (тормоз — на перёд, разгон — на зад)
  const ax = Math.max(-12, Math.min(8, P.ax));
  const Fzf = Math.max(800, m * G * S.b / L - m * ax * S.h / L), Fzr = Math.max(800, m * G * S.a / L + m * ax * S.h / L);
  // коробка: обороты по скорости задних колёс, переключения
  const wheelW = Math.abs(vx) / S.R, gr = S.gears[P.gear - 1] * S.fd;
  P.rpm = Math.max(S.idle + P.thr * 1400 * Math.max(0, 1 - Math.abs(vx) / 8), wheelW * gr * 60 / (2 * Math.PI));
  if (P.shiftT > 0) P.shiftT -= h;
  else if (P.shiftReq) { if (P.gear < S.gears.length) { P.gear++; P.shiftT = P.shiftReq; } P.shiftReq = 0; }   // ручная коробка (драг): время переключения зависит от момента
  else if (P.manual) {}
  else if (P.rpm > S.up && P.gear < S.gears.length) { P.gear++; P.shiftT = 0.14; }
  else if (P.gear > 1 && wheelW * S.gears[P.gear - 2] * S.fd * 60 / (2 * Math.PI) < S.up - 900 && (P.rpm < S.down || (P.thr > 0.9 && P.rpm < 4200))) { P.gear--; P.shiftT = 0.1; }
  P.rpm = Math.min(S.red, P.rpm);
  // продольные силы
  const reverse = P.brk > 0.5 && vx < 0.6 && !inp.up;
  let Fdrive = 0;
  if (reverse) Fdrive = vx > -7 ? -4200 * P.brk : 0;
  else if (P.shiftT <= 0) {
    Fdrive = P.thr * torque(P.rpm) * gr * S.eff / S.R;
    if (P.rpm >= S.red - 20 && (P.gear === S.gears.length || P.manual)) Fdrive = 0;   // отсечка
    Fdrive *= P.driveK ?? 1;   // драг: «задушенный» старт на низких оборотах
    if (S.vmax && vx > S.vmax - 0.6) Fdrive *= Math.max(0, (S.vmax + 0.3 - vx) / 0.9);     // электронный ограничитель скорости
    if (inp.nitro && P.thr > 0.5 && P.nitroOK) Fdrive += S.nitro;
  }
  // углы увода
  const sgn = vx >= 0 ? 1 : -1, vxa = Math.max(Math.abs(vx), 1.2);
  const af = Math.atan2(vy + S.a * r, vxa) - d * sgn, ar = Math.atan2(vy - S.b * r, vxa);
  // трекшн-контроль: снимает момент, когда зад уже скользит вбок (без ручника); немного пробуксовки разрешено
  // трекшн-контроль «без пробуксовки»: тяга всегда ниже предела сцепления с запасом на поворот
  const latU = Math.min(0.9, Math.abs(P.ay) / (mu * G));
  const D = P.drift && !inp.hand;   // дрифт без ручника: газ срывает зад в пробуксовку
  const tg = S.tg || 1, gk = P.gripK ?? 1, capR = (inp.hand || D ? mu * Fzr * 1.04 : mu * (S.awd ? Math.min(Fzr / 0.6, Fzf / 0.4) : Fzr) * 0.98 * tg * Math.sqrt(1 - latU * latU)) * gk;
  if (Fdrive > capR) { if (inp.hand || D || gk < 1) P.spin += Math.min(1, (Fdrive - capR) / capR); Fdrive = capR; }
  // тормоза с ABS: 62% вперёд
  const braking = !reverse && P.brk > 0.02 && Math.abs(vx) > 0.3;
  // «ABS в повороте»: чем больше боковая нагрузка, тем меньше тормозной силы — шина не срывается в скольжение
  const latUse = Math.min(0.85, Math.abs(P.ay) / (mu * G)), keep = Math.sqrt(1 - latUse * latUse);
  let Fbf = braking ? Math.min(P.brk * 1.08 * m * G * 0.66, mu * Fzf * 0.95 * keep) : 0;
  let Fbr = braking ? Math.min(P.brk * 1.08 * m * G * 0.34, mu * Fzr * 0.8 * keep) : 0;
  // ручник: блокирует задние колёса
  if (inp.hand && Math.abs(vx) > 1) { Fbr = mu * Fzr * 0.85; Fdrive *= 0.2; P.lock += 1; }
  // торможение двигателем
  const eng = P.thr < 0.05 && !reverse ? Math.min(900, 140 + P.rpm * 0.08) * (P.gear <= 2 ? 1.4 : 1) * Math.min(1, Math.abs(vx) / 2) : 0;
  const fr = S.awd && !inp.hand && !D ? 0.4 : 0;   // полный привод: 40% тяги на передние колёса
  let Fxr = Fdrive * (1 - fr) - (Fbr + eng) * sgn, Fxf = Fdrive * fr - Fbf * sgn;
  // при малой скорости тормоз не разгоняет назад
  if (braking && Math.abs(vx) < 0.5) { Fxr = 0; Fxf = 0; P.vx *= 0.9; }
  // круг трения: продольная сила съедает запас боковой
  const capF = Math.sqrt(Math.max(0, (mu * Fzf) ** 2 - Fxf ** 2));
  // зад: без ручника тяга (её запас tg — «пусковые» шины и электроника) не съедает боковое сцепление целиком — от газа машину не заносит
  const capRl = inp.hand || D ? Math.sqrt(Math.max(0, (mu * Fzr * (inp.hand ? 0.55 : 1)) ** 2 - Fxr ** 2)) : Math.max(mu * Fzr * 0.88, Math.sqrt(Math.max(0, (mu * Fzr) ** 2 - (Fxr / tg) ** 2)));
  const low = Math.min(1, v / 3);
  // задние шины шире и цепче, передние мягче по уводу — лёгкая недостаточная поворачиваемость, как у настоящей машины
  const gripR = inp.hand ? 1.12 : D ? 1.3 - 0.25 * P.thr : 1.7, Fyf = -capF * 1.5 * pac(af, 12.5) * low, Fyr = -capRl * gripR * pac(ar, 15) * low;   // зад «приклеен» — без заноса (кроме ручника)
  P.slideF += Math.max(0, Math.abs(af) - 0.11); P.slideR += Math.max(0, Math.abs(ar) - 0.1);
  // сопротивление и уклон (сила тяжести вдоль дороги в осях машины)
  const drag = S.CdA * v, roll = S.Crr * m * G;
  const gx = -m * G * env.grade * Math.cos(P.psi), gy = m * G * env.grade * Math.sin(P.psi);
  const cd = Math.cos(d), sd = Math.sin(d);
  const FX = Fxr + Fxf * cd - Fyf * sd - drag * vx - roll * Math.tanh(vx * 2) + gx;
  const FY = Fyr + Fyf * cd + Fxf * sd - drag * vy + gy;
  let MZ = S.a * (Fyf * cd + Fxf * sd) - S.b * Fyr;
  // стабилизация (как ESP): мягко гасит лишнее вращение; с ручником отключается — можно заносить
  P.esp = Math.max(0, (P.esp ?? 1) + (inp.hand || D ? -h * 6 : h * 3)); const esp = Math.min(1, P.esp);
  const eb = braking && !inp.hand ? 1.8 : 1;          // при торможении стабилизация сильнее — машину не разворачивает
  if (v > 4 && esp > 0) {
    const rMax = mu * G / v * 1.55, ex = Math.abs(r) - rMax;
    if (ex > 0) MZ -= Math.sign(r) * ex * S.Iz * 9 * esp * eb;
    const bt = Math.atan2(vy, Math.max(1, Math.abs(vx)));
    if (Math.abs(bt) > 0.04) MZ += (bt - Math.sign(bt) * 0.04) * S.Iz * 6 * esp * eb;     // угол заноса больше 7° — подруливаем назад
  }
  let FXd = 0;
  if (D && v > 4) {
    // управляемый дрифт: угол заноса тянется к цели — руль в сторону поворота увеличивает угол (до ~45°),
    // контрруль уменьшает, газ чуть добавляет; машину не разворачивает
    const bt = Math.atan2(vy, Math.max(1, Math.abs(vx)));
    if (!P.dd) P.dd = Math.abs(bt) > 0.04 ? Math.sign(bt) : -Math.sign(P.sIn || 1);
    const into = Math.max(-1, Math.min(1, -(P.sIn || 0) * P.dd));
    const hold = P.thr > 0.3 || into > 0.3;   // без газа и без руля в поворот — машина выравнивается и дрифт заканчивается
    const tgt = hold ? P.dd * Math.max(0, Math.min(0.8, 0.25 + 0.3 * into + 0.2 * P.thr)) : 0;
    const rPath = P.ay / Math.max(4, v);
    MZ = (bt - tgt) * S.Iz * 16 - (r - rPath) * S.Iz * 2.2 + MZ * 0.15;
    FXd = -Math.abs(Math.sin(bt)) * m * G * 0.42 * Math.tanh(vx);   // боком машина тормозится шинами — скорость в дрифте падает
  }
  if (inp.hand && v > 4) { const bt = Math.atan2(vy, Math.max(1, Math.abs(vx))); if (Math.abs(bt) > 0.75) MZ += (bt - Math.sign(bt) * 0.75) * S.Iz * 12; }   // ручник не разворачивает целиком
  const dvx = (FX + FXd) / m + vy * r, dvy = FY / m - vx * r;
  P.vx += dvx * h; P.vy += dvy * h; P.r += MZ / S.Iz * h;
  // боковое скольжение гасится (шины держат), если не тянут ручник
  if (!inp.hand && !D && esp > 0.5 && v > 3) P.vy -= P.vy * Math.min(1, h * 4);
  P.ax += ((dvx - vy * r) - P.ax) * Math.min(1, h * 12); P.ay += ((dvy + vx * r) - P.ay) * Math.min(1, h * 12);
  // на малой скорости — кинематика (без дрожи шин)
  if (v < 2.5) { const k = 1 - v / 2.5; P.vy *= 1 - k * Math.min(1, h * 20); P.r += ((vx * Math.tan(d) / L) - P.r) * k * Math.min(1, h * 20); }
  // перемещение по трассе
  const c = Math.cos(P.psi), s = Math.sin(P.psi);
  const vs = (P.vx * c - P.vy * s) / Math.max(0.6, 1 + env.k * P.u), vl = P.vx * s + P.vy * c;
  P.s += vs * h; P.u -= vl * h;
  P.psi += (P.r - env.k * vs) * h;
  if (P.psi > Math.PI) P.psi -= 2 * Math.PI; else if (P.psi < -Math.PI) P.psi += 2 * Math.PI;
}

// отбойник: гасим скорость поперёк дороги, трение вдоль, разворот к дороге. Возвращает силу удара (м/с)
export function rail(P, uMin, uMax) {
  const out = P.u < uMin ? -1 : P.u > uMax ? 1 : 0; if (!out) return 0;
  P.u = out < 0 ? uMin : uMax;
  const c = Math.cos(P.psi), s = Math.sin(P.psi);
  let vs = P.vx * c - P.vy * s, vl = P.vx * s + P.vy * c;       // vl: влево +
  const into = out < 0 ? vl : -vl;                                // скорость в сторону отбойника
  let hit = 0;
  if (into > 0) { hit = into; vl = -vl * 0.25; vs *= Math.max(0.6, 1 - into * 0.03); }
  vs *= 0.996;
  P.vx = vs * c + vl * s; P.vy = -vs * s + vl * c;
  P.r *= 0.6; P.psi *= 0.92;
  return hit;
}
