import * as THREE from 'three';

// Процедурные текстуры высокого разрешения: асфальт с разметкой, окна небоскрёбов, неон, шум для рельефа.
export const TEX = {};

function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true }), w, h);
  return c;
}
function tex(c, { repeat = true, srgb = true, aniso = 16 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
// карта нормалей из яркости
function normalFrom(src, strength = 2) {
  const w = src.width, h = src.height, d = src.getContext('2d').getImageData(0, 0, w, h).data;
  const L = (x, y) => { x = (x + w) % w; y = (y + h) % h; const i = (y * w + x) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 765; };
  return tex(canvas(w, h, (g) => {
    const out = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (L(x + 1, y) - L(x - 1, y)) * strength, dy = (L(x, y + 1) - L(x, y - 1)) * strength, l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      out.data[i] = (-dx / l * 0.5 + 0.5) * 255; out.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
    }
    g.putImageData(out, 0, 0);
  }), { srgb: false });
}
// мелкое зерно асфальта
function grain(g, w, h, base, amp, seedDots = 0.03) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let n = (Math.random() - 0.5) * amp;
    if (Math.random() < seedDots) n += 30 * Math.random();
    d[i] += n; d[i + 1] += n; d[i + 2] += n * 1.04;
  }
  g.putImageData(img, 0, 0);
}

// ширина полотна (м) и разметка: наши 3 полосы справа (u 0..10.5), встречные 2 слева (u -7..0), обочины
export const ROAD = { left: -9, right: 12.5, lane: 3.5, ours: [1.75, 5.25, 8.75], oncoming: [-1.75, -5.25] };

export function makeTextures(maxAniso = 16) {
  const W = 2048, H = 2048, span = ROAD.right - ROAD.left, px = u => (u - ROAD.left) / span * W;
  // асфальт: щебень разной крупности, пятна, накатанные колеи, масляные дорожки, трещины, заливка трещин битумом,
  // заплатки; разметка — краской с потёртостями. Параллельно рисуется карта шероховатости тех же мест.
  const rough = canvas(1024, 1024, g => { g.fillStyle = '#d4d4d4'; g.fillRect(0, 0, 1024, 1024); }), rg = rough.getContext('2d'), RS = 1024 / W;
  const R = (fn) => { rg.save(); rg.scale(RS, RS); fn(rg); rg.restore(); };
  const roadC = canvas(W, H, (g) => {
    g.fillStyle = '#2b2d30'; g.fillRect(0, 0, W, H);
    // крупные пятна тона
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * W, y = Math.random() * H, r = 40 + Math.random() * 220, l = Math.random() < 0.5, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, l ? 'rgba(80,80,78,0.10)' : 'rgba(8,8,10,0.13)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // зерно и щебень
    const img = g.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      let n = (Math.random() - 0.5) * 16; const r = Math.random();
      if (r < 0.06) n += 8 + Math.random() * 22; else if (r < 0.1) n -= 10 + Math.random() * 8;
      d[i] += n; d[i + 1] += n; d[i + 2] += n * 1.03;
    }
    g.putImageData(img, 0, 0);
    // отдельные светлые камешки 2–4 px
    for (let i = 0; i < 16000; i++) { const v = 58 + Math.random() * 34 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 5},0.55)`; const sz = 1.2 + Math.random() * 1.8; g.fillRect(Math.random() * W, Math.random() * H, sz, sz * (0.6 + Math.random() * 0.8)); }
    // колеи: отполированные шинами полосы (темнее, глаже) и масляная дорожка посередине полосы
    for (const c of [...ROAD.ours, ...ROAD.oncoming]) {
      for (const o of [-0.88, 0.88]) {
        const x = px(c + o), gr = g.createLinearGradient(x - 34, 0, x + 34, 0);
        gr.addColorStop(0, 'rgba(12,12,14,0)'); gr.addColorStop(0.5, 'rgba(12,12,14,0.3)'); gr.addColorStop(1, 'rgba(12,12,14,0)'); g.fillStyle = gr; g.fillRect(x - 34, 0, 68, H);
        R(r => { const q = r.createLinearGradient(x - 34, 0, x + 34, 0); q.addColorStop(0, 'rgba(150,150,150,0)'); q.addColorStop(0.5, 'rgba(150,150,150,0.55)'); q.addColorStop(1, 'rgba(150,150,150,0)'); r.fillStyle = q; r.fillRect(x - 34, 0, 68, H); });
      }
      const x = px(c);
      for (let y = 0; y < H; y += 3) { const w = 10 + Math.sin(y * 0.01 + c) * 6 + Math.random() * 6; g.fillStyle = `rgba(6,6,8,${0.05 + Math.random() * 0.09})`; g.fillRect(x - w / 2 + (Math.random() - 0.5) * 8, y, w, 3); }
    }
    // заплатки: прямоугольники свежего (темнее) или старого (светлее) асфальта с чёткими краями
    for (let i = 0; i < 5; i++) {
      const lane = [...ROAD.ours, ...ROAD.oncoming][Math.floor(Math.random() * 5)], w = (1.2 + Math.random() * 2) * W / span, h = 80 + Math.random() * 260, x = px(lane) - w / 2 + (Math.random() - 0.5) * 40, y = Math.random() * (H - h);
      const dark = Math.random() < 0.6; g.fillStyle = dark ? 'rgba(10,10,12,0.35)' : 'rgba(90,90,88,0.18)'; g.fillRect(x, y, w, h);
      g.strokeStyle = 'rgba(5,5,6,0.7)'; g.lineWidth = 2.5; g.strokeRect(x, y, w, h);
      R(r => { r.fillStyle = dark ? 'rgba(120,120,120,0.35)' : 'rgba(255,255,255,0.2)'; r.fillRect(x, y, w, h); });
    }
    // трещины и битумная заливка (блестит)
    const crack = (x, y, len, ang, tar) => {
      g.beginPath(); g.moveTo(x, y); const pts = [[x, y]];
      for (let k = 0; k < len; k++) { ang += (Math.random() - 0.5) * 0.9; x += Math.cos(ang) * 14; y += Math.sin(ang) * 14; g.lineTo(x, y); pts.push([x, y]); }
      g.strokeStyle = tar ? 'rgba(4,4,5,0.85)' : 'rgba(6,6,7,0.8)'; g.lineWidth = tar ? 5 + Math.random() * 3 : 1.6; g.stroke();
      if (tar) R(r => { r.beginPath(); pts.forEach(([a, b], i) => (i ? r.lineTo(a, b) : r.moveTo(a, b))); r.strokeStyle = 'rgba(40,40,40,1)'; r.lineWidth = 7; r.stroke(); });
    };
    for (let i = 0; i < 16; i++) crack(Math.random() * W, Math.random() * H, 8 + Math.random() * 26, Math.random() * Math.PI * 2, false);
    for (let i = 0; i < 9; i++) crack(Math.random() * W, Math.random() * H, 10 + Math.random() * 30, Math.random() < 0.5 ? Math.PI / 2 : Math.random() * 6.28, true);
    // продольный шов укладки по оси
    g.fillStyle = 'rgba(5,5,6,0.5)'; g.fillRect(px(0) - 1, 0, 2, H);
    // обочины: светлее, пыль и песок к краю
    for (const [a, b, dir] of [[0, px(-7.2), -1], [px(10.7), W, 1]]) {
      g.fillStyle = 'rgba(110,106,98,0.16)'; g.fillRect(a, 0, b - a, H);
      const e = dir < 0 ? a : b, gr = g.createLinearGradient(e, 0, e - dir * 120, 0); gr.addColorStop(0, 'rgba(120,104,82,0.45)'); gr.addColorStop(1, 'rgba(120,104,82,0)'); g.fillStyle = gr; g.fillRect(Math.min(e, e - dir * 120), 0, 120, H);
    }
    // разметка: рисуем на отдельном слое, «истираем» шумом и накладываем
    const mk = canvas(W, H, () => {}), m = mk.getContext('2d');
    const paint = (u, w, col, dash) => {
      m.fillStyle = col; const x = px(u) - w * W / span / 2, ww = w * W / span;
      const rect = (y, hh) => { m.fillRect(x, y, ww, hh); R(r => { r.fillStyle = 'rgba(110,110,110,1)'; r.fillRect(x, y, ww, hh); }); };
      if (!dash) rect(0, H); else for (let y = 0; y < H; y += H / 2) rect(y, H / 2 * dash);
    };
    paint(-7, 0.16, '#efeee6'); paint(10.5, 0.16, '#efeee6');
    paint(-0.11, 0.12, '#e8b318', 0.5); paint(0.11, 0.12, '#e8b318', 0.5);
    paint(3.5, 0.13, '#efeee6', 0.25); paint(7, 0.13, '#efeee6', 0.25); paint(-3.5, 0.13, '#efeee6', 0.25);
    m.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 60000; i++) { m.fillStyle = `rgba(0,0,0,${0.3 + Math.random() * 0.7})`; const sz = 1 + Math.random() * 3; m.fillRect(Math.random() * W, Math.random() * H, sz, sz); }
    for (let i = 0; i < 40; i++) { const y = Math.random() * H, gr = m.createLinearGradient(0, y, 0, y + 200); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); m.fillStyle = gr; m.fillRect(0, y, W, 200); }
    g.globalAlpha = 0.95; g.drawImage(mk, 0, 0); g.globalAlpha = 1;
  });
  TEX.road = tex(roadC); TEX.road.wrapS = THREE.ClampToEdgeWrapping; TEX.road.anisotropy = maxAniso;
  TEX.roadN = normalFrom(roadC, 1.8); TEX.roadN.wrapS = THREE.ClampToEdgeWrapping; TEX.roadN.anisotropy = maxAniso;
  // шероховатость: колеи и битум глаже, разметка глаже — фары и фонари бликуют
  { const d = rg.getImageData(0, 0, 1024, 1024); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 30; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } rg.putImageData(d, 0, 0); }
  TEX.roadR = tex(rough, { srgb: false }); TEX.roadR.wrapS = THREE.ClampToEdgeWrapping;
  // плавный крупный шум — разнообразие тона дороги и лужи (чтобы не было видно повтора текстуры)
  TEX.macro = (() => {
    const n = 256, c = canvas(n, n, () => {}), g = c.getContext('2d'), img = g.createImageData(n, n), lat = [];
    for (let o = 0; o < 4; o++) { const f = 4 << o, a = []; for (let i = 0; i < f * f; i++) a.push(Math.random()); lat.push([f, a]); }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let v = 0, amp = 0.5, tot = 0;
      for (const [f, a] of lat) { const fx = x / n * f, fy = y / n * f, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), at = (i, j) => a[((j % f) * f + (i % f))];
        v += amp * ((at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy); tot += amp; amp *= 0.5; }
      const k = (y * n + x) * 4, val = v / tot * 255; img.data[k] = img.data[k + 1] = img.data[k + 2] = val; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0); return tex(c, { srgb: false });
  })();

  // окна небоскрёбов: днём стекло, ночью часть окон светится (тот же атлас, эмиссия отдельной картой)
  const winW = 512, winH = 1024;
  const facade = (lit) => canvas(winW, winH, (g, w, h) => {
    g.fillStyle = lit ? '#000' : '#7d8794'; g.fillRect(0, 0, w, h);
    const cw = 32, ch = 40;
    for (let y = 0; y < h; y += ch) for (let x = 0; x < w; x += cw) {
      const r = Math.random();
      if (lit) { if (r < 0.42) { const warm = Math.random() < 0.75; g.fillStyle = warm ? `hsl(${36 + Math.random() * 14},${70 + Math.random() * 20}%,${55 + Math.random() * 25}%)` : `hsl(200,60%,${60 + Math.random() * 20}%)`; g.fillRect(x + 4, y + 5, cw - 8, ch - 12); } }
      else { const v = 60 + Math.random() * 50 | 0; g.fillStyle = `rgb(${v - 20},${v},${v + 22})`; g.fillRect(x + 3, y + 4, cw - 6, ch - 10); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 3, y + 4, cw - 6, 3); }
    }
    if (!lit) { g.fillStyle = 'rgba(30,34,40,0.9)'; for (let y = 0; y < h; y += ch) g.fillRect(0, y + ch - 6, w, 6); }
  });
  TEX.facade = tex(facade(false)); TEX.facadeLit = tex(facade(true));
  // неоновые вывески
  const neon = canvas(1024, 512, (g, w, h) => {
    const items = [['SHASHKI', '#ff2e88'], ['NITRO', '#22d3ff'], ['24/7', '#ffd23f'], ['CAFE', '#7cff5a'], ['HOTEL', '#b05cff'], ['TAXI', '#ffb000'], ['BAR', '#ff4040'], ['GARAGE', '#4ad6ff']];
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    items.forEach(([t, c], i) => {
      const x = (i % 2) * w / 2, y = Math.floor(i / 2) * h / 4;
      g.shadowColor = c; g.shadowBlur = 18; g.fillStyle = c; g.font = '800 72px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(t, x + w / 4, y + h / 8); g.shadowBlur = 0;
    });
  });
  TEX.neon = tex(neon, { repeat: false });
  // шум для рельефа/песка/снега/травы
  TEX.noise = tex(canvas(512, 512, (g, w, h) => grain(g, w, h, '#808080', 70, 0)), { srgb: false });
  TEX.noiseN = normalFrom(TEX.noise.image, 2.5);
  // кора/хвоя/скалы — общий детальный шум
  TEX.rock = tex(canvas(512, 512, (g, w, h) => {
    grain(g, w, h, '#8a857c', 60, 0);
    g.strokeStyle = 'rgba(40,36,32,0.35)'; g.lineWidth = 2;
    for (let i = 0; i < 70; i++) { let x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 60; y += Math.random() * 30; g.lineTo(x, y); } g.stroke(); }
  }));
  TEX.rockN = normalFrom(TEX.rock.image, 3);
  // ----- дома: штукатурка, черепица, кирпич, доски, витрины -----
  TEX.plaster = tex(canvas(512, 512, (g, w, h) => {
    grain(g, w, h, '#e9e5dc', 14, 0.01);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '120,110,95' : '255,255,250'},${0.012 + Math.random() * 0.025})`; const r = 6 + Math.random() * 40; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, r, 0, 7); g.fill(); }
    // подтёки от подоконников и у земли
    for (let i = 0; i < 18; i++) { const x = Math.random() * w, y0 = Math.random() * h, gr = g.createLinearGradient(0, y0, 0, y0 + 90); gr.addColorStop(0, 'rgba(90,82,70,0.10)'); gr.addColorStop(1, 'rgba(90,82,70,0)'); g.fillStyle = gr; g.fillRect(x, y0, 6 + Math.random() * 18, 90); }
  }));
  TEX.plasterN = normalFrom(TEX.plaster.image, 1.4);
  TEX.tiles = tex(canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#8f8f8f'; g.fillRect(0, 0, w, h);
    const tw = 32, th = 40;
    for (let r = 0, y = 0; y < h; r++, y += th) for (let x = -(r % 2) * tw / 2; x < w; x += tw) {
      const v = 150 + Math.random() * 60 | 0, gr = g.createLinearGradient(0, y, 0, y + th);
      gr.addColorStop(0, `rgb(${v * 0.62 | 0},${v * 0.62 | 0},${v * 0.62 | 0})`); gr.addColorStop(0.75, `rgb(${v},${v},${v})`); gr.addColorStop(1, `rgb(${v * 0.45 | 0},${v * 0.45 | 0},${v * 0.45 | 0})`);
      g.fillStyle = gr; g.beginPath(); g.moveTo(x + 1, y); g.lineTo(x + tw - 1, y); g.lineTo(x + tw - 2, y + th - 4); g.quadraticCurveTo(x + tw / 2, y + th + 3, x + 2, y + th - 4); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + tw * 0.25, y + 4, tw * 0.18, th - 12);
      if (Math.random() < 0.12) { g.fillStyle = 'rgba(60,70,40,0.25)'; g.fillRect(x + 3, y + th * 0.5, tw - 6, th * 0.4); }
    }
  }));
  TEX.tilesN = normalFrom(TEX.tiles.image, 3);
  TEX.brick = tex(canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#c9c2b6'; g.fillRect(0, 0, w, h);
    const bw = 64, bh = 21;
    for (let r = 0, y = 0; y < h; r++, y += bh) for (let x = -(r % 2) * bw / 2; x < w; x += bw) { const v = Math.random(); g.fillStyle = `rgb(${150 + v * 50 | 0},${70 + v * 30 | 0},${52 + v * 20 | 0})`; g.fillRect(x + 2, y + 2, bw - 4, bh - 4); }
  }));
  TEX.brickN = normalFrom(TEX.brick.image, 2.5);
  TEX.wood = tex(canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#7a5434'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) { g.fillStyle = `rgba(0,0,0,${0.25 + Math.random() * 0.2})`; g.fillRect(x, 0, 2, h); for (let i = 0; i < 30; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '40,24,12' : '150,110,70'},0.25)`; g.beginPath(); const xx = x + 4 + Math.random() * 26; g.moveTo(xx, 0); g.bezierCurveTo(xx + 3, h * 0.3, xx - 3, h * 0.6, xx + 1, h); g.stroke(); } }
  }));
  // витрины первых этажей: днём стекло с отражением, ночью — свет и силуэты товаров
  const shop = lit => canvas(1024, 128, (g, w, h) => {
    g.fillStyle = lit ? '#000' : '#2c3138'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 128) {
      const warm = Math.random() < 0.6;
      if (lit) { const gr = g.createLinearGradient(0, 18, 0, h); gr.addColorStop(0, warm ? '#ffd9a0' : '#bfe6ff'); gr.addColorStop(1, warm ? '#c07a30' : '#3a7fb0'); g.fillStyle = gr; g.fillRect(x + 6, 22, 116, h - 26);
        g.fillStyle = 'rgba(0,0,0,0.55)'; for (let i = 0; i < 6; i++) g.fillRect(x + 12 + Math.random() * 96, h - 10 - Math.random() * 50, 6 + Math.random() * 12, 60); }
      else { const gr = g.createLinearGradient(x, 0, x + 128, h); gr.addColorStop(0, '#5d6874'); gr.addColorStop(0.5, '#9aa7b4'); gr.addColorStop(1, '#46505a'); g.fillStyle = gr; g.fillRect(x + 6, 22, 116, h - 26); }
      g.fillStyle = lit ? `hsl(${Math.random() * 360},80%,60%)` : '#1b1e22'; g.fillRect(x + 6, 4, 116, 14);
    }
  });
  TEX.shop = tex(shop(false)); TEX.shopLit = tex(shop(true));
  // магазины первых этажей: интерьеры 8 типов (атлас 4×2, тайл 512) — видны сквозь витрины
  // 0 супермаркет, 1 кофейня, 2 одежда, 3 аптека, 4 электроника, 5 пекарня, 6 цветы, 7 банк
  const RR = (a, b) => a + Math.random() * (b - a), pk = a => a[Math.floor(Math.random() * a.length)];
  const person = (g, x, y, s, c = 'rgba(25,22,20,0.85)') => { g.fillStyle = c; g.beginPath(); g.arc(x, y - s * 0.92, s * 0.11, 0, 7); g.fill(); g.beginPath(); g.moveTo(x - s * 0.16, y - s * 0.78); g.lineTo(x + s * 0.16, y - s * 0.78); g.lineTo(x + s * 0.12, y - s * 0.38); g.lineTo(x + s * 0.09, y); g.lineTo(x - s * 0.09, y); g.lineTo(x - s * 0.12, y - s * 0.38); g.closePath(); g.fill(); };
  const shelves = (g, x0, x1, y0, y1, rows, cols, dark = '#3a3530') => {
    g.fillStyle = dark; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    const rh = (y1 - y0) / rows;
    for (let r = 0; r < rows; r++) { const yb = y0 + (r + 1) * rh; g.fillStyle = '#d9d4cc'; g.fillRect(x0, yb - 5, x1 - x0, 5);
      for (let x = x0 + 3; x < x1 - 8;) { const w = RR(7, 18), h = RR(rh * 0.45, rh * 0.85); g.fillStyle = pk(cols); g.fillRect(x, yb - 5 - h, w, h); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + 1, yb - 5 - h + 2, 2, h - 4); x += w + RR(1, 4); } }
  };
  const store = canvas(2048, 1024, (g) => {
    for (let t = 0; t < 8; t++) {
      const X = (t % 4) * 512, Y = Math.floor(t / 4) * 512;
      g.save(); g.translate(X, Y); g.beginPath(); g.rect(0, 0, 512, 512); g.clip();
      const wall = ['#efe9dc', '#6b4a33', '#e8e2da', '#f4f7f5', '#20252c', '#c79a62', '#e9efe4', '#d6d9de'][t], floor = ['#b9b4aa', '#4a3424', '#c9c1b5', '#dfe3e0', '#3a3f46', '#8a6a45', '#a7a08f', '#8d939b'][t];
      g.fillStyle = wall; g.fillRect(0, 0, 512, 512);
      const gr = g.createLinearGradient(0, 430, 0, 512); gr.addColorStop(0, floor); gr.addColorStop(1, '#00000088'); g.fillStyle = gr; g.fillRect(0, 440, 512, 72);
      g.fillStyle = '#f3f1ea'; g.fillRect(0, 0, 512, 26);                                         // потолок
      for (let x = 40; x < 512; x += 110) { g.fillStyle = '#fffdf2'; g.fillRect(x, 6, 60, 10); }   // светильники
      const lightPool = (x, w) => { const p = g.createRadialGradient(x, 40, 5, x, 40, w); p.addColorStop(0, 'rgba(255,250,230,0.35)'); p.addColorStop(1, 'rgba(255,250,230,0)'); g.fillStyle = p; g.fillRect(x - w, 0, w * 2, 300); };
      switch (t) {
        case 0: shelves(g, 10, 250, 120, 440, 5, ['#e63946', '#f1c40f', '#2a9d8f', '#e76f51', '#457b9d', '#ffffff', '#8ac926', '#ff9f1c']); shelves(g, 270, 500, 120, 440, 5, ['#d62828', '#fcbf49', '#06d6a0', '#118ab2', '#f4a261', '#ffffff']);
          g.fillStyle = '#c0392b'; g.fillRect(0, 70, 512, 26); g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.fillText('ФРУКТЫ · МОЛОКО · ХЛЕБ', 120, 90); person(g, 200, 470, 150); person(g, 380, 475, 140, 'rgba(40,30,25,0.8)'); break;
        case 1: g.fillStyle = '#3d2a1d'; g.fillRect(0, 60, 512, 110); g.fillStyle = '#f5e6c8'; g.font = 'bold 22px serif'; g.fillText('ESPRESSO  45 000', 40, 100); g.fillText('LATTE  48 000', 40, 135); g.fillText('ЧАЙ  20 000', 300, 100);
          g.fillStyle = '#2a1c12'; g.fillRect(260, 300, 252, 150); g.fillStyle = '#a0522d'; g.fillRect(260, 290, 252, 14); g.fillStyle = '#c0c0c0'; g.fillRect(320, 250, 60, 40);
          for (const x of [70, 190]) { g.fillStyle = '#1a120c'; g.fillRect(x - 40, 380, 80, 8); g.fillRect(x - 3, 388, 6, 60); g.strokeStyle = '#ffd27a'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 26); g.lineTo(x, 200); g.stroke(); g.fillStyle = '#ffcf70'; g.beginPath(); g.arc(x, 210, 16, Math.PI, 0); g.fill(); }
          person(g, 120, 450, 120); person(g, 400, 300, 110, 'rgba(20,14,10,0.9)'); break;
        case 2: for (let k = 0; k < 3; k++) { const x0 = 30 + k * 160; g.fillStyle = '#888'; g.fillRect(x0, 180, 130, 4); for (let x = x0 + 4; x < x0 + 126; x += 9) { g.fillStyle = pk(['#2b2d42', '#8d99ae', '#ef233c', '#edf2f4', '#a68a64', '#264653', '#e9c46a']); g.fillRect(x, 184, 8, RR(110, 160)); } }
          for (const x of [100, 260, 420]) { g.fillStyle = '#f0ebe3'; g.beginPath(); g.arc(x, 360, 12, 0, 7); g.fill(); g.fillStyle = pk(['#222', '#b5838d', '#6d6875', '#e5989b']); g.fillRect(x - 22, 374, 44, 70); g.fillStyle = '#ccc'; g.fillRect(x - 2, 444, 4, 30); }
          lightPool(100, 120); lightPool(400, 120); break;
        case 3: g.fillStyle = '#ffffff'; g.fillRect(0, 100, 512, 340); shelves(g, 20, 492, 120, 330, 4, ['#ffffff', '#d8f3dc', '#95d5b2', '#e63946', '#a8dadc', '#f1faee'], '#e4ece8');
          g.fillStyle = '#2bb24c'; g.fillRect(200, 40, 112, 50); g.fillStyle = '#fff'; g.fillRect(244, 46, 24, 38); g.fillRect(230, 58, 52, 14);
          g.fillStyle = '#f7f7f7'; g.fillRect(60, 360, 392, 90); g.fillStyle = '#2bb24c'; g.fillRect(60, 360, 392, 8); person(g, 256, 360, 110, 'rgba(240,240,240,0.95)'); person(g, 120, 480, 150); break;
        case 4: for (let k = 0; k < 6; k++) { const x = 20 + (k % 3) * 165, y = 80 + Math.floor(k / 3) * 140; g.fillStyle = '#0b0d10'; g.fillRect(x, y, 150, 100); const sg = g.createLinearGradient(x, y, x + 150, y + 100); sg.addColorStop(0, pk(['#3a86ff', '#8338ec', '#06d6a0', '#ff006e'])); sg.addColorStop(1, pk(['#001233', '#023e8a', '#3c096c'])); g.fillStyle = sg; g.fillRect(x + 5, y + 5, 140, 90); }
          g.fillStyle = '#d8dee6'; g.fillRect(40, 380, 432, 20); for (let x = 60; x < 460; x += 45) { g.fillStyle = '#111'; g.fillRect(x, 360, 24, 20); g.fillStyle = '#5aa9ff'; g.fillRect(x + 2, 362, 20, 14); }
          person(g, 150, 480, 140); person(g, 360, 478, 135); break;
        case 5: shelves(g, 20, 492, 110, 330, 3, ['#d4a373', '#c68b59', '#e9c46a', '#b5651d', '#f4d58d', '#8b5a2b'], '#6b4a2b');
          g.fillStyle = '#5c3d22'; g.fillRect(40, 360, 432, 90); g.fillStyle = '#e8c38f'; g.fillRect(40, 352, 432, 10);
          for (let x = 60; x < 450; x += 36) { g.fillStyle = '#d9a05b'; g.beginPath(); g.ellipse(x + 14, 345, 16, 9, 0, 0, 7); g.fill(); }
          person(g, 300, 352, 100, 'rgba(250,245,235,0.95)'); lightPool(256, 200); break;
        case 6: for (let k = 0; k < 40; k++) { const x = RR(10, 500), y = RR(180, 430), r = RR(14, 34); g.fillStyle = pk(['#2d6a4f', '#40916c', '#52b788', '#1b4332']); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); for (let j = 0; j < 4; j++) { g.fillStyle = pk(['#ff4d6d', '#ffb3c1', '#ffd60a', '#ffffff', '#c77dff', '#ff7f51']); g.beginPath(); g.arc(x + RR(-r, r) * 0.7, y + RR(-r, r) * 0.7, RR(4, 9), 0, 7); g.fill(); } }
          g.fillStyle = '#7f5539'; for (let x = 30; x < 500; x += 70) g.fillRect(x, 430, 50, 20); break;
        case 7: g.fillStyle = '#1d3557'; g.fillRect(0, 60, 512, 40); g.fillStyle = '#fff'; g.font = 'bold 22px sans-serif'; g.fillText('КУРС  USD  12 650   EUR  13 720', 40, 88);
          for (let k = 0; k < 3; k++) { const x = 30 + k * 165; g.fillStyle = '#e9ecef'; g.fillRect(x, 330, 140, 110); g.fillStyle = '#1d3557'; g.fillRect(x, 322, 140, 10); g.fillStyle = '#111'; g.fillRect(x + 40, 280, 60, 40); g.fillStyle = '#4ea8de'; g.fillRect(x + 43, 283, 54, 32); person(g, x + 70, 330, 90, 'rgba(30,40,60,0.9)'); }
          person(g, 120, 485, 150); lightPool(256, 260); break;
      }
      g.restore();
    }
  });
  TEX.store = tex(store, { repeat: false });
  // вывески: 8 строк 1024×64, по типу магазина
  const SIGNS = [['SUPERMARKET', '#c1121f', '#fff'], ['КОФЕЙНЯ', '#3b2416', '#ffd28a'], ['ОДЕЖДА · FASHION', '#111', '#f1f1f1'], ['+ АПТЕКА', '#ffffff', '#1f9d3a'], ['ЭЛЕКТРОНИКА', '#0b3d91', '#7fd4ff'], ['НОН · ПЕКАРНЯ', '#6f4518', '#ffe8b0'], ['ЦВЕТЫ', '#f8edeb', '#d6336c'], ['БАНК', '#1d3557', '#ffd166']];
  TEX.storeSign = tex(canvas(1024, 512, (g) => {
    SIGNS.forEach(([txt, bg, fg], k) => { const y = k * 64; g.fillStyle = bg; g.fillRect(0, y, 1024, 64); g.strokeStyle = fg; g.globalAlpha = 0.5; g.lineWidth = 3; g.strokeRect(6, y + 6, 1012, 52); g.globalAlpha = 1;
      g.fillStyle = fg; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 512, y + 34); });
  }), { repeat: false });
  // маркизы: 4 расцветки полос
  TEX.awning = tex(canvas(256, 256, (g) => {
    [['#b5172b', '#f6efe6'], ['#1f5f3a', '#f2ede0'], ['#1d3557', '#eef1f4'], ['#3b2a20', '#d8b47a']].forEach(([a, b], k) => { for (let x = 0; x < 256; x += 32) { g.fillStyle = a; g.fillRect(x, k * 64, 16, 64); g.fillStyle = b; g.fillRect(x + 16, k * 64, 16, 64); } g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, k * 64 + 56, 256, 8); });
  }));

  // звёзды/мягкий ореол для фар и фонарей
  TEX.glow = tex(canvas(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }), { repeat: false });
  return TEX;
}

// Фототекстуры земли (Poly Haven, CC0): цвет + карта нормалей, вшиты в сборку (window.__TEX) или грузятся из textures/
export const PHOTO = {};
export const PHOTO_NAMES = ['grass', 'grassrock', 'leaves', 'rocks', 'rockface', 'cliff', 'dryground', 'sand', 'redsoil', 'snow', 'beach', 'concrete'];
// фотофасады ambientCG (CC0): размер плитки текстуры в метрах (квадратная), есть ли карта металличности (стёкла)
// r × c — сетка окон (этажи × пролёты) на одну плитку: по ней строятся комнаты за стёклами
export const FACADES = [{ t: 28, m: false }, { t: 21, m: true, r: 6, c: 6 }, { t: 21, m: true, r: 6, c: 6 }, { t: 21, m: true, r: 6, c: 6 }, { t: 43, m: true, r: 12, c: 8 }, { t: 43, m: true, r: 12, c: 8 }, { t: 43, m: true, r: 12, c: 12 }, { t: 28, m: true, r: 8, c: 8 }, { t: 43, m: true, r: 12, c: 8 }];
export async function loadPhoto(aniso = 8) {
  const L = new THREE.TextureLoader();
  const jobs = [...PHOTO_NAMES.map(n => [n, ['d', 'n']]), ...FACADES.map((f, i) => ['fac' + i, f.m ? ['d', 'n', 'e', 'm'] : ['d', 'n', 'e']])];
  await Promise.all(jobs.flatMap(([n, kinds]) => kinds.map(async k => {
    const id = n + '_' + k, b64 = window.__TEX?.[id];
    try {
      const t = await L.loadAsync(b64 ? 'data:image/webp;base64,' + b64 : 'textures/' + id + '.webp');
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, aniso);
      t.colorSpace = k === 'd' || k === 'e' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      PHOTO[id] = t;
    } catch (e) { console.warn('tex', id, e); }
  })));
}
