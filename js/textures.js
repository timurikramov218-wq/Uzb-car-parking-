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
