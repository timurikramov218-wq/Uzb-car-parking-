import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeTextures, ROAD, TEX } from './textures.js';
import { ORDER, BIOMES, lightingAt, biomeAt } from './biomes.js';
import { Road, SEA_Y } from './road.js';
import { buildCar, buildModelCar, loadModels } from './cars.js';
import { Traffic } from './traffic.js';

const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('ru-RU');
const SAVE = 'shashki-mania-v1';
const save = Object.assign({ best: 0, bestKm: 0, gfx: 'high' }, (() => { try { return JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { return {}; } })());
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
function applyGfx() {
  const ultra = save.gfx === 'ultra';
  renderer.setPixelRatio(Math.min(devicePixelRatio, ultra ? 2 : 1.5));
  sun.shadow.mapSize.set(ultra ? 4096 : 2048, ultra ? 4096 : 2048); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  $('btn-gfx').textContent = 'Графика: ' + (ultra ? 'максимум' : 'высокая');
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
const input = { left: false, right: false, up: false, down: false, nitro: false };
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro' };
addEventListener('keydown', e => { if (KEYS[e.code]) { input[KEYS[e.code]] = true; e.preventDefault(); } if (e.code === 'Escape' || e.code === 'KeyP') togglePause(); });
addEventListener('keyup', e => { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
addEventListener('blur', () => Object.keys(input).forEach(k => (input[k] = false)));
const isTouch = matchMedia('(pointer: coarse)').matches;
document.querySelectorAll('#touch button').forEach(b => {
  const k = b.dataset.k, on = e => { e.preventDefault(); b.classList.add('on'); input[k] = true; }, off = e => { e.preventDefault(); b.classList.remove('on'); input[k] = false; };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
});

const P = { s: 0, u: 5.25, v: 0, yaw: 0, steer: 0, nitro: 1, crashed: false, crashT: 0, spin: 0 };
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
  update(v, gas, on) {
    if (!this.ctx) return; const t = this.ctx.currentTime, gear = Math.min(5, Math.floor(v / 14)), rpm = 0.25 + ((v - gear * 14) / 14) * 0.75;
    this.o1.frequency.setTargetAtTime(60 + rpm * 140 + gear * 8, t, 0.04); this.o2.frequency.setTargetAtTime(30 + rpm * 70 + gear * 4, t, 0.04);
    this.lp.frequency.setTargetAtTime(500 + (gas ? 1200 : 300) * rpm, t, 0.08);
    this.eg.gain.setTargetAtTime(on ? (gas ? 0.13 : 0.07) : 0, t, 0.1); this.wg.gain.setTargetAtTime(on ? Math.min(0.25, v * v / 25000) : 0, t, 0.2);
  },
  hit(k = 1) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(140, c.currentTime); o.frequency.exponentialRampToValueAtTime(35, c.currentTime + 0.4); g.gain.setValueAtTime(0.5 * k, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.5); o.connect(g); g.connect(this.m); o.start(); o.stop(c.currentTime + 0.5); },
  whoosh() { if (!this.ctx) return; const c = this.ctx, b = c.createBuffer(1, c.sampleRate * 0.35, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / d.length); const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; const g = c.createGain(); g.gain.value = 0.35; s.connect(f); f.connect(g); g.connect(this.m); s.start(); },
};

// ---------- очки ----------
function pop(text, cls = '') { const d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text; $('pops').append(d); setTimeout(() => d.remove(), 1100); }
let bannerT = 0, lastBiome = '';
function banner(t) { const b = $('banner'); b.textContent = t; b.classList.add('show'); bannerT = 2.6; }

function startRun() {
  audio.init();
  traffic.reset();
  Object.assign(P, { s: 30, u: 5.25, v: 22, yaw: 0, steer: 0, nitro: 1, crashed: false, crashT: 0, spin: 0 });
  run = { score: 0, mult: 1, combo: 0, comboT: 0, near: 0, oncomingT: 0, best: 0, t: 0, scrape: 0 };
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
function showBest() { $('best').innerHTML = save.best ? `Рекорд: <b>${fmt(save.best)}</b> · ${save.bestKm.toFixed(1)} км` : ''; }
$('btn-run').onclick = startRun; $('btn-again').onclick = startRun; $('btn-restart').onclick = startRun;
$('btn-resume').onclick = togglePause; $('btn-pause').onclick = togglePause; $('btn-menu').onclick = toMenu; $('btn-menu2').onclick = toMenu;
$('btn-gfx').onclick = () => { save.gfx = save.gfx === 'ultra' ? 'high' : 'ultra'; persist(); applyGfx(); };

// ---------- физика игрока (в координатах трассы) ----------
const VMAX = 80, VNITRO = 92;     // 288 и 331 км/ч
function physics(dt) {
  if (P.crashed) { P.crashT += dt; P.v *= Math.exp(-dt * 1.6); P.spin += dt * P.v * 0.08; P.s += P.v * dt; return; }
  const nitroOn = input.nitro && P.nitro > 0.02 && input.up;
  const vmax = nitroOn ? VNITRO : VMAX;
  let a = 0;
  if (input.up) a = 10.5 * Math.pow(Math.max(0, 1 - P.v / vmax), 0.65) + (nitroOn ? 7 : 0);
  if (input.down) a -= P.v > 1 ? 22 : 0;
  a -= 0.6 + P.v * P.v * 0.00035;
  P.v = Math.max(0, P.v + a * dt);
  P.nitro = Math.max(0, Math.min(1, P.nitro + (nitroOn ? -dt / 4 : dt / 22)));
  // руль: на скорости меньше угол, плавный возврат; машина сама выравнивается по дороге
  const want = ((input.left ? 1 : 0) - (input.right ? 1 : 0)) * 0.42 / (1 + P.v * P.v / 900);
  P.steer += Math.max(-dt * 2.4, Math.min(dt * 2.4, want - P.steer));
  P.yaw += (P.v * P.steer / 2.7) * dt; P.yaw *= Math.exp(-dt * 2.2); P.yaw = Math.max(-0.45, Math.min(0.45, P.yaw));
  const f = road.frame(P.s, fr);
  P.u += (P.v * Math.sin(-P.yaw) + f.k * P.v * P.v * 0.0035) * dt;     // в повороте немного выносит наружу
  P.s += P.v * Math.cos(P.yaw) * dt;
  // отбойники/обочины: трение и искры
  const uMin = ROAD.left + 1.3, uMax = ROAD.right - 1.3;
  if (P.u < uMin || P.u > uMax) { P.u = Math.max(uMin, Math.min(uMax, P.u)); P.v *= Math.exp(-dt * 1.4); P.yaw *= 0.5; run.scrape += dt; if (run.scrape > 0.15) { run.scrape = 0; shake = Math.max(shake, 0.35); audio.hit(0.3); } run.combo = 0; run.mult = 1; }
  // гравитационная поправка на уклон
  P.v = Math.max(0, P.v - f.grade * 9.81 * dt * 0.85);           // в подъём тяжелее, на спуске разгоняет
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
        run.combo++; run.comboT = 3.5; run.mult = Math.min(10, 1 + Math.floor(run.combo / 2)); run.best = Math.max(run.best, run.mult); run.near++;
        const pts = Math.round((gap < 0.45 ? 300 : 150) * (c.dir < 0 ? 2 : 1) * run.mult);
        run.score += pts; audio.whoosh();
        pop((gap < 0.45 ? 'В ПРИТИРКУ' : 'БЛИЗКО') + (c.dir < 0 ? ' ВСТРЕЧКА' : '') + ' +' + fmt(pts), c.dir < 0 ? 'hot' : gap < 0.45 ? 'cool' : '');
      }
    }
  }
  run.comboT -= dt; if (run.comboT <= 0 && run.combo) { run.combo = 0; run.mult = 1; }
  // очки за скорость и за встречку
  if (P.v > 27) run.score += P.v * dt * 0.6 * run.mult;
  if (P.u < -0.6 && P.v > 22) { run.oncomingT += dt; run.score += 40 * dt * run.mult; if (run.oncomingT > 1) { run.oncomingT = 0; pop('ВСТРЕЧНАЯ +' + fmt(40 * run.mult), 'hot'); } }
}

// ---------- камера ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(); let snapCam = true, shake = 0;
function updateCamera(dt) {
  const f = road.frame(P.s, fr), h = f.h + P.yaw;
  const x = f.x + f.rx * P.u, z = f.z + f.rz * P.u, y = f.y;
  const fx = Math.sin(h), fz = Math.cos(h), sp = P.v / VMAX;
  const dist = 5.6 + sp * 1.5, hgt = 1.55 + sp * 0.35;
  const want = new THREE.Vector3(x - fx * dist, y + hgt, z - fz * dist);
  const ah = road.frame(P.s + 16, {}), look = new THREE.Vector3(ah.x + ah.rx * P.u, ah.y + 0.85, ah.z + ah.rz * P.u).lerp(new THREE.Vector3(x + fx * 10, y + 0.85, z + fz * 10), 0.6);
  const k = snapCam ? 1 : 1 - Math.exp(-dt * 7); snapCam = false;
  camPos.lerp(want, k); camLook.lerp(look, k);
  camera.position.copy(camPos); shake = Math.max(0, shake - dt * 1.8);
  const sh = shake * 0.25 + (sp > 0.75 ? (sp - 0.75) * 0.06 : 0);
  camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh;
  camera.lookAt(camLook);
  camera.rotation.z += P.steer * 0.04 * sp;
  const fov = 60 + sp * 16 + (input.nitro && P.nitro > 0.02 && input.up ? 6 : 0);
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
  const M = road.M; M.facade.emissiveIntensity = L.night * 0.75; M.lampOn.emissiveIntensity = L.night * 5; M.pool.opacity = L.night * 0.38;
  M.road.roughness = 0.35 + L.wet * 0.6;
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
  if (L.key !== lastBiome && playing) { lastBiome = L.key; banner(BIOMES[L.key].name); }
}

// ---------- машина игрока ----------
function placePlayer(dt) {
  const f = road.frame(P.s, fr), h = f.h + P.yaw + P.spin;
  car.position.set(f.x + f.rx * P.u, f.y + 0.02, f.z + f.rz * P.u);
  car.rotation.set(-Math.atan(f.grade), h, 0);
  const b = car.userData.body; b.rotation.z = THREE.MathUtils.lerp(b.rotation.z, -P.steer * P.v * 0.004, 0.2); b.rotation.x = THREE.MathUtils.lerp(b.rotation.x, input.down ? 0.02 : input.up ? -0.012 : 0, 0.1);
  for (const w of car.userData.wheels) { w.m.rotation.x += P.v * dt / car.userData.R; if (w.front) w.m.rotation.y = P.steer * 1.2; }
  car.userData.brake.emissiveIntensity = input.down ? 4 : 0.8;
  const nt = lightingAt(P.s, ORDER).night, tn = lighting.tun || 0; for (const sp of headL) sp.intensity = Math.max(nt, tn) * 60; if (car.userData.head) car.userData.head.emissiveIntensity = 0.6 + Math.max(nt, tn) * 3;
}

// ---------- цикл ----------
const clock = new THREE.Clock(); let t = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05); t += dt;
  if (!road) return;
  if (playing && !paused) {
    physics(dt); scoring(dt); traffic.update(dt, P, BIOMES[lightingAt(P.s, ORDER).key].traffic, lightingAt(P.s, ORDER).night);
    if (!P.crashed) for (const c of traffic.cars) if (!c.passed && c.s < P.s - 30) c.passed = true;
    road.update(P.s); placePlayer(dt); updateCamera(dt); lighting(dt, t);
    $('speed').textContent = Math.round(P.v * 3.6); $('score').textContent = fmt(run.score); $('dist').textContent = (P.s / 1000).toFixed(1);
    $('mult').textContent = '×' + run.mult; $('mult').classList.toggle('hot', run.mult >= 5); $('nitro').style.width = P.nitro * 100 + '%';
    if ((bannerT -= dt) <= 0) $('banner').classList.remove('show');
    audio.update(P.v, input.up, !P.crashed);
  } else if (!playing && $('over').hidden) {
    // меню: машина сама едет по трассе, камера облетает
    P.s += dt * 26; P.v = 26; P.u = 5.25; P.steer = 0; road.update(P.s); placePlayer(dt);
    const f = road.frame(P.s, fr), a = t * 0.15, x = f.x + f.rx * P.u, z = f.z + f.rz * P.u;
    camera.position.set(x + Math.sin(a + f.h + 1.2) * 8.5, f.y + 2.2, z + Math.cos(a + f.h + 1.2) * 8.5); camera.lookAt(x, f.y + 0.8, z);
    camera.fov = 50; camera.updateProjectionMatrix(); lighting(dt, t); audio.update(0, false, false);
  } else audio.update(0, false, false);
  composer.render();
}

// ---------- запуск ----------
(async function boot() {
  makeTextures(renderer.capabilities.getMaxAnisotropy());
  road = new Road(scene, ORDER);
  traffic = new Traffic(scene, road);
  await loadModels([['merc', 'models/merc.glb']]);
  car = buildModelCar('merc') || buildCar('coupe', '#d7ff3a'); car.rotation.order = 'YXZ'; scene.add(car);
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
  $('load').textContent = 'Стрелки/WASD — руль и газ · Shift — нитро · P — пауза';
  showBest();
  frame();
  window.__sm = { P, road, traffic, input, startRun, renderer, scene, camera, snap: () => { snapCam = true; } };
})();
