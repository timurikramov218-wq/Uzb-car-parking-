// Сетевая игра вдвоём: прямое соединение браузер–браузер (WebRTC через PeerJS).
// Один создаёт комнату (код из 4 символов), второй входит по коду. Сервер нужен только для знакомства.
const LIB = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js';
const PREFIX = 'shashkimania-room-';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let libP = null;
const loadLib = () => libP || (libP = new Promise((res, rej) => {
  if (window.Peer) return res();
  const s = document.createElement('script'); s.src = LIB; s.async = true;
  s.onload = () => res(); s.onerror = () => { libP = null; rej(new Error('lib')); };
  document.head.append(s);
}));
const newCode = () => Array.from({ length: 4 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join('');

export const mp = {
  role: null,          // 'host' | 'guest' | null
  code: '', peer: null, conn: null, last: 0, lastSend: 0,
  on: { status() {}, open() {}, msg() {}, drop() {} },
  get live() { return !!(this.conn && this.conn.open); },
  async host() {
    this.close(); this.role = 'host'; this.on.status('Создаём комнату…');
    try { await loadLib(); } catch { this.fail('Нет связи с сервером. Проверь интернет.'); return; }
    const tryOpen = (n) => {
      const code = newCode(), peer = new window.Peer(PREFIX + code, { debug: 0 });
      this.peer = peer;
      peer.on('open', () => { this.code = code; this.on.status('wait'); });
      peer.on('error', e => {
        if (e.type === 'unavailable-id' && n < 4) { peer.destroy(); tryOpen(n + 1); return; }
        if (!this.live) this.fail(e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' ? 'Нет связи с сервером. Проверь интернет.' : 'Ошибка: ' + e.type);
      });
      peer.on('connection', c => {
        if (this.live) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
        this.bind(c);
      });
      peer.on('disconnected', () => { if (this.peer === peer && !peer.destroyed) try { peer.reconnect(); } catch {} });
    };
    tryOpen(0);
  },
  async join(code) {
    code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) { this.on.status('Код — 4 символа'); return; }
    this.close(); this.role = 'guest'; this.code = code; this.on.status('Подключаемся…');
    try { await loadLib(); } catch { this.fail('Нет связи с сервером. Проверь интернет.'); return; }
    const peer = new window.Peer({ debug: 0 }); this.peer = peer;
    peer.on('open', () => this.bind(peer.connect(PREFIX + code, { reliable: true, serialization: 'json' })));
    peer.on('error', e => { if (!this.live) this.fail(e.type === 'peer-unavailable' ? 'Комната ' + code + ' не найдена' : e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' ? 'Нет связи с сервером. Проверь интернет.' : 'Ошибка: ' + e.type); });
    // если за 15 с соединение не установилось — скорее всего, сеть не пропускает
    setTimeout(() => { if (this.peer === peer && !this.live && this.role) this.fail('Не удалось соединиться. Попробуй другую сеть (Wi-Fi/мобильный).'); }, 15000);
  },
  bind(c) {
    this.conn = c;
    c.on('open', () => { this.last = performance.now(); this.on.open(); });
    clearInterval(this.iv); this.iv = setInterval(() => this.tick(), 1000);   // пинг и без кадров (пауза, свёрнутая вкладка)
    c.on('data', d => { this.last = performance.now(); if (d && d.t === 'full') { this.fail('В комнате уже двое'); return; } if (d && d.t !== 'ping') this.on.msg(d); });
    c.on('close', () => this.dropped());
    c.on('error', () => this.dropped());
  },
  send(o) { if (this.live) { try { this.conn.send(o); this.lastSend = performance.now(); } catch {} } },
  // вызывается каждый кадр: держим связь и замечаем пропажу друга
  tick() {
    if (!this.live) return;
    const now = performance.now();
    if (now - this.lastSend > 1000) this.send({ t: 'ping' });
    if (now - this.last > 20000) this.dropped();   // тяжёлый кадр (загрузка участка трассы) не должен рвать связь
  },
  dropped() {
    if (!this.conn) return;
    const was = this.conn; this.conn = null; try { was.close(); } catch {}
    if (this.role === 'host' && this.peer && !this.peer.destroyed) { this.on.drop(); this.on.status('wait'); return; }   // комната остаётся открытой
    this.on.drop(); this.close(); this.on.status('Связь с другом потеряна');
  },
  fail(text) { this.close(); this.on.status(text); },
  close() {
    const had = this.conn; if (had) { try { had.send({ t: 'bye' }); } catch {} try { had.close(); } catch {} }
    this.conn = null; if (this.peer) { try { this.peer.destroy(); } catch {} } this.peer = null; this.role = null; this.code = '';
    if (had) this.on.drop();
  },
};
