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
  // асфальт: зерно, накатанные колеи по полосам, лёгкие швы; разметка — краской с потёртостями
  const roadC = canvas(W, H, (g) => {
    grain(g, W, H, '#2c2e31', 22);
    for (const c of [...ROAD.ours, ...ROAD.oncoming]) for (const o of [-0.85, 0.85]) {
      const x = px(c + o), gr = g.createLinearGradient(x - 30, 0, x + 30, 0);
      gr.addColorStop(0, 'rgba(10,10,12,0)'); gr.addColorStop(0.5, 'rgba(10,10,12,0.28)'); gr.addColorStop(1, 'rgba(10,10,12,0)');
      g.fillStyle = gr; g.fillRect(x - 30, 0, 60, H);
    }
    // обочины светлее и шероховатее
    g.fillStyle = 'rgba(120,118,110,0.18)'; g.fillRect(0, 0, px(-7.2), H); g.fillRect(px(10.7), 0, W - px(10.7), H);
    const paint = (u, w, col, dash) => {
      g.fillStyle = col; const x = px(u) - w * W / span / 2, ww = w * W / span;
      if (!dash) g.fillRect(x, 0, ww, H); else for (let y = 0; y < H; y += H / 2) g.fillRect(x, y, ww, H / 2 * dash);
    };
    paint(-7, 0.15, '#f2f1ea'); paint(10.5, 0.15, '#f2f1ea');
    paint(0, 0.15, '#f0bb1c', 0.5);                     // жёлтая прерывистая по центру — можно выезжать на встречку
    paint(3.5, 0.13, '#f2f1ea', 0.25); paint(7, 0.13, '#f2f1ea', 0.25); paint(-3.5, 0.13, '#f2f1ea', 0.25);
    // потёртости краски
    g.globalCompositeOperation = 'destination-out';
    g.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 9000; i++) { const v = 40 + Math.random() * 30 | 0; g.fillStyle = `rgba(${v},${v},${v + 2},0.5)`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  });
  TEX.road = tex(roadC); TEX.road.wrapS = THREE.ClampToEdgeWrapping; TEX.road.anisotropy = maxAniso;
  TEX.roadN = normalFrom(roadC, 1.4); TEX.roadN.wrapS = THREE.ClampToEdgeWrapping;
  // шероховатость: разметка глаже, колеи глаже — ночью в городе блестят от фонарей
  TEX.roadR = tex(canvas(512, 512, (g, w, h) => grain(g, w, h, '#c8c8c8', 40)), { srgb: false });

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
  // звёзды/мягкий ореол для фар и фонарей
  TEX.glow = tex(canvas(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }), { repeat: false });
  return TEX;
}
