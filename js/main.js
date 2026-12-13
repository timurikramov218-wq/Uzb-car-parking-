import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { makeTextures, ROAD, TEX } from './textures.js';
import { ORDER, BIOMES, lightingAt, biomeAt } from './biomes.js';
import { Road, SEA_Y } from './road.js';
import { buildCar, buildModelCar, loadModels, NPC_HEAD } from './cars.js';
import { Traffic } from './traffic.js';
import { newState, step, rail } from './physics.js';
import { Skids, Smoke } from './fx.js';

const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('ru-RU');
const SAVE = 'shashki-mania-v1';
const save = Object.assign({ best: 0, bestKm: 0, gfx: 'high', cam: 0 }, (() => { try { return JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { return {}; } })());
const persist = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch {} };

// ---------- рендер: HDR, тени, ACES, свечение (bloom) ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 9000);
scene.fog = new THREE.Fog(0x000000, 200, 2000);
const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// финальная «киношная» обработка: цвет по биому, виньетка, размытие скорости по краям, лёгкая аберрация и зерно
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uBlur: { value: 0 }, uSat: { value: 1.08 }, uCon: { value: 1.06 }, uTint: { value: new THREE.Color(1, 1, 1) }, uVig: { value: 0.35 }, uGrain: { value: 0.025 }, uAb: { value: 0.0015 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uBlur, uSat, uCon, uVig, uGrain, uAb; uniform vec3 uTint; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5; float r = length(d * vec2(1.0, 0.75));
      float edge = smoothstep(0.18, 0.62, r);
      vec2 ab = d * uAb * (1.0 + uBlur * 4.0) * edge;
      vec3 col = vec3(texture2D(tDiffuse, vUv + ab).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ab).b);
      if (uBlur > 0.01) {
        vec3 acc = col; float k = uBlur * 0.07 * edge;
        for (int i = 1; i < 7; i++) acc += texture2D(tDiffuse, 0.5 + d * (1.0 - k * float(i) / 6.0)).rgb;
        col = acc / 7.0;
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uCon + 0.5;
      col *= uTint;
      col *= 1.0 - uVig * smoothstep(0.32, 0.92, r * 1.25);
      col += (hash(vUv * 1024.0 + uTime) - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grade);
// тон каждого биома: [насыщенность, контраст, оттенок]
const GRADE = { city: [1.12, 1.1, [0.96, 0.98, 1.06]], desert: [1.06, 1.08, [1.06, 1.0, 0.92]], canyon: [1.1, 1.1, [1.07, 0.99, 0.9]], mountains: [1.0, 1.06, [0.97, 1.0, 1.04]], pass: [1.04, 1.08, [1.0, 1.0, 1.02]], forest: [1.08, 1.06, [0.98, 1.03, 0.96]], snow: [0.96, 1.05, [0.95, 0.99, 1.07]], coast: [1.14, 1.06, [1.07, 1.0, 0.94]] };
function applyGfx() {
  const ultra = save.gfx === 'ultra';
  renderer.setPixelRatio(Math.min(devicePixelRatio, ultra ? 2 : 1.5));
  sun.shadow.mapSize.set(ultra ? 4096 : 2048, ultra ? 4096 : 2048); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  $('gfx-t').textContent = ultra ? 'Максимум' : 'Высокая';
  resize();
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ---------- небо, солнце, окружение для отражений ----------
const sky = new Sky(); sky.scale.setScalar(8000); scene.add(sky);
const skyU = sky.material.uniforms; skyU.mieCoefficient.value = 0.004; skyU.mieDirectionalG.value = 0.85;
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 }); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6); scene.add(hemi);
const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), envSky = new Sky(); envSky.scale.setScalar(1000); envSky.material = sky.material; envScene.add(envSky);
let envRT = null, envT = -99;
function updateEnv(night) {
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;
}
// звёзды для ночи
const stars = (() => { const n = 2500, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.28, r = 3500, s = Math.sqrt(1 - u * u); p.set([Math.cos(a) * s * r, Math.abs(u) * r * 0.9 + 80, Math.sin(a) * s * r], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })); scene.add(m); return m; })();
// снег
const snow = (() => { const n = 5000, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) p.set([Math.random() * 120 - 60, Math.random() * 40, Math.random() * 120 - 60], i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0, depthWrite: false })); m.frustumCulled = false; scene.add(m); return m; })();

// море (видно на побережье)
let sea;
// дальние горы по кругу: высота меняется по биому
let ring, ringAmp = 1;

// ---------- игрок ----------
const input = { left: false, right: false, up: false, down: false, nitro: false, hand: false };
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro', Space: 'hand' };
addEventListener('keydown', e => { if (KEYS[e.code]) { input[KEYS[e.code]] = true; e.preventDefault(); } if (e.code === 'Escape' || e.code === 'KeyP') togglePause(); if (e.code === 'KeyC' && !e.repeat) nextCam(); if (e.code === 'Enter' && !playing && !$('menu').hidden) startRun(); });
addEventListener('keyup', e => { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
addEventListener('blur', () => Object.keys(input).forEach(k => (input[k] = false)));
const isTouch = matchMedia('(pointer: coarse)').matches;
document.querySelectorAll('#touch button').forEach(b => {
  const k = b.dataset.k, on = e => { e.preventDefault(); b.classList.add('on'); input[k] = true; }, off = e => { e.preventDefault(); b.classList.remove('on'); input[k] = false; };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
});

const P = Object.assign(newState(), { yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0 });
let skids, smoke;
let road, traffic, car, headL = [], playing = false, paused = false, run = null;
const fr = {};

// ---------- звук: мотор, ветер, нитро ----------
const audio = {
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try {
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)(), M = this.m = c.createGain(); M.gain.value = 0.5; M.connect(c.destination);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = c.createOscillator(); this.o2.type = 'square';
      this.eg = c.createGain(); this.eg.gain.value = 0; this.o1.connect(lp); this.o2.connect(lp); lp.connect(this.eg); this.eg.connect(M); this.o1.start(); this.o2.start(); this.lp = lp;
      const buf = c.createBuffer(1, c.sampleRate, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = buf; n.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 0.6;
      this.wg = c.createGain(); this.wg.gain.value = 0; n.connect(bp); bp.connect(this.wg); this.wg.connect(M); n.start();
    } catch { this.ctx = null; }
  },
  update(P, on) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (!P) { this.eg.gain.setTargetAtTime(0, t, 0.1); this.wg.gain.setTargetAtTime(0, t, 0.2); this.squeal(0); return; }
    // V8: основная гармоника — половина частоты вспышек; на газу ярче и громче
    const rpm = P.rpm, f0 = rpm / 60 * 2;
    this.o1.frequency.setTargetAtTime(f0, t, 0.03); this.o2.frequency.setTargetAtTime(f0 / 2, t, 0.03);
    this.lp.frequency.setTargetAtTime(380 + P.thr * 1500 + rpm * 0.12, t, 0.05);
    this.eg.gain.setTargetAtTime(on ? 0.05 + P.thr * 0.1 + (P.shiftT > 0 ? -0.04 : 0) : 0, t, 0.05);
    this.wg.gain.setTargetAtTime(on ? Math.min(0.25, P.v * P.v / 25000) : 0, t, 0.2);
  },
  squeal(k) {
    if (!this.ctx) return;
    if (!this.sq) {
      const c = this.ctx, buf = c.createBuffer(1, c.sampleRate, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = buf; n.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 5;
      this.sq = c.createGain(); this.sq.gain.value = 0; n.connect(bp); bp.connect(this.sq); this.sq.connect(this.m); n.start(); this.sqf = bp;
    }
    const t = this.ctx.currentTime; this.sq.gain.setTargetAtTime(k * 0.22, t, 0.06); this.sqf.frequency.setTargetAtTime(1400 + k * 600, t, 0.1);
  },
  hit(k = 1) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(140, c.currentTime); o.frequency.exponentialRampToValueAtTime(35, c.currentTime + 0.4); g.gain.setValueAtTime(0.5 * k, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.5); o.connect(g); g.connect(this.m); o.start(); o.stop(c.currentTime + 0.5); },
  whoosh() { if (!this.ctx) return; const c = this.ctx, b = c.createBuffer(1, c.sampleRate * 0.35, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / d.length); const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; const g = c.createGain(); g.gain.value = 0.35; s.connect(f); f.connect(g); g.connect(this.m); s.start(); },
};

// ---------- очки ----------
function pop(text, cls = '', pts = '') {
  const d = document.createElement('div'); d.className = 'pop ' + cls; d.innerHTML = '<span></span><i></i>'; d.firstChild.textContent = text; d.lastChild.textContent = pts;
  const box = $('pops'); box.prepend(d); while (box.children.length > 4) box.lastChild.remove(); setTimeout(() => d.remove(), 1600);
}
function toast(text) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = text; $('hud').append(d); setTimeout(() => d.remove(), 1600); }
let bannerT = 0, lastBiome = '';
function banner(t, sub) { $('banner-t').textContent = t; $('banner-s').textContent = sub; $('banner').classList.add('show'); bannerT = 3.2; }

function startRun() {
  audio.init();
  traffic.reset();
  Object.assign(P, newState(), { s: 30, u: 5.25, vx: 22, v: 22, gear: 2, yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0 });
  skids.reset(); smoke.reset(); orbit.yaw = orbit.pitch = 0;
  run = { chainPts: 0, score: 0, mult: 1, combo: 0, comboT: 0, near: 0, oncomingT: 0, best: 0, t: 0, scrape: 0 };
  road.prime(P.s);
  for (const c of traffic.cars) c.passed = false;
  playing = true; paused = false; lastBiome = '';
  $('menu').hidden = true; $('over').hidden = true; $('pause').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
  camPos.set(0, 0, 0); snapCam = true;
}
function endRun() {
  playing = false;
  const km = P.s / 1000, isBest = run.score > save.best;
  save.best = Math.max(save.best, Math.round(run.score)); save.bestKm = Math.max(save.bestKm, km); persist();
  $('over-title').textContent = isBest ? 'Новый рекорд!' : 'Авария';
  $('over-score').textContent = fmt(run.score);
  $('over-stats').innerHTML = `<div><small>Дистанция</small><b>${km.toFixed(2)} км</b></div><div><small>Близкие обгоны</small><b>${run.near}</b></div><div><small>Макс. множитель</small><b>×${run.best}</b></div><div><small>Рекорд</small><b>${fmt(save.best)}</b></div>`;
  setTimeout(() => { $('over').hidden = false; $('hud').hidden = true; $('touch').hidden = true; }, 1200);
  showBest();
}
function togglePause() { if (!playing) return; paused = !paused; $('pause').hidden = !paused; }
function toMenu() { playing = false; paused = false; $('pause').hidden = true; $('over').hidden = true; $('hud').hidden = true; $('touch').hidden = true; $('menu').hidden = false; showBest(); }
function showBest() { $('best').innerHTML = save.best ? `Рекорд · ${save.bestKm.toFixed(1)} км<b>${fmt(save.best)}</b>` : ''; }
$('btn-run').onclick = startRun; $('btn-again').onclick = startRun; $('btn-restart').onclick = startRun;
$('btn-resume').onclick = togglePause; $('btn-pause').onclick = togglePause; $('btn-menu').onclick = toMenu; $('btn-menu2').onclick = toMenu;
$('btn-gfx').onclick = () => { save.gfx = save.gfx === 'ultra' ? 'high' : 'ultra'; persist(); applyGfx(); };

// ---------- физика игрока: см. physics.js ----------
let curL = null;
function physics(dt) {
  if (P.crashed) { P.crashT += dt; P.vx *= Math.exp(-dt * 1.6); P.v = Math.abs(P.vx); P.crashSpin += dt * P.v * 0.08; P.s += P.v * dt; return; }
  const f = road.frame(P.s, fr), L = curL;
  const mu = 1.06 * (1 - 0.16 * L.wet) * (1 - 0.25 * L.snow);
  P.nitroOK = P.nitro > 0.02;
  step(P, input, { k: f.k, grade: f.grade, mu }, dt);
  const nitroOn = input.nitro && P.nitroOK && P.thr > 0.5;
  P.nitro = Math.max(0, Math.min(1, P.nitro + (nitroOn ? -dt / 4 : dt / 22)));
  // отбойники: удар, искры, скрежет; сильный удар — авария
  const hit = rail(P, ROAD.left + 1.25, ROAD.right - 1.25);
  if (P.u <= ROAD.left + 1.26 || P.u >= ROAD.right - 1.26) {
    if (hit > 13) { P.crashed = true; shake = 1.2; audio.hit(1); endRun(); return; }
    if (hit > 1) { shake = Math.max(shake, Math.min(1, hit * 0.08)); audio.hit(Math.min(1, 0.2 + hit * 0.06)); }
    run.scrape += dt; if (run.scrape > 0.2) { run.scrape = 0; shake = Math.max(shake, 0.25); audio.hit(0.2); }
    run.combo = 0; run.mult = 1;
  }
  P.yaw = P.psi;
}
// столкновения и близкие обгоны
function scoring(dt) {
  if (P.crashed) return;
  const L = car.userData.len, W = car.userData.wid;
  for (const c of traffic.cars) {
    const ds = c.s - P.s, du = c.u - P.u;
    if (Math.abs(ds) < (L + c.len) / 2 - 0.15 && Math.abs(du) < (W + c.wid) / 2 - 0.1) {
      P.crashed = true; shake = 1.2; audio.hit(1); c.v0 *= 0.2; c.v *= 0.3; endRun(); return;
    }
    // обгон: машина оказалась сзади
    if (!c.passed && ds < -(L + c.len) / 2) {
      c.passed = true;
      const gap = Math.abs(du) - (W + c.wid) / 2;
      if (gap < 1.0 && P.v > 22) {
        if (!run.combo) run.chainPts = 0; run.combo++; run.comboT = 3.5; run.mult = Math.min(10, 1 + Math.floor(run.combo / 2)); run.best = Math.max(run.best, run.mult); run.near++;
        const pts = Math.round((gap < 0.45 ? 300 : 150) * (c.dir < 0 ? 2 : 1) * run.mult);
        run.score += pts; audio.whoosh();
        run.chainPts += pts; pop((gap < 0.45 ? 'В притирку' : 'Близко') + (c.dir < 0 ? ' · встречка' : ''), c.dir < 0 ? 'hot' : gap < 0.45 ? 'cool' : '', '+' + fmt(pts));
      }
    }
  }
  run.comboT -= dt; if (run.comboT <= 0 && run.combo) { run.combo = 0; run.mult = 1; }
  // очки за скорость и за встречку
  if (P.v > 27) run.score += P.v * dt * 0.6 * run.mult;
  if (P.u < -0.6 && P.v > 22) { run.oncomingT += dt; run.score += 40 * dt * run.mult; if (run.oncomingT > 1) { run.oncomingT = 0; if (run.combo) run.chainPts += 40 * run.mult; pop('Встречная', 'hot', '+' + fmt(40 * run.mult)); } }
}

// ---------- камера: режимы (C или кнопка) и обзор пальцем/мышью ----------
const CAMS = [
  { name: 'Сзади', dist: 5.6, hgt: 1.5, look: 0.85, fov: 60 },
  { name: 'Сзади далеко', dist: 8.6, hgt: 2.5, look: 1.0, fov: 58 },
  { name: 'Капот', inside: true, z: 0.35, y: 1.22, fov: 70 },
  { name: 'Бампер', inside: true, z: 2.45, y: 0.55, fov: 72 },
];
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(); let snapCam = true, shake = 0, camH = 0;
const orbit = { yaw: 0, pitch: 0, drag: null, idle: 9 };
function nextCam() { save.cam = (save.cam + 1) % CAMS.length; persist(); snapCam = true; if (playing) toast('Камера: ' + CAMS[save.cam].name); }
$('btn-cam').onclick = e => { e.stopPropagation(); nextCam(); };
{
  const cv = $('game');
  cv.addEventListener('pointerdown', e => { orbit.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    const d = orbit.drag; if (!d || d.id !== e.pointerId) return;
    orbit.yaw -= (e.clientX - d.x) * 0.008; orbit.pitch = Math.max(-0.35, Math.min(1.1, orbit.pitch + (e.clientY - d.y) * 0.006));
    d.x = e.clientX; d.y = e.clientY; orbit.idle = 0;
  });
  const up = e => { if (orbit.drag && orbit.drag.id === e.pointerId) orbit.drag = null; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
}
function updateCamera(dt) {
  const C = CAMS[save.cam], f = road.frame(P.s, fr), carH = f.h + P.psi;
  const x = f.x + f.rx * P.u, z = f.z + f.rz * P.u, y = f.y, sp = Math.min(1.2, P.v / 80);
  // обзор: пока палец на экране — держим, потом плавно возвращаем назад
  if (!orbit.drag) { orbit.idle += dt; if (orbit.idle > 1.2) { const k = 1 - Math.exp(-dt * 2.5); orbit.yaw -= orbit.yaw * k; orbit.pitch -= orbit.pitch * k; } }
  orbit.yaw = Math.atan2(Math.sin(orbit.yaw), Math.cos(orbit.yaw));
  if (C.inside) {
    // вид из машины: камера жёстко на кузове, обзор — поворот головы
    const fx = Math.sin(carH), fz = Math.cos(carH);
    camPos.set(x + fx * C.z, y + C.y + f.grade * C.z, z + fz * C.z);
    const lh = carH + orbit.yaw, lp = orbit.pitch * 0.6 - 0.04;
    camLook.set(camPos.x + Math.sin(lh) * 10, camPos.y + Math.sin(-lp) * 10 + f.grade * 10, camPos.z + Math.cos(lh) * 10);
    camera.position.copy(camPos); camera.lookAt(camLook);
    camera.rotation.z += -P.ay * 0.0025;
    snapCam = false;
  } else {
    // погоня: камера следует за направлением движения (при заносе видно машину боком)
    const beta = P.v > 4 ? Math.atan2(P.vy, Math.max(1, P.vx)) : 0;
    const target = carH + beta * 0.75;
    let dh = Math.atan2(Math.sin(target - camH), Math.cos(target - camH));
    camH = snapCam ? target : camH + dh * (1 - Math.exp(-dt * 6));
    const h = camH + orbit.yaw + Math.PI, pitch = orbit.pitch;
    const dist = C.dist + sp * 1.4 + Math.max(0, pitch) * 1.5, hgt = C.hgt + sp * 0.3;
    const la = 8 * Math.max(0, 1 - Math.abs(orbit.yaw) * 1.5);
    V2.set(x + Math.sin(camH) * la, y + C.look, z + Math.cos(camH) * la);
    const want = V1.set(x + Math.sin(h) * dist * Math.cos(pitch * 0.8), Math.max(y + 0.5, y + hgt + Math.sin(pitch) * dist * 0.8), z + Math.cos(h) * dist * Math.cos(pitch * 0.8));
    const k = snapCam ? 1 : 1 - Math.exp(-dt * 9);
    camPos.lerp(want, k); camLook.lerp(V2, snapCam ? 1 : 1 - Math.exp(-dt * 12)); snapCam = false;
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    camera.rotation.z += -P.ay * 0.0018;
  }
  shake = Math.max(0, shake - dt * 1.8);
  const sh = shake * 0.22 + (sp > 0.75 ? (sp - 0.75) * 0.05 : 0) + Math.min(0.04, P.slideR * 0.2);
  camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh;
  const fov = C.fov + sp * 14 + (input.nitro && P.nitroOK && P.thr > 0.5 ? 6 : 0);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix();
}

// ---------- свет по биому ----------
const sunDir = new THREE.Vector3();
function lighting(dt, t) {
  const L = lightingAt(P.s, ORDER), f = road.frame(P.s, fr);
  const el = THREE.MathUtils.degToRad(L.sunEl), az = THREE.MathUtils.degToRad(L.sunAz);
  sunDir.setFromSphericalCoords(1, Math.PI / 2 - el, az);
  skyU.sunPosition.value.copy(sunDir); skyU.turbidity.value = L.turbidity; skyU.rayleigh.value = L.rayleigh;
  // в тоннеле темнее
  const tun = f.tun ? 1 : 0; lighting.tun = (lighting.tun || 0) + (tun - (lighting.tun || 0)) * (1 - Math.exp(-dt * 3));
  const dark = 1 - lighting.tun * 0.85;
  const lit = Math.max(0.05, Math.min(1, (L.sunEl + 4) / 10));
  sun.color.setHex(L.sunColor); sun.intensity = L.sunI * lit * dark;
  const px = f.x + f.rx * P.u, pz = f.z + f.rz * P.u;
  sun.position.set(px + sunDir.x * 200, f.y + Math.max(30, sunDir.y * 200), pz + sunDir.z * 200); sun.target.position.set(px, f.y, pz);
  hemi.color.setHex(L.hemiSky); hemi.groundColor.setHex(L.hemiGround); hemi.intensity = L.hemiI * (L.night ? 1 : dark);
  scene.fog.color.setHex(L.fogColor); scene.fog.near = L.fogNear; scene.fog.far = L.fogFar;
  renderer.toneMappingExposure = L.exposure; bloom.strength = L.bloom + lighting.tun * 0.25;
  // ночь: окна, фонари, звёзды, фары
  const M = road.M; M.facade.emissiveIntensity = L.night * 0.75; M.lampOn.emissiveIntensity = L.night * 5; M.pool.opacity = L.night * (0.38 + L.wet * 0.22);
  M.road.userData.wet.value = L.wet; M.catEye.emissiveIntensity = M.catEyeY.emissiveIntensity = 0.15 + L.night * 1.6 + lighting.tun * 1.2;
  stars.material.opacity = L.night; stars.position.set(px, 0, pz); sky.position.copy(camera.position);
  sky.material.uniforms.rayleigh.value = L.night > 0.5 ? 0.15 : L.rayleigh;
  snow.material.opacity = L.snow * 0.9; snow.position.set(camera.position.x, camera.position.y - 10, camera.position.z);
  if (L.snow > 0.01) { const p = snow.geometry.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) - dt * 4; if (y < 0) y += 40; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(t + i) * dt * 0.4); } p.needsUpdate = true; }
  // море рядом с побережьем
  const nearSea = [0, 400, 900].some(d => biomeAt(P.s + d, ORDER).a === 'coast' || (biomeAt(P.s + d, ORDER).b === 'coast' && biomeAt(P.s + d, ORDER).t > 0));
  sea.visible = nearSea; sea.position.set(px, SEA_Y, pz); sea.material.normalMap.offset.set(t * 0.01, t * 0.006);
  ring.position.set(px, f.y - 30, pz); const amp = { city: 0.3, desert: 0.6, canyon: 1.1, mountains: 2.6, pass: 3.4, forest: 0.7, snow: 2.8, coast: 0.8 }[L.key] || 1;
  ringAmp += (amp - ringAmp) * (1 - Math.exp(-dt * 0.4)); ring.scale.y = ringAmp; ring.material.color.setHex(L.fogColor).multiplyScalar(0.82);
  // отражения: окружение из неба раз в несколько секунд
  if (t - envT > 3) { envT = t; updateEnv(L.night); }
  { const G = GRADE[L.key] || GRADE.desert, k = 1 - Math.exp(-dt * 1.5), u = grade.uniforms; u.uSat.value += (G[0] - u.uSat.value) * k; u.uCon.value += (G[1] - u.uCon.value) * k; u.uTint.value.lerp(new THREE.Color(...G[2]), k); u.uTime.value = t % 100;
    u.uBlur.value += ((playing ? Math.max(0, P.v / 80 - 0.45) * 1.6 + (input.nitro && P.nitroOK && P.thr > 0.5 ? 0.6 : 0) : 0) - u.uBlur.value) * (1 - Math.exp(-dt * 4)); }
  if (L.key !== lastBiome && playing) { lastBiome = L.key; banner(BIOMES[L.key].name, 'Локация ' + (ORDER.indexOf(L.key) + 1) + ' из ' + ORDER.length); }
}

// ---------- машина игрока ----------
const brakeGlow = [], WP = new THREE.Vector3(), WV = new THREE.Vector3();
function placePlayer(dt) {
  const f = road.frame(P.s, fr), h = f.h + P.psi + P.crashSpin;
  car.position.set(f.x + f.rx * P.u, f.y + 0.02, f.z + f.rz * P.u);
  car.rotation.set(-Math.atan(f.grade), h, 0);
  // крен в повороте и клевок/приседание от ускорений (подвеска)
  const b = car.userData.body, kk = 1 - Math.exp(-dt * 7);
  b.rotation.z += (Math.max(-0.065, Math.min(0.065, P.ay * 0.006)) - b.rotation.z) * kk;
  b.rotation.x += (Math.max(-0.045, Math.min(0.035, -P.ax * 0.004)) - b.rotation.x) * kk;
  const R = car.userData.R;
  for (const w of car.userData.wheels) {
    const k = w.front ? 1 : P.lock > 0.5 ? 0 : 1 + P.spin * 0.8;
    w.m.rotation.x += P.vx * dt / R * k;
    if (w.front) w.m.rotation.y = P.steer;
  }
  // фонари: габариты всегда, стоп-сигнал ярко; ночью и в тоннеле фары светят
  const lit = Math.max(curL.night, lighting.tun || 0), braking = (P.brk > 0.1 && P.vx > 0.5) || input.hand;
  car.userData.brake.emissiveIntensity = braking ? 10 : 1.6 + lit * 2;
  for (const g of brakeGlow) g.material.opacity = braking ? 0.9 : 0.12 + lit * 0.35;
  for (const sp of headL) sp.intensity = lit * 60; if (car.userData.head) car.userData.head.emissiveIntensity = 0.6 + lit * 3;
  // следы и дым из-под колёс при заносе, пробуксовке, ручнике
  const burn = P.spin > 0.35 && P.v < 22, rear = P.slideR > 0.025 || burn || P.lock > 0.5, front = P.slideF > 0.05;
  const amt = Math.min(1, P.slideR * 4 + (burn ? P.spin * 0.6 : 0) + P.lock * 0.6);
  WV.set(Math.sin(h) * P.vx, 0, Math.cos(h) * P.vx);
  car.userData.wheels.forEach((w, i) => {
    const on = (w.front ? front : rear) && P.v > 3 && !P.crashed;
    car.localToWorld(WP.set(w.m.position.x, 0, w.m.position.z));
    skids.mark(i, WP, on);
    if (on && !w.front && Math.random() < 0.35 + amt) smoke.emit(WP, WV, 0.8 + amt);
  });
  smoke.update(dt, Math.max(0.15, 1 - curL.night * 0.75 - (lighting.tun || 0) * 0.5));
  audio.squeal(P.v > 4 && !P.crashed ? Math.min(1, Math.max(P.slideR * 5, P.slideF * 4, burn ? P.spin * 0.6 : 0, P.lock)) : 0);
}

// ---------- тахометр и мини-карта ----------
const tc = $('tacho').getContext('2d'), mc = $('map').getContext('2d');
function drawTacho() {
  const g = tc, W = 440, c = W / 2, R = 196, a0 = Math.PI * 0.75, sw = Math.PI * 1.5, max = 8000, ang = r => a0 + sw * Math.min(1, r / max);
  g.clearRect(0, 0, W, W);
  // подложка
  g.beginPath(); g.arc(c, c, R - 4, 0, Math.PI * 2); g.fillStyle = 'rgba(10,11,15,0.55)'; g.fill();
  g.lineCap = 'butt';
  g.beginPath(); g.arc(c, c, R - 22, a0, a0 + sw); g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 16; g.stroke();
  g.beginPath(); g.arc(c, c, R - 22, ang(6800), a0 + sw); g.strokeStyle = 'rgba(255,45,135,0.55)'; g.stroke();
  // обороты
  const rpm = playing ? P.rpm : 0;
  g.beginPath(); g.arc(c, c, R - 22, a0, ang(rpm)); g.strokeStyle = rpm > 6800 ? '#ff2d87' : '#ffffff'; g.lineWidth = 16; g.stroke();
  // деления и цифры
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = 'italic 800 26px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let k = 0; k <= 8; k++) {
    const a = ang(k * 1000), cs = Math.cos(a), sn = Math.sin(a);
    g.beginPath(); g.moveTo(c + cs * (R - 2), c + sn * (R - 2)); g.lineTo(c + cs * (R - 14), c + sn * (R - 14)); g.strokeStyle = k >= 7 ? '#ff2d87' : 'rgba(255,255,255,0.8)'; g.lineWidth = 4; g.stroke();
    g.fillText(k, c + cs * (R - 52), c + sn * (R - 52));
    if (k < 8) { const a2 = ang(k * 1000 + 500); g.beginPath(); g.moveTo(c + Math.cos(a2) * (R - 2), c + Math.sin(a2) * (R - 2)); g.lineTo(c + Math.cos(a2) * (R - 9), c + Math.sin(a2) * (R - 9)); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 2; g.stroke(); }
  }
  // нитро — внутренняя дуга
  g.beginPath(); g.arc(c, c, R - 76, Math.PI * 0.8, Math.PI * 0.8 + Math.PI * 1.4); g.strokeStyle = 'rgba(47,216,255,0.15)'; g.lineWidth = 6; g.stroke();
  g.beginPath(); g.arc(c, c, R - 76, Math.PI * 0.8, Math.PI * 0.8 + Math.PI * 1.4 * P.nitro); g.strokeStyle = '#2fd8ff'; g.stroke();
  $('speed').textContent = Math.round(P.v * 3.6);
}
function drawMap() {
  const g = mc, W = 300, c = W / 2, sc = 0.42, f0 = road.frame(P.s, {}), h0 = f0.h + P.psi, px = f0.x + f0.rx * P.u, pz = f0.z + f0.rz * P.u, cy = W * 0.62;
  const cs = Math.cos(h0), sn = Math.sin(h0);
  // мир → карта: вперёд — вверх
  const to = (x, z) => { const dx = x - px, dz = z - pz, fw = dx * sn + dz * cs, rt = -(dx * cs - dz * sn); return [c + rt * sc, cy - fw * sc]; };
  g.clearRect(0, 0, W, W); g.save(); g.beginPath(); g.arc(c, c, c - 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = 'rgba(14,15,20,0.5)'; g.fillRect(0, 0, W, W);
  const line = (u, col, w) => { g.beginPath(); for (let s = P.s - 220; s < P.s + 520; s += 8) { const f = road.frame(s, fr2); const [x, y] = to(f.x + f.rx * u, f.z + f.rz * u); s === P.s - 220 ? g.moveTo(x, y) : g.lineTo(x, y); } g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); };
  line(1.75, 'rgba(255,255,255,0.22)', 22 * sc * 2.2); line(1.75, 'rgba(210,214,224,0.85)', 4);
  for (const t of traffic.cars) { const f = road.frame(t.s, fr2), [x, y] = to(f.x + f.rx * t.u, f.z + f.rz * t.u); g.fillStyle = t.dir < 0 ? '#ffcf3a' : '#ffffff'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
  g.restore();
  // игрок — стрелка
  g.save(); g.translate(c, cy); g.beginPath(); g.moveTo(0, -16); g.lineTo(11, 12); g.lineTo(0, 6); g.lineTo(-11, 12); g.closePath(); g.fillStyle = '#ff2d87'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); g.restore();
}
const fr2 = {};

// ---------- цикл ----------
const clock = new THREE.Clock(); let t = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05); t += dt;
  if (!road) return;
  curL = lightingAt(P.s, ORDER);
  if (playing && !paused) {
    physics(dt); scoring(dt); traffic.update(dt, P, BIOMES[curL.key].traffic, curL.night);
    if (NPC_HEAD.mat) NPC_HEAD.mat.opacity = Math.max(curL.night, lighting.tun || 0) * 0.85;
    if (!P.crashed) for (const c of traffic.cars) if (!c.passed && c.s < P.s - 30) c.passed = true;
    road.update(P.s); placePlayer(dt); updateCamera(dt); lighting(dt, t);
    $('speed').textContent = Math.round(P.v * 3.6); $('score').textContent = fmt(run.score); $('dist').textContent = (P.s / 1000).toFixed(1);
    $('gear').textContent = P.vx < -0.3 ? 'R' : P.gear;
    $('mult').textContent = '×' + run.mult; $('mult').classList.toggle('hot', run.mult >= 5);
    $('chain').classList.toggle('on', run.combo > 0); $('chain-pts').textContent = fmt(run.chainPts); $('chain-t').style.width = Math.max(0, run.comboT / 3.5 * 100) + '%';
    drawTacho(); drawMap();
    if ((bannerT -= dt) <= 0) $('banner').classList.remove('show');
    audio.update(P, !P.crashed);
  } else if (!playing && $('over').hidden) {
    // меню: машина сама едет по трассе, камера облетает
    P.s += dt * 26; P.v = P.vx = 26; P.vy = P.psi = P.ax = P.ay = P.r = P.slideR = P.slideF = P.spin = P.lock = P.brk = 0; P.u = 5.25; P.steer = 0; road.update(P.s); placePlayer(dt);
    const f = road.frame(P.s, fr), a = t * 0.15, x = f.x + f.rx * P.u, z = f.z + f.rz * P.u;
    camera.position.set(x + Math.sin(a + f.h + 1.2) * 8.5, f.y + 2.2, z + Math.cos(a + f.h + 1.2) * 8.5); camera.lookAt(x, f.y + 0.8, z);
    camera.fov = 50; camera.updateProjectionMatrix(); lighting(dt, t); audio.update(null, false);
  } else audio.update(null, false);
  composer.render();
}

// ---------- запуск ----------
(async function boot() {
  makeTextures(renderer.capabilities.getMaxAnisotropy());
  road = new Road(scene, ORDER);
  traffic = new Traffic(scene, road);
  await loadModels([['merc', 'models/merc.glb'], ['npc', 'models/npc.glb']]);
  car = buildModelCar('merc') || buildCar('coupe', '#d7ff3a'); car.rotation.order = 'YXZ'; scene.add(car);
  skids = new Skids(scene); smoke = new Smoke(scene);
  // свечение стоп-сигналов (ореол вокруг фонарей)
  const tb = car.userData.tailBox;
  if (tb) for (const x of [tb.min.x + 0.16, tb.max.x - 0.16]) {
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff2014, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.position.set(x, (tb.min.y + tb.max.y) / 2, tb.min.z - 0.05); g.scale.set(0.9, 0.5, 1); car.userData.body.add(g); brakeGlow.push(g);
  }
  // фары: два прожектора, днём выключены (число источников постоянное — шейдеры не пересобираются)
  headL = []; for (const sx of [-0.55, 0.55]) { const sp = new THREE.SpotLight(0xfff1dc, 0, 90, 0.42, 0.55, 1.6); sp.position.set(sx, 0.7, car.userData.len / 2 - 0.2); sp.target.position.set(sx * 1.4, 0, 30); car.add(sp, sp.target); headL.push(sp); }
  // мягкая тень-пятно под машиной
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(car.userData.wid * 1.5, car.userData.len * 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.NormalBlending }));
  sh.material.alphaMap = TEX.glow; sh.position.y = 0.03; sh.renderOrder = 1; car.add(sh);
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x1c4a66, roughness: 0.06, metalness: 0.1, normalMap: TEX.noiseN.clone(), normalScale: new THREE.Vector2(0.35, 0.35) });
  seaMat.normalMap.repeat.set(220, 220); seaMat.normalMap.wrapS = seaMat.normalMap.wrapT = THREE.RepeatWrapping; seaMat.normalMap.needsUpdate = true;
  sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), seaMat); sea.receiveShadow = true; scene.add(sea);
  { const g = new THREE.CylinderGeometry(3600, 3600, 1, 128, 1, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 60 + 120 * Math.abs(Math.sin(a * 7) * 0.5 + Math.sin(a * 17 + 1) * 0.3 + Math.sin(a * 43) * 0.2)); } else p.setY(i, -40);
    g.computeVertexNormals(); ring = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x888888, side: THREE.BackSide, fog: false })); scene.add(ring); }
  applyGfx();
  road.prime(0); updateEnv(0);
  $('load').textContent = 'Стрелки/WASD — руль и газ · Пробел — ручник · Shift — нитро · C — камера · мышью/пальцем — обзор · P — пауза';
  showBest();
  frame();
  window.__sm = { P, road, traffic, input, startRun, renderer, scene, camera, snap: () => { snapCam = true; } };
})();
