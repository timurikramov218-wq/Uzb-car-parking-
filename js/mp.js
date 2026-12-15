// Сетевая игра вдвоём через Firebase Realtime Database (Google), как в Skyways.
// Комната — rooms/sm<КОД>/players/<uid>; каждый пишет только свой узел: состояние машины, поток (у хоста) и события.
// Через сервер Google — работает в любой сети, без прямого соединения между устройствами.
const FB_CFG = { apiKey: 'AIzaSyBu-Dzr9wF6jrl0y5eUE5Okp70bLhUFUD8', authDomain: 'skyways-61c6f.firebaseapp.com', databaseURL: 'https://skyways-61c6f-default-rtdb.europe-west1.firebasedatabase.app', projectId: 'skyways-61c6f', appId: '1:810722050231:web:384ad733578c1eb7370d32' };
const B = 'https://cdn.jsdelivr.net/npm/firebase@10.12.2/firebase-';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const script = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('lib')); document.head.append(s); });
let fbP = null;
const fb = () => fbP || (fbP = (async () => {
  if (!window.firebase) { await script(B + 'app-compat.js'); await Promise.all([script(B + 'auth-compat.js'), script(B + 'database-compat.js')]); }
  const app = firebase.apps.find(a => a.name === 'sm') || firebase.initializeApp(FB_CFG, 'sm');
  const auth = app.auth(), u = auth.currentUser || (await auth.signInAnonymously()).user;
  return { db: app.database(), uid: u.uid };
})().catch(e => { fbP = null; throw e; }));
const newCode = () => Array.from({ length: 4 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join('');
const NETERR = 'Нет связи с сервером. Проверь интернет.';

export const mp = {
  role: null, code: '', other: null, base: null, me: null, uid: null,
  on: { status() {}, open() {}, msg() {}, drop() {} },
  out: { p: null, tr: null, ev: [], n: 0, dirty: {} }, inN: { ev: 0, p: -1, tr: -1 }, last: 0, iv: 0,
  get live() { return !!this.other; },
  async host() {
    this.close(); this.role = 'host'; this.on.status('Создаём комнату…');
    let F; try { F = await fb(); } catch { this.fail(NETERR); return; }
    if (this.role !== 'host') return;
    for (let i = 0; i < 5; i++) {
      const code = newCode(), sn = await F.db.ref('rooms/sm' + code + '/players').once('value').catch(() => null);
      if (!sn) { this.fail(NETERR); return; }
      if (!sn.exists()) { this.code = code; break; }
    }
    if (!this.code) { this.fail('Не удалось создать комнату'); return; }
    await this.enter(F);
    if (this.role) this.on.status('wait');
  },
  async join(code) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) { this.on.status('Код — 4 символа'); return; }
    this.close(); this.role = 'guest'; this.code = code; this.on.status('Подключаемся…');
    let F; try { F = await fb(); } catch { this.fail(NETERR); return; }
    const sn = await F.db.ref('rooms/sm' + code + '/players').once('value').catch(() => null);
    if (!sn) { this.fail(NETERR); return; }
    const ps = Object.entries(sn.val() || {}).filter(([k, v]) => k !== F.uid && v && Date.now() - (v.ts || 0) < 60000);
    if (!ps.length) { this.fail('Комната ' + code + ' не найдена'); return; }
    if (ps.length > 1) { this.fail('В комнате уже двое'); return; }
    await this.enter(F);
  },
  async enter(F) {
    this.uid = F.uid; this.base = F.db.ref('rooms/sm' + this.code);
    this.me = this.base.child('players/' + F.uid);
    this.out = { p: null, tr: null, ev: [], n: 0, dirty: {} };
    try { this.me.onDisconnect().remove(); await this.me.set({ r: this.role, ts: firebase.database.ServerValue.TIMESTAMP }); }
    catch { this.fail(NETERR); return; }
    const pl = this.base.child('players');
    pl.on('child_added', s => { if (s.key !== this.uid && !this.other) this.link(s.key); });
    pl.on('child_removed', s => { if (s.key === this.other) this.dropped(); });
    clearInterval(this.iv); this.iv = setInterval(() => this.flush(), 66);
  },
  link(key) {
    this.other = key; this.first = true; this.inN = { ev: 0, p: -1, tr: -1 }; this.last = performance.now();
    this.base.child('players/' + key).on('value', s => this.recv(s.val()));
    this.on.open();
  },
  recv(v) {
    if (!v || !this.other) return;
    this.last = performance.now();
    const ev = (v.ev || []).filter(Boolean);
    if (this.first) {   // старые события (до нашего входа) не повторяем — только последнее «привет»
      this.first = false; const hi = ev.filter(e => e.m && e.m.t === 'hi').pop(); if (hi) this.on.msg(hi.m);
      this.inN.ev = ev.reduce((a, e) => Math.max(a, e.n || 0), 0);
    }
    for (const e of ev) if (e.n > this.inN.ev) { this.inN.ev = e.n; if (e.m && e.m.t === 'bye') { this.dropped(); return; } this.on.msg(e.m); }
    if (v.p && v.p.k !== this.inN.p) { this.inN.p = v.p.k; this.on.msg(v.p); }
    if (v.tr && v.trk !== this.inN.tr) { this.inN.tr = v.trk; this.on.msg({ t: 'tr', r: v.tr }); }
  },
  // состояние ('p', 'tr') — только последнее; остальное — события по порядку
  send(o) {
    if (!this.me) return;
    const O = this.out;
    if (o.t === 'p') { O.p = { ...o, k: (O.p?.k || 0) + 1 }; O.dirty.p = 1; }
    else if (o.t === 'tr') { O.tr = o.r; O.trk = (O.trk || 0) + 1; O.dirty.tr = 1; }
    else if (o.t !== 'ping') { O.ev.push({ n: ++O.n, m: o }); if (O.ev.length > 30) O.ev.shift(); O.dirty.ev = 1; }
  },
  flush() {
    const O = this.out, d = O.dirty; if (!this.me) return;
    const u = {};
    if (d.p) u.p = O.p; if (d.tr) { u.tr = O.tr.length ? O.tr : null; u.trk = O.trk; } if (d.ev) u.ev = O.ev;
    if (!Object.keys(u).length) { if (performance.now() - (this.lastW || 0) < 5000) return; }
    u.ts = firebase.database.ServerValue.TIMESTAMP; this.lastW = performance.now();
    O.dirty = {}; try { this.me.update(u).catch(() => {}); } catch {}
  },
  tick() { if (this.other && performance.now() - this.last > 20000) this.dropped(); },
  dropped() {
    if (!this.other) return;
    this.base?.child('players/' + this.other).off(); this.other = null;
    this.on.drop();
    if (this.role === 'host') { this.on.status('wait'); return; }   // комната остаётся открытой
    this.close(); this.on.status('Связь с другом потеряна');
  },
  fail(text) { this.close(); this.on.status(text); },
  close() {
    clearInterval(this.iv); this.iv = 0;
    const had = this.other;
    if (this.base) { this.base.child('players').off(); if (this.other) this.base.child('players/' + this.other).off(); }
    if (this.me) { try { this.me.onDisconnect().cancel(); this.me.remove(); } catch {} }
    this.base = this.me = null; this.other = null; this.role = null; this.code = '';
    if (had) this.on.drop();
  },
};
