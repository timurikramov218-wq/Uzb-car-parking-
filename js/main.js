import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { makeTextures, ROAD, TEX, loadPhoto } from './textures.js';
import { makeGarage } from './garage.js';
import { ORDER, BIOMES, lightingAt, biomeAt, blen } from './biomes.js';
import { Road, SEA_Y, WIND, LAMP, NIGHT } from './road.js';
import { PLATE_FONT } from './plateFont.js';
import { buildCar, buildBMW, buildPorsche, buildMaybach, buildG63, buildE63, buildSMaybach, buildBrabus, buildBentayga, buildBatur, buildSF90, buildF812, buildGLE, buildM6, buildM5, buildM5CS, buildX7, buildVantage, buildCayenne, buildRR, buildDBX, buildUrus, buildSterrato, buildM4CSL, buildPuro, loadModels, MODELS, NPC_HEAD, beamFanTex, FAN_GEO, FAN_W, FAN_L } from './cars.js';
import { Traffic } from './traffic.js';
import { EngineDSP, engineCfg, workletSrc } from './engine.js';
import { mp, MAX_PLAYERS } from './mp.js';
import { Ships } from './ships.js';
import { World, HALF as WHALF } from './world.js';
import { Track } from './track.js';
import { TrackView } from './trackview.js';
import { PRESETS, PIECES, checkTrack, loopOf, layPieces, trackPoints, difficulty } from './tracks.js';
import { launch, flyStep, flyPose } from './flight.js';
import { newState, step, rail, applyCar, CAR_SPECS, SPEC, TUNE, perf } from './physics.js';
import { Skids, Smoke } from './fx.js';
import { SkySystem } from './sky.js';
import { DEM } from './dem.js';
import { PHOTO } from './textures.js';
import { makeTuner, prepTune, applyLook, stageBay, RIMS, CALS, FINISH } from './tuning.js';

const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('ru-RU');
const SAVE = 'shashki-mania-v1';
const save = Object.assign({ best: 0, bestKm: 0, gfx: 'high', cam: 0, lights: 0, start: 'city', theme: 'blue' }, (() => { try { return JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { return {}; } })());
const TUNE_ON = false;   // тюнинг пока скрыт (код остаётся в tuning.js)
if (TUNE_ON) { Object.assign(TUNE, save.tune || {}); save.tune = TUNE; }
const persist = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch {} };

// ---------- рендер: HDR, тени, ACES, свечение (bloom) ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 9000); camera.layers.enable(1);   // слой 1 — трава и цветы: видны в кадре, не в отражении озера
scene.fog = new THREE.Fog(0x000000, 200, 2000);
const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
const renderPass = new RenderPass(scene, camera); composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// финальная «киношная» обработка: цвет по биому, виньетка, размытие скорости по краям, лёгкая аберрация и зерно
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uBlur: { value: 0 }, uSat: { value: 1.08 }, uCon: { value: 1.06 }, uTint: { value: new THREE.Color(1, 1, 1) }, uVig: { value: 0.35 }, uGrain: { value: 0.025 }, uAb: { value: 0.0015 }, uBars: { value: 0 }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunI: { value: 0 }, uAsp: { value: 1.6 }, uStreak: { value: 0.3 }, uSplit: { value: 0.55 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uBlur, uSat, uCon, uVig, uGrain, uAb, uBars, uSunI, uAsp, uStreak, uSplit; uniform vec2 uSun; uniform vec3 uTint; varying vec2 vUv;
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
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
      // анаморфные блики: яркие точки (фонари, фары, солнце) тянутся горизонтальной голубой полосой
      if (uStreak > 0.01) {
        vec3 st = vec3(0.0);
        for (int i = 1; i <= 10; i++) { float o = float(i) * 0.011, w = 1.0 - float(i) / 11.0;
          vec3 a = texture2D(tDiffuse, vUv + vec2(o, 0.0)).rgb, b = texture2D(tDiffuse, vUv - vec2(o, 0.0)).rgb;
          st += (max(lum(a) - 0.82, 0.0) + max(lum(b) - 0.82, 0.0)) * w; }
        col += vec3(0.35, 0.6, 1.0) * st * uStreak;
      }
      // блик солнца в объективе: свечение, ореол и «призраки» вдоль линии через центр кадра (гаснет, если солнце закрыто)
      if (uSunI > 0.01) {
        float vis = 0.0; for (int i = 0; i < 4; i++) { vec2 o = vec2(mod(float(i), 2.0) - 0.5, floor(float(i) / 2.0) - 0.5) * 0.012; vis += smoothstep(0.82, 0.97, lum(texture2D(tDiffuse, clamp(uSun + o, 0.001, 0.999)).rgb)); }
        vis *= 0.12 * uSunI;   // блик вдвое мягче — низкое солнце не слепит
        if (vis > 0.001) {
          vec2 q = (vUv - uSun) * vec2(uAsp, 1.0); float ds = length(q);
          vec3 fl = vec3(1.0, 0.85, 0.6) * (exp(-ds * 10.0) * 0.26 + exp(-ds * 3.5) * 0.025);
          fl += vec3(0.5, 0.75, 1.0) * smoothstep(0.03, 0.0, abs(ds - 0.32)) * 0.05;
          vec2 axis = vec2(0.5) - uSun;
          for (int k = 0; k < 4; k++) { float fk = 0.45 + float(k) * 0.42; vec2 g = uSun + axis * fk * 2.0; float dg = length((vUv - g) * vec2(uAsp, 1.0)), rg = 0.025 + float(k) * 0.018;
            fl += mix(vec3(0.4, 1.0, 0.6), vec3(1.0, 0.5, 0.3), float(k) / 3.0) * smoothstep(rg, rg * 0.6, dg) * 0.07; }
          col += fl * vis;
        }
      }
      float l = lum(col);
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uCon + 0.5;
      // киношное тонирование: тени в бирюзу, светлое в тёплый; чуть приподнятый чёрный
      col = mix(col, col * mix(vec3(0.9, 1.0, 1.08), vec3(1.07, 1.0, 0.9), smoothstep(0.15, 0.75, l)), uSplit);
      col = col * 0.97 + vec3(0.012, 0.014, 0.018);
      col *= uTint;
      col *= 1.0 - uVig * smoothstep(0.32, 0.92, r * 1.25);
      col += (hash(vUv * 1024.0 + uTime) - 0.5) * uGrain;
      // широкоэкранные полосы (меню, кинокамера, авария, замедление)
      col *= smoothstep(0.5 - uBars * 0.12, 0.5 - uBars * 0.12 - 0.002, abs(vUv.y - 0.5));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grade);
// тон каждого биома: [насыщенность, контраст, оттенок]
const GRADE = { yas: [1.12, 1.08, [1.06, 0.98, 0.97]], trkday: [1.06, 1.08, [1.0, 1.0, 1.02]], city: [1.12, 1.1, [0.96, 0.98, 1.06]], desert: [1.06, 1.08, [1.06, 1.0, 0.92]], canyon: [1.1, 1.1, [1.07, 0.99, 0.9]], mountains: [1.0, 1.06, [0.97, 1.0, 1.04]], pass: [1.04, 1.08, [1.0, 1.0, 1.02]], forest: [1.08, 1.06, [0.98, 1.03, 0.96]], snow: [0.96, 1.05, [0.95, 0.99, 1.07]], coast: [1.14, 1.06, [1.07, 1.0, 0.94]], nightway: [1.1, 1.1, [0.95, 0.98, 1.07]], steppe: [1.06, 1.06, [1.05, 1.01, 0.92]], autumn: [1.14, 1.08, [1.07, 0.99, 0.9]], rain: [0.82, 1.04, [0.95, 1.0, 1.05]], cityday: [1.08, 1.07, [1.0, 1.0, 1.0]], tropics: [1.16, 1.07, [1.0, 1.03, 0.97]], savanna: [1.12, 1.08, [1.08, 1.0, 0.88]], volcano: [1.14, 1.1, [1.06, 0.97, 0.92]], ocean: [1.1, 1.06, [0.98, 1.0, 1.04]], world: [1.12, 1.07, [1.03, 1.01, 0.96]] };
function applyGfx() {
  // 4K: рендер ~3840×2160 пикселей (8.3 Мп) независимо от экрана — сверхчёткая картинка, но тяжело для GPU
  const uhd = save.gfx === '4k', ultra = save.gfx === 'ultra' || uhd;
  // (раньше коэффициент не доходил до постобработки — картинка всегда считалась в 1×; теперь «Максимум» — Retina, 4K — суперсэмплинг)
  const pr = uhd ? Math.min(3, Math.max(devicePixelRatio, Math.sqrt(3840 * 2160 / (innerWidth * innerHeight)))) : ultra ? Math.min(devicePixelRatio, 2) : 1;
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  // MSAA в 4K не нужен (пикселей и так в 3–9 раз больше) и съел бы сотни МБ видеопамяти
  const smp = uhd ? 0 : 4; for (const r of [composer.renderTarget1, composer.renderTarget2]) if (r.samples !== smp) { r.samples = smp; r.dispose(); }
  sun.shadow.mapSize.set(ultra ? 4096 : 2048, ultra ? 4096 : 2048); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  $('gfx-t').textContent = uhd ? '4K' : ultra ? 'Максимум' : 'Высокая';
  if (road) road.lodNear = uhd ? 300 : ultra ? 230 : 150;
  resize();
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); grade.uniforms.uAsp.value = w / h; }
addEventListener('resize', resize);

// ---------- небо, солнце, окружение для отражений ----------
const skySys = new SkySystem(renderer), sky = skySys.mesh; scene.add(sky);
const skyFog = new THREE.Color(), skyPol = new THREE.Color();
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 }); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6); scene.add(hemi);
const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(); envScene.add(skySys.envMesh);
let envRT = null, envT = -99;
// ночной город в отражениях: кольцо светящихся окон, ряды фонарей и тёплый отсвет асфальта — без этого
// ночью машины и стены отражают только чёрное небо и выглядят чёрными
const cityEnv = (() => {
  const g = new THREE.Group(), cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const c = cv.getContext('2d');
  c.fillStyle = '#05070c'; c.fillRect(0, 0, 1024, 256);
  for (let x = 0; x < 1024;) { const w = 30 + Math.random() * 70, h = 80 + Math.random() * 170; c.fillStyle = '#0b0e16'; c.fillRect(x, 256 - h, w, h);
    for (let yy = 256 - h + 6; yy < 250; yy += 7) for (let xx = x + 3; xx < x + w - 4; xx += 6) if (Math.random() < 0.38) { c.fillStyle = Math.random() < 0.7 ? '#ffcf8a' : '#cfe3ff'; c.fillRect(xx, yy, 3, 4); }
    x += w + 2; }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3;
  const ringM = new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, color: 0xffffff });
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(120, 120, 70, 48, 1, true).translate(0, 22, 0), ringM); g.add(ring);
  const lampM = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = 22 + (i % 3) * 18; const m = new THREE.Mesh(new THREE.BoxGeometry(5, 0.8, 5), lampM); m.position.set(Math.cos(a) * r, 11, Math.sin(a) * r); g.add(m); }
  const groundM = new THREE.MeshBasicMaterial({ color: 0x3a2a1a });
  g.add(new THREE.Mesh(new THREE.CircleGeometry(119, 32).rotateX(-Math.PI / 2).translate(0, -2, 0), groundM));
  const mats = [ringM, lampM, groundM], base = mats.map(m => m.color.clone());
  g.visible = false; envScene.add(g);
  return { set(k) { g.visible = k > 0.02; mats.forEach((m, i) => m.color.copy(base[i]).multiplyScalar(k)); } };
})();
// свет для машины ночью и в тоннеле: фонари и сама дорога освещают только асфальт (шейдер), а кузов видит лишь отражения —
// поэтому для машины отдельная карта окружения: ряды ламп над дорогой, свечение улиц по бокам, тёплый отсвет асфальта
const carRig = (() => {
  const g = new THREE.Group(), strip = new THREE.MeshBasicMaterial({ color: 0xffffff }), side = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), floor = new THREE.MeshBasicMaterial({ color: 0xffffff }), tube = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide });
  for (const x of [-9, -3, 3, 9]) for (const z of [-30, -12, 6, 24]) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 9), strip); m.position.set(x, 9, z); g.add(m); }
  for (const sx of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(80, 14), side); m.rotation.y = Math.PI / 2; m.position.set(sx * 30, 5, 0); g.add(m); }
  g.add(new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2).translate(0, -1.5, 0), floor));
  const t = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 140, 24, 1, true).rotateX(Math.PI / 2), tube); g.add(t);
  g.visible = false; envScene.add(g);
  const warm = new THREE.Color(1.0, 0.72, 0.42), cool = new THREE.Color(1.0, 0.97, 0.9), c = new THREE.Color();
  return { set(night, tun, h = 0) {
    const k = Math.max(night, tun); g.rotation.y = h; g.visible = k > 0.02; c.copy(warm).lerp(cool, tun / Math.max(0.001, night + tun));
    strip.color.copy(c).multiplyScalar(7 * k); side.color.copy(c).multiplyScalar(0.22 * k); floor.color.copy(c).multiplyScalar(0.16 * k);
    t.visible = tun > 0.5; tube.color.setRGB(0.32, 0.31, 0.29).multiplyScalar(tun);
    return k; } };
})();
let carEnvRT = null, carEnvTex = null;
function updateEnv(night) {
  const tun = lighting.tun || 0;
  cityEnv.set(night * (1 - tun));
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02);
  scene.environment = envRT.texture;
  // карта для машины (только ночью/в тоннеле; днём — та же, что у мира)
  const k = carRig.set(night, tun, road ? road.frame(P.s, {}).h : 0);
  if (k > 0.02) { const sk = skySys.envMesh.visible; if (tun > 0.5) skySys.envMesh.visible = false; if (carEnvRT) carEnvRT.dispose(); carEnvRT = pmrem.fromScene(envScene, 0.02); skySys.envMesh.visible = sk; carRig.set(0, 0); carEnvTex = carEnvRT.texture; }
  else carEnvTex = envRT.texture;
}
// кузов берёт свою карту окружения на трассе и общую — в гараже
function carEnv(on) { if (car) envFor(car, on ? carEnvTex : null); }
function envFor(c, tex) {
  if (c.userData.envTex === tex) return; c.userData.envTex = tex;
  c.traverse(o => { if (!o.isMesh) return; for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.isMeshStandardMaterial) m.envMap = tex; });
}
// дождь: отрезки-капли падают в шейдере (без пересчёта на CPU), облако капель едет за камерой
const rain = (() => { const n = 2600, p = new Float32Array(n * 6), e = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const x = Math.random() * 90 - 45, y = Math.random() * 40, z = Math.random() * 90 - 45; p.set([x, y, z, x, y, z], i * 6); e.set([0, 1], i * 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(e, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uO: { value: 0 } },
    vertexShader: `attribute float aEnd; uniform float uT; varying float vE; void main() { vec3 q = position; q.y = mod(q.y - uT * 26.0, 40.0); q.y += aEnd * 0.9; q.x += aEnd * 0.12; vE = aEnd;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0); }`,
    fragmentShader: `uniform float uO; varying float vE; void main() { gl_FragColor = vec4(0.78, 0.83, 0.9, uO * (0.25 + vE * 0.75)); }` });
  const l = new THREE.LineSegments(g, m); l.frustumCulled = false; l.visible = false; scene.add(l); return l; })();
// снег
const snow = (() => { const n = 5000, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) p.set([Math.random() * 120 - 60, Math.random() * 40, Math.random() * 120 - 60], i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0, depthWrite: false })); m.frustumCulled = false; scene.add(m); return m; })();

// море (видно на побережье)
let sea, ships, world, track, WM = null;   // WM — открытый мир (когда в нём едем)
const WORLD_O = ['world'];
// дальние горы по кругу: высота меняется по биому
let ring, ringAmp = 1;

// ---------- игрок ----------
const input = { left: false, right: false, up: false, down: false, nitro: false, hand: false };
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro', Space: 'hand' };
addEventListener('keydown', e => { if (KEYS[e.code]) { input[KEYS[e.code]] = true; e.preventDefault(); } if (e.code === 'KeyM' && !e.repeat) { if (mapOpen) closeWorldMap(); else openWorldMap(); } if ((e.code === 'Escape' || e.code === 'KeyP') && !picking) { if (mapOpen) closeWorldMap(); else togglePause(); } if (e.code === 'KeyC' && !e.repeat) nextCam(); if (e.code === 'KeyH' && !e.repeat) nextLights(); if (e.code === 'KeyL' && !e.repeat) flashLights(); if (e.code === 'KeyB' && !e.repeat) toggleBounce(); if (e.code === 'Enter' && !playing && !$('menu').hidden) openPicker(); else if (picking && !pickBusy && !$('dragm').hidden) { if (e.code === 'Enter') startDrag(); if (e.code === 'Escape') $('dg-back').click(); } else if (picking && !pickBusy) { if (e.code === 'Enter') pickOk(); if (e.code === 'ArrowLeft') pickStep(-1); if (e.code === 'ArrowRight') pickStep(1); if (e.code === 'Escape') closePicker(); } });
addEventListener('keyup', e => { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
addEventListener('blur', () => Object.keys(input).forEach(k => (input[k] = false)));
const isTouch = matchMedia('(pointer: coarse)').matches;
document.querySelectorAll('#touch button').forEach(b => {
  const k = b.dataset.k, on = e => { e.preventDefault(); b.classList.add('on'); input[k] = true; }, off = e => { e.preventDefault(); b.classList.remove('on'); input[k] = false; };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
});

const P = Object.assign(newState(), { yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0 });
let skids, smoke;
let road, traffic, car, headL = [], playing = false, paused = false, run = null;
const fr = {};
// «кадр трассы» под машиной: на трассе — по s, в открытом мире — по земле под колёсами
const PF = o => WM ? WM.frame(P, o) : road.frame(P.s, o);
const LAT = () => WM ? lightingAt(0, WM.order || WORLD_O) : lightingAt(P.s, ORDER);

// ---------- звук: мотор, ветер, нитро ----------
// тихий WAV 16 бит 44.1 кГц (8-битный data:-WAV Safari может не проиграть — тогда звук остаётся на канале «звонка»)
const silentWav = () => { const n = 22050, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); };
// характер машин: турбо (свист и «пшик» перепускного клапана), хлопки на сбросе, «спортивность»
const ENG = {
  porsche: { turbo: 0, pops: 0.8, sport: 1 }, sf90: { turbo: 1, pops: 0.9, sport: 1 }, f812: { turbo: 0, pops: 1, sport: 1 }, bmw: { turbo: 1, pops: 0.7, sport: 0.9 }, e63: { turbo: 1, pops: 1, sport: 1 }, brabus: { turbo: 1, pops: 1, sport: 1 },
  g63: { turbo: 0.8, pops: 0.9, sport: 0.8 }, gle: { turbo: 1, pops: 0.8, sport: 0.9 }, m6: { turbo: 1, pops: 0.9, sport: 1 }, m5: { turbo: 1, pops: 0.8, sport: 1 }, m5cs: { turbo: 1, pops: 1, sport: 1 }, x7: { turbo: 1, pops: 0.6, sport: 0.8 }, vantage: { turbo: 1, pops: 1, sport: 1 }, cayenne: { turbo: 1, pops: 0.7, sport: 0.9 }, rr: { turbo: 1, pops: 0.5, sport: 0.8 }, dbx: { turbo: 1, pops: 0.9, sport: 1 }, urus: { turbo: 0.9, pops: 0.8, sport: 1 }, sterrato: { turbo: 0, pops: 0.8, sport: 1 }, m4csl: { turbo: 1, pops: 1, sport: 1 }, puro: { turbo: 0, pops: 0.6, sport: 1 }, batur: { turbo: 0.7, pops: 0.4, sport: 0.8 }, bentayga: { turbo: 0.6, pops: 0.3, sport: 0.6 },
  maybach: { turbo: 0.3, pops: 0, sport: 0.2 }, smaybach: { turbo: 0.3, pops: 0, sport: 0.2 },
};
const ENGINE_SND = true;   // звук мотора — свой синтез (js/engine.js), без записей
const audio = {
  muted: !!save.mute,
  // iPad/iPhone: звук игры — как у видео (играет и в беззвучном режиме), будим его прямо в касании
  unlock() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch {}
    if (!this.tag) {   // тихий HTML-звук переводит Safari на канал «медиа»
      try { const a = this.tag = document.createElement('audio'); a.setAttribute('x-webkit-airplay', 'deny'); a.setAttribute('playsinline', ''); a.preload = 'auto'; a.loop = true; a.disableRemotePlayback = true; a.src = silentWav(); a.load(); } catch {}
    }
    const c = this.ctx;
    try { if (this.tag && this.tag.paused) { const pr = this.tag.play(); pr?.then?.(() => c && c.state !== 'running' && c.resume?.().catch(() => {})).catch(() => {}); } } catch {}
    if (!c) return;
    if (c.state !== 'running') c.resume?.().catch(() => {});
    if (!this.kick) { try { const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); this.kick = true; } catch {} }
  },
  setMute(m) { this.muted = m; save.mute = m; persist(); if (this.m) this.m.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05); },
  init() {
    if (this.ctx) { this.unlock(); return; }
    try {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)(), M = this.m = c.createGain(); M.gain.value = this.muted ? 0 : 0.5;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.15; M.connect(comp); comp.connect(c.destination);
      c.onstatechange = () => updSnd();
      this.unlock();
      const buf = this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = buf; n.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 0.6;
      this.wg = c.createGain(); this.wg.gain.value = 0; n.connect(bp); bp.connect(this.wg); this.wg.connect(M); n.start();
      // мотор: свой синтез (js/engine.js) → гул кузова → глушитель → салон → громкость; второй канал — впуск
      const F = (type, f, q, g) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; if (q != null) x.Q.value = q; if (g != null) x.gain.value = g; return x; };
      this.eHP = F('highpass', 28, 0.7); this.eDrone = F('peaking', 100, 1.3, 6); this.eMuff = F('lowpass', 2500, 0.75); this.eCab = F('lowpass', 18000, 0.5); this.eBass = F('lowshelf', 140, null, 4);
      this.eg = c.createGain(); this.eg.gain.value = 0;
      this.eHP.connect(this.eDrone); this.eDrone.connect(this.eMuff); this.eMuff.connect(this.eBass); this.eBass.connect(this.eCab); this.eCab.connect(this.eg); this.eg.connect(M);
      this.iBP = F('bandpass', 700, 0.9); this.ig = c.createGain(); this.ig.gain.value = 0; this.iBP.connect(this.ig); this.ig.connect(M);
      this.engStart();
      // турбина: свист (тон по наддуву) и «пшик» перепускного клапана
      this.tw = c.createOscillator(); this.tw.type = 'sine'; this.tw.frequency.value = 2500; this.twg = c.createGain(); this.twg.gain.value = 0; this.tw.connect(this.twg); this.twg.connect(M); this.tw.start();
      // вой трансмиссии на торможении двигателем
      this.gw = c.createOscillator(); this.gw.type = 'triangle'; this.gwg = c.createGain(); this.gwg.gain.value = 0; this.gw.connect(this.gwg); this.gwg.connect(M); this.gw.start();
      // нитро: шипение закиси азота в коллекторе
      const nn = c.createBufferSource(); nn.buffer = buf; nn.loop = true; nn.playbackRate.value = 0.93;
      this.nHP = F('highpass', 1800, 0.7); this.nPk = F('peaking', 5200, 1.2, 7); this.ng = c.createGain(); this.ng.gain.value = 0;
      nn.connect(this.nHP); this.nHP.connect(this.nPk); this.nPk.connect(this.ng); this.ng.connect(M); nn.start();
      this.nos = 0; this.nosOn = false;
      this.er = 950; this.ld = 0; this.boost = 0; this.offT = 9; this.flare = 0; this.pThr = 0; this.pGear = 0; this.cut = 0;
    } catch { this.ctx = null; }
    updSnd();
  },
  // синтезатор в отдельном звуковом потоке (AudioWorklet); на старых браузерах — ScriptProcessor с тем же кодом
  async engStart() {
    const c = this.ctx, split = c.createChannelSplitter(2);
    let node = null;
    try {
      if (!c.audioWorklet || typeof AudioWorkletNode === 'undefined') throw 0;
      await c.audioWorklet.addModule(URL.createObjectURL(new Blob([workletSrc()], { type: 'application/javascript' })));
      node = new AudioWorkletNode(c, 'engine-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      const P = node.parameters; this.ep = { rpm: P.get('rpm'), load: P.get('load'), cut: P.get('cut'), pop: P.get('pop'), on: P.get('on'), nos: P.get('nos') };
      this.ecfg = cfg => node.port.postMessage(cfg);
    } catch {
      const dsp = new EngineDSP(c.sampleRate), st = this.eps = { rpm: 900, load: 0, cut: 0, pop: 0, on: 0, nos: 0 };
      node = c.createScriptProcessor(1024, 1, 2);
      node.onaudioprocess = e => { const A = e.outputBuffer.getChannelData(0), B = e.outputBuffer.getChannelData(1); if (st.on < 0.5) { A.fill(0); B.fill(0); return; } for (let o = 0; o < A.length; o += 128) dsp.run(A.subarray(o, o + 128), B.subarray(o, o + 128), st.rpm, st.load, st.cut, st.pop, st.nos); };
      const z = c.createConstantSource ? c.createConstantSource() : null; if (z) { z.offset.value = 0; z.connect(node); z.start(); }
      this.ecfg = cfg => dsp.cfg(cfg);
    }
    node.connect(split); split.connect(this.eHP, 0); split.connect(this.iBP, 1); this.eNode = node; this.car = null;
  },
  eset(k, v, tc = 0.015) { if (this.ep) this.ep[k].setTargetAtTime(v, this.ctx.currentTime, tc); else if (this.eps) this.eps[k] = v; },
  setCar(id) {
    if (!this.ecfg || this.car === id) return; this.car = id;
    const cfg = this.ecfgCur = engineCfg(id); this.ecfg(cfg);
    const t = this.ctx.currentTime; this.eDrone.frequency.setValueAtTime(cfg.drone, t);
  },
  burst(f0, f1, q, len, vol, at = 0, type = 'bandpass') {   // короткий шумовой удар: хлопок в выпуске, «пшик» клапана
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f); f.connect(g); g.connect(this.m); s.start(t, Math.random() * 0.8); s.stop(t + len + 0.02); s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
  },
  update(P, on, dt = 1 / 60) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (!P || !ENGINE_SND) {
      this.eg.gain.setTargetAtTime(0, t, 0.1); this.ig.gain.setTargetAtTime(0, t, 0.1); this.twg.gain.setTargetAtTime(0, t, 0.1); this.ng?.gain.setTargetAtTime(0, t, 0.1); this.gwg?.gain.setTargetAtTime(0, t, 0.1); if (this.nosOn) { this.nosOn = false; this.nos = 0; }
      if (this.ep || this.eps) this.eset('on', this.eg.gain.value > 0.003 ? 1 : 0, 0.001);
      this.wg.gain.setTargetAtTime(P && on ? Math.min(0.25, P.v * P.v / 25000) : 0, t, 0.2); if (!P) this.squeal(0); return;
    }
    if (this.car !== save.car) this.setCar(save.car);
    const E = ENG[save.car] || ENG.e63, C = this.ecfgCur; dt = Math.min(0.1, dt);
    // «звуковые» обороты: мотор раскручивается и сбрасывает с инерцией; при резком газе — подхват, при переключении — провал и снова набор
    const thr = on ? P.thr : 0;
    if (E.motor) {   // электромотор: обороты ротора от скорости, без переключений, отсечки и хлопков
      this.er += (Math.abs(P.v) * 125 - this.er) * Math.min(1, dt * 12); this.ld += (thr - this.ld) * Math.min(1, dt * 6);
      const inside = CAMS[save.cam]?.inside, r = Math.min(1, this.er / 9000);
      if (this.ep || this.eps) { this.eset('on', 1, 0.001); this.eset('rpm', this.er); this.eset('load', on ? this.ld : 0); this.eset('cut', 0); this.eset('pop', 0); this.eset('nos', 0); }
      this.ng.gain.setTargetAtTime(0, t, 0.05); this.gwg.gain.setTargetAtTime(0, t, 0.1); this.twg.gain.setTargetAtTime(0, t, 0.1);
      if (C) { this.eMuff.frequency.setTargetAtTime(C.muff, t, 0.05); this.eCab.frequency.setTargetAtTime(inside ? 2400 : 16000, t, 0.1); this.iBP.frequency.setTargetAtTime(500 + this.er * 0.15, t, 0.05); }
      this.eg.gain.setTargetAtTime(on ? (0.5 + this.ld * 0.5 + r * 0.4) * (inside ? 0.7 : 1) : 0, t, 0.05);
      this.ig.gain.setTargetAtTime(on ? 0.25 * (0.3 + this.ld) : 0, t, 0.05);
      this.wg.gain.setTargetAtTime(on ? Math.min(0.3, P.v * P.v / 21000) : 0, t, 0.2); this.pGear = P.gear; this.pThr = thr; return;
    }
    if (thr > 0.7 && this.pThr < 0.3) this.flare = 380 * E.sport;
    if (P.gear < this.pGear && thr < 0.4) { this.flare = 650 + 500 * E.sport; this.offT = 0; }   // переключение вниз на сбросе: перегазовка и треск
    if (P.gear > this.pGear && this.pGear) { this.cut = 0.07 + 0.04 * (1 - E.sport); if (E.sport > 0.7 && thr > 0.6) this.burst(1400, 200, 1.2, 0.08, 0.5 * E.pops + 0.1, 0, 'lowpass'); }   // переключение вверх: «брап»
    this.pGear = P.gear; this.pThr = thr;
    this.flare *= Math.exp(-dt * 5);
    const target = Math.min(7350, P.rpm + this.flare), k = target > this.er ? 14 : 9;
    this.er += (target - this.er) * Math.min(1, dt * k);
    this.ld += (thr - this.ld) * Math.min(1, dt * (thr > this.ld ? 10 : 3.5));   // нагрузка: на сбросе спадает плавно
    // нитро
    const nosOn = on && input.nitro && P.nitroOK && P.thr > 0.5;
    if (nosOn && !this.nosOn) this.burst(500, 4200, 0.9, 0.55, 0.45, 0, 'bandpass');            // «вжух» — клапан открылся
    if (!nosOn && this.nosOn) this.burst(4200, 900, 0.7, 0.5, 0.3, 0, 'bandpass');              // сброс давления
    this.nosOn = nosOn; this.nos += ((nosOn ? 1 : 0) - this.nos) * Math.min(1, dt * (nosOn ? 6 : 4));
    this.cut = Math.max(0, this.cut - dt);
    const rpm = this.er, ld = this.ld, r = Math.max(0, Math.min(1, (rpm - 950) / 6250));
    // отсечка на красной зоне: зажигание то пропадает, то возвращается
    const lim = P.rpm > 7120 && thr > 0.5 && Math.sin(t * 2 * Math.PI * 12) > 0;
    // сброс газа: первые полторы секунды — выстрелы в выпуске
    if (thr < 0.08 && this.ld > 0.02) this.offT = 0; this.offT += dt;
    const pop = on && E.pops && thr < 0.08 && rpm > 2800 && this.offT < 1.6 ? E.pops * (1 - this.offT / 1.8) : 0;
    const inside = CAMS[save.cam]?.inside;
    if (this.ep || this.eps) {
      this.eset('on', 1, 0.001); this.eset('rpm', rpm); this.eset('load', on ? ld : 0); this.eset('cut', this.cut > 0 || lim ? 1 : 0, 0.002); this.eset('pop', pop, 0.01); this.eset('nos', this.nos, 0.03);
    }
    this.ng.gain.setTargetAtTime(on ? this.nos * (0.07 + 0.05 * r) * (inside ? 0.6 : 1) : 0, t, 0.05);
    this.nPk.frequency.setTargetAtTime(4200 + this.nos * 1500 + r * 800, t, 0.1);
    // трансмиссия: тихий вой, слышен на сбросе газа на скорости
    const coast = on && thr < 0.1 ? Math.min(1, P.v / 30) * (1 - ld) : 0;
    this.gw.frequency.setTargetAtTime(rpm / 60 * 11.3, t, 0.05); this.gwg.gain.setTargetAtTime(coast * 0.0045, t, 0.15);
    if (C) {
      this.eMuff.frequency.setTargetAtTime(C.muff * (0.45 + 0.4 * ld + 0.25 * r + 0.35 * this.nos + (pop > 0 ? 0.25 : 0)), t, 0.05);
      this.eCab.frequency.setTargetAtTime(inside ? 1500 + ld * 900 : 16000, t, 0.1);
      this.iBP.frequency.setTargetAtTime(300 + rpm * 0.2, t, 0.05);
    }
    this.eg.gain.setTargetAtTime(on ? (0.75 + ld * 0.35 + r * 0.25 + this.nos * 0.15) * (inside ? 0.8 : 1) : 0, t, 0.04);
    this.ig.gain.setTargetAtTime(on ? (inside ? 1.4 : 0.6) * (0.3 + ld) : 0, t, 0.05);
    // турбина: наддув растёт на газу с оборотами, на сбросе — «пшик»
    if (E.turbo) {
      const bt = on ? Math.min(1.25, ld * Math.max(0, (rpm - 2000) / 4500) + this.nos * 0.25) : 0, prevB = this.boost;
      this.boost += (bt - this.boost) * Math.min(1, dt * (bt > this.boost ? 1.8 : 7));
      if (prevB > 0.45 && ld < 0.25 && this.bov <= 0) { this.burst(2400, 1100, 0.6, 0.4, 0.18 * E.turbo); this.bov = 1.2; }
      this.bov = (this.bov || 0) - dt;
      this.tw.frequency.setTargetAtTime(1400 + this.boost * 2200, t, 0.05); this.twg.gain.setTargetAtTime(this.boost * this.boost * 0.003 * E.turbo, t, 0.05);
    }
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

// ---------- огонь из выхлопа: хлопки на сбросе газа и при переключении, ровное пламя под нитро ----------
// патрубки (м, в координатах машины: x — влево, y — вверх); измерены по моделям; side — боковой выхлоп (G 63)
const EXH = {
  porsche: { x: [0.06, -0.06], y: 0.27 }, sf90: { x: [0.23, -0.23], y: 0.62 }, f812: { x: [0.62, 0.52, -0.52, -0.62], y: 0.3 }, bmw: { x: [0.39, 0.29, -0.29, -0.39], y: 0.275 }, m6: { x: [0.63, 0.53, -0.53, -0.63], y: 0.34 },
  m5: { x: [0.63, 0.51, -0.51, -0.62], y: 0.36 }, m5cs: { x: [0.58, 0.47, -0.47, -0.57], y: 0.33 }, x7: { x: [0.79, 0.68, -0.68, -0.79], y: 0.47 },
  maybach: { x: [0.6, -0.58], y: 0.37 }, g63: { x: [0.98, -0.98], y: 0.3, z: -0.95, side: true }, smaybach: { x: [0.61, -0.61], y: 0.37 },
  e63: { x: [0.56, -0.56], y: 0.26 }, brabus: { x: [0.68, 0.58, -0.58, -0.68], y: 0.23 }, bentayga: { x: [0.72, -0.7], y: 0.39 },
  gle: { x: [0.77, 0.58, -0.58, -0.77], y: 0.45 }, batur: { x: [0.68, -0.66], y: 0.37 },
  vantage: { x: [0.5, 0.39, -0.39, -0.5], y: 0.3 }, cayenne: { x: [0.12, -0.12], y: 0.33 }, rr: { x: [0.62, 0.5, -0.5, -0.62], y: 0.38 },
  dbx: { x: [0.6, 0.5, -0.5, -0.6], y: 0.35 }, urus: { x: [0.62, 0.52, -0.52, -0.62], y: 0.38 }, sterrato: { x: [0.12, -0.12], y: 0.62 }, m4csl: { x: [0.3, 0.22, -0.22, -0.3], y: 0.3 }, puro: { x: [0.62, 0.52, -0.52, -0.62], y: 0.36 },
};
// немецкие номера (с полосой ЕС, наклейкой техосмотра и печатью земли): высота центра площадки спереди/сзади (м)
const PLATE = {
  porsche: { f: 0.42, r: 0.48, n: { city: 'S', let: 'GT', num: '911', state: 'bw' } }, sf90: { f: 0.35, r: 0.37, n: { city: 'M', let: 'SF', num: '90', state: 'by' } }, f812: { f: 0.3, r: 0.42, n: { city: 'MO', let: 'FC', num: '812', state: 'bw' } }, bmw: { f: 0.44, r: 0.79, n: { city: 'M', let: 'MW', num: '3080', state: 'by' } },
  m6: { f: 0.455, r: 0.5, n: { city: 'M', let: 'MS', num: '6013', state: 'by' } }, m5: { f: 0.45, r: 0.79, n: { city: 'M', let: 'M', num: '5090', state: 'by' } },
  m5cs: { f: 0.37, r: 0.77, n: { city: 'M', let: 'CS', num: '535', state: 'by' } }, maybach: { f: 0.52, r: 0.78, n: { city: 'S', let: 'MB', num: '600', state: 'bw' } },
  g63: { f: 0.47, r: 0.52, n: { city: 'S', let: 'G', num: '463', state: 'bw' } }, smaybach: { f: 0.4, r: 0.845, n: { city: 'S', let: 'MB', num: '680', state: 'bw' } },
  e63: { f: 0.38, r: 0.72, n: { city: 'BOT', let: 'E', num: '800', state: 'nw' } }, brabus: { f: 0.33, r: 0.52, n: { city: 'BOT', let: 'S', num: '063', state: 'nw' } },
  bentayga: { f: 0.51, r: 0.91, n: { city: 'B', let: 'BY', num: '778', state: 'be' } }, x7: { f: 0.46, r: 0.76, n: { city: 'M', let: 'X', num: '7760', state: 'by' } },
  vantage: { f: 0.36, r: 0.44, n: { city: 'GB', let: 'AM', num: '59', state: 'bw' } }, cayenne: { f: 0.42, r: 0.6, n: { city: 'S', let: 'GT', num: '640', state: 'bw' } },
  dbx: { f: 0.4, r: 0.6, n: { city: 'GB', let: 'DB', num: '707', state: 'bw' } }, urus: { f: 0.4, r: 0.6, n: { city: 'B', let: 'UR', num: '800', state: 'be' } },
  sterrato: { f: 0.36, r: 0.5, n: { city: 'B', let: 'HS', num: '610', state: 'be' } }, m4csl: { f: 0.3, r: 0.6, n: { city: 'M', let: 'CS', num: '550', state: 'by' } },
  puro: { f: 0.4, r: 0.6, n: { city: 'S', let: 'PS', num: '725', state: 'bw' } },
  rr: { f: 0.735, r: 1.02, n: { city: 'B', let: 'RR', num: '2027', state: 'be' } },
  gle: { f: 0.645, r: 0.645, n: { city: 'S', let: 'GL', num: '63', state: 'bw' } }, batur: { f: 0.33, r: 0.58, n: { city: 'B', let: 'BA', num: '1', state: 'be' } },
};
let plateFontP = null;
const plateFont = () => plateFontP || (plateFontP = new FontFace('PlateDIN', `url(${PLATE_FONT})`).load().then(f => { document.fonts.add(f); return true; }).catch(() => false));
// немецкий номер DIN 74069, 520×110 мм; S = пикселей на мм
function drawPlate(g, n, S, fam) {
  const W = 520 * S, H = 110 * S, mm = v => v * S;
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.clearRect(0, 0, W, H);
  // кромка и светоотражающий фон
  g.fillStyle = '#1a1b1d'; rr(0, 0, W, H, mm(5)); g.fill();
  const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#fbfbf8'); grd.addColorStop(1, '#eeeeea');
  g.fillStyle = grd; rr(mm(3.2), mm(3.2), W - mm(6.4), H - mm(6.4), mm(3)); g.fill();
  // синяя полоса ЕС
  g.save(); rr(mm(3.2), mm(3.2), W - mm(6.4), H - mm(6.4), mm(3)); g.clip();
  g.fillStyle = '#0a3d9e'; g.fillRect(mm(3.2), mm(3.2), mm(38), H); g.restore();
  const cx = mm(3.2 + 19), cy = mm(30), R = mm(12.5);
  g.fillStyle = '#ffd200';
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, x = cx + Math.sin(a) * R, y = cy - Math.cos(a) * R, r1 = mm(2.3), r2 = r1 * 0.4;
    g.beginPath(); for (let j = 0; j < 10; j++) { const b = j / 10 * Math.PI * 2, r = j % 2 ? r2 : r1; g.lineTo(x + Math.sin(b) * r, y - Math.cos(b) * r); } g.closePath(); g.fill(); }
  g.fillStyle = '#ffffff'; g.font = `700 ${mm(27)}px ${fam}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(n.country || 'D', cx, mm(94));
  // символы: высота прописной 75 мм, ширина буквы ~47 мм
  g.font = `700 ${mm(100)}px ${fam}`; const capH = g.measureText('H').actualBoundingBoxAscent, fs = mm(100) * mm(75) / capH;
  g.font = `700 ${fs}px ${fam}`; const sx = mm(45) / g.measureText('M').width * 1.0;
  const base = H / 2 + mm(75) / 2;
  const word = (s, x) => { g.save(); g.translate(x, base); g.scale(sx, 1); g.fillStyle = '#121214'; g.textAlign = 'left'; let w = 0; for (const ch of s) { g.fillText(ch, w, 0); w += g.measureText(ch).width + mm(2.5) / sx; } g.restore(); return w * sx - mm(2.5); };
  const meas = s => { let w = 0; for (const ch of s) w += g.measureText(ch).width * sx + mm(2.5); return w - mm(2.5); };
  const gap = mm(8), stW = mm(32), sp = mm(13);
  const total = meas(n.city) + gap + stW + gap + meas(n.let) + sp + meas(n.num);
  let x = mm(41) + (W - mm(41) - mm(4) - total) / 2;
  word(n.city, x); x += meas(n.city) + gap;
  hu(g, x + stW / 2, mm(31), mm(15), n.year || 27, S, fam); seal(g, x + stW / 2, mm(77.5), mm(15.5), n.state, S, fam);
  x += stW + gap; word(n.let, x); x += meas(n.let) + sp; word(n.num, x);
}
// наклейка техосмотра (HU): цвет по году, месяцы по кругу, чёрный сектор — месяц
function hu(g, x, y, r, yr, S, fam) {
  const col = '#f08a1c';
  g.save(); g.translate(x, y);
  g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = S * 0.5; g.stroke();
  g.fillStyle = '#151515'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r * 0.98, -Math.PI / 2 - Math.PI / 12, -Math.PI / 2 + Math.PI / 12); g.closePath(); g.fill();
  g.fillStyle = '#151515'; g.font = `700 ${S * 4.2}px ${fam}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let m = 1; m <= 12; m++) { const a = (m % 12) / 12 * Math.PI * 2; if (m === 12) continue; g.fillText(String(m), Math.sin(a) * r * 0.78, -Math.cos(a) * r * 0.78); }
  for (let m = 0; m < 12; m++) { const a = (m + 0.5) / 12 * Math.PI * 2; g.beginPath(); g.moveTo(Math.sin(a) * r * 0.62, -Math.cos(a) * r * 0.62); g.lineTo(Math.sin(a) * r * 0.97, -Math.cos(a) * r * 0.97); g.lineWidth = S * 0.35; g.stroke(); }
  g.fillStyle = col; g.beginPath(); g.arc(0, 0, r * 0.6, 0, 7); g.fill();
  g.fillStyle = '#151515'; g.font = `700 ${S * 11}px ${fam}`; g.fillText(String(yr), 0, S * 0.6);
  g.restore();
}
// печать с гербом земли
function seal(g, x, y, r, st, S, fam) {
  g.save(); g.translate(x, y);
  const sg = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r); sg.addColorStop(0, '#ffffff'); sg.addColorStop(1, '#c9ccd0');
  g.fillStyle = sg; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.strokeStyle = '#7c8088'; g.lineWidth = S * 0.5; g.stroke();
  g.beginPath(); g.arc(0, 0, r * 0.7, 0, 7); g.strokeStyle = '#8a8e95'; g.lineWidth = S * 0.3; g.stroke();
  // текст по кругу
  const txt = { by: 'FREISTAAT BAYERN · MÜNCHEN ·', bw: 'BADEN-WÜRTTEMBERG · STUTTGART ·', be: 'LAND BERLIN · BERLIN ·', nw: 'NORDRHEIN-WESTFALEN · BOTTROP ·' }[st] || '';
  g.fillStyle = '#3a3d44'; g.font = `600 ${S * 3}px ${fam}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = [...txt]; for (let i = 0; i < chars.length; i++) { const a = -Math.PI * 0.95 + i / chars.length * Math.PI * 1.9; g.save(); g.rotate(a + Math.PI / 2); g.fillText(chars[i], 0, -r * 0.84); g.restore(); }
  // щит
  const w = r * 0.95, h = r * 1.1; g.save(); g.translate(0, -h * 0.05);
  g.beginPath(); g.moveTo(-w / 2, -h / 2); g.lineTo(w / 2, -h / 2); g.lineTo(w / 2, 0); g.quadraticCurveTo(w / 2, h * 0.38, 0, h / 2); g.quadraticCurveTo(-w / 2, h * 0.38, -w / 2, 0); g.closePath();
  g.save(); g.clip();
  if (st === 'by') { g.fillStyle = '#fff'; g.fillRect(-w, -h, 2 * w, 2 * h); g.fillStyle = '#1c7fd0'; const d = w / 5; for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) if ((i + j) % 2 === 0) { const px = i * d * 0.5, py = j * d * 0.62; g.beginPath(); g.moveTo(px, py - d * 0.62); g.lineTo(px + d * 0.5, py); g.lineTo(px, py + d * 0.62); g.lineTo(px - d * 0.5, py); g.closePath(); g.fill(); } }
  else if (st === 'bw') { g.fillStyle = '#f2c318'; g.fillRect(-w, -h, 2 * w, 2 * h); g.fillStyle = '#111'; for (const yy of [-0.28, 0, 0.26]) { g.beginPath(); g.ellipse(0, yy * h, w * 0.3, h * 0.07, 0, 0, 7); g.fill(); g.beginPath(); g.arc(w * 0.27, yy * h - h * 0.03, w * 0.08, 0, 7); g.fill(); } }
  else if (st === 'be') { g.fillStyle = '#fff'; g.fillRect(-w, -h, 2 * w, 2 * h); g.fillStyle = '#111'; g.beginPath(); g.ellipse(0, h * 0.02, w * 0.18, h * 0.28, 0.15, 0, 7); g.fill(); g.beginPath(); g.arc(w * 0.02, -h * 0.27, w * 0.11, 0, 7); g.fill(); g.lineWidth = w * 0.08; g.strokeStyle = '#111'; g.beginPath(); g.moveTo(-w * 0.1, -h * 0.1); g.lineTo(-w * 0.3, -h * 0.25); g.moveTo(w * 0.12, -h * 0.08); g.lineTo(w * 0.3, -h * 0.2); g.moveTo(-w * 0.1, h * 0.25); g.lineTo(-w * 0.15, h * 0.4); g.moveTo(w * 0.08, h * 0.25); g.lineTo(w * 0.12, h * 0.4); g.stroke(); }
  else { g.fillStyle = '#2b8a3e'; g.fillRect(-w, -h, w, 2 * h); g.fillStyle = '#fff'; g.fillRect(0, -h, w, 2 * h); g.fillStyle = '#d42a2a'; g.fillRect(-w, h * 0.18, 2 * w, h); }
  g.restore(); g.strokeStyle = '#555'; g.lineWidth = S * 0.35; g.stroke(); g.restore();
  g.restore();
}
function plateTex(n) {
  const cv = document.createElement('canvas'); cv.width = 1040; cv.height = 220; const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const draw = ok => { drawPlate(g, n, 2, ok ? 'PlateDIN, "Barlow Condensed", Arial, sans-serif' : '"Barlow Condensed", Arial, sans-serif'); tex.needsUpdate = true; };
  draw(false); plateFont().then(draw);
  return tex;
}
function addPlates(c, id) {
  const P = PLATE[id], body = c.userData.body; if (!P || !body) return;
  c.updateMatrixWorld(true);
  const all = []; body.traverse(o => { if (o.isMesh && o.visible) all.push(o); });
  const ray = new THREE.Raycaster(), inv = new THREE.Matrix4().copy(c.matrixWorld).invert(), v = new THREE.Vector3(), mw = new THREE.Matrix4();
  const tex = plateTex(P.n);
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.05, roughness: 0.5, metalness: 0, envMapIntensity: 0.4, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
  const geo = new THREE.PlaneGeometry(0.52, 0.11);
  for (const [side, y] of [[1, P.f], [-1, P.r]]) {
    // только сетки, задевающие площадку номера — иначе лучи и перебор вершин слишком дорогие
    const reg = new THREE.Box3(new THREE.Vector3(-0.3, y - 0.08, side > 0 ? 0 : -99), new THREE.Vector3(0.3, y + 0.08, side > 0 ? 99 : 0));
    const cand = all.filter(o => { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); return o.geometry.boundingBox.clone().applyMatrix4(mw.multiplyMatrices(inv, o.matrixWorld)).intersectsBox(reg); });
    const solid = cand.filter(o => !(o.material.transparent && o.material.opacity < 0.9));
    const dir = -side, hit = (x, yy) => { ray.set(new THREE.Vector3(x, yy, -dir * 10).applyMatrix4(c.matrixWorld), new THREE.Vector3(0, 0, dir).transformDirection(c.matrixWorld)); const h = ray.intersectObjects(solid, false)[0]; return h ? h.point.applyMatrix4(inv) : null; };
    const c0 = hit(0, y); if (!c0) continue;
    const top = hit(0, y + 0.05), bot = hit(0, y - 0.05);
    let dz = top && bot ? top.z - bot.z : 0; dz = Math.max(-0.06, Math.min(0.06, dz));   // наклон до ~30°
    const nrm = side > 0 ? new THREE.Vector3(0, -dz, 0.1) : new THREE.Vector3(0, dz, -0.1); nrm.normalize();
    // всё, что выступает над площадкой (рамки, планки, надписи), — номер ставим перед ним
    let off = 0;
    for (const o of cand) {
      const pa = o.geometry.attributes.position; mw.multiplyMatrices(inv, o.matrixWorld);
      for (let k = 0; k < pa.count; k++) {
        v.fromBufferAttribute(pa, k).applyMatrix4(mw);
        if (Math.abs(v.x) > 0.27 || Math.abs(v.y - y) > 0.06) continue;
        const d = (v.x - c0.x) * nrm.x + (v.y - c0.y) * nrm.y + (v.z - c0.z) * nrm.z;
        if (d > off && d < 0.12) off = d;
      }
    }
    const m = new THREE.Mesh(geo, mat); m.position.copy(c0).addScaledVector(nrm, off + 0.006);
    m.lookAt(m.position.clone().add(nrm)); m.castShadow = false; m.receiveShadow = true; body.add(m);
  }
}
// огонь из выхлопа: каждый хлопок — короткая рваная вспышка (шейдер с турбулентным шумом), у каждой трубы — свои хлопки
const FIRE_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const FIRE_FS = `uniform float uT, uK, uSeed, uNos, uLen; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
  void main(){
    float y = vUv.y, x = (vUv.x - 0.5) * 2.0;
    // турбулентность уносится от среза трубы
    float n = fbm(vec2(x * 2.2 + uSeed * 13.0, y * 3.4 - uT * 16.0 + uSeed * 5.0)), m = fbm(vec2(x * 5.0 - uSeed * 3.0, y * 7.0 - uT * 24.0));
    float wid = mix(0.32, 1.0, smoothstep(0.0, 0.22, y)) * (1.0 - y * 0.55);
    float ex = abs(x + (n - 0.5) * 0.9 * y) / max(wid, 0.02);
    float body = 1.0 - smoothstep(0.35, 1.0, ex + (m - 0.5) * 0.7);
    float L = uLen; float fade = 1.0 - smoothstep(L * 0.35, L, y + (n - 0.5) * 0.45);
    float a = body * fade; if (a < 0.01) discard;
    float temp = clamp((1.0 - y / max(L, 0.05)) * (1.0 - ex * 0.55) + (m - 0.5) * 0.35, 0.0, 1.0);
    vec3 c = mix(vec3(0.35, 0.03, 0.0), vec3(1.0, 0.3, 0.04), smoothstep(0.05, 0.35, temp));
    c = mix(c, vec3(1.0, 0.68, 0.25), smoothstep(0.35, 0.65, temp));
    c = mix(c, vec3(1.0, 0.94, 0.82), smoothstep(0.68, 0.95, temp));
    c = mix(c, vec3(0.5, 0.65, 1.0), (1.0 - smoothstep(0.0, 0.14, y)) * (1.0 - ex) * 0.75);   // синее ядро у среза
    c = mix(c, vec3(0.3, 0.45, 1.0) * (0.35 + temp * 0.9) + vec3(0.2, 0.05, 0.4) * (1.0 - temp), uNos * 0.8);   // нитро — синее пламя
    gl_FragColor = vec4(c * a * (0.6 + uK * 0.8), a);
  }`;
const fire = {
  mats: null, light: null, t: 0, burst: 0, popT: 0, pThr: 0, pGear: 0, nos: 0,
  init() {
    // три скрещённые плоскости от среза назад: объём с любого ракурса
    const pl = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0); pl.rotateX(Math.PI / 2);
    this.geo = mergeGeometries([pl, pl.clone().rotateZ(Math.PI / 3), pl.clone().rotateZ(-Math.PI / 3)]);
    // uv.y — вдоль языка (0 у среза)
    const uv = this.geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.light = new THREE.PointLight(0xff7a2a, 0, 7, 2); scene.add(this.light);
    // дымок после громких хлопков
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'), rg = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    rg.addColorStop(0, 'rgba(255,255,255,0.8)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    const st = new THREE.CanvasTexture(cv);
    this.smoke = Array.from({ length: 8 }, () => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: st, color: 0x55524e, transparent: true, opacity: 0, depthWrite: false })); sp.visible = false; scene.add(sp); return { sp, t: 9, v: new THREE.Vector3() }; });
    this.si = 0;
  },
  rig(c) {   // языки пламени на патрубках этой машины (один раз на модель)
    if (c.userData.fire) return c.userData.fire;
    const E = EXH[save.car] || { x: [0.5, -0.5], y: 0.3 }, L = c.userData.len, list = [];
    for (const x of E.x) {
      const mat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uK: { value: 0 }, uSeed: { value: Math.random() }, uNos: { value: 0 }, uLen: { value: 1 } }, vertexShader: FIRE_VS, fragmentShader: FIRE_FS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const m = new THREE.Mesh(this.geo, mat); m.frustumCulled = false; m.renderOrder = 5; m.visible = false; m.userData.k = 0; m.userData.len = 1;
      if (E.side) { m.position.set(x, E.y, E.z); m.rotation.y = x > 0 ? -Math.PI / 2 : Math.PI / 2; }   // вбок из-под порога
      else m.position.set(x, E.y, -L / 2 + 0.06);
      (c.userData.body || c).add(m); list.push(m);
    }
    return (c.userData.fire = list);
  },
  // хлопок в одной трубе: новая форма, длина и сила
  pop(m, k) { const u = m.userData; u.k = Math.max(u.k, k); u.len = 0.55 + Math.random() * 0.45; m.material.uniforms.uSeed.value = Math.random() * 10; if (k > 0.8) this.puff(m); },
  puff(m) { const S = this.smoke[this.si++ % this.smoke.length]; m.getWorldPosition(S.sp.position); S.t = 0; S.sp.visible = true; S.v.set(0, 0.6, 0).add(V1.set(0, 0, -1.2).transformDirection(m.matrixWorld)); },
  update(dt, P, on) {
    if (!this.geo) this.init();
    const list = car ? this.rig(car) : []; this.t += dt;
    const thr = on ? P.thr : 0, nitro = on && input.nitro && P.nitroOK && P.thr > 0.5;
    if (on && this.pThr > 0.6 && thr < 0.15 && P.rpm > 3800) { this.burst = 0.8 + Math.random() * 0.6; this.popT = 0; }   // сбросил газ на высоких — серия хлопков
    if (on && P.gear > this.pGear && this.pGear && thr > 0.7 && P.rpm > 4500) for (const m of list) this.pop(m, 1.1);       // переключение на полном газу — «выстрел» из всех труб
    this.pThr = thr; this.pGear = P.gear;
    if (this.burst > 0 && list.length) {   // нерегулярные хлопки: то одна труба, то другая; иногда — дуплетом
      this.burst -= dt; this.popT -= dt;
      if (this.popT <= 0) { this.popT = 0.035 + Math.random() * 0.15; const m = list[Math.floor(Math.random() * list.length)], big = Math.random() < 0.18; this.pop(m, big ? 1 : 0.4 + Math.random() * 0.4); if (big && list.length > 1) this.pop(list[(list.indexOf(m) + 1) % list.length], 0.7); }
    }
    this.nos += ((nitro ? 1 : 0) - this.nos) * Math.min(1, dt * 8);
    let maxK = 0, lm = null;
    for (const m of list) {
      const u = m.userData, U = m.material.uniforms;
      u.k = Math.max(0, u.k - dt * 11);                                   // вспышка гаснет за ~0.1 с
      const k = on ? Math.max(u.k, this.nos * (0.32 + Math.random() * 0.15)) : 0;   // нитро — небольшой ровный язык
      m.visible = k > 0.03;
      if (!m.visible) continue;
      const nl = this.nos > 0.3 && u.k < 0.3 ? 0.6 : u.len, len = (0.22 + k * 0.55 + this.nos * 0.1) * nl, w = 0.07 + k * 0.08;
      m.scale.set(w * (0.9 + Math.random() * 0.2), w, len); m.rotation.z = Math.random() * 6.28;
      U.uT.value = this.t; U.uK.value = k; U.uNos.value = this.nos; U.uLen.value = 0.75 + 0.25 * Math.min(1, k);
      if (k > maxK) { maxK = k; lm = m; }
    }
    // отблеск на асфальте и бампере — мерцает вместе со вспышками
    if (lm) { lm.getWorldPosition(this.light.position); this.light.intensity = maxK * (3 + Math.random() * 2); } else this.light.intensity = 0;
    for (const S of this.smoke) { if (S.t > 1.2) { S.sp.visible = false; continue; } S.t += dt; S.sp.position.addScaledVector(S.v, dt); const sc = 0.25 + S.t * 1.4; S.sp.scale.set(sc, sc, 1); S.sp.material.opacity = 0.35 * (1 - S.t / 1.2); }
  },
};

// ---------- цвет интерфейса: чёрно-белый ----------
const TH = { a: '#ffffff', rgb: '255,255,255' };

// ---------- очки ----------
function pop(text, cls = '', pts = '') {
  const d = document.createElement('div'); d.className = 'pop ' + cls; d.innerHTML = '<span></span><i></i>'; d.firstChild.textContent = text; d.lastChild.textContent = pts;
  const box = $('pops'); box.prepend(d); while (box.children.length > 4) box.lastChild.remove(); setTimeout(() => d.remove(), 1600);
}
function toast(text) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = text; $('hud').append(d); setTimeout(() => d.remove(), 1600); }
let bannerT = 0, lastBiome = '';
function banner(t, sub) { $('banner-t').textContent = t; $('banner-s').textContent = sub; $('banner').classList.add('show'); bannerT = 3.2; }

// начало выбранного биома (первый круг), не в тоннеле и не на мосту
function startOf(key) {
  let s = 0; for (const k of ORDER) { if (k === key) break; s += blen(k); }
  s += key === ORDER[0] ? 30 : 80; road.extend(s + 1500);
  for (let i = 0; i < 60; i++) { const f = road.frame(s); if (!f.tun && !f.br && Math.abs(f.off || 0) < 0.05) break; s += 25; }
  return s;
}
const randBiome = () => { const l = ORDER.filter(k => k !== save.start); return l[Math.floor(Math.random() * l.length)]; };
function pickBiome(key, preview = true) {
  if (!BIOMES[key]) key = ORDER[0];
  save.start = key; persist();
  if (preview && !playing) { traffic.reset(); P.s = startOf(key); P.u = 5.25; lastBiome = ''; }   // куски подгрузятся по 2 за кадр, без зависания
}
// ---------- экран выбора локации: машина сама едет по выбранному биому, камера снимает с обочины ----------
let picking = false, pickBusy = false, pickKey = null, pickProps = null;
const pick = { tu: 5.25, a: 0 };
const PICK = () => [...ORDER, 'drag'];   // последняя карточка — драг-рейс
function pickShow(key) {
  const L = PICK(), i = L.indexOf(key), dr = key === 'drag';
  $('pick-name').textContent = dr ? 'Драг-рейс' : BIOMES[key].name;
  $('pick-n').textContent = dr ? 'Один на один · ' + BIOMES[dragOpts().loc].name : 'Локация ' + (i + 1) + ' из ' + ORDER.length;
  $('pick-go').textContent = dr ? 'Выбрать соперника' : 'Поехали';
  [...$('pick-dots').children].forEach((d, k) => d.classList.toggle('on', k === i));
}
function pickPropsClear() { if (!pickProps) return; scene.remove(pickProps.G); pickProps.G.traverse(o => { if (o.geometry) o.geometry.dispose(); }); pickProps = null; traffic.group.visible = true; }
function pickGo(key) {
  pickPropsClear(); pickKey = key;
  if (key === 'drag' && !MODELS.has('dragkit')) { loadModels([['dragkit', 'models/dragkit.glb']]).finally(() => { if (picking && pickKey === 'drag' && MODELS.has('dragkit')) pickGo('drag'); }); }
  if (key === 'drag') {   // превью: машина медленно катится по стрипу к финишной арке, трафика нет
    const D = dragOpts(), dist = DRAG_D[D.dist], sL = dragSpot(D.loc, dist); traffic.reset(); traffic.group.visible = false;
    pickProps = Object.assign(dragProps(sL, dist), { sL, dist });
    Object.assign(P, newState(), { s: sL + 3, u: 5.25, vx: 9, v: 9, gear: 2, yaw: 0, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0 });
  } else {
    save.start = key; persist(); traffic.reset();
    Object.assign(P, newState(), { s: startOf(key), u: 5.25, vx: 24, v: 24, gear: 4, yaw: 0, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0 });
  }
  pick.tu = P.u; pick.a = 0; road.prime(P.s); snapCam = true; pickShow(key);
}
function pickOk() { if (pickKey === 'drag') openDrag(); else startRun(); }
function openPicker(at) {
  tuneSnap();
  leaveWorld();
  if (!garage || !worldReady || document.getElementById('boot')) return;
  if (mp.live && friendOnRoad()) { startRun(); return; }   // друзья уже едут — сразу к ним
  audio.init(); picking = true; wreck = 0; slowT = 0; timeScale = 1;
  $('menu').hidden = true; $('over').hidden = true; $('pause').hidden = true; $('hud').hidden = true; $('touch').hidden = true; $('pick').hidden = false;
  scene.add(car); pickGo(at === 'drag' ? 'drag' : BIOMES[save.start] ? save.start : ORDER[0]);
}
function pickStep(d) {
  if (pickBusy) return; pickBusy = true; const L = PICK(), key = L[(L.indexOf(pickKey ?? save.start) + d + L.length) % L.length];
  pickShow(key); $('fade').classList.add('on');
  setTimeout(() => { pickGo(key); setTimeout(() => { $('fade').classList.remove('on'); pickBusy = false; }, 120); }, 320);
}
// камера выбора: медленный облёт машины — спереди-сбоку к борту и назад; машина всегда крупно в кадре
function pickCam(dt) {
  pick.a += dt;
  const f = road.frame(P.s, fr), h = f.h + P.psi, x = f.x + f.rx * P.u, z = f.z + f.rz * P.u, y = f.y;
  const ang = 0.75 + Math.sin(pick.a * 0.11) * 1.05, side = P.u > 3.5 ? -1 : 1;   // со стороны соседней полосы, не за отбойником
  const L = car.userData.len || 4.8, d = L * 1.45 + 1.8, hh = 1.05 + Math.sin(pick.a * 0.07 + 1) * 0.35;
  const ca = h + ang * side;
  camera.position.set(x + Math.sin(ca) * d, y + hh, z + Math.cos(ca) * d);
  camLook.set(x + Math.sin(h) * 0.4, y + 0.55, z + Math.cos(h) * 0.4); camera.lookAt(camLook);
  camera.fov = 40; camera.updateProjectionMatrix(); snapCam = false; shake = 0;
}
function closePicker() { pickPropsClear(); picking = false; $('pick').hidden = true; $('menu').hidden = false; garage.scene.add(car); showroom.idle = 0; }
function pickDrive(dt) {
  // держим полосу и скорость; медленную машину впереди объезжаем по свободной полосе
  if (pickProps) { P.v += (9 - P.v) * Math.min(1, dt); P.vx = P.v; P.u += (5.25 - P.u) * dt; P.psi = 0; P.vy = 0; P.s += P.v * dt; P.thr = 0.2; P.steer = 0; P.ay = P.ax = 0; if (P.s > pickProps.sL + pickProps.dist + 30) { P.s = pickProps.sL + 3; road.prime(P.s); snapCam = true; } return; }
  let lead = null; for (const c of traffic.cars) if (c.dir === 1 && Math.abs(c.u - P.u) < 2.2) { const ds = c.s - P.s; if (ds > 0 && ds < 45 && (!lead || ds < lead.s - P.s)) lead = c; }
  if (lead && lead.v < P.v + 1 && Math.abs(pick.tu - P.u) < 0.2) { const alt = ROAD.ours.filter(u => Math.abs(u - P.u) > 1 && traffic.laneFree(1, u, P.s + 5, 28)).sort((a, b) => Math.abs(a - P.u) - Math.abs(b - P.u))[0]; if (alt !== undefined) pick.tu = alt; }
  const vT = lead && Math.abs(pick.tu - P.u) < 0.2 && lead.s - P.s < 30 ? Math.min(24, lead.v) : 24;
  P.v += (vT - P.v) * Math.min(1, dt * 1.5); P.vx = P.v;
  const du = Math.max(-1.6, Math.min(1.6, (pick.tu - P.u) * 1.4)); P.u += du * dt; P.psi = -Math.atan2(du, Math.max(5, P.v)); P.vy = 0;
  P.s += P.v * dt; P.thr = 0.4; P.steer = 0; P.ay = 0; P.ax = 0;
}
for (let k = 0; k < ORDER.length + 1; k++) $('pick-dots').append(document.createElement('i'));
$('pick-prev').onclick = () => pickStep(-1); $('pick-next').onclick = () => pickStep(1);
$('pick-back').onclick = closePicker; $('pick-go').onclick = () => pickOk();
{ let sx = null; $('pick').addEventListener('pointerdown', e => { if (e.target.closest('button')) return; sx = e.clientX; });
  $('pick').addEventListener('pointerup', e => { if (sx === null) return; const d = e.clientX - sx; sx = null; if (Math.abs(d) > 50) pickStep(d < 0 ? 1 : -1); }); }   // свайп — следующая локация
function setRoadVis(v) { for (const g of road.chunks.values()) g.visible = v; traffic.group.visible = v; }
function leaveWorld() { pickPropsClear(); dragClear(); closeWorldMap(); zone = null; setC('zn', 'on', false); $('score').parentElement.hidden = false; $('hud').classList.remove('track'); $('lap-hud').hidden = true; lap = null; if (!WM) return; WM = null; world.show(false); track?.show(false); setRoadVis(true); lastBiome = ''; }
// открытый мир: строится один раз (несколько секунд), старт на пристани у озера
function startWorld() {
  tuneSnap();
  if (!garage || !worldReady || document.getElementById('boot')) return;
  dragClear();
  audio.init(); $('fade').classList.add('on');
  if (!MODELS.has('wkit')) { if (startWorld.busy) return; startWorld.busy = true; toast('Загружаю открытый мир…'); loadModels([['wkit', 'models/wkit.glb']]).finally(() => { startWorld.busy = false; startWorld(); }); return; }
  if (!world.built) toast('Строю открытый мир…');
  setTimeout(() => {
    world.build(renderer); traffic.reset(); WM = world; track?.show(false); zone = null; $('score').parentElement.hidden = true;   // в открытом мире очков нет — просто катаемся
    world.show(true); setRoadVis(false);
    wreck = 0; slowT = 0; timeScale = 1; picking = false; $('pick').hidden = true;
    Object.assign(P, newState(), { vx: 0, v: 0, gear: 1, yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0, sink: 0 });
    WM.spawn(P);
    { const R = mp.live && friends().find(o => o.w === 'w'); if (R) { const h = R.h; P.u = R.u + Math.sin(h) * 9 + Math.cos(h) * 4; P.s = R.s - Math.cos(h) * 9 + Math.sin(h) * 4; P.psi = h; } }   // рядом с другом
    skids.reset(); smoke.reset(); resetOrbit(); placePlayer.g = placePlayer.r = undefined;
    run = { s0: P.s, chainPts: 0, score: 0, mult: 1, combo: 0, comboT: 0, near: 0, oncomingT: 0, best: 0, t: 0, scrape: 0, odo: 0 };
    runAt = performance.now(); playing = true; paused = false; lastBiome = ''; scene.add(car);
    $('menu').hidden = true; $('over').hidden = true; $('pause').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
    camPos.set(0, 0, 0); snapCam = true; WM.update(0, t, -P.u, P.s, P);
    setTimeout(() => $('fade').classList.remove('on'), 200);
  }, 80);
}
function startRun(net) {
  tuneSnap();
  if (!garage || !worldReady || document.getElementById('boot')) return;
  leaveWorld();
  audio.init(); wreck = 0; slowT = 0; timeScale = 1; picking = false; $('pick').hidden = true;
  // друг уже едет — встаём чуть позади него, в свободную полосу; иначе — общий старт в выбранной локации
  const FR = net !== true && mp.live ? friendOnRoad() : null, near = !!FR;
  let s0, u0 = 5.25;
  if (near) {
    s0 = Math.max(30, FR.s - 35); road.extend(s0 + 1800);
    u0 = ROAD.ours.filter(u => traffic.laneFree(1, u, s0, 22)).sort((a, b) => Math.abs(b - FR.u) - Math.abs(a - FR.u))[0] ?? 5.25;
  } else s0 = startOf(save.start);
  if (!(near && mp.role === 'host')) { traffic.reset(); traffic.s0 = s0; }
  if (mp.live && !near && net !== true) mp.send({ t: 'go', b: save.start });
  runAt = performance.now();
  Object.assign(P, newState(), { s: s0, u: u0, vx: 22, v: 22, gear: 2, yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0 });
  skids.reset(); smoke.reset(); resetOrbit();
  run = { s0, chainPts: 0, score: 0, mult: 1, combo: 0, comboT: 0, near: 0, oncomingT: 0, best: 0, t: 0, scrape: 0 };
  road.prime(P.s);
  for (const c of traffic.cars) c.passed = false;
  playing = true; paused = false; lastBiome = ''; scene.add(car);
  $('menu').hidden = true; $('over').hidden = true; $('pause').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
  camPos.set(0, 0, 0); snapCam = true;
}
function endRun() {
  playing = false; wreck = 2.4; slowmo(1.6); wreckCam.a = Math.random() * 6.28; $('hud').hidden = true; $('touch').hidden = true;   // кадр аварии без интерфейса
  const km = (P.s - run.s0) / 1000, isBest = run.score > save.best;
  save.best = Math.max(save.best, Math.round(run.score)); save.bestKm = Math.max(save.bestKm, km); persist();
  $('over-title').textContent = isBest ? 'Новый рекорд!' : 'Авария';
  $('over-score').textContent = fmt(run.score); delete $('over-score').dataset.d;
  $('over-stats').innerHTML = `<div><small>Дистанция</small><b>${km.toFixed(2)} км</b></div><div><small>Близкие обгоны</small><b>${run.near}</b></div><div><small>Макс. множитель</small><b>×${run.best}</b></div><div><small>Рекорд</small><b>${fmt(save.best)}</b></div>`;
  setTimeout(() => setTimeout(() => { if (!playing) { $('over').hidden = false; $('hud').hidden = true; $('touch').hidden = true; } }, P.fly ? 1300 : 0), 2300);   // после полёта — дать досмотреть
  showBest();
}
function togglePause() { if (!playing) return; paused = !paused; $('pause').hidden = !paused; }
function toMenu() { const test = lap?.test; $('rres').hidden = true; leaveWorld(); playing = false; paused = false; $('pause').hidden = true; $('over').hidden = true; $('hud').hidden = true; $('touch').hidden = true; $('menu').hidden = false; garage.scene.add(car); pickBiome(BIOMES[save.start] ? save.start : randBiome()); showBest();  if (test) openEditor(null, true); }
function showBest() { $('best').innerHTML = save.best ? `Рекорд<b>${fmt(save.best)}</b>` : ''; }
for (const ev of ['pointerdown', 'touchend', 'keydown']) addEventListener(ev, () => audio.unlock(), { capture: true, passive: true });
// iPad: двойной тап (быстрые нажатия газа и руля) и щипок не приближают страницу
{ let lastTap = 0;
  document.addEventListener('touchend', e => { const now = performance.now(); if (now - lastTap < 350 && !e.target.closest('summary, a, input, select, textarea')) e.preventDefault(); lastTap = now; }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false }); }
// кнопка звука: перечёркнута, если звук выключен или браузер его ещё не разрешил (тогда касание её включает)
function updSnd() { const b = $('btn-snd'); if (!b) return; const off = audio.muted || (audio.ctx && audio.ctx.state !== 'running'); b.classList.toggle('off', !!off); }
$('btn-snd').onclick = e => { e.stopPropagation(); audio.init(); const c = audio.ctx; if (c && c.state !== 'running') { audio.unlock(); if (audio.muted) audio.setMute(false); } else audio.setMute(!audio.muted); setTimeout(updSnd, 300); updSnd(); };
setInterval(updSnd, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && audio.ctx) audio.unlock(); });
$('btn-run').onclick = openPicker; $('btn-world').onclick = startWorld; $('btn-again').onclick = () => drag ? startDrag() : startRun(); $('btn-restart').onclick = () => drag ? startDrag() : WM && WM === track ? startTrack(track.def, lap?.mode === 'race' ? 'hot' : lap?.mode, { test: lap?.test }) : WM ? startWorld() : startRun();
$('btn-resume').onclick = togglePause; $('btn-pause').onclick = togglePause; $('btn-menu').onclick = toMenu; $('btn-menu2').onclick = toMenu;
$('btn-gfx').onclick = () => { save.gfx = { high: 'ultra', ultra: '4k' }[save.gfx] || 'high'; persist(); applyGfx(); };

// ---------- тюнинг: двигатель, шины, облегчение, коробка ----------
const TUNE_UI = [
  ['eng', 'Двигатель', 'мощность и момент', ['Сток', 'Stage 1 · +8%', 'Stage 2 · +17%', 'Stage 3 · +28%']],
  ['tire', 'Шины', 'сцепление', ['Стандарт', 'Спорт', 'Полуслики', 'Драг-слики']],
  ['wt', 'Облегчение', 'масса', ['Сток', '−45 кг', '−90 кг · карбон', '−140 кг · гоночный']],
  ['gear', 'Коробка', 'передачи', ['Стандарт', 'Короткие · разгон', 'Длинные · скорость']],
];
const fmtS = x => x == null ? '—' : x.toFixed(2).replace('.', ',') + ' с';
// Режим тюнинга: меню прячется, остаётся машина; крутим её пальцем на 360°, нажимаем на детали.
// Капот → мотор и коробка, колёса → диски, суппорты, шины, кузов → цвет, покрытие, облегчение; двери и багажник открываются.
const PARTN = { engine: 'Мотор', trunk: 'Багажник', body: 'Кузов', wheel: 'Колёса' };
let tuning = false, txSel = null;
const tuner = makeTuner({ canvas: $('game'), camera, getCar: () => car, onPick: tunePick });
const look = () => (save.look ||= {})[save.car] ||= {};
function chipRow(name, sub, opts, cur, set, sw) {
  const row = document.createElement('div'); row.className = 'tn-row'; row.innerHTML = `<small>${name}<i>${sub}</i></small><div class="tn-lv${sw ? ' sw' : ''}"></div>`;
  opts.forEach((o, i) => { const b = document.createElement('button'); b.className = 'chip' + (cur === i ? ' on' : ''); if (sw) { b.style.setProperty('--c', sw(o, i)); b.innerHTML = `<i></i>${o.n ?? o}`; } else b.textContent = o.n ?? o; b.onclick = () => set(i); row.lastChild.append(b); });
  return row;
}
function tuneStats() {
  const id = save.car, a = perf(id, true), b = perf(id); applyCar(id);
  const cell = (n, v, v0, better, f) => `<div><small>${n}</small><b class="${better ? 'up' : ''}">${f(v)}</b><s>сток ${f(v0)}</s></div>`;
  $('tx-stats').innerHTML = cell('Мощность', b.hp, a.hp, b.hp > a.hp, x => x + ' л.с.') + cell('Масса', b.m, a.m, b.m < a.m, x => x + ' кг')
    + cell('0–100', b.t100, a.t100, b.t100 < a.t100 - 0.005, fmtS) + cell('Макс.', Math.round(b.top), Math.round(a.top), b.top > a.top + 1, x => x + ' км/ч');
}
function tuneUI() {
  const id = save.car, T = TUNE[id] || {}, L = look(), box = $('tx-rows'); box.innerHTML = '';
  $('tx-car').textContent = CARS[id].name;
  const row = k => { const [key, name, sub, opts] = TUNE_UI.find(r => r[0] === k); box.append(chipRow(name, sub, opts, T[key] || 0, v => setTune(key, v))); };
  const lk = (k, v) => { L[k] = v; persist(); applyLook(car, L); tuneUI(); };
  $('tx-panel').hidden = !txSel; $('tunex').classList.toggle('sel', !!txSel);
  tuner.st.shift = !txSel ? null : innerWidth > 700 ? [0.2, 0] : [0, 0.22];   // панель справа — машину влево, панель снизу — машину вверх
  tuner.st.dmul = txSel && innerWidth <= 700 ? 1.35 : 1;
  for (const b of document.querySelectorAll('#tx-parts button')) b.classList.toggle('on', b.dataset.p === txSel || (txSel?.startsWith('door') && b.dataset.p === 'doors'));
  if (!txSel) return;
  $('tx-title').textContent = PARTN[txSel] || 'Двери';
  if (txSel === 'engine') { row('eng'); row('gear'); }
  else if (txSel === 'wheel') {
    box.append(chipRow('Диски', 'цвет и отделка', RIMS, L.rim || 0, v => lk('rim', v), o => o.c || 'conic-gradient(#ccc 0 25%, #333 0 50%, #ccc 0 75%, #333 0)'));
    box.append(chipRow('Суппорты', 'тормоза', CALS, L.cal || 0, v => lk('cal', v), o => o.c || 'conic-gradient(#ccc 0 25%, #333 0 50%, #ccc 0 75%, #333 0)'));
    row('tire');
  } else if (txSel === 'body') {
    const cur = save.paint?.[id] || '#f2f2ee';
    box.append(chipRow('Цвет', 'покраска', PAINTS, PAINTS.indexOf(cur), i => { setPaint(PAINTS[i]); tuneUI(); }, p => p === 'orig' ? 'conic-gradient(#fff 0 25%, #000 0 50%, #fff 0 75%, #000 0)' : p));
    box.lastChild.querySelectorAll('button').forEach((b, i) => { b.lastChild.textContent = ''; b.title = i ? '' : 'Заводской'; b.classList.add('dot'); });
    box.append(chipRow('Покрытие', 'лак', FINISH, L.fin || 0, v => lk('fin', v)));
    row('wt');
  } else {
    const T2 = car.userData.tune, ds = Object.keys(T2?.parts || {}).filter(k => k.startsWith('door'));
    const nm = { doorFL: 'Передняя левая', doorFR: 'Передняя правая', doorRL: 'Задняя левая', doorRR: 'Задняя правая' };
    const r = document.createElement('div'); r.className = 'tn-row'; r.innerHTML = '<small>Двери<i>открыть / закрыть</i></small><div class="tn-lv"></div>';
    for (const k of ds) { const b = document.createElement('button'); b.className = 'chip' + (T2.parts[k].tgt ? ' on' : ''); b.textContent = nm[k]; b.onclick = () => { tuner.toggle(k); tuneUI(); }; r.lastChild.append(b); }
    box.append(r);
  }
}
function setTune(k, v) {
  const id = save.car, T = TUNE[id] = Object.assign({}, TUNE[id], { [k]: v });
  if (!T.eng && !T.tire && !T.wt && !T.gear) delete TUNE[id];
  persist(); applyCar(id); stageBay(car, TUNE[id]?.eng || 0); tuneUI(); tuneStats();
}
function tuneTag() { const el = $('car-sub'); el.textContent = el.textContent.replace(/ · тюнинг$/, '') + (TUNE[save.car] ? ' · тюнинг' : ''); }
function tunePick(what) {
  const T = car.userData.tune;
  if (what === 'engine' || what === 'trunk') {
    const open = tuner.toggle(what);
    txSel = what === 'engine' && open ? 'engine' : what === 'engine' ? null : txSel;
    tuner.focus(open ? what : null);
  } else if (what?.startsWith('door')) { const open = tuner.toggle(what); if (open) tuner.focus(what); txSel = 'doors'; }
  else if (what === 'wheel') { txSel = 'wheel'; tuner.focus('wheel'); }
  else if (what === 'body') { txSel = 'body'; }
  else { txSel = null; tuner.focus(null); }
  if (T && txSel !== 'engine' && T.parts.engine?.tgt && what !== 'engine') { /* капот остаётся открытым, пока его не закроют */ }
  tuneUI();
}
function openTune() {
  if (!garage || document.getElementById('boot') || tuning) return;
  prepTune(car, save.car); stageBay(car, TUNE[save.car]?.eng || 0);
  tuning = true; txSel = null; $('menu').hidden = true; $('tunex').hidden = false; tuner.enter(); tuneUI(); tuneStats();
  $('tx-parts').querySelector('[data-p="engine"]').hidden = !car.userData.tune?.parts.engine;
  $('tx-parts').querySelector('[data-p="trunk"]').hidden = !car.userData.tune?.parts.trunk;
  $('tx-parts').querySelector('[data-p="doors"]').hidden = !Object.keys(car.userData.tune?.parts || {}).some(k => k.startsWith('door'));
}
function tuneSnap() { if (tuning) closeTune(); tuner.exit(true); }   // перед заездом — всё закрыто сразу, без анимации
function closeTune() { if (!tuning) return; tuning = false; tuner.exit(); $('tunex').hidden = true; $('menu').hidden = false; tuneTag(); showroom.idle = 0; showroom.yaw = garage.yaw; }
$('btn-tune').onclick = openTune; $('tx-back').onclick = closeTune; $('tx-x').onclick = () => tunePick(null);
for (const b of document.querySelectorAll('#tx-parts button')) b.onclick = () => {
  const p = b.dataset.p, T = car.userData.tune;
  if (p === 'wheel') { tuner.st.wheel = car.userData.wheels.find(w => w.front && w.m.position.x > 0) || car.userData.wheels[0]; tunePick('wheel'); }
  else if (p === 'doors') { const ds = Object.keys(T?.parts || {}).filter(k => k.startsWith('doorF')); const open = !ds.some(k => T.parts[k].tgt); for (const k of ds) tuner.toggle(k, open ? 1 : 0); if (open) tuner.focus(ds[0]); txSel = 'doors'; tuneUI(); }
  else if (p === 'engine' || p === 'trunk') { const P = T?.parts[p]; if (p === 'engine' && P?.tgt && txSel !== 'engine') { txSel = 'engine'; tuner.focus('engine'); tuneUI(); } else tunePick(p); }
  else tunePick(p);
};

// ---------- гоночные трассы: круги на время ----------
// ---------- гоночные трассы: готовые и свои (конструктор из кусков), круги на время и онлайн-гонки с друзьями ----------
let lap = null;
const fmtLap = t => t == null ? '—' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0').replace('.', ',')}`;
const kmStr = L => (L / 1000).toFixed(2).replace('.', ',') + ' км';
const lapsWord = n => n + (n % 10 === 1 && n % 100 !== 11 ? ' круг' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? ' круга' : ' кругов');
const myTracks = () => (save.myTracks = save.myTracks || []);
const allTracks = () => [...PRESETS, ...myTracks()];
const tkPre = id => (id === 'yas' ? 'yas' : 'trk:' + id) + '_';
const lapKey = () => tkPre(track.id) + save.car + (TUNE[save.car] ? '_' + ['eng', 'tire', 'wt', 'gear'].map(k => TUNE[save.car][k] || 0).join('') : '');
const bestOf = def => save.laps?.[tkPre(def.id) + save.car]?.t ?? null;
const defKey = d => JSON.stringify(d.pieces || d.pts);
const sameDef = (a, b) => a.id === b.id && a.hw === b.hw && a.light === b.light && defKey(a) === defKey(b);
// осевая и проверка трассы (длина, повороты, мосты, сложность) — считаются один раз
const tkInfo = new Map();
function tkShape(def) { const key = def.id + '|' + def.hw + '|' + defKey(def); let q = tkInfo.get(def.id); if (!q || q.key !== key) { const c = checkTrack(def); q = { key, S: c.S || loopOf(def, 4).S, L: c.L, c, diff: difficulty(c) }; tkInfo.set(def.id, q); } return q; }
// одна построенная трасса за раз: при выборе другой старая освобождает видеопамять
function useTrack(def) {
  if (track && sameDef(track.def, def)) return track;
  if (track) { if (WM === track) leaveWorld(); track.dispose(); }
  track = new Track(scene, road, def); return track;
}
// схема трассы тонкой белой линией (значки в списке и палитре); мост — с разрывом нижней дороги
function drawTrackArt(c, def, o = {}) {
  const g = c.getContext('2d'), W = c.width, H = c.height, pad = o.pad ?? 6; g.clearRect(0, 0, W, H);
  const S = o.S || tkShape(def).S; if (!S?.length) return; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of S) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const k = Math.min((W - pad * 2) / (x1 - x0 || 1), (H - pad * 2) / (z1 - z0 || 1)), to = p => [W / 2 + (p.x - (x0 + x1) / 2) * k, H / 2 + (p.z - (z0 + z1) / 2) * k], lw = o.w || 2;
  const path = (a, b, close) => { g.beginPath(); for (let i = a; i <= b; i++) { const [x, y] = to(S[i % S.length]); i === a ? g.moveTo(x, y) : g.lineTo(x, y); } if (close) g.closePath(); };
  g.lineJoin = g.lineCap = 'round'; path(0, S.length - 1, true); g.strokeStyle = o.col || '#fff'; g.lineWidth = lw; g.stroke();
  for (let i = 0; i < S.length; i++) { if (S[i].y < 1.5) continue; let j = i; while (j < S.length && S[j].y >= 1.5) j++;
    g.globalCompositeOperation = 'destination-out'; path(i, j); g.lineWidth = lw * 3.4; g.stroke(); g.globalCompositeOperation = 'source-over'; path(Math.max(0, i - 2), Math.min(S.length - 1, j + 2)); g.lineWidth = lw; g.stroke(); i = j; }
  const [sx, sy] = to(S[0]); g.fillStyle = o.col || '#fff'; g.beginPath(); g.arc(sx, sy, lw * 1.7, 0, Math.PI * 2); g.fill();
}
const diffBars = n => '<i class="df">' + [1, 2, 3, 4, 5].map(i => `<b class="${i <= n ? 'on' : ''}"></b>`).join('') + '</i>';
const DIFF_N = ['', 'Лёгкая', 'Средняя', 'Сложная', 'Очень сложная', 'Экстрим'];
const pad2 = n => String(n).padStart(2, '0');
let tkSel = PRESETS[0].id, tkLaps = 3, tkMode = 'hot', tkTab = 'game';
// ---- 3D-модель трассы на весь экран (меню и конструктор) ----
const tv = new TrackView(), tvG = { ptrs: new Map(), drag: null };
let tvNow = false;
const tvLand = () => innerWidth > 900 && innerWidth > innerHeight;
function tvShow(def, snap) {
  const key = def.id + '|' + def.hw + '|' + defKey(def); if (tv.key !== key) { tv.showDef(def); tv.key = key; tv.hideCursor(); snap = snap ?? 'soft'; }
  if (snap) tvFitMenu(snap === true);
}
function tvFitMenu(snap) { const land = tvLand(); tv.offX = land ? 170 : 0; tv.offY = land ? innerHeight * 0.1 : innerHeight * 0.22; tv.fit({ asp: innerWidth / innerHeight, fill: land ? 0.62 : 1, pitch: 0.88, k: land ? 0.74 : 0.8, snap }); }
// жесты: один палец — облёт, два — сдвиг, щипок и поворот; мышь: левая — облёт, правая — сдвиг, колесо — масштаб
function tvGestures(el, onTap) {
  const P = tvG.ptrs, clampP = v => Math.max(0.2, Math.min(1.5, v)), sync = () => { const g = tv.goal, c = tv.cam; c.yaw = g.yaw; c.pitch = g.pitch; c.d = g.d; };
  const two = () => { const [a, b] = [...P.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY }); tv.idle = 0;
    if (P.size === 2) { const q = two(); tvG.drag = { pinch: true, ...q, d0: tv.goal.d, yaw0: tv.goal.yaw }; return; }
    if (P.size === 1) tvG.drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, pan: e.button === 2 || e.shiftKey }; });
  el.addEventListener('pointermove', e => { if (!P.has(e.pointerId)) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY }); const D = tvG.drag; if (!D) return; tv.idle = 0;
    if (D.pinch) { if (P.size < 2) return; const q = two(); tv.goal.d = Math.max(50, Math.min(9000, D.d0 * D.d / q.d)); tv.goal.yaw = D.yaw0 - (q.a - D.a); tv.pan(q.x - D.x, q.y - D.y, innerHeight); D.x = q.x; D.y = q.y; sync(); return; }
    if (!D.moved && Math.hypot(e.clientX - D.x0, e.clientY - D.y0) < 8) return; D.moved = true; const dx = e.clientX - D.x, dy = e.clientY - D.y; D.x = e.clientX; D.y = e.clientY;
    if (D.pan) tv.pan(dx, dy, innerHeight); else { tv.goal.yaw -= dx * 0.006; tv.goal.pitch = clampP(tv.goal.pitch + dy * 0.004); } sync(); });
  const up = e => { if (!P.delete(e.pointerId)) return; const D = tvG.drag;
    if (D && !D.pinch && !D.moved && e.type === 'pointerup' && onTap) onTap(e.clientX, e.clientY);
    if (D?.pinch && P.size === 1) { const [p] = [...P.values()]; tvG.drag = { x: p.x, y: p.y, x0: p.x, y0: p.y, moved: true }; } else if (!P.size) tvG.drag = null; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('wheel', e => { e.preventDefault(); tv.idle = 0; tv.goal.d = Math.max(50, Math.min(9000, tv.goal.d * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
}
const kitLoad = () => kitLoad.p || (kitLoad.p = loadModels([['trackkit', 'models/trackkit.glb']]).catch(() => {}));
function openTracks(sel) {
  tuneSnap();
  if (!garage || !worldReady || document.getElementById('boot')) return;
  if (!MODELS.has('trackkit')) kitLoad();
  if (typeof sel === 'string') tkSel = sel; if (!allTracks().some(d => d.id === tkSel)) tkSel = PRESETS[0].id;
  tkTab = myTracks().some(d => d.id === tkSel) ? 'my' : 'game';
  for (const id of ['menu', 'over', 'rres', 'tked']) $(id).hidden = true; $('trkm').hidden = false; tv.key = null; tv.idle = 0; tkList(); tkShow(true);
}
function tkList() {
  const box = $('tk-list'); box.innerHTML = '';
  [...$('tk-tabs').children].forEach(b => b.classList.toggle('on', b.dataset.t === tkTab));
  const list = tkTab === 'my' ? myTracks() : PRESETS;
  list.forEach((d, n) => {
    const b = document.createElement('button'), I = tkShape(d); b.className = 'tk-card' + (d.id === tkSel ? ' on' : '');
    b.innerHTML = `<small>${pad2(n + 1)}</small><div class="tk-ct"><b></b><span>${kmStr(I.L)} · ${DIFF_N[I.diff]}</span></div>`; b.querySelector('b').textContent = d.name;
    const best = bestOf(d); if (best != null) { const r = document.createElement('em'); r.textContent = 'Рекорд ' + fmtLap(best); b.querySelector('.tk-ct').append(r); }
    const c = document.createElement('canvas'); c.width = 116; c.height = 76; drawTrackArt(c, d, { pad: 5, w: 2.2 }); b.append(c);
    b.onclick = () => { if (tkSel === d.id) return; tkSel = d.id; tkList(); tkShow(); }; box.append(b);
  });
  if (tkTab === 'my' && !list.length) { const e = document.createElement('p'); e.className = 'tk-empty'; e.textContent = 'Своих трасс пока нет. Открой «Конструктор» и собери трассу из кусков прямо в 3D: прямые, повороты, углы, шпильки, шиканы и мосты.'; box.append(e); }
  box.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const tkDef = () => allTracks().find(d => d.id === tkSel && (tkTab === 'my') === !!d.mine) || null;
function tkShow(snap) {
  const d = tkDef(); $('tk-side').classList.toggle('none', !d); if (!d) { tv.showEmpty(); tv.key = null; return; }
  const I = tkShape(d), b = bestOf(d), list = tkTab === 'my' ? myTracks() : PRESETS;
  tvShow(d, snap);
  $('tk-no').textContent = (d.mine ? 'Моя трасса' : 'Трасса') + ' · ' + pad2(list.indexOf(d) + 1) + ' / ' + pad2(list.length);
  $('tk-name').textContent = d.name; $('tk-sub').textContent = d.sub || 'Своя трасса · собрана в конструкторе';
  $('tk-stats').innerHTML = [['Длина', kmStr(I.L)], ['Повороты', I.c.turns], ['Мосты', I.c.bridges || '—'], ['Сложность', diffBars(I.diff)], ['Рекорд', b != null ? fmtLap(b) : '—']]
    .map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
  [...$('tk-mode').children].forEach(x => x.classList.toggle('on', x.dataset.m === tkMode));
  [...$('tk-laps').children].forEach(x => x.classList.toggle('on', +x.dataset.n === tkLaps));
  $('tk-lr').hidden = tkMode !== 'race';
  $('tk-go').querySelector('span').textContent = tkMode === 'race' ? (mp.live && remotes.size ? 'Гонка · ' + (remotes.size + 1) + ' игрока' : 'Гонка') : 'Старт';
  $('tk-mp').textContent = tkMode === 'race' ? (mp.live && remotes.size ? 'В комнате ' + (remotes.size + 1) + ' — все поедут на этой трассе' : 'Сначала нажми «Онлайн» в гараже и позови друзей') : 'Один, на время · лучший круг сохраняется';
  $('tk-edit').hidden = !d.pieces; $('tk-edit').querySelector('span').textContent = d.mine ? 'Изменить' : 'Копия в конструктор';
  $('tk-del').hidden = !d.mine;
  $('trkm').style.setProperty('--tk-side-h', $('tk-side').offsetHeight + 18 + 'px');
}
for (const n of [1, 2, 3, 5]) { const x = document.createElement('button'); x.dataset.n = n; x.textContent = n; x.onclick = () => { tkLaps = n; tkShow(); }; $('tk-laps').append(x); }
for (const x of $('tk-mode').children) x.onclick = () => { tkMode = x.dataset.m; tkShow(); };
for (const x of $('tk-tabs').children) x.onclick = () => { tkTab = x.dataset.t; const L = tkTab === 'my' ? myTracks() : PRESETS; if (!L.some(d => d.id === tkSel)) tkSel = L[0]?.id; tkList(); tkShow(); };
tvGestures($('tk-stage'));
addEventListener('resize', () => { if (!$('trkm').hidden) tkShow(true); else if (!$('tked').hidden) edFit(); });
$('btn-track').onclick = () => openTracks();
$('tk-back').onclick = () => { $('trkm').hidden = true; $('menu').hidden = false; };
$('tk-new').onclick = () => openEditor(null);
$('tk-go').onclick = () => { const d = tkDef(); if (!d) return; if (tkMode !== 'race') { startTrack(d, 'hot'); return; } if (!mp.live || !remotes.size) { note('Сначала нажми «Онлайн» в гараже и позови друзей — потом запускай гонку'); return; } raceSend(d); };
$('tk-edit').onclick = () => { const d = tkDef(); if (d?.pieces) openEditor(d); };
$('tk-del').onclick = () => {
  const d = tkDef(); if (!d?.mine || !confirm('Удалить трассу «' + d.name + '»?')) return;
  save.myTracks = myTracks().filter(x => x.id !== d.id); for (const k of Object.keys(save.laps || {})) if (k.startsWith(tkPre(d.id))) delete save.laps[k];
  persist(); tkSel = myTracks()[0]?.id || PRESETS[0].id; if (!myTracks().length) tkTab = 'game'; tkList(); tkShow(true);
};
// ---- онлайн-гонка: кто нажал «Гонка», тот рассылает трассу, число кругов и места на старте; у всех отсчёт 3-2-1 ----
function raceSend(def) {
  const ids = [mp.uid, ...[...remotes.keys()].filter(u => u !== mp.uid)].slice(0, 4), slots = {}; ids.forEach((u, i) => { slots[u] = i; });
  const m = { t: 'race', rid: Math.random().toString(36).slice(2, 8), laps: tkLaps, slots, def: { id: def.id, name: def.name, hw: def.hw, light: def.light, env: def.env, ...(def.pieces ? { pieces: def.pieces } : { pts: def.pts }) } };
  mp.send(m); raceGo(m, true);
}
function raceGo(m, mine) {
  const d = m.def, def = allTracks().find(x => sameDef(x, d)) || { id: d.id, name: d.name, hw: d.hw, light: d.light, env: d.env, ...(d.pieces ? { pieces: d.pieces } : { pts: d.pts }) };
  if (!mine) { for (const id of ['mpm', 'pick', 'dragm']) $(id).hidden = true; if (picking) pickPropsClear(); picking = false; note('Гонка: «' + def.name + '» · ' + lapsWord(m.laps)); }
  tkLaps = m.laps; startTrack(def, 'race', { rid: m.rid, laps: m.laps, slot: m.slots?.[mp.uid] ?? 3 });
}
const raceProg = () => !lap || !track ? 0 : lap.n + (lap.crossed ? (lap.lastS ?? 0) / track.L : ((lap.lastS ?? track.L) - track.L) / track.L);
function racePlaces() {
  const me = { me: true, p: raceProg(), fin: lap.fin }, list = [me];
  for (const R of friends()) if (R.rid === lap.rid) list.push({ R, p: R.rp || 0, fin: R.rf || null });
  list.sort((a, b) => (a.fin != null) !== (b.fin != null) ? (a.fin != null ? -1 : 1) : a.fin != null ? a.fin - b.fin : b.p - a.p);
  return list;
}
function raceHold() {   // отсчёт по настоящим часам (одинаково у всех): машина стоит на своём месте решётки
  const a = Math.ceil(lap.cd); lap.cd = (lap.goAt - performance.now()) / 1000; const b = Math.ceil(lap.cd);
  Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0 });
  if (b !== a || !lap.cdShown) { lap.cdShown = true; if (b > 0) { banner(String(b), '«' + track.def.name + '» · ' + lapsWord(lap.laps)); setT('lp-d', 'Приготовься…'); } }
  if (lap.cd <= 0) { lap.cd = 0; lap.clock = 0; lap.start = 0; banner('Старт!', lapsWord(lap.laps) + ' · удачи!'); setT('lp-d', ''); }
}
function raceFinish() {
  lap.fin = lap.clock; const pl = racePlaces(), k = pl.findIndex(x => x.me) + 1;
  banner(k === 1 ? 'Победа!' : 'Финиш · ' + k + ' место', 'Время ' + fmtLap(lap.fin));
  setTimeout(() => { if (lap?.fin != null && WM === track) { raceRes(); $('rres').hidden = false; } }, 2600);
}
function raceRes() {
  if (!lap) return; const pl = racePlaces(), box = $('rr-list'); box.innerHTML = ''; const k = pl.findIndex(x => x.me) + 1;
  $('rr-h').textContent = k === 1 ? 'Победа!' : k + ' место'; $('rr-tag').textContent = '«' + track.def.name + '» · ' + lapsWord(lap.laps);
  pl.forEach((x, i) => { const r = document.createElement('div'); r.className = 'rr-row' + (x.me ? ' me' : ''); const col = x.me ? '#fff' : FR_COL[x.R.col];
    r.innerHTML = `<i>${i + 1}</i><em style="background:${col}"></em><b></b><span></span>`; r.querySelector('b').textContent = x.me ? 'Ты · ' + CARS[save.car].name : (CARS[x.R.car]?.name || 'Друг');
    r.querySelector('span').textContent = x.fin != null ? fmtLap(x.fin) : 'круг ' + Math.min(lap.laps, Math.max(1, Math.floor(x.p) + 1)) + ' из ' + lap.laps; box.append(r); });
}
setInterval(() => { if (!$('rres').hidden) raceRes(); }, 500);
$('rr-again').onclick = () => { $('rres').hidden = true; if (mp.live && remotes.size) raceSend(track.def); else startTrack(track.def, 'hot'); };
$('rr-tracks').onclick = () => { const id = track.id; toMenu(); openTracks(id); };
$('rr-x').onclick = () => { $('rres').hidden = true; };
function startTrack(def = PRESETS[0], mode = 'hot', opt = {}) {
  tuneSnap();
  if (!garage || !worldReady || document.getElementById('boot')) return;
  // модели трассы (трибуны, боксы, барьеры) — один раз перед первой постройкой
  if (!MODELS.has('trackkit') && !startTrack.tried) { if (startTrack.busy) return; startTrack.busy = true; note('Загружаю трибуны и боксы…'); kitLoad().finally(() => { startTrack.busy = false; startTrack.tried = true; startTrack(def, mode, opt); }); return; }
  leaveWorld(); dragClear(); audio.init(); $('fade').classList.add('on');
  const T = useTrack(def);
  if (!T.built) note('Строю трассу «' + def.name + '»…');
  setTimeout(() => {
    T.build(renderer); traffic.reset(); WM = T; zone = null; $('score').parentElement.hidden = true;
    T.show(true); world.show(false); setRoadVis(false);
    wreck = 0; slowT = 0; timeScale = 1; picking = false; for (const id of ['pick', 'trkm', 'menu', 'over', 'pause', 'dragm', 'tked', 'rres']) $(id).hidden = true;
    Object.assign(P, newState(), { vx: 0, v: 0, gear: 1, yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0, sink: 0 });
    T.spawn(P, Math.min(11, opt.slot || 0));
    skids.reset(); smoke.reset(); resetOrbit(); placePlayer.g = placePlayer.r = undefined;
    run = { s0: P.s, chainPts: 0, score: 0, mult: 1, combo: 0, comboT: 0, near: 0, oncomingT: 0, best: 0, t: 0, scrape: 0, odo: 0 };
    const b = save.laps?.[lapKey()], race = mode === 'race';
    T.title = T.yas ? ['Яс-Марина · Абу-Даби', race ? 'Гонка · ' + lapsWord(opt.laps) : 'Гоночная трасса 5,28 км · закат'] : [def.name, race ? 'Гонка · ' + lapsWord(opt.laps) : opt.test ? 'Пробный заезд · ' + kmStr(T.L) : 'Гоночная трасса · ' + kmStr(T.L)];
    lap = { mode, test: !!opt.test, n: 0, clock: 0, start: null, best: b?.t ?? null, trace: b?.tr || null, cur: [], last: null, cp: 0, lastS: null, msgT: 0,
      rid: opt.rid, laps: opt.laps || 3, cd: race ? 3 : 0, goAt: performance.now() + 3000, crossed: !race, fin: null, hudT: 0 };
    runAt = performance.now(); playing = true; paused = false; lastBiome = race ? T.key : ''; scene.add(car);
    $('hud').hidden = false; $('hud').classList.add('track'); $('lap-hud').hidden = false; $('touch').hidden = !isTouch;
    setT('lp-b', 'Лучший ' + fmtLap(lap.best)); setT('lp-n', race ? 'Круг 1/' + lap.laps : 'Круг 1'); setT('lp-d', race ? 'Приготовься…' : 'Старт — на клетчатой линии'); setT('lp-t', fmtLap(0)); setC('lp-d', 'a', false); setC('lp-d', 'b', false);
    camPos.set(0, 0, 0); snapCam = true; WM.update(0, t, -P.u, P.s, P);
    setTimeout(() => $('fade').classList.remove('on'), 200);
  }, 80);
}
function lapStep(dt) {
  const T = WM; if (!T?.isTrack) return;
  const q = T.near(-P.u, P.s, T.hint ?? -1); T.hint = q.i; const L = T.L, s = q.s; lap.clock += dt;
  const race = lap.mode === 'race';
  if (lap.lastS != null) {
    const ds = s - lap.lastS;
    if (ds < -L / 2) {   // пересекли линию по ходу
      if (race && !lap.crossed) { lap.crossed = true; lap.cp = 0; lap.cur = []; }   // старт гонки — сразу за линией, первый круг уже идёт
      else {
        if (lap.start != null && lap.cp >= 3) {
          const tl = lap.clock - lap.start, isBest = lap.best == null || tl < lap.best; lap.last = tl; lap.n++;
          if (isBest && !lap.test) { lap.best = tl; lap.trace = lap.cur.slice(); save.laps = save.laps || {}; save.laps[lapKey()] = { t: +tl.toFixed(3), tr: lap.trace.map(x => +x.toFixed(2)) }; persist(); } else if (isBest) lap.best = tl;
          if (race && lap.n >= lap.laps && lap.fin == null) raceFinish();
          else banner(fmtLap(tl), (race ? (lap.n === lap.laps - 1 ? 'Последний круг! · ' : 'Круг ' + (lap.n + 1) + '/' + lap.laps + ' · ') : '') + (isBest ? 'Лучший круг!' : (race ? '' : 'Круг ' + lap.n + ' · ') + 'лучший ' + fmtLap(lap.best)));
          setT('lp-b', 'Лучший ' + fmtLap(lap.best));
        } else if (lap.start != null) banner('Круг не засчитан', 'Проедь всю трассу');
        lap.start = lap.clock; lap.cp = 0; lap.cur = []; if (!race) setT('lp-n', 'Круг ' + (lap.n + 1));
      }
    } else if (ds > L / 2) { lap.cp = -9; }   // назад через линию — круг не считается
  }
  if (lap.cp >= 0 && lap.cp < 3 && s > L * (lap.cp + 1) / 4 && s < L * (lap.cp + 1) / 4 + Math.min(300, L / 5)) lap.cp++;
  lap.lastS = s;
  if (race && (lap.hudT -= dt) <= 0) {   // место в гонке
    lap.hudT = 0.25; const pl = racePlaces(), k = pl.findIndex(x => x.me) + 1;
    setT('lp-n', (lap.fin != null ? 'Финиш' : 'Круг ' + Math.min(lap.laps, lap.n + 1) + '/' + lap.laps) + (pl.length > 1 ? ' · ' + k + ' место из ' + pl.length : ''));
  }
  if (lap.fin != null) { setT('lp-t', fmtLap(lap.fin)); return; }
  if (lap.start != null) {
    const cur = lap.clock - lap.start, b = Math.floor(s / 50); if (lap.crossed && lap.cur.length <= b) lap.cur[b] = cur;
    setT('lp-t', fmtLap(cur));
    if (lap.trace && lap.trace[b] != null && lap.cp >= 0 && lap.crossed) { const t1 = lap.trace[b + 1] ?? lap.best ?? lap.trace[b], d = cur - (lap.trace[b] + (t1 - lap.trace[b]) * (s / 50 - b)); setT('lp-d', (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2).replace('.', ',')); setC('lp-d', 'a', d < 0); setC('lp-d', 'b', d >= 0); }
    else if (lap.cp < 0) setT('lp-d', 'Не засчитан');
    else setT('lp-d', '');
  } else setT('lp-t', fmtLap(0));
}
// ---------- конструктор трасс в 3D: куски снизу пристраиваются к концу (или после выбранного куска), конец сам соединяется со стартом ----------
const ed = { def: null, sel: -1, undo: [], chk: null, lay: null, dirty: false };
const edC = $('ed-c');
function openEditor(src, keep) {
  tuneSnap();
  if (!keep) {
    ed.def = src?.pieces ? { id: src.mine ? src.id : null, name: src.mine ? src.name : src.name + ' · копия', hw: src.hw || 9, light: src.light === 'yas' ? 'yas' : 'trkday', pieces: src.pieces.slice() } : { id: null, name: '', hw: 9, light: 'trkday', pieces: [] };
    ed.sel = -1; ed.undo = []; ed.dirty = false;
  }
  for (const id of ['menu', 'trkm', 'over', 'rres']) $(id).hidden = true; $('tked').hidden = false; tv.key = null;
  $('ed-name').value = ed.def.name; edSegs(); edCheck(); edFit(true);
}
// палитра: значок — форма куска тонкой линией сверху (точка — начало, стрелка — куда дальше), мост — с опорами
const PAL_G = { s: 'Прямые', c45l: 'Повороты', k90l: 'Углы', hpl: 'Шпильки и шиканы', br: 'Высота' };
(function edPalette() {
  const box = $('ed-pal');
  for (const P of PIECES) {
    const b = document.createElement('button'); b.className = 'ed-pc' + (PAL_G[P.id] ? ' g0' : ''); b.dataset.id = P.id; if (PAL_G[P.id]) b.dataset.g = PAL_G[P.id];
    const c = document.createElement('canvas'); c.width = 144; c.height = 96; const lay = layPieces([P.id]), g = c.getContext('2d');
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < lay.pts.length; i += 2) { x0 = Math.min(x0, lay.pts[i]); x1 = Math.max(x1, lay.pts[i]); z0 = Math.min(z0, lay.pts[i + 1]); z1 = Math.max(z1, lay.pts[i + 1]); }
    const k = Math.min(104 / Math.max(40, x1 - x0), 66 / Math.max(30, z1 - z0)), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, to = i => [72 + (lay.pts[i * 2] - cx) * k, 48 + (lay.pts[i * 2 + 1] - cz) * k];
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = g.fillStyle = '#fff';
    if (P.kind === 'br' || P.kind === 'up' || P.kind === 'dn') { g.lineWidth = 2; for (let i = 0; i < lay.ys.length; i += 3) if (lay.ys[i] > 2) { const [x, y] = to(i), h = lay.ys[i] * 1.6; g.globalAlpha = 0.45; g.beginPath(); g.moveTo(x, y + 5); g.lineTo(x, y + 5 + h); g.stroke(); g.globalAlpha = 1; } }
    g.beginPath(); for (let i = 0; i < lay.ys.length; i++) { const [x, y] = to(i); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.lineWidth = 3; g.stroke();
    const [bx, by] = to(0); g.beginPath(); g.arc(bx, by, 4, 0, Math.PI * 2); g.fill();
    const [ex, ey] = to(lay.ys.length - 1), a = lay.end.a; g.beginPath(); g.moveTo(ex + Math.cos(a) * 10, ey + Math.sin(a) * 10); g.lineTo(ex + Math.cos(a + 2.5) * 7, ey + Math.sin(a + 2.5) * 7); g.lineTo(ex + Math.cos(a - 2.5) * 7, ey + Math.sin(a - 2.5) * 7); g.fill();
    const t = document.createElement('div'); t.innerHTML = '<b></b><small></small>'; t.querySelector('b').textContent = P.name; t.querySelector('small').textContent = P.sub;
    b.append(c, t); b.onclick = () => edAddPiece(P.id); box.append(b);
  }
})();
function edAddPiece(id) {
  if (ed.def.pieces.length >= 70) { note('Максимум 70 кусков'); return; }
  edPush(); const at = ed.sel >= 0 ? ed.sel + 1 : ed.def.pieces.length; ed.def.pieces.splice(at, 0, id); ed.sel = ed.sel >= 0 ? at : -1; edCheck(true);
}
function edFit(snap) { tv.offX = 0; tv.offY = tvLand() ? -innerHeight * 0.03 : innerHeight * 0.1; tv.fit({ asp: innerWidth / innerHeight, pitch: tv.goal.pitch > 1.3 ? tv.goal.pitch : 0.92, k: tvLand() ? 0.95 : 1.15, snap }); }
function edSegs() {
  const mk = (box, list, cur, set) => { box.innerHTML = ''; for (const [v, t] of list) { const b = document.createElement('button'); b.textContent = t; b.classList.toggle('on', v === cur); b.onclick = () => { edPush(); set(v); edSegs(); edCheck(); }; box.append(b); } };
  mk($('ed-w'), [[7, 'Узкая'], [9, 'Средняя'], [11, 'Широкая']], ed.def.hw, v => { ed.def.hw = v; });
  mk($('ed-l'), [['trkday', 'День'], ['yas', 'Закат']], ed.def.light, v => { ed.def.light = v; });
}
function edPush() { ed.undo.push({ pieces: ed.def.pieces.slice(), hw: ed.def.hw, light: ed.def.light, sel: ed.sel }); if (ed.undo.length > 80) ed.undo.shift(); ed.dirty = true; }
// пересобрать 3D-модель, отметить ошибки, поставить курсор на место следующего куска
function edCheck(follow) {
  const n = ed.def.pieces.length; ed.lay = n ? trackPoints(ed.def) : null; ed.chk = n ? checkTrack(ed.def) : null; const c = ed.chk;
  if (n) tv.showDef(ed.def, { ghost: true }); else tv.showEmpty(ed.def.hw);
  const bad = new Set(), S = tv.S;
  if (c?.S && c.bad.length && S) { const L = S.L; for (const i of c.bad) { const s = c.S[i].s / c.L * L; let lo = 0, hi = S.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (S[m].s < s) lo = m + 1; else hi = m; } for (let d = -2; d <= 2; d++) bad.add((lo + d + S.length) % S.length); } }
  tv.marks(ed.sel, bad);
  if (n && tv.parts) { const e = tv.parts[ed.sel >= 0 ? ed.sel : n - 1][1], p = S[e]; tv.setCursor(p.x, p.y, p.z, Math.atan2(p.tz, p.tx));
    if (follow) { const g = tv.goal; g.x = p.x + p.tx * 30; g.z = p.z + p.tz * 30; g.d = Math.min(Math.max(g.d, 240), 560); } }
  if (!n) { $('ed-st').innerHTML = ''; $('ed-msg').textContent = 'Нажимай на куски внизу — трасса строится от клетчатого старта'; $('ed-msg').className = 'ed-msg'; }
  else { $('ed-st').innerHTML = `<b>${kmStr(c.L)}</b><small>${n} ${n % 10 === 1 && n % 100 !== 11 ? 'кусок' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'куска' : 'кусков'} · поворотов ${c.turns}${c.bridges ? ' · мостов ' + c.bridges : ''}</small>`;
    $('ed-msg').textContent = c.ok ? (c.msg || 'Трасса готова — проедь её или сохрани') + (ed.lay.auto > 4 ? ' · пунктир — авто-соединение со стартом' : '') : c.msg; $('ed-msg').className = 'ed-msg ' + (!c.ok ? 'bad' : c.msg ? 'warn' : 'ok'); }
  const ok = !!c?.ok; $('ed-test').classList.toggle('off', !ok); $('ed-save').classList.toggle('off', !ok); $('ed-del').classList.toggle('off', !n); $('ed-undo').classList.toggle('off', !ed.undo.length); $('ed-clear').classList.toggle('off', !n);
  $('ed-del').querySelector('span').textContent = ed.sel >= 0 ? 'Убрать кусок' : 'Убрать';
}
// нажатие на трассу — выбрать кусок (новые встают после него); мимо — снять выбор
const PV = new THREE.Vector3();
function edPick(sx, sy) {
  const S = tv.S; if (!S || !tv.parts) return; let best = -1, bd = 34 * 34; const W = innerWidth, H = innerHeight;
  for (let i = 0; i < S.length; i += 2) { const p = S[i]; PV.set(p.x, p.y, p.z).project(tv.camera); if (PV.z > 1) continue; const d = ((PV.x + 1) / 2 * W - sx) ** 2 + ((1 - PV.y) / 2 * H - sy) ** 2; if (d < bd) { bd = d; best = tv.part[i]; } }
  ed.sel = best >= 0 && best !== ed.sel ? best : -1; edCheck();
}
tvGestures(edC, edPick);
$('ed-undo').onclick = () => { const u = ed.undo.pop(); if (!u) return; Object.assign(ed.def, { pieces: u.pieces, hw: u.hw, light: u.light }); ed.sel = Math.min(u.sel, u.pieces.length - 1); edSegs(); edCheck(); };
$('ed-del').onclick = () => { const p = ed.def.pieces, n = p.length; if (!n) return; edPush(); const i = ed.sel >= 0 && ed.sel < n ? ed.sel : n - 1; p.splice(i, 1); ed.sel = ed.sel >= 0 ? Math.min(i, p.length - 1) : -1; edCheck(); };
$('ed-clear').onclick = () => { if (!ed.def.pieces.length || !confirm('Стереть всю трассу?')) return; edPush(); ed.def.pieces = []; ed.sel = -1; edCheck(); edFit(); };
$('ed-fit').onclick = () => edFit();
$('ed-top').onclick = () => { tv.goal.pitch = tv.goal.pitch > 1.3 ? 0.92 : 1.5; edFit(); };
$('ed-name').oninput = () => { ed.def.name = $('ed-name').value.slice(0, 24); ed.dirty = true; };
$('ed-back').onclick = () => { if (ed.dirty && ed.def.pieces.length && !confirm('Выйти без сохранения?')) return; openTracks(); };
const edName = () => ed.def.name.trim() || 'Моя трасса ' + (myTracks().length + 1);
$('ed-test').onclick = () => { if (!ed.chk?.ok) { note(ed.chk?.msg || 'Добавь куски трассы'); return; } startTrack({ id: 'test', name: edName(), hw: ed.def.hw, light: ed.def.light, pieces: ed.def.pieces.slice() }, 'hot', { test: true }); };
$('ed-save').onclick = () => {
  if (!ed.chk?.ok) { note(ed.chk?.msg || 'Добавь куски трассы'); return; }
  const L = myTracks(), old = ed.def.id && L.find(x => x.id === ed.def.id), def = { id: old ? old.id : 'm' + Date.now().toString(36), name: edName(), sub: 'Своя трасса · собрана в конструкторе', hw: ed.def.hw, light: ed.def.light, pieces: ed.def.pieces.slice(), mine: true };
  if (old) { if (!sameDef(old, def)) for (const k of Object.keys(save.laps || {})) if (k.startsWith(tkPre(old.id))) delete save.laps[k]; L.splice(L.indexOf(old), 1, def); } else { if (L.length >= 30) { note('Можно хранить до 30 своих трасс'); return; } L.push(def); }
  ed.def.id = def.id; ed.def.name = def.name; ed.dirty = false; persist(); note('Трасса «' + def.name + '» сохранена'); openTracks(def.id);
};
// ---------- драг-рейс: двое на прямой, «ёлка», старт с прогазовкой, ручная коробка, время и скорость на финише ----------
const DRAG_D = [402, 804, 1609], DRAG_DN = ['¼ мили · 402 м', '½ мили · 804 м', 'Миля · 1609 м'];
const DRAG_PAINT = ['#c8102e', '#111214', '#1f4fd1', '#f2f2ee', '#ffb400', '#5a5f66', '#0e7a4a'];
let drag = null;
const frD = {};
const dragCars = () => Object.keys(CARS).filter(k => CAR_SPECS[k]);
function dragOpts() {
  const D = save.drag = Object.assign({ opp: null, dist: 0, man: 1, loc: 'desert', best: {} }, save.drag || {});
  if (!CARS[D.opp]) { const me = CAR_SPECS[save.car] || CAR_SPECS.porsche; D.opp = dragCars().filter(k => k !== save.car).sort((a, b) => Math.abs(CAR_SPECS[a].t100 - me.t100) - Math.abs(CAR_SPECS[b].t100 - me.t100))[0]; }
  if (!BIOMES[D.loc]) D.loc = 'desert';
  return D;
}
const shortName = n => n.replace(/^(Mercedes-AMG|Mercedes-Benz|Mercedes-Maybach|Ferrari|Bentley|BMW|Porsche)\s/, '');
function dragMenuUI() {
  const D = dragOpts(), C = CAR_SPECS[D.opp], me = CAR_SPECS[save.car] || CAR_SPECS.porsche;
  const spec = c => `${c.awd ? 'Полный привод' : 'Задний привод'} · ${c.m} кг`;
  $('dg-my').textContent = shortName(CARS[save.car].name); $('dg-mys').textContent = spec(me);
  $('dg-name').textContent = shortName(CARS[D.opp].name); $('dg-sub').textContent = spec(C);
  const d = C.t100 - me.t100, vs = $('dg-vs');
  vs.textContent = D.opp === save.car ? 'Зеркальная дуэль' : d < -0.2 ? 'Соперник быстрее' : d > 0.2 ? 'Ты быстрее' : 'Равные силы'; vs.className = d < -0.2 ? 'f' : d > 0.2 ? 's' : '';
  // сравнение характеристик: полоски растут от центра, лучший показатель — белым
  const rows = [['Мощность', 'hp', ' л.с.', 1], ['Крутящий момент', 'nm', ' Н·м', 1], ['0–100 км/ч', 't100', ' с', -1], ['Макс. скорость', 'vmax', ' км/ч', 1], ['Масса', 'm', ' кг', -1]];
  $('dg-tape').innerHTML = rows.map(([t, k, u, dir]) => { const a = me[k], b = C[k], mx = Math.max(a, b), mn = Math.min(a, b);
    const w = v => dir > 0 ? v / mx : mn / v, fmt = v => (k === 't100' ? String(v.toFixed(2)).replace('.', ',') : Math.round(v)) + u;
    const wa = (a - b) * dir > 0, wb = (b - a) * dir > 0;
    return `<div class="dg-tr"><div class="dg-v l${wa ? ' win' : ''}"><b>${fmt(a)}</b><i style="--w:${(w(a) * 100).toFixed(1)}%"></i></div><small>${t}</small><div class="dg-v r${wb ? ' win' : ''}"><i style="--w:${(w(b) * 100).toFixed(1)}%"></i><b>${fmt(b)}</b></div></div>`; }).join('');
  const seg = (id, list, cur, set) => { const box = $(id); box.innerHTML = ''; list.forEach(([t, sub], i) => { const b = document.createElement('button'); if (i === cur) b.className = 'on'; b.innerHTML = `<b>${t}</b>` + (sub ? `<small>${sub}</small>` : ''); b.onclick = () => { if (i === cur) return; set(i); persist(); dragMenuUI(); }; box.append(b); }); };
  seg('dg-dist', [['¼ мили', '402 м'], ['½ мили', '804 м'], ['Миля', '1609 м']], D.dist, i => { D.dist = i; dragPreview(); });
  seg('dg-box', [['Ручная', 'ты переключаешь'], ['Автомат', 'сама']], D.man ? 0 : 1, i => (D.man = i ? 0 : 1));
  $('dg-loc').textContent = BIOMES[D.loc].name;
  const key = save.car + '_' + D.dist, r = D.best[key]; $('dg-rec').textContent = r ? fmtT(r) + ' с' : '—';
  $('dg-hint').textContent = D.man ? 'До зелёного держи стрелку оборотов в зелёной зоне. Передачу включай, когда полоска дойдёт до зелёной зоны справа.' : 'До зелёного держи стрелку оборотов в зелёной зоне — коробка переключит сама.';
}
// стрип на заднем плане перестраивается под выбранную дистанцию и место
function dragPreview() { if (!picking || pickBusy) return; pickBusy = true; $('fade').classList.add('on'); setTimeout(() => { pickGo('drag'); setTimeout(() => { $('fade').classList.remove('on'); pickBusy = false; }, 120); }, 300); }
function openDrag() {
  if (!garage || !worldReady || document.getElementById('boot')) return;
  if (!picking || pickKey !== 'drag') { openPicker('drag'); }   // экран дуэли всегда поверх живого стрипа
  dragMenuUI(); $('menu').hidden = true; $('over').hidden = true; $('pick').hidden = true; $('dragm').hidden = false;
}
{ const stepOpp = d => { const L = dragCars(), D = dragOpts(); D.opp = L[(L.indexOf(D.opp) + d + L.length) % L.length]; persist(); dragMenuUI(); };
  const stepLoc = d => { if (pickBusy) return; const D = dragOpts(); D.loc = ORDER[(ORDER.indexOf(D.loc) + d + ORDER.length) % ORDER.length]; persist(); dragMenuUI(); dragPreview(); };
  $('dg-prev').onclick = () => stepOpp(-1); $('dg-next').onclick = () => stepOpp(1);
  $('dg-lp').onclick = () => stepLoc(-1); $('dg-ln').onclick = () => stepLoc(1);
  $('dg-back').onclick = () => { $('dragm').hidden = true; if (picking) { $('pick').hidden = false; pickShow('drag'); } else openPicker('drag'); };
  $('dg-go').onclick = () => startDrag();
  $('btn-opp').onclick = () => { toMenu(); $('menu').hidden = true; openDrag(); };
  const up = $('dg-up'); up.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); up.classList.add('on'); dragShift(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) up.addEventListener(ev, () => up.classList.remove('on'));
  addEventListener('keydown', e => { if (!drag || !playing || !['Space', 'KeyE', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) return; if (!e.repeat) dragShift(); e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true }); }

// самый прямой и ровный участок выбранной локации под дистанцию
function dragSpot(key, dist) {
  const a = startOf(key), L = blen(key), need = dist + 420; road.extend(a + Math.max(L, need) + 400);
  let best = a + 40, bc = 1e9;
  for (let s = a + 40; s === a + 40 || s + need < a + L - 40; s += 20) {
    let c = 0;
    for (let x = -60; x <= need; x += 15) { const f = road.frame(s + x, frD); c = Math.max(c, Math.abs(f.k) * 1000 + Math.abs(f.grade) * 25 + (Math.abs(f.off || 0) > 0.05 ? 4 : 0)); if (c >= bc) break; }
    if (c < bc) { bc = c; best = s; }
  }
  return best;
}
// ---------- драг-стрип: фермы старта и финиша, табло времени, «ёлка», бетонные блоки, шины, прожекторы ----------
// модели реквизита (Poly Haven, CC0): шина, бетонный блок, прожекторы на стойке, генератор, электрощит
function kitPart(name) {
  const C = kitPart.c || (kitPart.c = {}); if (name in C) return C[name];
  const root = MODELS.get('dragkit'), node = root?.getObjectByName(name); if (!node) return (C[name] = null);
  root.updateMatrixWorld(true); const out = [];
  node.traverse(o => { if (!o.isMesh) return; const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); const m = o.material.clone(); m.envMapIntensity = 0.6; out.push([g, m]); });
  return (C[name] = out);
}
// раскладка экземпляров: list = [[s, u, yaw, y]] — по полотну дороги, yaw относительно направления
function kitPlace(G, name, list, scale = 1) {
  const parts = kitPart(name); if (!parts || !list.length) return;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(scale, scale, scale), E = new THREE.Euler();
  for (const [g, m] of parts) { const im = new THREE.InstancedMesh(g, m, list.length); im.castShadow = true; im.receiveShadow = true;
    list.forEach(([s, u, yaw = 0, y = 0], i) => { const f = road.frame(s, frD); V.set(f.x + f.rx * u, f.y + y, f.z + f.rz * u); Q.setFromEuler(E.set(0, f.h + yaw, 0)); im.setMatrixAt(i, M.compose(V, Q, S)); });
    im.computeBoundingSphere(); G.add(im); }
}
// алюминиевая ферма 0.4×0.4: четыре пояса и раскосы по граням; вдоль оси X, от 0 до len
function trussGeo(len, w = 0.4) {
  const parts = [], r = w / 2, chord = new THREE.CylinderGeometry(0.026, 0.026, 1, 8), brace = new THREE.CylinderGeometry(0.012, 0.012, 1, 6);
  const bar = (geo, a, b) => { const g = geo.clone(), d = new THREE.Vector3().subVectors(b, a), L = d.length(); g.scale(1, L, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); parts.push(g); };
  const C = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([y, z]) => [y, z]);
  for (const [y, z] of C) bar(chord, new THREE.Vector3(0, y, z), new THREE.Vector3(len, y, z));
  const n = Math.max(1, Math.round(len / w));
  for (let k = 0; k < n; k++) { const x0 = len * k / n, x1 = len * (k + 1) / n;
    for (let f = 0; f < 4; f++) { const a = C[f], b = C[(f + 1) % 4], z = k % 2 ? [a, b] : [b, a]; bar(brace, new THREE.Vector3(x0, z[0][0], z[0][1]), new THREE.Vector3(x1, z[1][0], z[1][1])); } }
  for (const x of [0, len]) for (let f = 0; f < 4; f++) bar(brace, new THREE.Vector3(x, ...C[f]), new THREE.Vector3(x, ...C[(f + 1) % 4]));
  return mergeGeometries(parts);
}
function canvasT(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.userData.draw = draw; t.userData.g = g; return t; }
// светодиодный экран: тёмный фон, сетка пикселей, свечение
const ledMat = t => new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.9, roughness: 0.4, color: 0x222222 });
function ledGrid(g, w, h) { g.fillStyle = 'rgba(0,0,0,0.35)'; for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h); for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1); }
// табло полосы: время и скорость
function boardDraw(et, v, win) { return (g, w, h) => {
  g.fillStyle = '#07080a'; g.fillRect(0, 0, w, h);
  g.fillStyle = win ? '#2bff6a' : '#ffb21c'; g.font = '800 30px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('ВРЕМЯ', 18, 34); g.fillText('КМ/Ч', 18, 132);
  g.font = 'italic 900 96px "Courier New", monospace'; g.textAlign = 'right';
  g.fillText(et == null ? '-.---' : et.toFixed(3), w - 16, 70); g.font = 'italic 900 70px "Courier New", monospace'; g.fillText(v == null ? '---' : v.toFixed(1), w - 16, 150);
  if (win) { g.fillStyle = '#2bff6a'; g.font = '900 26px system-ui'; g.textAlign = 'left'; g.fillText('ПОБЕДА', 18, 172); }
  ledGrid(g, w, h); }; }
function dragProps(sL, dist) {
  const G = new THREE.Group();
  const alu = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.32 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.4, roughness: 0.5 });
  const po = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const strip = (s, mat, depth, u = 5.25, w = 10.4, y = 0.035) => { const f = road.frame(s, frD); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, depth).rotateX(-Math.PI / 2), mat); m.position.set(f.x + f.rx * u, f.y + y, f.z + f.rz * u); m.rotation.y = f.h; m.receiveShadow = true; G.add(m); };
  // линия старта, клетчатый финиш
  strip(sL, new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.55, ...po }), 0.45);
  const chk = canvasT(512, 64, (g) => { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; g.fillRect(i * 16, j * 16, 16, 16); } });
  strip(sL + dist, new THREE.MeshStandardMaterial({ map: chk, roughness: 0.55, ...po }), 1.3);
  // резина на старте: «бёрнаут-бокс» и чёрные следы шин, тающие к 80 м
  const rub = canvasT(64, 512, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(8,8,8,0.92)'); gr.addColorStop(0.35, 'rgba(10,10,10,0.6)'); gr.addColorStop(1, 'rgba(10,10,10,0)'); g.fillStyle = gr;
    for (const x of [6, 40]) g.fillRect(x, 0, 18, h); for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1 + Math.random() * 3, 4 + Math.random() * 30); } });
  rub.wrapS = rub.wrapT = THREE.ClampToEdgeWrapping;
  const rm = new THREE.MeshStandardMaterial({ map: rub, transparent: true, depthWrite: false, roughness: 0.95, ...po });
  for (const u of [1.75, 5.25]) { const f0 = road.frame(sL + 40, frD), gq = new THREE.PlaneGeometry(2.2, 80).rotateX(-Math.PI / 2).rotateY(Math.PI); const m = new THREE.Mesh(gq, rm); m.position.set(f0.x + f0.rx * u, f0.y + 0.03, f0.z + f0.rz * u); m.rotation.y = f0.h; m.renderOrder = 1; G.add(m); }
  const wetT = canvasT(128, 128, (g, w, h) => { const rg = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.5); rg.addColorStop(0, 'rgba(5,6,8,0.55)'); rg.addColorStop(1, 'rgba(5,6,8,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 2 + Math.random() * 8, 0, 7); g.fill(); } });
  for (const u of [1.75, 5.25]) strip(sL - 12, new THREE.MeshStandardMaterial({ map: wetT, transparent: true, depthWrite: false, roughness: 0.4, ...po }), 8, u, 2.8, 0.03);
  // ферма-арка: две башни и ригель, на нём светодиодный экран, смотрит на машины
  // ферма-арка на всю ширину дороги: две башни за обочинами, двойной ригель
  const uL = ROAD.left - 1.3, uR = ROAD.right + 1.4, uC = (uL + uR) / 2, H6 = 6.8;
  const gantry = (s) => {
    const f = road.frame(s, frD), A = new THREE.Group(); A.position.set(f.x, f.y, f.z); A.rotation.y = f.h; G.add(A);
    const tower = trussGeo(H6 + 0.4).rotateZ(Math.PI / 2);
    for (const u of [uL, uR]) { const t = new THREE.Mesh(tower, alu); t.position.set(-u, 0, 0); t.castShadow = true; A.add(t);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.9), dark); base.position.set(-u, 0.05, 0); A.add(base); }
    const bg = trussGeo(uR - uL + 0.4);
    for (const y of [H6 + 0.2, H6 - 0.8]) { const beam = new THREE.Mesh(bg, alu); beam.position.set(-uR - 0.2, y, 0); beam.castShadow = true; A.add(beam); }
    return A;
  };
  // старт: экраны слева и справа от «ёлки», «ёлка» висит на ферме посередине между полосами
  const gS = sL + 14, SA = gantry(gS), uT = 3.5, TW = 1.25;   // стартовая ферма чуть впереди — «ёлку» видно из-за машины
  const banner = (A, u0, u1, y, hgt, draw, z = 0.3) => { const w = u1 - u0, t = canvasT(Math.round(1024 * Math.min(2, w / 8)), 128, draw); const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, 0.14), [dark, dark, dark, dark, ledMat(t), ledMat(t)]); m.position.set(-(u0 + u1) / 2, y, z); A.add(m); return m; };
  banner(SA, uL + 0.5, uT - TW / 2 - 0.25, H6 - 0.3, 1.05, (g, w, h) => { g.fillStyle = '#060709'; g.fillRect(0, 0, w, h); const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#ff6a00'); gr.addColorStop(1, '#d2151b'); g.fillStyle = gr; g.fillRect(w - 420, 0, 420, h);
    g.fillStyle = '#fff'; g.font = 'italic 900 66px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText('СТАРТ', w - 210, 68); g.font = 'italic 800 54px system-ui, sans-serif'; g.fillText('ШАШКОМАНИЯ', (w - 420) / 2, 68); ledGrid(g, w, h); });
  banner(SA, uT + TW / 2 + 0.25, uR - 0.5, H6 - 0.3, 1.05, (g, w, h) => { g.fillStyle = '#060709'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'italic 900 66px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText('DRAG RACE', w / 2, 68);
    g.fillStyle = '#d2151b'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10); ledGrid(g, w, h); });
  // финиш: клетчатый баннер во всю ферму и два табло — над каждой полосой
  const FA = gantry(sL + dist);
  banner(FA, uL + 0.5, uR - 0.5, H6 + 0.75, 0.9, (g, w, h) => { for (let i = 0; i < w / 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#0c0c0c' : '#fff'; g.fillRect(i * 16, j * 16, 16, 16); g.fillRect(i * 16, 96 + j * 16, 16, 16); }
    g.fillStyle = '#0c0c0c'; g.fillRect(0, 32, w, 64); g.fillStyle = '#fff'; g.font = 'italic 900 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Ф И Н И Ш', w / 2, 66); }, 0.3);
  const boards = {};
  for (const [k, u] of [['O', 1.75], ['P', 5.25]]) { const t = canvasT(512, 192, boardDraw(null, null)); const m = ledMat(t);
    const b = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.2, 0.18), [dark, dark, dark, dark, m, m]); b.position.set(-u, 5.35, -0.1); FA.add(b); boards[k] = t;
    const wl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10), new THREE.MeshBasicMaterial({ color: 0x0b2a12, toneMapped: false })); wl.position.set(-u, 6.25, -0.15); FA.add(wl); boards[k + 'w'] = wl.material; }
  // «ёлка» (Christmas tree): корпус на кронштейнах под фермой, две колонки ламп — по одной на полосу;
  // сверху вниз: пре-стейдж, стейдж, три жёлтых, зелёная, красная; у каждой лампы хромовый ободок и козырёк
  const tree = new THREE.Group(); tree.position.set(-uT, H6 + 0.15, -0.5); tree.scale.setScalar(1.35); SA.add(tree);
  const body = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.42, metalness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 1, roughness: 0.18 });
  const TH = 2.75, box = new THREE.Mesh(new THREE.BoxGeometry(TW, TH, 0.32), body); box.position.y = -TH / 2; box.castShadow = true; tree.add(box);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(TW + 0.06, 0.06, 0.36), chrome); trim.position.y = 0.0; tree.add(trim); const trim2 = trim.clone(); trim2.position.y = -TH; tree.add(trim2);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.05, TH - 0.2, 0.02), chrome); spine.position.set(0, -TH / 2, -0.17); tree.add(spine);
  for (const x of [-0.42, 0.42]) { const br = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.55), alu); br.position.set(x, 0.04, 0.28); tree.add(br); const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8), alu); rod.position.set(x, 0.45, 0.5); tree.add(rod); }
  const lamps = [], hoods = [], rings = [], X = [-0.3, 0.3];
  const lamp = (x, y, r, col, on) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(on ? 3 : 0.14), toneMapped: false }); const l = new THREE.Mesh(new THREE.CircleGeometry(r, 28).rotateY(Math.PI), m); l.position.set(x, y, -0.165); tree.add(l);
    const rg = new THREE.TorusGeometry(r + 0.012, 0.014, 6, 28); rg.translate(x, y, -0.168); rings.push(rg);
    const hd = new THREE.CylinderGeometry(r + 0.03, r + 0.03, r * 1.1, 24, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2); hd.translate(x, y, -0.165 - r * 0.55); hoods.push(hd); return m; };
  // пре-стейдж: пары маленьких ламп, горят всегда
  for (const x of X) for (const dx of [-0.09, 0.09]) lamp(x + dx, -0.24, 0.055, 0xfff1c4, true);
  const ROWS = [[0xfff1c4, -0.5, 0.055, true], [0xffa514, -0.9, 0.15], [0xffa514, -1.3, 0.15], [0xffa514, -1.7, 0.15], [0x22ff66, -2.1, 0.15]];
  ROWS.forEach(([c, y, r, pair]) => { const row = []; for (const x of X) { if (pair) for (const dx of [-0.09, 0.09]) row.push(lamp(x + dx, y, r, c, false)); else row.push(lamp(x, y, r, c, false)); } lamps.push({ c, row }); });
  for (const x of X) lamp(x, -2.5, 0.15, 0xff2a2a, false);   // красная — фальстарт
  tree.add(new THREE.Mesh(mergeGeometries(rings), chrome));
  tree.add(new THREE.Mesh(mergeGeometries(hoods), new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.55, side: THREE.DoubleSide })));
  // номера полос на корпусе
  const lab = canvasT(256, 64, (g, w, h) => { g.fillStyle = '#0c0d10'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8e8e8'; g.font = '900 44px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', w * 0.25, h / 2 + 2); g.fillText('2', w * 0.75, h / 2 + 2); });
  const lp = new THREE.Mesh(new THREE.PlaneGeometry(TW * 0.9, 0.22).rotateY(Math.PI), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.5 })); lp.position.set(0, -TH + 0.15, -0.165); tree.add(lp);
  // бетонные блоки вдоль полос у старта и у финиша, стенка из шин в конце зоны торможения
  const bl = []; const BL = 1.56;
  for (const [a, b] of [[sL - 34, sL + 70], [sL + dist - 40, sL + dist + 50]]) for (let s = a; s < b; s += BL + 0.04) { bl.push([s, -1.1, Math.PI / 2]); bl.push([s, 11.6, Math.PI / 2]); }
  kitPlace(G, 'barrier', bl);
  const ty = [], stack = (s, u, n) => { for (let k = 0; k < n; k++) ty.push([s, u, k * 0.7, k * 0.165]); };
  for (const s of [gS, sL + dist]) for (const u of [uL - 0.95, uR + 0.95]) for (const ds of [-0.62, 0, 0.62]) stack(s + ds, u, 4);   // шины у основания ферм
  for (let u = uL; u <= uR; u += 0.62) stack(sL + dist + 170, u, 3);   // стенка в конце
  kitPlace(G, 'tyre', ty);
  // у старта: прожекторы на стойках, генератор, электрощит
  kitPlace(G, 'flood', [[sL - 6, 13.4, -Math.PI / 2 - 0.5], [sL + 9, 13.4, -Math.PI / 2 + 0.4], [sL + dist - 4, 13.4, -Math.PI / 2]], 1.25);
  kitPlace(G, 'gen', [[sL - 9, 14.2, 0.3], [sL + dist - 8, 14.2, -0.4]]);
  kitPlace(G, 'ubox', [[sL - 3.2, 13.2, Math.PI / 2], [sL + dist + 2.5, 13.2, Math.PI / 2]]);
  scene.add(G); return { G, lamps, boards };
}
function dragBoard(D, k, et, v, win) {   // обновить табло полосы на финишной ферме
  const t = D.boards?.[k]; if (!t) return; const c = t.image; boardDraw(et, v, win)(t.userData.g, c.width, c.height); t.needsUpdate = true;
  if (win) D.boards[k + 'w'].color.setHex(0x3dff7a);
}
function dragLamps(n) {   // n: 0 — только «стейдж», 1..3 — жёлтые, 4 — зелёный
  const L = drag.lamps; if (drag.ln === n) return; drag.ln = n;
  L.forEach((l, r) => { const on = r === 0 || (r <= 3 && r <= n && n < 4) || (r === 4 && n === 4); for (const m of l.row) m.color.setHex(l.c).multiplyScalar(on ? 3 : 0.12); });
  const ii = $('dg-tree').children; for (let i = 0; i < 4; i++) ii[i].classList.toggle('on', i < 3 ? n >= i + 1 && n < 4 : n === 4);
}
function dragMesh(id) {
  const c = CARS[id].build() || buildCar('coupe', '#3fd0ff'); c.rotation.order = 'YXZ';
  const u = c.userData; if (!u.hgt) u.hgt = new THREE.Box3().setFromObject(c).getSize(new THREE.Vector3()).y;
  addPlates(c, id);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(u.wid * 1.5, u.len * 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
  sh.material.alphaMap = TEX.glow; sh.position.y = 0.03; sh.renderOrder = 1; c.add(sh);
  const p = new THREE.Color(DRAG_PAINT.filter(x => x !== (save.paint?.[save.car] || '#f2f2ee'))[Math.floor(Math.random() * 6)]);
  (u.paints || []).forEach(m => m.color.copy(p));
  c.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return c;
}
function startDrag() {
  tuneSnap();
  if (!garage || !worldReady || document.getElementById('boot')) return;
  const D = dragOpts(), opp = D.opp;
  if (!MODELS.has('dragkit')) { if (startDrag.busy) return; startDrag.busy = true; loadModels([['dragkit', 'models/dragkit.glb']]).finally(() => { startDrag.busy = false; if (MODELS.has('dragkit')) startDrag(); }); return; }
  if (!MODELS.has(opp)) { if (startDrag.busy) return; startDrag.busy = true; $('dg-go').textContent = 'Загружаю соперника…'; loadModels([[opp, CARS[opp].url]]).finally(() => { startDrag.busy = false; $('dg-go').textContent = 'На старт'; startDrag(); }); return; }
  leaveWorld(); audio.init(); wreck = 0; slowT = 0; timeScale = 1; picking = false;
  for (const id of ['pick', 'dragm', 'menu', 'over', 'pause']) $(id).hidden = true;
  const dist = DRAG_D[D.dist], sL = dragSpot(D.loc, dist), mesh = dragMesh(opp), lp = car.userData.len || 4.7, lo = mesh.userData.len || 4.7;
  traffic.reset(); traffic.group.visible = false;
  Object.assign(P, newState(), { s: sL - lp / 2 - 0.25, u: 5.25, vx: 0, v: 0, gear: 1, yaw: 0, nitro: 1, crashed: false, crashT: 0, crashSpin: 0, fly: null, fvu: 0, manual: !!D.man, driveK: 1, gripK: 1, shiftReq: 0 });
  applyCar(opp, true); const O = Object.assign(newState(), { s: sL - lo / 2 - 0.25, u: 1.75, manual: true, driveK: 1, gripK: 1 }); applyCar(save.car);
  const roll = Math.random(), oq = roll < 0.6 ? [1, 1, 0] : roll < 0.92 ? [0.86, 1, 0.5] : [1, 0.65, 0.9];   // старт соперника: идеальный, хороший или с пробуксовкой
  scene.add(mesh);
  drag = Object.assign(dragProps(sL, dist), { opp, dist, sL, lp, lo, O, mesh, t: 0, green: 3.2, phase: 'stage', ln: -1, lim: 0, lt: 0, olt: 0, oq, oReact: 0.03 + Math.random() * 0.1, oShift: 0.9 + Math.random() * 0.07, shifts: [], msgT: 0,
    inp: { up: false, down: false, left: false, right: false, nitro: false, hand: false }, oInp: { up: false, down: false, left: false, right: false, nitro: false, hand: false } });
  dragLamps(0);
  run = { s0: P.s, chainPts: 0, score: 0, mult: 1, combo: 0, comboT: 0, near: 0, oncomingT: 0, best: 0, t: 0, scrape: 0 };
  skids.reset(); smoke.reset(); resetOrbit(); road.prime(P.s);
  $('dg-msg').className = 'dg-msg'; drag.msgT = 0;
  playing = true; paused = false; lastBiome = ''; scene.add(car); runAt = performance.now();
  $('hud').hidden = false; $('hud').classList.add('drag'); $('dg-hud').hidden = false; $('touch').hidden = !isTouch; $('touch').classList.add('drag'); $('touch').classList.toggle('man', P.manual);
  $('dg-len').textContent = dist + ' м'; $('dg-gap').textContent = ''; $('dg-gap').className = ''; $('over').querySelector('h2').textContent = 'Драг-рейс';
  camPos.set(0, 0, 0); snapCam = true;
}
function dragClear() {
  if (!drag) return;
  scene.remove(drag.G); scene.remove(drag.mesh);
  drag.G.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  drag = null; traffic.group.visible = true; P.manual = false; P.driveK = P.gripK = 1; P.shiftReq = 0;
  $('hud').classList.remove('drag'); $('dg-hud').hidden = true; $('touch').classList.remove('drag', 'man'); $('btn-opp').hidden = true;
  $('over').querySelector('h2').textContent = 'Итог заезда';
}
function dragMsg(text, cls, dur = 1) { const m = $('dg-msg'); m.textContent = text; m.className = 'dg-msg on ' + (cls || ''); drag.msgT = dur; }
function dragLaunch(late) {
  const D = drag, r = P.rpm; let q, dk = 1, gk = 1, lt = 0;
  if (late > 0.12) { q = ['Поздний старт', 'bad']; dk = 0.9; lt = 0.3; }
  else if (r >= 4000 && r <= 5600) q = ['Идеальный старт', 'perfect'];
  else if (r >= 3000 && r <= 6400) { q = ['Хороший старт', 'good']; if (r < 4000) dk = 0.82; else gk = 0.8; lt = 0.6; }
  else if (r < 3000) { q = ['Мотор задушен', 'bad']; dk = 0.5; lt = 0.9; }
  else { q = ['Пробуксовка', 'bad']; gk = 0.55; lt = 1.1; }
  P.driveK = dk; P.gripK = gk; D.lt = lt; D.react = Math.max(0, late); D.launchQ = q[0]; D.launchAt = D.t; D.phase = 'run'; P.gear = 1; dragMsg(q[0], q[1], 1.1);
}
function dragShift() {
  const D = drag; if (!D || D.phase !== 'run' || !P.manual || P.shiftT > 0 || P.shiftReq || P.gear >= SPEC.gears.length) return;
  const x = P.rpm / SPEC.red; let q;
  if (D.lim > 0.2) q = ['Поздно', 'bad', 0.12];
  else if (x >= 0.88) q = ['Идеально', 'perfect', 0.05];
  else if (x >= 0.78) q = ['Хорошо', 'good', 0.11];
  else q = ['Рано', 'bad', 0.2];
  P.shiftReq = q[2]; D.shifts.push(q[1]); dragMsg(q[0], q[1], 0.6);
}
const fmtT = x => x.toFixed(3).replace('.', ',');
function dragStep(dt) {
  const D = drag, O = D.O; D.t += dt;
  const tg = D.t - D.green, mu = 1.06 * (1 - 0.16 * curL.wet) * (1 - 0.25 * curL.snow);
  dragLamps(tg >= 0 ? 4 : tg >= -0.5 ? 3 : tg >= -1 ? 2 : tg >= -1.5 ? 1 : 0);
  if (D.phase === 'stage') {
    // прогазовка на месте: газом держим обороты в зелёной зоне
    P.thr += ((input.up ? 1 : 0) - P.thr) * Math.min(1, dt * 12);
    P.rpm = P.thr > 0.5 ? Math.min(SPEC.red, P.rpm + 4300 * dt) : Math.max(SPEC.idle, P.rpm - 3200 * dt);
    P.vx = P.vy = P.v = P.r = 0; P.gear = 1;
    if (tg >= 0 && input.up) dragLaunch(tg);
    else if (tg > 4) { dragLaunch(tg); }
  } else {
    D.inp.up = D.phase === 'run' && input.up; D.inp.down = D.phase !== 'run';
    physics(dt);
    if (D.lt > 0 && (D.lt -= dt) <= 0) P.driveK = P.gripK = 1;
    D.lim = P.manual && P.rpm >= SPEC.red - 40 && P.shiftT <= 0 ? D.lim + dt : 0;
    if (D.t100 == null && P.v >= 27.78) D.t100 = D.t - D.launchAt;
    const fr = P.s + D.lp / 2 - D.sL;
    if (D.tP == null && fr >= D.dist) { D.tP = tg - (fr - D.dist) / Math.max(1, P.vx); D.vP = P.v * 3.6; D.phase = 'done'; D.doneAt = D.t; dragBoard(D, 'P', D.tP, D.vP, D.tO == null);
      const win = D.tO == null || D.tP < D.tO; dragMsg(win ? 'Победа!' : 'Поражение', win ? 'perfect' : 'bad', 3); }
  }
  // соперник: стартует по зелёному со своей реакцией, переключается почти идеально
  if (!D.oGo && tg >= D.oReact) { D.oGo = true; [O.driveK, O.gripK, D.olt] = D.oq; }
  if (D.oGo) {
    D.oInp.up = D.tO == null; D.oInp.down = D.tO != null;
    applyCar(D.opp, true);
    if (O.shiftT <= 0 && !O.shiftReq && O.gear < SPEC.gears.length && O.rpm >= SPEC.red * D.oShift) { O.shiftReq = 0.07 + Math.random() * 0.05; D.oShift = 0.9 + Math.random() * 0.07; }
    step(O, D.oInp, { k: 0, grade: road.frame(O.s, frD).grade, mu }, dt);
    applyCar(save.car);
    if (D.olt > 0 && (D.olt -= dt) <= 0) O.driveK = O.gripK = 1;
    O.u = 1.75; O.psi = 0; O.vy = 0; O.r = 0;
    const fo = O.s + D.lo / 2 - D.sL;
    if (D.tO == null && fo >= D.dist) { D.tO = tg - (fo - D.dist) / Math.max(1, O.vx); D.vO = O.v * 3.6; dragBoard(D, 'O', D.tO, D.vO, D.tP == null); if (D.tP == null) dragMsg('Соперник на финише', 'bad', 1.2); }
  } else { O.rpm = 4600 + Math.sin(D.t * 9) * 500; }
  if (D.tP != null && !D.shown && (D.tO != null || D.t - D.doneAt > 7)) { D.shown = true; setTimeout(dragResult, 1200); }
  dragPlaceOpp(dt); dragHUD(tg, dt);
}
function dragPlaceOpp(dt) {
  const D = drag, O = D.O, m = D.mesh, u = m.userData, f = road.frame(O.s, frD);
  m.position.set(f.x + f.rx * O.u, f.y + 0.02, f.z + f.rz * O.u);
  m.rotation.set(-Math.atan(f.grade), f.h, 0);
  const kk = 1 - Math.exp(-dt * 7); if (u.body) u.body.rotation.x += (Math.max(-0.045, Math.min(0.035, -O.ax * 0.004)) - u.body.rotation.x) * kk;
  for (const w of u.wheels) w.spin.rotation.x += Math.min(0.32, O.vx * dt / u.R * (w.front ? 1 : 1 + (O.spin || 0) * 0.8));
  if (u.blurMat) u.blurMat.opacity = Math.min(0.92, Math.max(0, (O.vx - 7) / 14));
  const lit = Math.max(curL.night, lighting.tun || 0); if (u.brake) u.brake.emissiveIntensity = O.brk > 0.1 && O.vx > 0.5 ? 10 : D.phase === 'stage' ? 6 : 1.6 + lit * 2;
  envFor(m, carEnvTex);
  if ((O.spin || 0) > 0.3 && O.v < 22) for (const w of u.wheels) if (!w.front && Math.random() < 0.6) { m.localToWorld(WP.set(w.m.position.x, 0, w.m.position.z)); smoke.emit(WP, WV.set(0, 0, 0), 1.2); }
}
function dragHUD(tg, dt) {
  const D = drag, O = D.O, pc = x => Math.max(0, Math.min(100, x / D.dist * 100)).toFixed(1) + '%';
  const me = $('dg-me'), op = $('dg-op'), lm = pc(P.s + D.lp / 2 - D.sL), lo = pc(O.s + D.lo / 2 - D.sL);
  if (me.style.left !== lm) me.style.left = lm; if (op.style.left !== lo) op.style.left = lo;
  setT('dg-t', D.tP != null ? fmtT(D.tP) : tg < 0 ? (tg > -1.5 ? String(Math.ceil(-tg / 0.5)) : 'Внимание') : fmtT(tg));
  if (D.phase !== 'stage') { const gap = (O.s + D.lo / 2) - (P.s + D.lp / 2), g = Math.abs(gap) < 0.5 ? 'вровень' : (gap > 0 ? '−' : '+') + Math.abs(gap).toFixed(1).replace('.', ',') + ' м'; setT('dg-gap', g); setC('dg-gap', 'a', gap < -0.5); setC('dg-gap', 'b', gap > 0.5); }
  // полоска оборотов: на старте — зелёная зона прогазовки, в заезде — зона идеального переключения
  const stage = D.phase === 'stage', show = stage || (P.manual && D.phase === 'run');
  setC('dg-rev', 'off', !show); $('dg-rev').style.visibility = show ? '' : 'hidden';
  const x = Math.min(1, P.rpm / SPEC.red), z = stage ? [4000 / SPEC.red, 5600 / SPEC.red] : [0.88, 0.995];
  setW('dg-rf', (x * 100).toFixed(1) + '%');
  const zl = (z[0] * 100).toFixed(1) + '%', zw = ((z[1] - z[0]) * 100).toFixed(1) + '%', ze = $('dg-z'); if (ze.style.left !== zl) { ze.style.left = zl; ze.style.width = zw; }
  const hot = x >= z[0] && x <= z[1]; setC('dg-rev', 'hot', hot); setC('dg-rev', 'lim', !stage && D.lim > 0.05);
  setT('dg-rl', stage ? (tg >= 0 ? 'Газ!' : hot ? 'Обороты в зоне — жди зелёный' : 'Газом держи обороты в зелёной зоне') : D.lim > 0.05 ? 'Отсечка — переключайся!' : hot ? 'Передача!' : 'Передача ' + P.gear);
  if (D.msgT > 0 && (D.msgT -= dt) <= 0) $('dg-msg').classList.remove('on');
}
function dragResult() {
  const D = drag; if (!D) return;
  if (D.tO == null) {   // соперник ещё далеко — досчитываем его заезд без показа
    const O = D.O; applyCar(D.opp, true); let tt = D.t - D.green;
    for (let i = 0; i < 6000 && O.s + D.lo / 2 - D.sL < D.dist; i++) { if (O.shiftT <= 0 && !O.shiftReq && O.gear < SPEC.gears.length && O.rpm >= SPEC.red * 0.93) O.shiftReq = 0.09; step(O, { up: true }, { k: 0, grade: 0, mu: 1.06 }, 1 / 60); tt += 1 / 60; }
    applyCar(save.car); D.tO = tt; D.vO = O.v * 3.6;
  }
  playing = false; $('hud').hidden = true; $('touch').hidden = true;
  const diff = D.tP - D.tO, win = D.tP < D.tO, key = save.car + '_' + D.dist + (TUNE[save.car] ? '_' + ['eng', 'tire', 'wt', 'gear'].map(k => TUNE[save.car][k] || 0).join('') : ''), Dm = dragOpts(), prev = Dm.best[key], rec = !prev || D.tP < prev;
  if (rec) { Dm.best[key] = +D.tP.toFixed(3); persist(); }
  const perf = D.shifts.filter(s => s === 'perfect').length;
  $('over-title').textContent = (win ? 'Победа' : 'Поражение') + (rec ? ' · новый рекорд' : ` · рекорд ${fmtT(prev)} с`);
  $('over-score').textContent = fmtT(D.tP) + ' с'; $('over-score').dataset.d = (diff < 0 ? '−' : '+') + fmtT(Math.abs(diff)) + ' с';
  const stat = (a, b) => `<div><small>${a}</small><b>${b}</b></div>`;
  $('over-stats').innerHTML = stat(CARS[D.opp].name.replace(/^(Mercedes-AMG|Mercedes-Benz|Mercedes-Maybach|Ferrari|Bentley|BMW|Porsche)\s/, ''), fmtT(D.tO) + ' с')
    + stat('Скорость на финише', Math.round(D.vP) + ' км/ч') + stat('0–100 км/ч', D.t100 ? fmtT(D.t100).slice(0, -1) + ' с' : '—')
    + stat(P.manual ? 'Старт · переключения' : 'Старт', D.launchQ.replace(' старт', '') + (P.manual ? ` · ${perf}/${D.shifts.length}` : '')) ;
  $('over').querySelector('h2').textContent = `Драг-рейс · ${D.dist} м`;
  $('btn-opp').hidden = false; $('over').hidden = false;
}

// ---------- онлайн до 4 человек: машины друзей, общий старт, общий поток (его считает хост) ----------
const FR_COL = ['#3fd0ff', '#ff9a2e', '#7be36f'];   // цвет метки и точки на карте у каждого друга
const remotes = new Map();   // uid → состояние машины друга
function remoteOf(uid) {
  let R = remotes.get(uid); if (R) return R;
  const used = new Set([...remotes.values()].map(o => o.col)); let col = 0; while (used.has(col)) col++;
  R = { uid, col, car: null, paint: '#f2f2ee', mesh: null, build: 0, s: 0, u: 5.25, h: 0, v: 0, ts: 0, tu: 5.25, th: 0, active: false, crashed: false, score: 0, brk: false, fly: null, seen: 0, w: 0 };
  remotes.set(uid, R); return R;
}
const friends = () => [...remotes.values()].filter(R => R.active);
// где едет игрок: 0 — бесконечная трасса, 'w' — открытый мир, 't:<id>' — гоночная трасса
const wkey = () => WM ? (WM.isTrack ? 't:' + WM.id + ':' + WM.L : 'w') : 0;
const friendOnRoad = () => friends().find(R => !R.crashed && !R.w);
const frR = {};
function note(text) { const d = document.createElement('div'); d.className = 'note'; d.textContent = text; document.body.append(d); setTimeout(() => d.remove(), 3200); }
function labelSprite(col) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 72; const g = cv.getContext('2d');
  g.fillStyle = 'rgba(10,12,18,0.72)'; g.beginPath(); g.roundRect(4, 4, 248, 52, 26); g.fill();
  g.fillStyle = col; g.beginPath(); g.roundRect(4, 4, 248, 52, 26); g.lineWidth = 4; g.strokeStyle = col; g.stroke();
  g.beginPath(); g.moveTo(112, 56); g.lineTo(128, 70); g.lineTo(144, 56); g.fill();
  g.fillStyle = '#fff'; g.font = '800 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ДРУГ', 128, 31);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false }));
  s.scale.set(0.085, 0.024, 1); s.renderOrder = 10; return s;
}
function remoteCar(R, id, paint) {
  if (!CARS[id]) id = DEF_CAR;
  const same = R.car === id && R.mesh; R.car = id; R.paint = paint || '#f2f2ee';
  if (same) { remotePaint(R); return; }
  const n = ++R.build;
  const make = () => {
    if (n !== R.build || remotes.get(R.uid) !== R) return;
    const c = CARS[id].build() || buildCar('coupe', FR_COL[R.col]); c.rotation.order = 'YXZ';
    const u = c.userData; u.orig = (u.paints || []).map(m => m.color.clone());
    if (!u.hgt) u.hgt = new THREE.Box3().setFromObject(c).getSize(new THREE.Vector3()).y;
    addPlates(c, id);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(u.wid * 1.5, u.len * 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    sh.material.alphaMap = TEX.glow; sh.position.y = 0.03; sh.renderOrder = 1; c.add(sh);
    const lb = labelSprite(FR_COL[R.col]); lb.position.y = u.hgt + 0.7; c.add(lb); u.label = lb;
    if (R.mesh) { scene.remove(R.mesh); }
    R.mesh = c; c.visible = false; scene.add(c); remotePaint(R); mpUI();
  };
  if (MODELS.has(id)) setTimeout(make, 0);
  else loadModels([[id, CARS[id].url]]).then(make).catch(() => {});
}
function remotePaint(R) {
  const u = R.mesh?.userData; if (!u) return; const p = R.paint;
  (u.paints || []).forEach((m, i) => m.color.copy(p === 'orig' ? u.orig[i] : new THREE.Color(p)));
}
function mpHello() { if (mp.live) mp.send({ t: 'hi', car: save.car, paint: save.paint?.[save.car] || '#f2f2ee' }); }
function remoteGone(uid) {
  for (const [k, R] of remotes) {
    if (uid && k !== uid) continue;
    R.active = false; R.build++; if (R.mesh) { scene.remove(R.mesh); R.mesh = null; } remotes.delete(k);
  }
  if (!friends().length) $('fr').hidden = true;
}
const onRoad = () => playing || (wreck > 0 && $('menu').hidden);
// хост держит поток и вокруг друзей
const hostMore = () => { if (mp.role !== 'host' || !mp.live) return null; const l = friends().filter(R => !R.w).map(R => R.s); return l.length ? l : null; };
let tTick = false;
function trafficStep(dt, self = P) {
  tTick = true;
  if (mp.role === 'guest' && mp.live && onRoad()) { traffic.follow(dt, curL.night); return; }
  traffic.update(dt, self, BIOMES[curL.key].traffic, curL.night, hostMore());
}
// гость: о своих толчках сообщает хосту
function netHits(dt) {
  const guest = mp.role === 'guest' && mp.live;
  for (const c of traffic.cars) {
    if (!c.touch) continue; c.touch = 0; if (!guest) continue;
    if (c.fly && !c.fly.stub && !c.local) { c.local = true; const F = c.fly; mp.send({ t: 'k', id: c.id, s: c.s, u: c.u, a: [F.vs, F.vu, F.vh, F.wp, F.wr, F.wy] }); }
    else if (!c.fly && !c.local && (c.hs = (c.hs || 0) - dt) <= 0) { c.hs = 0.06; c.own = 0.6; mp.send({ t: 'h', id: c.id, s: c.s, u: c.u, v: c.v, ht: c.hitT || 0, yk: c.yawK || 0 }); }
  }
}
let netT = 0, trT = 0;
function netTick(rdt) {
  mp.tick(); if (!mp.live) return;
  if ((netT -= rdt) <= 0) {
    netT = 1 / 15; const r = x => Math.round(x * 100) / 100;
    const rc = lap?.mode === 'race' && WM === track;
    mp.send({ t: 'p', w: wkey(), ri: rc ? lap.rid : 0, rp: rc ? r(raceProg() * 10) / 10 : 0, rf: rc && lap.fin != null ? +lap.fin.toFixed(3) : 0, s: r(P.s), u: r(P.u), h: r(P.psi + P.crashSpin), v: r(P.v), a: onRoad() ? 1 : 0, c: P.crashed ? 1 : 0, sc: Math.round(run?.score || 0), b: P.brk > 0.1 ? 1 : 0, f: P.fly ? [r(P.fly.pitch), r(P.fly.roll), r(P.fly.h)] : 0 });
  }
  if (!WM && mp.role === 'host' && friends().length && (trT -= rdt) <= 0) { trT = 0.1; mp.send({ t: 'tr', r: traffic.snap() }); }
}
function netMsg(m, from) {
  switch (m.t) {
    case 'hi': remoteCar(remoteOf(from), m.car, m.paint); mpUI(); break;
    case 'p': {
      const R = remoteOf(from), was = R.active; R.seen = performance.now();
      R.ts = m.s + m.v * 0.05; R.tu = m.u; R.th = m.h; R.v = m.v; R.active = !!m.a; R.crashed = !!m.c; R.score = m.sc; R.brk = !!m.b; R.fly = m.f || null; R.rid = m.ri || null; R.rp = m.rp || 0; R.rf = m.rf || 0; if (R.w !== (m.w || 0)) { R.w = m.w || 0; R.s = R.ts; R.u = m.u; R.h = m.h; }
      if (!was && R.active) { R.s = R.ts; R.u = m.u; R.h = m.h; }
      if (road) road.extend(R.s + 1800);
      break;
    }
    case 'go':
      if (!BIOMES[m.b] || WM) return;
      if (playing) { if (mp.role === 'guest' && performance.now() - runAt < 2500) { save.start = m.b; startRun(true); } return; }
      if (!$('over').hidden || wreck > 0) { note('Друзья поехали — жми «Ещё заезд», окажешься рядом'); return; }
      if (!garage || !worldReady) return;
      save.start = m.b; persist(); $('mpm').hidden = true; note('Друзья стартовали — поехали!'); startRun(true); break;
    case 'race': if (!garage || !worldReady || document.getElementById('boot') || !m.def) return; raceGo(m, false); break;
    case 'tr': if (mp.role === 'guest' && from === mp.host_ && onRoad() && !WM) traffic.apply(m.r, 0.06, P.s); break;
    case 'h': { if (mp.role !== 'host') return; const c = traffic.cars.find(o => o.id === m.id); if (!c || c.fly) return; c.s = m.s; c.u = m.u; c.v = m.v; c.hitT = Math.max(c.hitT || 0, m.ht); c.yawK = m.yk; break; }
    case 'y': if (mp.role === 'host' && !WM) traffic.yieldTo(m.s, m.u); break;
    case 'k': { if (mp.role !== 'host') return; const c = traffic.cars.find(o => o.id === m.id); if (!c || c.fly) return; c.s = m.s; c.u = m.u; const a = m.a; traffic.knock(c, a[0], a[1], a[2], a[3], a[4], a[5]); break; }
  }
}
// машины друзей: между пакетами едут сами и подтягиваются к присланной позиции
function remoteUpdate(dt) { for (const R of remotes.values()) remoteStep(R, dt); }
function remoteStep(R, dt) {
  const m = R.mesh; if (!m) return;
  if (!mp.live || !R.active) { m.visible = false; return; }
  if (wkey() !== (R.w || 0)) { m.visible = false; return; }
  m.visible = true;
  if (R.w) { R.ts += R.v * Math.cos(R.th) * dt; R.tu -= R.v * Math.sin(R.th) * dt; R.s += (R.ts - R.s) * Math.min(1, dt * 6); R.u += (R.tu - R.u) * Math.min(1, dt * 6); } else {
  R.ts += R.v * dt; R.s += R.v * dt; R.s += (R.ts - R.s) * Math.min(1, dt * 5); R.u += (R.tu - R.u) * Math.min(1, dt * 8);
  }
  let dh = R.th - R.h; dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI; R.h += dh * Math.min(1, dt * 8);
  const fo = R.fp || (R.fp = { _th: -1 }); fo.u = R.u; fo.s = R.s; fo.psi = R.h;
  const f = R.w ? WM.frame(fo, frR) : road.frame(R.s, frR), F = R.fly; R.y = R.w ? fo._y || 0 : 0;
  m.position.set(f.x + f.rx * R.u, f.y + 0.02, f.z + f.rz * R.u);
  m.rotation.set(-Math.atan(f.grade) + (F ? F[0] : 0), f.h + R.h, F ? F[1] : 0);
  if (F) flyPose(m, { h: F[2] }, m.userData.hgt || 1.3);
  const u = m.userData, lit = Math.max(curL.night, lighting.tun || 0);
  for (const w of u.wheels) { w.spin.rotation.x += Math.min(0.32, R.v * dt / u.R); }
  if (u.brake) u.brake.emissiveIntensity = R.brk ? 10 : 1.6 + lit * 2;
  if (u.label) u.label.visible = !R.crashed && Math.abs(R.s - P.s) > 6;
  if (onRoad() || picking) envFor(m, carEnvTex);
}
// мягкий контакт с машинами друзей: они твёрдые, но без аварий (каждый отталкивает только себя)
function remoteContact() { for (const R of remotes.values()) remoteHit(R); }
function remoteHit(R) {
  if (!R.mesh || !mp.live || !R.active || P.crashed || R.crashed || wkey() !== (R.w || 0)) return;
  if (WM?.isTrack && Math.abs((R.y || 0) - (P._y || 0)) > 3) return;   // один на мосту, другой под ним
  const L = car.userData.len, W = car.userData.wid, u = R.mesh.userData;
  const ds = R.s - P.s, du = R.u - P.u, penS = (L + u.len) / 2 - 0.15 - Math.abs(ds), penU = (W + u.wid) / 2 - 0.1 - Math.abs(du);
  if (penS <= 0 || penU <= 0) return;
  if (penS < penU) { const n = Math.sign(ds) || 1; P.s -= n * penS * 0.5; const rel = (P.vx - R.v) * n; if (rel > 0) { P.vx -= n * rel * 0.6; P.v = Math.abs(P.vx); shake = Math.max(shake, Math.min(0.6, rel * 0.05)); audio.hit(Math.min(0.7, 0.2 + rel * 0.04)); } }
  else { const n = Math.sign(du) || 1; P.u -= n * penU * 0.5; const vl = P.vx * Math.sin(P.psi) + P.vy * Math.cos(P.psi); if (-vl * n > 0) { P.vy *= 0.3; } shake = Math.max(shake, 0.25); }
}
// точки друзей на карте
function mapFriends(fn) { if (!mp.live) return; for (const R of friends()) { const q = fn(R); if (!q) continue; const [g, x, y, r] = q; g.fillStyle = FR_COL[R.col]; g.strokeStyle = '#fff'; g.lineWidth = r / 3; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke(); } }
let runAt = 0;
// ---- окно «Онлайн» ----
function mpUI(msg) {
  const inRoom = !!mp.role, n = mp.count;
  $('mp-a').hidden = inRoom; $('mp-b').hidden = !inRoom;
  $('mp-show').textContent = mp.code || '····';
  const cars = [...remotes.values()].filter(R => R.car && CARS[R.car]).map(R => CARS[R.car].name);
  $('mp-st').textContent = mp.live ? 'В комнате ' + n + ' из ' + MAX_PLAYERS + (cars.length ? ' · ' + cars.join(', ') : '') + (n < MAX_PLAYERS ? ' — можно позвать ещё' : '')
    : mp.role === 'host' ? (mp.code ? 'Скажи друзьям этот код и жди…' : 'Создаём комнату…') : 'Подключаемся…';
  $('mp-share').hidden = !(mp.code && n < MAX_PLAYERS);
  if (msg !== undefined) $('mp-msg').textContent = msg;
  $('mp-t').textContent = mp.live ? 'Онлайн · ' + n : mp.role === 'host' && mp.code ? 'Код ' + mp.code : 'Онлайн';
  $('btn-mp').classList.toggle('live', mp.live);
}
mp.on.status = t => mpUI(t === 'wait' ? '' : t);
mp.on.open = () => { mpUI(''); mpHello(); note('Друг подключился · в комнате ' + mp.count + ' из ' + MAX_PLAYERS); if (mp.count >= MAX_PLAYERS) setTimeout(() => { if (mp.live) $('mpm').hidden = true; }, 1400); };
mp.on.msg = netMsg;
mp.on.drop = uid => { const R = remotes.get(uid); if (R && (R.car || R.active)) note('Друг отключился'); remoteGone(uid); mpUI(); };
$('btn-mp').onclick = () => { $('mpm').hidden = false; mpUI(); };
$('mp-close').onclick = () => { $('mpm').hidden = true; };
$('mp-host').onclick = () => { mp.host(); mpUI(''); };
$('mp-go').onclick = () => { mp.join($('mp-code').value); mpUI(); };
$('mp-code').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('mp-go').click(); });
$('mp-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });
$('mp-leave').onclick = () => { mp.close(); remoteGone(); mpUI(''); };
$('mp-share').onclick = async () => {
  const url = location.origin + location.pathname + '?room=' + mp.code, text = 'Погнали шашковать вместе (до ' + MAX_PLAYERS + ' человек)! Код комнаты: ' + mp.code;
  try { if (navigator.share) { await navigator.share({ title: 'Шашки Мания', text, url }); return; } } catch { return; }
  try { await navigator.clipboard.writeText(url); $('mp-msg').textContent = 'Ссылка скопирована'; } catch { $('mp-msg').textContent = url; }
};

// ---------- физика игрока: см. physics.js ----------
let curL = null;
function physics(dt) {
  if (P.crashed) {
    P.crashT += dt; P.vx *= Math.exp(-dt * 1.6); P.crashSpin += dt * P.v * 0.08;
    if (P.fly) {
      const F = P.fly, g = flyStep(F, dt, car.userData.wid, car.userData.hgt || 1.3, car.userData.len);
      if (g && Math.cos(F.roll) * Math.cos(F.pitch) < 0.7) P.vx *= Math.exp(-dt * 2);   // на крыше/боку скребёт
      P.u += (P.fvu || 0) * dt; P.fvu = (P.fvu || 0) * Math.exp(-dt * (g ? 2 : 0.2));
      const lo = ROAD.left + 1.25, hi = ROAD.right - 1.25; if (P.u < lo || P.u > hi) { P.u = Math.max(lo, Math.min(hi, P.u)); P.fvu = -(P.fvu || 0) * 0.3; }
    }
    P.v = Math.abs(P.vx); P.s += P.v * dt; return;
  }
  const f = PF(fr), L = curL;
  const mu = (WM && !f.road ? (f.sand > 0.5 ? 0.76 : 0.9) : 1.06) * (1 - 0.16 * L.wet) * (1 - 0.25 * L.snow);
  P.nitroOK = P.nitro > 0.02;
  step(P, drag ? drag.inp : input, { k: drag ? 0 : f.k, grade: f.grade, mu }, dt);   // драг: машина идёт по своей полосе
  const nitroOn = input.nitro && P.nitroOK && P.thr > 0.5;
  P.nitro = Math.max(0, Math.min(1, P.nitro + (nitroOn ? -dt / 4 : dt / 22)));
  if (WM) { worldPhys(dt, f); P.yaw = P.psi; return; }
  // отбойники: удар, искры, скрежет; сильный удар — авария
  const hit = rail(P, ROAD.left + 1.25, ROAD.right - 1.25);
  if (P.u <= ROAD.left + 1.26 || P.u >= ROAD.right - 1.26) {
    if (hit > 13) { P.crashed = true; shake = 1.2; audio.hit(1); endRun(); launch(P, Math.min(5, 1 + hit * 0.12), (Math.random() - 0.5) * 1.2, (P.u < (ROAD.left + ROAD.right) / 2 ? 1 : -1) * Math.min(3.5, hit * 0.12), 0); wreck = Math.max(wreck, 3.6); return; }
    if (hit > 1) { shake = Math.max(shake, Math.min(1, hit * 0.08)); audio.hit(Math.min(1, 0.2 + hit * 0.06)); }
    run.scrape += dt; if (run.scrape > 0.2) { run.scrape = 0; shake = Math.max(shake, 0.25); audio.hit(0.2); }
    run.combo = 0; run.mult = 1; run.dr = 0;
  }
  P.yaw = P.psi;
}
let zone = null;
// ---------- большая 3D-карта мира (как в Forza Horizon): настоящий мир сверху; палец — сдвиг, щипок — масштаб,
// два пальца — поворот; нажатие на значок или место — быстрое перемещение ----------
let mapOpen = false;
const MAPV = { x: 0, z: 0, d: 2200, yaw: 0, pitch: 0.98, ptrs: new Map(), moved: 0, t0: 0 }, MV = new THREE.Vector3(), MRAY = new THREE.Raycaster();
function mapCam() {
  const { x, z, d, yaw, pitch } = MAPV, y = Math.max(0, WM.height(x, z)), cp = Math.cos(pitch);
  camera.position.set(x - Math.sin(yaw) * cp * d, y + Math.sin(pitch) * d, z - Math.cos(yaw) * cp * d);
  camera.up.set(0, 1, 0); camera.lookAt(x, y, z); camera.fov = 40; camera.near = 3; camera.far = 20000; camera.updateProjectionMatrix();
}
const mapPt = (x, z, W, H, dy = 0) => { MV.set(x, WM.height(x, z) + dy, z).project(camera); return MV.z > 1 ? null : [(MV.x + 1) / 2 * W, (1 - MV.y) / 2 * H]; };
function drawWorldMap() {
  const cv = $('wmap-c'), dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'), k = dpr; g.clearRect(0, 0, W, H); g.lineJoin = 'round';
  const label = (txt, px, py, size, col = '#fff') => { g.font = `800 ${Math.round(size * k)}px system-ui, sans-serif`; g.textAlign = 'center'; g.strokeStyle = 'rgba(0,0,0,0.65)'; g.lineWidth = 4 * k; g.strokeText(txt, px, py); g.fillStyle = col; g.fillText(txt, px, py); };
  for (const L of WM.labels) { const q = mapPt(L.x, L.z, W, H, 8); if (!q) continue;
    if (L.kind === 'vil') { g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 2 * k; g.beginPath(); g.moveTo(q[0], q[1] - 9 * k); g.lineTo(q[0] + 8 * k, q[1] - 2 * k); g.lineTo(q[0] + 6 * k, q[1] + 7 * k); g.lineTo(q[0] - 6 * k, q[1] + 7 * k); g.lineTo(q[0] - 8 * k, q[1] - 2 * k); g.closePath(); g.fill(); g.stroke(); label(L.name, q[0], q[1] - 15 * k, 15); }
    else label(L.name, q[0], q[1], L.kind === 'lake' ? 17 : 14, L.kind === 'lake' ? '#bdf3ff' : '#ffe6a8'); }
  { const m = WM.marina, q = m && mapPt(m.x, m.z, W, H, 5); if (q) { g.fillStyle = '#ff5a28'; g.strokeStyle = '#fff'; g.lineWidth = 3 * k; g.beginPath(); g.arc(q[0], q[1], 12 * k, 0, Math.PI * 2); g.fill(); g.stroke(); label('СТАРТ', q[0], q[1] + 30 * k, 13); } }
  mapFriends(R => { if (!R.w || R.w !== wkey()) return null; const q = mapPt(-R.u, R.s, W, H, 3); return q && [g, q[0], q[1], 10 * k]; });
  // игрок: стрелка по направлению движения (с учётом поворота карты)
  const x = -P.u, z = P.s, q = mapPt(x, z, W, H, 2), q2 = mapPt(x + Math.sin(P.psi) * 40, z + Math.cos(P.psi) * 40, W, H, 2);
  if (q && q2) { g.save(); g.translate(q[0], q[1]); g.rotate(Math.atan2(q2[0] - q[0], -(q2[1] - q[1]))); g.scale(k * 1.2, k * 1.2);
    g.beginPath(); g.moveTo(0, -20); g.lineTo(14, 15); g.lineTo(0, 8); g.lineTo(-14, 15); g.closePath(); g.fillStyle = TH.a; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); g.restore(); }
}
function openWorldMap() {
  if (!WM || !playing || paused) return; mapOpen = true; paused = true; $('wmap').hidden = false; $('hud').hidden = true; $('touch').hidden = true;
  Object.assign(MAPV, { x: -P.u, z: P.s, d: 2200, yaw: 0 }); WM.mapMode(true);
}
function closeWorldMap() {
  if (!mapOpen) return; mapOpen = false; paused = false; $('wmap').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
  WM?.mapMode(false); camera.near = 0.1; camera.far = 9000; camera.updateProjectionMatrix(); snapCam = true;
}
$('map').addEventListener('pointerdown', e => { if (WM) { e.stopPropagation(); openWorldMap(); } });
$('wmap-x').onclick = closeWorldMap;
// жесты на карте
{ const cv = $('wmap-c'), clampV = () => { MAPV.x = Math.max(160 - WHALF, Math.min(WHALF - 160, MAPV.x)); MAPV.z = Math.max(160 - WHALF, Math.min(WHALF - 160, MAPV.z)); MAPV.d = Math.max(350, Math.min(7200, MAPV.d)); };
  const pan = (dx, dy) => { const H = cv.clientHeight || 600, kk = 2 * MAPV.d * Math.tan(20 * Math.PI / 180) / H, s = Math.sin(MAPV.yaw), c = Math.cos(MAPV.yaw);
    // экран вправо — (−cos, +sin) по земле; вверх — (sin, cos)
    MAPV.x -= (-c * dx) * kk - s * dy * kk / Math.sin(MAPV.pitch); MAPV.z -= (s * dx) * kk - c * dy * kk / Math.sin(MAPV.pitch); clampV(); };
  let pinch = null;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); MAPV.ptrs.set(e.pointerId, [e.clientX, e.clientY]); if (MAPV.ptrs.size === 1) { MAPV.moved = 0; MAPV.t0 = performance.now(); } pinch = null; });
  cv.addEventListener('pointermove', e => { const o = MAPV.ptrs.get(e.pointerId); if (!o) return; const nx = e.clientX, ny = e.clientY;
    if (MAPV.ptrs.size === 1) { pan(nx - o[0], ny - o[1]); MAPV.moved += Math.hypot(nx - o[0], ny - o[1]); }
    else { const [a, b] = [...MAPV.ptrs.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]), an0 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      o[0] = nx; o[1] = ny; const [a2, b2] = [...MAPV.ptrs.values()], d1 = Math.hypot(a2[0] - b2[0], a2[1] - b2[1]), an1 = Math.atan2(b2[1] - a2[1], b2[0] - a2[0]);
      if (d1 > 10 && d0 > 10) { MAPV.d *= d0 / d1; let da = an1 - an0; da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI; MAPV.yaw += da; clampV(); } MAPV.moved = 99; return; }
    o[0] = nx; o[1] = ny; });
  const up = e => { if (!MAPV.ptrs.has(e.pointerId)) return; MAPV.ptrs.delete(e.pointerId);
    if (MAPV.ptrs.size || MAPV.moved > 8 || performance.now() - MAPV.t0 > 450 || e.type === 'pointercancel') return;
    // нажатие: значок испытания рядом — к нему; иначе — точка на земле под пальцем → ближайшая дорога
    const r = cv.getBoundingClientRect(), dpr = cv.width / r.width, mx = (e.clientX - r.left) * dpr, my = (e.clientY - r.top) * dpr;
    let target = null, bd = (30 * dpr) ** 2;
    for (const ev of WM.events) if (ev.sx !== undefined) { const d = (ev.sx - mx) ** 2 + (ev.sy - my) ** 2; if (d < bd) { bd = d; target = ev; } }
    let p = null;
    if (target) { const q = WM.nearestSample(target.x - target.tx * 60, target.z - target.tz * 60); p = { x: q.x, z: q.z, tx: target.tx, tz: target.tz }; }
    else { MRAY.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: -((e.clientY - r.top) / r.height * 2 - 1) }, camera); const o = MRAY.ray.origin, dv = MRAY.ray.direction;
      let hit = null; for (let t = 0, st = 12; t < 16000; t += st) { const x = o.x + dv.x * t, z = o.z + dv.z * t, y = o.y + dv.y * t; if (Math.abs(x) > WHALF + 40 || Math.abs(z) > WHALF + 40) { if (t > 3000) break; continue; } if (y < WM.height(x, z)) { hit = [x, z]; break; } }
      if (hit) p = WM.nearestSample(hit[0], hit[1]); }
    if (!p) return;
    closeWorldMap(); $('fade').classList.add('on');
    setTimeout(() => { WM.travel(P, p); zone = null; skids.reset(); snapCam = true; placePlayer.g = placePlayer.r = undefined; $('fade').classList.remove('on'); if (target) note(target.name); }, 320); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); MAPV.d *= Math.exp(e.deltaY * 0.0012); clampV(); }, { passive: false });
  addEventListener('keydown', e => { if (!mapOpen) return; const st = 60 * MAPV.d / 2000; if (e.code === 'KeyQ') MAPV.yaw += 0.1; if (e.code === 'KeyE') MAPV.yaw -= 0.1; if (e.code === 'Equal') MAPV.d *= 0.85; if (e.code === 'Minus') MAPV.d *= 1.18; clampV(); });
}
// открытый мир: бездорожье тормозит и трясёт, деревья и камни твёрдые, в воде машина вязнет
function worldPhys(dt, f) {
  if (!f.road) { const k = f.sand > 0.5 ? 0.16 : 0.07; P.vx *= Math.exp(-dt * k * Math.min(1, P.v / 15)); shake = Math.max(shake, Math.min(0.1, P.v * 0.0025)); }
  if (f.y < SEA_Y - 0.35) { P.vx *= Math.exp(-dt * 2.2); P.vy *= Math.exp(-dt * 2.2); }
  P.sink = f.y < SEA_Y - 1.1 ? (P.sink || 0) + dt : 0;
  if (P.sink > 1.3) { P.sink = 0; $('fade').classList.add('on'); setTimeout(() => { Object.assign(P, { vx: 0, vy: 0, v: 0, r: 0 }); WM?.spawn(P); snapCam = true; $('fade').classList.remove('on'); }, 350); toast('Машина утонула — обратно на пристань'); }
  const hit = WM.collide(P, car.userData.len || 4.7, car.userData.wid || 1.9);
  if (hit > 2) { shake = Math.max(shake, Math.min(1, hit * 0.06)); audio.hit(Math.min(1, 0.2 + hit * 0.05)); run.combo = 0; run.mult = 1; run.dr = 0; }
  P.v = Math.abs(P.vx);
}
// ---------- столкновения с машинами потока: машины твёрдые ----------
// Удар разбирается по импульсам (масса игрока и NPC, упругость ~0.3): медленный удар — толчок, NPC уезжает вперёд,
// быстрый (> ~50 км/ч разницы) — авария в замедленной съёмке. Работает и во время аварии, чтобы машины не проходили насквозь.
const NPC_MASS = { car: 1.4, suv: 2.1, pickup: 2.4, van: 2.6, truck: 7, semi: 16, sedan: 1.4 };
const CRASH_V = 14;   // м/с разницы скоростей в момент удара
const LAUNCH_V = 8;   // с какой разницы скоростей NPC подбрасывает
let bumpT = 0;
function contacts(dt) {
  bumpT -= dt;
  const L = car.userData.len, W = car.userData.wid, m1 = 1.7, cs = Math.cos(P.psi), sn = Math.sin(P.psi);
  for (const c of traffic.cars) {
    const ds = c.s - P.s, du = c.u - P.u, penS = (L + c.len) / 2 - 0.12 - Math.abs(ds), penU = (W + c.wid) / 2 - 0.08 - Math.abs(du);
    if (penS <= 0 || penU <= 0) continue;
    c.touch = 1;
    const m2 = NPC_MASS[c.mesh.userData.type] || 1.6, M = m1 + m2;
    const v1 = P.vx * cs - P.vy * sn, v2 = c.fly ? c.fly.vs : c.v * c.dir;          // скорости вдоль дороги
    if (penS < penU + 0.4) {
      // удар передом/задом
      const n = Math.sign(ds) || 1, closing = (v1 - v2) * n;
      P.s -= n * penS * m2 / M; c.s += n * penS * m1 / M;     // раздвигаем, лёгкий сдвигается больше
      if (closing <= 0.3) continue;
      if (!P.crashed && closing > CRASH_V) { P.crashed = true; shake = 1.2; audio.hit(1); endRun(); }
      const e = P.crashed ? 0.15 : 0.35, mv = m1 * v1 + m2 * v2;
      const n1 = (mv - m2 * e * (v1 - v2)) / M, n2 = (mv + m1 * e * (v1 - v2)) / M;
      if (P.crashed) { P.vx = Math.max(0, n1); P.v = Math.abs(P.vx); }
      else { const k = Math.max(0, n1) / Math.max(1, Math.abs(v1)); P.vx *= k; P.vy *= k; P.v = Math.hypot(P.vx, P.vy); }
      const sq = Math.sqrt(1.6 / m2);   // тяжёлые взлетают ниже
      if (c.fly) { c.fly.vs = n2; c.fly.vh += Math.max(0, closing - 4) * 0.12 * sq; c.fly.wp += n * c.dir * closing * 0.04 * sq; }
      else if (closing > LAUNCH_V) {
        // сильный удар: NPC подбрасывает — поднимается тот конец, в который пришёлся удар
        const k = closing - LAUNCH_V + 2;
        traffic.knock(c, n2, du * 0.8 + (Math.random() - 0.5) * 3 * sq, Math.min(10, k * 0.6 * sq), n * c.dir * Math.min(6, k * 0.26) * sq,
          (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random()) * Math.min(5, k * 0.2) * sq, ((Math.random() - 0.5) * 0.35 * k + du * 0.5) * sq);
        if (!P.crashed && !CAMS[save.cam].inside) slowmo(0.9);   // красивый полёт — на миг замедляем
      } else {
        c.v = Math.max(0, n2 * c.dir); c.hitT = 1.6;
        c.yawK = (c.yawK || 0) + (Math.random() - 0.5) * Math.min(0.5, closing * 0.03) + du * 0.02 * n;   // NPC чуть разворачивает
      }
      if (P.crashed && !P.fly && closing > CRASH_V) {
        // и нашу машину подбрасывает: поднимается нос (удар передом) или корма (удар сзади)
        const k = (closing - CRASH_V + 3) * Math.min(1.6, m2 / m1);
        launch(P, Math.min(7.5, 2 + k * 0.25), -n * Math.min(4.5, k * 0.14), (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random()) * Math.min(4, k * 0.14) + du * 0.4, 0);
        P.fvu = -du * 0.5 + (Math.random() - 0.5) * 1.5; wreck = Math.max(wreck, 3.6);
      }
      if (!P.crashed && bumpT <= 0) {
        bumpT = 0.25; shake = Math.max(shake, Math.min(0.9, 0.3 + closing * 0.05)); audio.hit(Math.min(1, 0.35 + closing * 0.05));
        P.r += (Math.random() - 0.5) * 0.2 * Math.min(1, closing / 8);
        run.combo = 0; run.mult = 1; run.dr = 0; if (closing > 4) pop('Удар', 'hot', '');
      }
    } else {
      // касание бортами: расталкиваем в стороны, скорость по ходу чуть выравнивается
      const n = Math.sign(du) || 1;
      P.u -= n * penU * m2 / M; c.u += n * penU * m1 / M; if (!c.fly) c.hitT = Math.max(c.hitT || 0, 0.8);
      const vl = P.vx * sn + P.vy * cs, into = -vl * n;              // скорость игрока в сторону NPC
      if (c.fly) { c.fly.vu += n * Math.max(0, into) * m1 / M; continue; }
      if (into > 7) {   // таран в бок: NPC опрокидывается от удара
        const sq = Math.sqrt(1.6 / m2), k = into - 5;
        traffic.knock(c, v2, n * into * m1 / M * 1.3, Math.min(6, k * 0.3 * sq), (Math.random() - 0.5) * 0.6, n * c.dir * Math.min(4, k * 0.25) * sq, (Math.random() - 0.5) * k * 0.15);
        P.vx *= 0.8; P.vy *= 0.3; shake = Math.max(shake, 0.8); audio.hit(0.9); run.combo = 0; run.mult = 1; run.dr = 0; pop('Таран', 'hot', ''); continue;
      }
      if (into > 0) { const dv = into * (1 + 0.3) * m2 / M; P.vx += n * dv * sn; P.vy += n * dv * cs; }   // отскок в сторону
      P.r *= 0.7; c.yawK = (c.yawK || 0) - n * 0.06;
      const avg = (v1 * m1 + v2 * m2) / M; P.vx += (avg - v1) * 0.04; c.v += (avg - v2) * 0.04 * c.dir;
      if (!P.crashed && bumpT <= 0) { bumpT = 0.3; shake = Math.max(shake, 0.4); audio.hit(0.45); run.combo = 0; run.mult = 1; run.dr = 0; }
    }
  }
}
// близкие обгоны
function scoring(dt) {
  if (P.crashed || WM) { run.dr = 0; return; }   // в открытом мире очков нет
  const L = car.userData.len, W = car.userData.wid;
  for (const c of traffic.cars) {
    const ds = c.s - P.s, du = c.u - P.u;
    // обгон: машина оказалась сзади
    if (!c.passed && ds < -(L + c.len) / 2) {
      c.passed = true;
      const gap = Math.abs(du) - (W + c.wid) / 2;
      if (gap < 1.0 && P.v > 22) {
        if (!run.combo) run.chainPts = 0; run.combo++; run.comboT = 3.5; run.mult = Math.min(10, 1 + Math.floor(run.combo / 2)); run.best = Math.max(run.best, run.mult); run.near++;
        const pts = Math.round((gap < 0.45 ? 300 : 150) * (c.dir < 0 ? 2 : 1) * run.mult);
        run.score += pts; audio.whoosh();
        if (gap < 0.45 && t - lastSlow > 1.2) slowmo(0.6);   // впритирку — каждый раз короткое кино-замедление (пауза 1.2 с, чтобы серия не тянулась)
        run.chainPts += pts; pop((gap < 0.45 ? 'В притирку' : 'Близко') + (c.dir < 0 ? ' · встречка' : ''), c.dir < 0 ? 'hot' : gap < 0.45 ? 'cool' : '', '+' + fmt(pts));
      }
    }
  }
  // дрифт: очки копятся, пока машина идёт боком; засчитываются, когда занос закончился (удар — сгорают)
  const ba = Math.atan2(Math.abs(P.vy), Math.max(1, Math.abs(P.vx)));
  if (P.drift && P.v > 10 && ba > 0.12) { run.dr = (run.dr || 0) + dt * ba * P.v * 9; run.drT = 0.5; if (ba > 0.3) run.comboT = Math.max(run.comboT, 1); }
  else if (run.dr && (run.drT -= dt) <= 0) {
    const pts = Math.round(run.dr * run.mult);
    if (pts >= 100) { if (!run.combo) run.chainPts = 0; run.combo++; run.comboT = 3.5; run.mult = Math.min(10, 1 + Math.floor(run.combo / 2)); run.best = Math.max(run.best, run.mult); run.score += pts; run.chainPts += pts; run.drifts = (run.drifts || 0) + 1; pop(pts > 3000 ? 'Мега-дрифт' : 'Дрифт', 'cool', '+' + fmt(pts)); }
    run.dr = 0;
  }
  run.comboT -= dt; if (run.comboT <= 0 && run.combo) { run.combo = 0; run.mult = 1; }
  // очки за скорость и за встречку
  if (P.v > 27) run.score += P.v * dt * 0.6 * run.mult;
  if (!WM && P.u < -0.6 && P.v > 22) { run.oncomingT += dt; run.score += 40 * dt * run.mult; if (run.oncomingT > 1) { run.oncomingT = 0; if (run.combo) run.chainPts += 40 * run.mult; pop('Встречная', 'hot', '+' + fmt(40 * run.mult)); } }
}

// ---------- камера: режимы (C или кнопка) и обзор пальцем/мышью ----------
// камеры как в Forza Horizon: две погони, капот, бампер (вид из салона — когда будет модель с проработанным интерьером)
const CAMS = [
  { name: 'Сзади близко', dist: 5.7, hgt: 2.05, look: 1.3, ahead: 15, fov: 62 },
  { name: 'Сзади далеко', dist: 8.4, hgt: 2.85, look: 1.4, ahead: 18, fov: 60 },
  { name: 'Кино', dist: 4.3, hgt: 1.25, look: 0.8, ahead: 11, fov: 64, film: true },   // низко и близко, приглушённый цвет, сильное размытие скорости
  { name: 'Свой ракурс', dist: 6.2, hgt: 2.1, look: 1.3, ahead: 15, fov: 62, free: true },   // повернул пальцем — так и остаётся (запоминается)
  { name: 'Сверху', dist: 8.8, hgt: 4.9, look: 0.2, ahead: 26, fov: 58 },
  { name: 'Капот', inside: true, key: 'hood', z: 0.35, y: 1.22, fov: 70 },
  { name: 'Бампер', inside: true, key: 'bumper', z: 2.45, y: 0.55, fov: 72 },
  { name: 'Салон', inside: true, seat: true, fov: 64 },   // от первого лица — только у машин с проработанным салоном
];
// глаза водителя в координатах кузова: side — влево от оси, y — от земли, z — вперёд от центра
const SEAT = {
  porsche: { side: 0.37, y: 1.04, z: -0.4 }, sf90: { side: 0.38, y: 0.95, z: -0.32 }, f812: { side: 0.38, y: 1.05, z: -0.62 },
  batur: { side: 0.4, y: 1.1, z: -0.25 }, brabus: { side: 0.43, y: 1.14, z: -0.3 }, bentayga: { side: 0.42, y: 1.36, z: -0.15 },
  bmw: { side: 0.38, y: 1.1, z: -0.22 }, maybach: { side: 0.4, y: 1.4, z: -0.02 }, g63: { side: 0.4, y: 1.5, z: -0.12 },
  e63: { side: 0.38, y: 1.1, z: -0.15 },
  m6: { side: 0.38, y: 1.07, z: -0.25 }, m5: { side: 0.38, y: 1.17, z: -0.25 }, x7: { side: 0.4, y: 1.4, z: -0.15 },
  vantage: { side: 0.36, y: 1.0, z: -0.45 }, cayenne: { side: 0.4, y: 1.3, z: -0.2 },
  dbx: { side: 0.4, y: 1.3, z: -0.2 }, urus: { side: 0.4, y: 1.25, z: -0.2 }, sterrato: { side: 0.36, y: 1.0, z: -0.3 }, m4csl: { side: 0.36, y: 1.08, z: -0.45 }, puro: { side: 0.4, y: 1.2, z: -0.3 },
  // у S-Class Maybach, M5 CS и GLE салон в моделях не проработан — вида из салона нет
};
const camOK = i => !CAMS[i].seat || !!SEAT[save.car];
save.cam = (save.cam | 0) % CAMS.length;
let cine = null; const wreckCam = { a: 0 };
// замедление времени и кинокамера аварии
let timeScale = 1, slowT = 0, lastSlow = -99, wreck = 0;
function slowmo(d) { slowT = Math.max(slowT, d); lastSlow = t; }
function cineBars() { return wreck > 0 ? 1 : (!playing && $('over').hidden) ? 0 : CAMS[save.cam]?.cine ? 0.85 : slowT > 0 ? 0.55 : 0; }
const qTmp = new THREE.Quaternion(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(); let snapCam = true, shake = 0, camH = 0;
const orbit = { yaw: 0, pitch: 0, drag: null, idle: 9, zoom: Math.min(2.2, Math.max(0.55, +save.zoom || 1)) };   // zoom: щипок двумя пальцами / колесо мыши
// «Свой ракурс»: угол не возвращается назад и сохраняется между заездами
function resetOrbit() { const fr = CAMS[save.cam]?.free && save.orbit; orbit.yaw = fr ? save.orbit.yaw : 0; orbit.pitch = fr ? save.orbit.pitch : 0; }
function nextCam() { save.cam = (save.cam + 1) % CAMS.length; if (!camOK(save.cam)) save.cam = (save.cam + 1) % CAMS.length; persist(); snapCam = true; cine = null; $('cam-t').textContent = CAMS[save.cam].name; resetOrbit(); if (playing) toast('Камера: ' + CAMS[save.cam].name + (CAMS[save.cam].free ? ' — крути пальцем' : '')); }
// фары: Авто (ночью и в тоннеле), Ближний, Дальний, Выкл
const LIGHTS = ['Авто', 'Ближний', 'Дальний', 'Выкл'];
function nextLights() { save.lights = (save.lights + 1) % LIGHTS.length; persist(); $('lights-t').textContent = LIGHTS[save.lights]; if (playing) toast('Фары: ' + LIGHTS[save.lights]); }
$('btn-lights').onclick = e => { e.stopPropagation(); nextLights(); };
// мигнуть дальним: машина впереди в твоей полосе уступает
function flashLights() {
  if (!playing || HL.flash > 0) return;
  HL.flash = 0.75; const b = $('btn-flash'); b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 750);
  if (WM) return;
  if (mp.role === 'guest' && mp.live) mp.send({ t: 'y', s: P.s, u: P.u }); else traffic.yieldTo(P.s, P.u);
}
$('btn-flash').onclick = e => { e.stopPropagation(); flashLights(); };
$('cam-t').textContent = CAMS[save.cam % CAMS.length].name; $('lights-t').textContent = LIGHTS[save.lights % LIGHTS.length];
$('btn-cam').onclick = e => { e.stopPropagation(); nextCam(); };
$('btn-bounce').onclick = toggleBounce; $('btn-bounce2').onclick = e => { e.stopPropagation(); toggleBounce(); };
{
  const cv = $('game');
  // щипок: два пальца на экране (не на кнопках) приближают/отдаляют камеру прямо во время езды
  const pts = new Map(); let pinch = null;
  const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const setZoom = z => { orbit.zoom = Math.min(2.2, Math.max(0.55, z)); save.zoom = +orbit.zoom.toFixed(3); };
  cv.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { cv.setPointerCapture(e.pointerId); } catch {}
    if (pts.size === 2) { orbit.drag = null; pinch = { d: spread(), z: orbit.zoom }; }
    else if (pts.size === 1) orbit.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  cv.addEventListener('pointermove', e => {
    const q = pts.get(e.pointerId); if (q) { q.x = e.clientX; q.y = e.clientY; }
    if (pinch && pts.size >= 2) { setZoom(pinch.z * pinch.d / spread()); orbit.idle = 0; return; }
    const d = orbit.drag; if (!d || d.id !== e.pointerId) return;
    orbit.yaw -= (e.clientX - d.x) * 0.008; orbit.pitch = Math.max(-0.35, Math.min(1.1, orbit.pitch + (e.clientY - d.y) * 0.006));
    d.x = e.clientX; d.y = e.clientY; orbit.idle = 0;
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2 && pinch) { pinch = null; persist(); } if (orbit.drag && orbit.drag.id === e.pointerId) { orbit.drag = null; if (CAMS[save.cam].free) { save.orbit = { yaw: +orbit.yaw.toFixed(4), pitch: +orbit.pitch.toFixed(4) }; persist(); } } };
  cv.addEventListener('wheel', e => { if (!playing) return; e.preventDefault(); setZoom(orbit.zoom * Math.exp(e.deltaY * 0.0012)); persist(); }, { passive: false });
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  // в меню: крутить машину пальцем/мышью (как в автосалоне)
  const mn = $('menu');
  mn.addEventListener('pointerdown', e => { if (e.target.closest('button, a, #paints')) return; showroom.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
  addEventListener('pointermove', e => { const d = showroom.drag; if (!d || d.id !== e.pointerId) return; showroom.yaw -= (e.clientX - d.x) * 0.008; showroom.pitch = Math.max(-0.1, Math.min(0.9, showroom.pitch + (e.clientY - d.y) * 0.004)); d.x = e.clientX; d.y = e.clientY; showroom.idle = 0; });
  addEventListener('pointerup', e => { if (showroom.drag && showroom.drag.id === e.pointerId) showroom.drag = null; });
}
let inGarage = false, garage = null, worldReady = false, want = null;   // мир (трафик, деревья, здания) догружается в фоне, пока открыт гараж
const showroom = { yaw: 0, pitch: 0.12, drag: null, idle: 9 };
function updateCamera(dt) {
  if (!camOK(save.cam)) { save.cam = 0; $('cam-t').textContent = CAMS[0].name; }   // у этой машины нет салона — обычная камера
  const C = CAMS[save.cam], f = PF(fr), carH = f.h + P.psi;
  const x = f.x + f.rx * P.u, z = f.z + f.rz * P.u, y = f.y, sp = Math.min(1.2, P.v / 80);
  // обзор: пока палец на экране — держим, потом плавно возвращаем назад
  if (!orbit.drag && !C.free) { orbit.idle += dt; if (orbit.idle > 1.2) { const k = 1 - Math.exp(-dt * 2.5); orbit.yaw -= orbit.yaw * k; orbit.pitch -= orbit.pitch * k; } }
  orbit.yaw = Math.atan2(Math.sin(orbit.yaw), Math.cos(orbit.yaw));
  if (C.cine && !WM) {
    // «кино»: камера стоит у обочины впереди и провожает машину телеобъективом, потом переставляется
    if (!cine || P.s > cine.s + 22 || P.s < cine.s - 260) { const cs = P.s + 80 + Math.random() * 60, tun = road.frame(cs, {}).tun, L = Math.random() < 0.5;
      cine = { s: cs, u: tun ? (L ? -7.6 : 11.6) : L ? -9.6 - Math.random() * 1.5 : 13 + Math.random() * 1.5, h: tun ? 0.7 + Math.random() * 2.5 : 0.6 + Math.random() * 4.5 }; }
    const cf = road.frame(cine.s, {});
    camera.position.set(cf.x + cf.rx * cine.u, cf.y + cine.h, cf.z + cf.rz * cine.u);
    camLook.set(x, y + 0.7, z); camera.lookAt(camLook);
    const d = camera.position.distanceTo(camLook), fovT = THREE.MathUtils.clamp(2 * Math.atan(4.2 / d) * 180 / Math.PI, 9, 55);
    camera.fov = snapCam ? fovT : camera.fov + (fovT - camera.fov) * (1 - Math.exp(-dt * 4)); camera.updateProjectionMatrix(); snapCam = false;
    shake = Math.max(0, shake - dt * 1.8);
    return;
  }
  const near = C.seat ? 0.03 : 0.1; if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  if (C.seat) {
    // от первого лица: камера закреплена в кузове (крен, тангаж, подвеска), обзор — поворот головы
    const S = SEAT[save.car]; car.updateMatrixWorld(true);
    camPos.set(S.side, S.y, S.z); car.localToWorld(camPos);
    const yw = orbit.yaw * 0.9, pt = -0.09 + orbit.pitch * 0.6;
    camLook.set(S.side + Math.sin(yw) * 10, S.y + Math.sin(pt) * 10, S.z + Math.cos(yw) * 10); car.localToWorld(camLook);
    V1.set(0, 1, 0).applyQuaternion(car.getWorldQuaternion(qTmp));
    camera.position.copy(camPos); camera.up.copy(V1); camera.lookAt(camLook); camera.up.set(0, 1, 0);
    snapCam = false;
  } else if (C.inside) {
    // вид из машины: камера жёстко на кузове, обзор — поворот головы
    const fx = Math.sin(carH), fz = Math.cos(carH);
    const cc = (C.key && car.userData.cams?.[C.key]) || (C.seat && car.userData.cams?.hood) || C, cz = cc.z, cy = cc.y, sd = cc.side ?? C.side ?? 0;   // точка камеры своя у каждой машины; sd: смещение влево
    camPos.set(x + fx * cz + Math.cos(carH) * sd, y + cy + f.grade * cz, z + fz * cz - Math.sin(carH) * sd);
    const lh = carH + orbit.yaw, lp = orbit.pitch * 0.6 - 0.04 + (C.tilt || 0);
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
    const dist = C.dist * (C.film ? Math.max(0.9, car.userData.len / 4.7) : 1) * orbit.zoom + sp * (C.film ? 0.6 : 1.4) + Math.max(0, pitch) * 1.5 + THREE.MathUtils.clamp(P.ax * 0.05, -0.35, 0.5), hgt = C.hgt + sp * 0.3;
    const la = (C.ahead || 8) * Math.max(0, 1 - Math.abs(orbit.yaw) * 1.5);
    V2.set(x + Math.sin(camH) * la, y + C.look, z + Math.cos(camH) * la);
    const want = V1.set(x + Math.sin(h) * dist * Math.cos(pitch * 0.8), Math.max(y + 0.5, y + hgt * (0.55 + 0.45 * orbit.zoom) + Math.sin(pitch) * dist * 0.8), z + Math.cos(h) * dist * Math.cos(pitch * 0.8));
    if (WM) want.y = Math.max(want.y, WM.height(want.x, want.z) + 0.7);
    const k = snapCam ? 1 : 1 - Math.exp(-dt * 9);
    camPos.lerp(want, k); camLook.lerp(V2, snapCam ? 1 : 1 - Math.exp(-dt * 12)); snapCam = false;
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    camera.rotation.z += -P.ay * 0.0018;
  }
  shake = Math.max(0, shake - dt * 1.8);
  const sh = (C.seat ? 0.3 : 1) * shake * 0.22 + (sp > 0.75 ? (sp - 0.75) * 0.05 : 0) + (input.hand ? Math.min(0.04, P.slideR * 0.2) : 0);   // дрожь камеры от заноса — только с зажатым ручником
  camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh;
  const fov = (C.inside ? Math.min(85, Math.max(38, C.fov * orbit.zoom ** 0.6)) : C.fov) + sp * 14 + (input.nitro && P.nitroOK && P.thr > 0.5 ? 6 : 0);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix();
}

// ---------- свет по биому ----------
const sunDir = new THREE.Vector3(); const WCOL = new THREE.Color();
const biomeW = (s, k) => { if (WM) return 0; const b = biomeAt(s, ORDER); return (b.a === k ? 1 - b.t : 0) + (b.b === k ? b.t : 0); };
// ---------- море у дороги: прозрачное мелководье (видно песок), бирюза → синева на глубине, волны, блики, пена у берега ----------
const SHALLOW = { tropics: 0x14c4c4, coast: 0x219a98, ocean: 0x1b9ab8, yas: 0x1ab8b4 };
const SEA_D = 2400, seaRT = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: true }), seaCam = new THREE.OrthographicCamera(-SEA_D / 2, SEA_D / 2, SEA_D / 2, -SEA_D / 2, 1, 801);
seaCam.up.set(0, 0, -1); const seaCap = { t: -99, x: 1e9, z: 1e9 }, seaHS = new THREE.Scene();
seaHS.overrideMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
const seaCC = new THREE.Color();
// высота земли вокруг игрока — снимок сверху (только рельеф, без деревьев и машин)
function seaDepthCapture(px, pz, t) {
  seaCap.t = t; seaCap.x = px; seaCap.z = pz;
  seaCam.position.set(px, 500, pz); seaCam.lookAt(px, 0, pz); seaCam.updateMatrixWorld(); seaCam.updateProjectionMatrix();
  const moved = []; for (const g of road.chunks.values()) for (const m of g.children) if (m.userData.ground) moved.push([m, g]);
  for (const [m] of moved) seaHS.add(m);
  const a = renderer.getClearAlpha(); renderer.getClearColor(seaCC); const rt = renderer.getRenderTarget();
  renderer.setRenderTarget(seaRT); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.render(seaHS, seaCam);
  renderer.setRenderTarget(rt); renderer.setClearColor(seaCC, a);
  for (const [m, g] of moved) g.add(m);
  const u = sea.material.uniforms; u.uDMat.value.multiplyMatrices(seaCam.projectionMatrix, seaCam.matrixWorldInverse);
}
function makeSeaMat() {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, tNorm: { value: null }, tDep: { value: null }, uDMat: { value: new THREE.Matrix4() }, uUseD: { value: 0 }, uSeaY: { value: SEA_Y },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) }, uSunI: { value: 1 }, uAmb: { value: new THREE.Color(0.5, 0.55, 0.6) }, uSky: { value: new THREE.Color(0xbfe2ea) },
      uDeep: { value: new THREE.Color(0x1c4a66) }, uShallow: { value: new THREE.Color(0x5ee6d2) } }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `#include <packing>
      uniform sampler2D tNorm, tDep; uniform mat4 uDMat; uniform float uT, uSunI, uUseD, uSeaY; uniform vec3 uSunDir, uSunC, uAmb, uSky, uDeep, uShallow;
      varying vec3 vW;
      #include <fog_pars_fragment>
      vec3 wv(vec2 p, float s, vec2 v) { return texture2D(tNorm, p * s + uT * v).xyz * 2.0 - 1.0; }
      void main() {
        vec3 V = cameraPosition - vW; float dist = length(V); V /= dist; vec2 p = vW.xz;
        // волны: четыре слоя разного масштаба и направления
        vec2 s = wv(p, 0.012, vec2(0.0036, 0.0027)).xy * 0.5 + wv(p, 0.037, vec2(-0.0041, 0.0062)).xy * 0.33 + wv(p, 0.093, vec2(0.0088, -0.0049)).xy * 0.22 + wv(p, 0.27, vec2(-0.013, -0.01)).xy * 0.13;
        float near = 1.0 - smoothstep(40.0, 1600.0, dist), amp = 0.06 + 0.24 * near;
        vec3 N = normalize(vec3(s.x * amp, 1.0, s.y * amp));
        // глубина: высота дна из снимка сверху
        float dp = uUseD > 0.5 ? 5.0 : 30.0;
        if (uUseD > 0.5) { vec4 c = uDMat * vec4(vW.x, uSeaY, vW.z, 1.0); vec2 uv = c.xy * 0.5 + 0.5;
          vec2 eu = min(uv, 1.0 - uv); float ek = smoothstep(0.0, 0.2, min(eu.x, eu.y));
          if (ek > 0.0) { float d = unpackRGBAToDepth(texture2D(tDep, uv)); float h = 500.0 - (1.0 + d * 800.0); dp = mix(5.0, d > 0.995 ? 5.0 : clamp(uSeaY - h, 0.0, 30.0), ek); } }
        float cosV = max(dot(N, V), 0.0), F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
        vec3 lit = uAmb + uSunC * uSunI * max(uSunDir.y, 0.0) * 0.6;
        // цвет толщи: у берега — светлая бирюза, на глубине — синева (поглощение света водой)
        float k = 1.0 - exp(-dp * 0.22);
        vec3 body = mix(uShallow, uDeep, k) * lit * 0.85;
        body += uShallow * uSunC * uSunI * 0.08 * pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0) * (0.6 + 0.4 * s.x);   // свет сквозь гребни
        // солнечные блики-каустики на мелком дне
        float ca = 1.0 - abs(wv(p, 0.21, vec2(0.02, 0.013)).x + wv(p, 0.33, vec2(-0.017, 0.021)).y) * 1.6;
        body += uSunC * uSunI * max(uSunDir.y, 0.0) * pow(max(ca, 0.0), 3.0) * 0.6 * (1.0 - smoothstep(0.3, 5.0, dp));
        // отражение неба: у горизонта — дымка, выше — синева
        vec3 R = reflect(-V, N); vec3 sky = mix(uSky * vec3(0.86, 0.95, 1.02), vec3(0.3, 0.55, 0.86) * (0.6 + 0.4 * uSunI), smoothstep(0.0, 0.3, R.y));
        vec3 col = mix(body, sky, F * 0.7);
        vec3 H = normalize(uSunDir + V); float nh = max(dot(N, H), 0.0);
        col += uSunC * uSunI * (pow(nh, 700.0) * 5.0 + pow(nh, 90.0) * 0.22) * step(0.0, uSunDir.y);
        // прибой: полосы пены набегают на берег
        float fn = wv(p, 0.4, vec2(0.01, 0.0)).x * 0.5 + 0.5;
        float surf = (1.0 - smoothstep(0.02, 0.7, dp)) * smoothstep(0.45, 0.85, fn + 0.35 * sin(uT * 1.1 - dp * 9.0));
        col = mix(col, lit * 0.95, surf * 0.8 * (uUseD));
        // прозрачность: на мелком сквозь воду видно дно
        float a = 1.0 - exp(-dp * 0.55) * 0.9; a = max(a, F * 0.6); a = max(a, surf * 0.8);
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
  });
  m.uniforms.tNorm.value = TEX.noiseN; if (TEX.noiseN) TEX.noiseN.wrapS = TEX.noiseN.wrapT = THREE.RepeatWrapping;
  m.uniforms.tDep.value = seaRT.texture;
  return m;
}
const SEA_TMP = new THREE.Color(), TUN_FOG = new THREE.Color(0x8a8072), TUN_SKY = new THREE.Color(0xfff1dc), TUN_GND = new THREE.Color(0x6a6258);
function lighting(dt, t) {
  const L = LAT(), f = PF(fr);
  const el = THREE.MathUtils.degToRad(L.sunEl), az = THREE.MathUtils.degToRad(L.sunAz);
  sunDir.setFromSphericalCoords(1, Math.PI / 2 - el, az);
  // в тоннеле темнее
  const tun = f.tun ? 1 : 0; lighting.tun = (lighting.tun || 0) + (tun - (lighting.tun || 0)) * (1 - Math.exp(-dt * 3));
  const dark = 1 - lighting.tun * 0.85;
  const lit = Math.max(0.05, Math.min(1, (L.sunEl + 4) / 10));
  sun.color.setHex(L.sunColor); sun.intensity = L.sunI * lit * dark;
  const px = f.x + f.rx * P.u, pz = f.z + f.rz * P.u;
  sun.position.set(px + sunDir.x * 200, f.y + Math.max(30, sunDir.y * 200), pz + sunDir.z * 200); sun.target.position.set(px, f.y, pz);
  hemi.color.setHex(L.hemiSky).lerp(TUN_SKY, lighting.tun); hemi.groundColor.setHex(L.hemiGround).lerp(TUN_GND, lighting.tun); hemi.intensity = THREE.MathUtils.lerp(L.hemiI, 1.6, lighting.tun);   // в тоннеле светят лампы
  scene.fog.color.setHex(L.fogColor).lerp(TUN_FOG, lighting.tun * 0.8); scene.fog.near = L.fogNear; scene.fog.far = L.fogFar;
  renderer.toneMappingExposure = L.exposure; bloom.strength = Math.max(L.bloom, 0.35 * lighting.tun);
  // ночь: окна, фонари, звёзды, фары
  const M = road.M; M.facade.emissiveIntensity = L.night * 0.75; for (const m of road.fm || []) m.emissiveIntensity = L.night * 0.85; for (const m of road.bm || []) m.emissiveIntensity = L.night; if (road.M.steel) road.M.steel.emissiveIntensity = L.night * 0.9; if (road.M.bridgeLit) road.M.bridgeLit.emissiveIntensity = L.night * 0.22; if (road.M.balc) road.M.balc.emissiveIntensity = L.night * 0.45; if (road.M.stInt) { road.M.stInt.emissiveIntensity = 0.55 + L.night * 0.45; road.M.stSign.emissiveIntensity = 0.35 + L.night * 0.6; } M.shop.emissiveIntensity = 0.1 + L.night * 0.85; M.hGlassLit.emissiveIntensity = L.night * 1.4 + (L.sunEl < 8 ? 0.15 : 0); WIND.value = t; M.lampOn.emissiveIntensity = L.night * 5; M.pool.opacity = L.night * (0.38 + L.wet * 0.22); LAMP.value = L.night * 1.2; NIGHT.value = L.night;
  M.road.userData.wet.value = L.wet; M.catEye.emissiveIntensity = M.catEyeY.emissiveIntensity = 0.08 + L.night * 0.45 + lighting.tun * 0.4;
  sky.position.copy(camera.position);
  const skyChanged = skySys.update({ sun: sunDir, ray: 0.75 + L.rayleigh * 0.2, mie: 0.5 + L.turbidity * 0.22, glow: Math.max(0.05, 1 - 0.65 * (biomeW(P.s, 'coast') + biomeW(P.s, 'savanna')) - 0.95 * L.rain), skyI: 1 - 0.5 * L.rain, night: L.night, cover: L.cover, cirrus: L.cirrus, fog: skyFog.setHex(L.fogColor), pollution: skyPol.setHex(L.pollution), dark, time: t });
  rain.visible = L.rain > 0.01 && (lighting.tun || 0) < 0.5; rain.material.uniforms.uO.value = L.rain * 0.55; rain.material.uniforms.uT.value = t % 1000; rain.position.set(camera.position.x, camera.position.y - 14, camera.position.z);
  snow.material.opacity = L.snow * 0.9; snow.position.set(camera.position.x, camera.position.y - 10, camera.position.z);
  if (L.snow > 0.01) { const p = snow.geometry.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) - dt * 4; if (y < 0) y += 40; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(t + i) * dt * 0.4); } p.needsUpdate = true; }
  // море рядом с побережьем
  const isSea = k => !!BIOMES[k]?.sea, nearSea = [0, 400, 900].some(d => { const q = biomeAt(P.s + d, ORDER); return isSea(q.a) || (isSea(q.b) && q.t > 0); });
  const SU = sea.material.uniforms;
  if (WM) { SU.uDeep.value.setHex(BIOMES[WM.key || 'world'].seaColor); SU.uShallow.value.copy(SU.uDeep.value); }
  else { const q = biomeAt(P.s, ORDER), ca = BIOMES[q.a].seaColor || 0x1c4a66, cb = BIOMES[q.b].seaColor || 0x1c4a66; SU.uDeep.value.setHex(ca).lerp(SEA_TMP.setHex(cb), q.t); SU.uShallow.value.setHex(SHALLOW[q.a] || 0x3f9a9a).lerp(SEA_TMP.setHex(SHALLOW[q.b] || 0x3f9a9a), q.t); }
  if (WM) ships.group.visible = false; else ships.update(dt, P.s, t);
  sea.visible = (nearSea && !WM) || !!WM?.sea; if (WM?.waterSync) WM.waterSync(t, sunDir, sun.color, sun.intensity, WCOL.copy(hemi.color).multiplyScalar(hemi.intensity * 0.42)); sea.position.set(px, SEA_Y, pz);
  if (sea.visible) {
    SU.uT.value = t; SU.uSunDir.value.copy(sunDir); SU.uSunC.value.copy(sun.color); SU.uSunI.value = sun.intensity / 3; SU.uAmb.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.42); SU.uSky.value.copy(scene.fog.color);
    SU.uUseD.value = WM ? 0 : 1;
    if (!WM && (t - seaCap.t > 2.5 || Math.hypot(px - seaCap.x, pz - seaCap.z) > 260)) seaDepthCapture(px, pz, t);
  }
  ring.visible = !WM?.noRing;
  if (WM?.isTrack && WM.ringS) { ring.position.set(WM.box.cx, -30, WM.box.cz); ring.scale.x = ring.scale.z = WM.ringS; ring.material.userData.clipZ.value = -1e9; } else if (WM) { ring.position.set(0, -30, 0); ring.scale.x = ring.scale.z = 1.9 * WHALF / 2560; ring.material.userData.clipZ.value = -WHALF + 300; } else { ring.position.set(px, f.y - 30, pz); ring.scale.x = ring.scale.z = 1; ring.material.userData.clipZ.value = -1e9; } const amp = WM?.isTrack ? WM.ringAmp ?? 0.7 : { city: 0.35, desert: 0.55, canyon: 0.9, mountains: 1.6, pass: 2.0, forest: 0.7, snow: 1.8, coast: 0.7, nightway: 0.5, steppe: 0.45, autumn: 0.9, rain: 0.8, cityday: 0.35, tropics: 0.6, ocean: 0.25, savanna: 0.5, volcano: 1.4 }[L.key] || 1;
  ringAmp += (amp - ringAmp) * (1 - Math.exp(-dt * 0.4)); ring.scale.y = ringAmp; ring.material.userData.haze.value.copy(scene.fog.color);
  // отражения: окружение из неба раз в несколько секунд
  const tunK = Math.round((lighting.tun || 0) * 4); if (t - envT > 3 || (skyChanged && t - envT > 0.5) || (tunK !== lighting.tunK && t - envT > 0.25)) { envT = t; lighting.tunK = tunK; updateEnv(L.night); }
  carEnv(car && car.parent === scene);
  { const G = GRADE[L.key] || GRADE.desert, k = 1 - Math.exp(-dt * 1.5), u = grade.uniforms, film = playing && CAMS[save.cam].film;
    // «Кино»: цвета спокойнее, как на видео с камеры; темнее углы, чуть заметнее зерно
    u.uSat.value += (G[0] * (film ? 0.8 : 1) - u.uSat.value) * k; u.uCon.value += (G[1] * (film ? 0.95 : 1) - u.uCon.value) * k;
    u.uVig.value += ((film ? 0.5 : 0.35) - u.uVig.value) * k; u.uGrain.value += ((film ? 0.032 : 0.02) - u.uGrain.value) * k; u.uTint.value.lerp(new THREE.Color(...G[2]), k); u.uTime.value = t % 100;
    { const sp = V1.copy(camera.position).addScaledVector(sunDir, 3000).project(camera), front = sp.z < 1 && Math.abs(sp.x) < 1.3 && Math.abs(sp.y) < 1.3 ? 1 : 0;
      u.uSun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5); u.uSunI.value += (front * Math.max(0, 1 - 0.55 * (biomeW(P.s, 'coast') + biomeW(P.s, 'savanna')) - L.rain) * (1 - L.night) * (1 - (lighting.tun || 0)) * (sunDir.y > -0.02 ? 1 : 0) - u.uSunI.value) * Math.min(1, dt * 6); }
    u.uStreak.value = 0.3 + L.night * 0.6 + (lighting.tun || 0) * 0.2;
    u.uBars.value += (cineBars() - u.uBars.value) * (1 - Math.exp(-dt * 3));
    u.uBlur.value += ((playing ? (film ? Math.min(1.8, Math.max(0, P.v / 36 - 0.35) * 1.25) : Math.max(0, P.v / 80 - 0.45) * 1.6) + (input.nitro && P.nitroOK && P.thr > 0.5 ? 0.6 : 0) : 0) - u.uBlur.value) * (1 - Math.exp(-dt * 4)); }
  if (L.key !== lastBiome && playing) { lastBiome = L.key; if (WM) banner(...(WM.title || ['Альпы · Шашкомания', 'Открытый мир · озеро, море, городок, курорт'])); else banner(BIOMES[L.key].name, 'Локация ' + (ORDER.indexOf(L.key) + 1) + ' из ' + ORDER.length); }
}

// ---------- фары игрока: прожекторы, видимые лучи в воздухе, ореолы ламп ----------
const HL = { spots: [], beams: [], glows: [], streaks: [], fan: null, on: 0, high: 0, flash: 0 };
const beamMat = new THREE.ShaderMaterial({
  uniforms: { uI: { value: 0 }, uCol: { value: new THREE.Color(0xfff0d8) } },
  vertexShader: 'varying float vT; varying vec3 vN, vV, vA; void main(){ vT = 1.0 - uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vA = normalize(normalMatrix * vec3(0.0, 0.0, 1.0)); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  // яркость ~ длина пути взгляда через конус: максимум сбоку, слабее при взгляде вдоль луча; у лампы — мягкое начало
  fragmentShader: 'uniform float uI; uniform vec3 uCol; varying float vT; varying vec3 vN, vV, vA; void main(){ vec3 v = normalize(vV); float e = pow(abs(dot(normalize(vN), v)), 2.0); float along = abs(dot(normalize(vA), v)); float a = uI * e * (1.0 - 0.85 * along * along) * pow(1.0 - vT, 2.0) * smoothstep(0.02, 0.3, vT); gl_FragColor = vec4(uCol * a, 1.0); }',
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
function buildHeadlights() {
  const hb = car.userData.headBox, y = hb ? (hb.min.y + hb.max.y) / 2 + 0.03 : 0.65, z = hb ? hb.max.z + 0.04 : car.userData.len / 2 - 0.1, xs = hb ? hb.max.x - 0.17 : 0.62;
  const cone = new THREE.ConeGeometry(2.6, 16, 24, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 8);
  for (const sx of [-1, 1]) {
    const sp = new THREE.SpotLight(0xfff1dc, 0, 140, 0.5, 0.65, 1.5); sp.position.set(sx * xs, y, z); sp.target.position.set(sx * 1.2, 0, 26); car.add(sp, sp.target); HL.spots.push(sp);
    const bm = new THREE.Mesh(cone, beamMat); bm.position.set(sx * xs, y, z); bm.rotation.set(0.05, sx * 0.03, 0); bm.renderOrder = 3; car.add(bm); HL.beams.push(bm);
    const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xfff3e0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    gl.position.set(sx * xs, y, z + 0.02); car.add(gl); HL.glows.push(gl);
    const st = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xcfe0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    st.position.copy(gl.position); st.scale.set(4.2, 0.12, 1); car.add(st); HL.streaks.push(st);
  }
  // световой след на асфальте — веер лучей от фар (сам прожектор даёт мягкий свет без резкого круга)
  const fan = new THREE.Mesh(FAN_GEO(), new THREE.MeshBasicMaterial({ map: beamFanTex(), color: 0xfff0d8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
  fan.scale.set(FAN_W, 1, FAN_L); fan.position.set(0, 0.05, z - 0.3); fan.renderOrder = 1; fan.frustumCulled = false; car.add(fan); HL.fan = fan;
  headL = HL.spots;
}
function updateHeadlights(dt, lit) {
  const m = save.lights; let want = m === 3 ? 0 : m === 0 ? (lit > 0.25 ? 1 : 0) : 1, high = m === 2 ? 1 : 0;
  // мигание дальним: две короткие вспышки
  let kk = 14; if (HL.flash > 0) { HL.flash -= dt; const t = 0.75 - HL.flash, f = HL.flash > 0 && (t % 0.375) < 0.2 ? 1 : 0; if (f) { want = 1; high = 1; } else if (save.lights !== 2) high = 0; kk = 40; }
  const k = 1 - Math.exp(-dt * kk); HL.on += (want - HL.on) * k; HL.high += (high - HL.high) * k;
  const on = HL.on, dark = Math.max(lit, 0.08);
  for (const sp of HL.spots) { sp.intensity = on * (260 + HL.high * 650); sp.angle = 0.44 - HL.high * 0.08; sp.penumbra = 1; sp.distance = 140 + HL.high * 120; }
  if (HL.fan) { HL.fan.material.opacity = on * dark * (0.7 + HL.high * 0.25); HL.fan.scale.z = FAN_L * (1 + HL.high * 0.6); }
  HL.spots.forEach((sp, i) => sp.target.position.set((i ? 1 : -1) * 1.8, 0.35 + HL.high * 0.6, 34 + HL.high * 50));   // почти горизонтально: след на асфальте — вытянутый веер, а не круг
  beamMat.uniforms.uI.value = on * dark * (0.07 + HL.high * 0.05);
  for (const b of HL.beams) { b.rotation.x = 0.05 - HL.high * 0.04; b.scale.set(1 - HL.high * 0.25, 1 - HL.high * 0.25, 1 + HL.high * 0.9); }
  // ореол и блик видны только спереди (сзади их закрывает кузов, а широкий блик торчал бы по бокам)
  const front = THREE.MathUtils.smoothstep(car.worldToLocal(V1.copy(camera.position)).z, 1.6, 4);
  for (const g of HL.glows) { g.material.opacity = (0.25 + on * 0.55) * (0.3 + front * 0.7); const sc = 0.3 + on * (0.3 + dark * 0.35 + HL.high * 0.2); g.scale.set(sc, sc, 1); }
  for (const st of HL.streaks) st.material.opacity = on * dark * front * (0.3 + HL.high * 0.3);
  if (car.userData.head) car.userData.head.emissiveIntensity = 1.2 + on * 7;
  $('btn-lights').classList.toggle('on', want > 0);
}

// ---------- машина игрока ----------
const brakeGlow = [], WP = new THREE.Vector3(), WV = new THREE.Vector3();
// ---------- «прыжок» Maybach (E-Active Body Control): кузов ритмично качается на активной подвеске ----------
const bounce = { on: false, t: 0, amp: 0, y: 0, pitch: 0 };
function toggleBounce() {
  if (!CARS[save.car]?.bounce) return;
  bounce.on = !bounce.on; if (bounce.on) bounce.t = 0; if (playing) toast(bounce.on ? 'Подвеска: прыжок' : 'Подвеска: обычная');
  for (const id of ['btn-bounce', 'btn-bounce2']) $(id).classList.toggle('on', bounce.on);
}
function updateBounce(dt) {
  if (bounce.on && (bounce.t += dt) > 6.5) toggleBounce();   // серия из ~10 подпрыгиваний, потом сама останавливается
  bounce.amp += ((bounce.on ? 1 : 0) - bounce.amp) * Math.min(1, dt * (bounce.on ? 4 : 2.5));
  const w = Math.PI * 2 * 1.55 * bounce.t, a = bounce.amp;
  // вверх-вниз с упругим «подбросом»; перёд и зад чуть в противофазе, как у настоящей подвески
  bounce.y = a * (0.075 * Math.max(0, Math.sin(w)) ** 1.4 - 0.02 * Math.max(0, -Math.sin(w)));
  bounce.pitch = a * 0.022 * Math.sin(w + Math.PI / 2);
  const b = car?.userData.body; if (b) b.position.y = bounce.y;
}
function placePlayer(dt) {
  const f = PF(fr), h = f.h + P.psi + P.crashSpin;
  // в открытом мире наклон по земле сглажен (сетка рельефа из треугольников по 6 м)
  const kg = 1 - Math.exp(-dt * 12); placePlayer.g = WM ? (placePlayer.g ?? f.grade) + (f.grade - (placePlayer.g ?? f.grade)) * kg : f.grade; placePlayer.r = WM ? (placePlayer.r ?? f.roll) + (f.roll - (placePlayer.r ?? f.roll)) * kg : 0;
  car.position.set(f.x + f.rx * P.u, f.y + 0.02, f.z + f.rz * P.u);
  car.rotation.set(-Math.atan(placePlayer.g) + (P.fly ? P.fly.pitch : 0), h, (P.fly ? P.fly.roll : 0) + placePlayer.r);
  if (P.fly) flyPose(car, P.fly, car.userData.hgt || 1.3);
  // крен в повороте и клевок/приседание от ускорений (подвеска)
  const b = car.userData.body, kk = 1 - Math.exp(-dt * 7);
  b.rotation.z += (Math.max(-0.065, Math.min(0.065, P.ay * 0.006)) - b.rotation.z) * kk;
  b.rotation.x += (Math.max(-0.045, Math.min(0.035, -P.ax * 0.004)) + bounce.pitch - b.rotation.x) * Math.max(kk, bounce.amp > 0.01 ? 0.5 : 0);
  const R = car.userData.R;
  for (const w of car.userData.wheels) {
    const k = w.front ? 1 : P.lock > 0.5 ? 0 : 1 + P.spin * 0.8;
    // на скорости реальный шаг поворота за кадр больше угла между спицами — глаз видит «стоящее» колесо.
    // Ограничиваем видимый шаг и накрываем диск размытием, как на видео с выдержкой.
    const dA = P.vx * dt / R * k;
    w.spin.rotation.x += Math.sign(dA) * Math.min(Math.abs(dA), 0.32);
    if (w.front) w.m.rotation.y = P.steer;
  }
  if (car.userData.blurMat) car.userData.blurMat.opacity = P.lock > 0.5 ? 0 : Math.min(0.92, Math.max(0, (Math.abs(P.vx) * (1 + P.spin * 0.8) - 7) / 14));
  // фонари: габариты всегда, стоп-сигнал ярко; ночью и в тоннеле фары светят
  const lit = Math.max(curL.night, lighting.tun || 0), braking = (P.brk > 0.1 && P.vx > 0.5) || input.hand;
  car.userData.brake.emissiveIntensity = braking ? 10 : 1.6 + lit * 2;
  for (const g of brakeGlow) g.material.opacity = braking ? 0.9 : 0.12 + lit * 0.35;
  updateHeadlights(dt, lit);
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
const uiCache = {}; let mapF = 0;
const setT = (id, v) => { const k = 't' + id; if (uiCache[k] !== v) { uiCache[k] = v; $(id).textContent = v; } };
const setC = (id, c, on) => { const k = 'c' + id + c; if (uiCache[k] !== on) { uiCache[k] = on; $(id).classList.toggle(c, on); } };
const setW = (id, w) => { const k = 'w' + id; if (uiCache[k] !== w) { uiCache[k] = w; $(id).style.width = w; } };
let needle = 0;
// спидометр в духе Forza Horizon 5. Неподвижная шкала рисуется один раз в отдельный холст;
// каждый кадр — только стрелка, передача и цифры, без shadowBlur (размытие в canvas очень медленное в Safari)
const TAC = { W: 440, c: 220, cy: 206, R: 186, a0: Math.PI * 0.7, sw: Math.PI * 1.6, max: 8000, red: 6800, base: null, key: '' };
const tacAng = r => TAC.a0 + TAC.sw * Math.min(1, Math.max(0, r) / TAC.max);
function tachoBase() {
  const cv = document.createElement('canvas'); cv.width = cv.height = TAC.W; const g = cv.getContext('2d'), { c, cy, R, a0, sw, max, red } = TAC;
  g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowBlur = 6; g.lineCap = 'round';
  g.beginPath(); g.arc(c, cy, R, a0, tacAng(red)); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2.5; g.stroke();
  g.beginPath(); g.arc(c, cy, R + 2, tacAng(red), a0 + sw); g.strokeStyle = '#ff2d55'; g.lineWidth = 6; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 26px Barlow, sans-serif';
  for (let r = 0; r <= max; r += 500) {
    const a = tacAng(r), cs = Math.cos(a), sn = Math.sin(a), maj = r % 1000 === 0, L = maj ? 10 : 5, rz = r >= red;
    g.beginPath(); g.moveTo(c + cs * (R - 4), cy + sn * (R - 4)); g.lineTo(c + cs * (R - 4 - L), cy + sn * (R - 4 - L));
    g.strokeStyle = rz ? '#ff2d55' : maj ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.35)'; g.lineWidth = maj ? 2.5 : 1.5; g.stroke();
    if (maj) { g.fillStyle = rz ? '#ff2d55' : 'rgba(255,255,255,0.85)'; g.fillText(r / 1000, c + cs * (R - 34), cy + sn * (R - 34)); }
  }
  g.beginPath(); g.arc(c, cy, 40, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 2; g.stroke();
  g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = '600 italic 26px "Barlow Condensed", sans-serif'; g.fillText('КМ/Ч', c + 60, cy + 2);
  g.shadowBlur = 0; g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(c - 80, 418, 160, 4);
  return cv;
}
function drawTacho() {
  const g = tc, { W, c, cy, R, red } = TAC;
  const rpm = playing ? P.rpm : 900; needle += (rpm - needle) * 0.35;
  const v = Math.min(999, Math.round(P.v * 3.6)), gear = !playing ? 'N' : P.vx < -0.3 ? 'R' : String(P.gear);
  const tcs = playing && (Math.abs(P.slideR || 0) > 0.15), abs = playing && input.down && P.v > 3;
  const key = `${Math.round(needle / 25)}|${v}|${gear}|${Math.round(P.nitro * 80)}|${+tcs}${+abs}`;
  if (key === TAC.key) return; TAC.key = key;   // ничего не изменилось — не перерисовываем
  if (!TAC.base) TAC.base = tachoBase();
  g.clearRect(0, 0, W, W); g.drawImage(TAC.base, 0, 0);
  g.lineCap = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
  // стрелка: тёмная подложка вместо размытой тени
  const na = tacAng(needle), nx = Math.cos(na), ny = Math.sin(na), hot = needle > red;
  const seg = (w, col) => { g.beginPath(); g.moveTo(c + nx * (R - 46), cy + ny * (R - 46)); g.lineTo(c + nx * (R + 8), cy + ny * (R + 8)); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
  seg(11, 'rgba(0,0,0,0.45)'); seg(7, hot ? '#ff2d55' : '#ffffff');
  g.fillStyle = '#fff'; g.font = '600 italic 58px "Barlow Condensed", sans-serif'; g.fillText(gear, c, cy + 2);
  g.font = '700 15px Barlow, sans-serif'; g.textAlign = 'right';
  [['ABS', abs], ['TCS', tcs], ['ESP', false]].forEach(([t, on], i) => { g.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.32)'; g.fillText(t, c - 62, cy - 20 + i * 20); });
  // скорость: три цифры, ведущие нули приглушены; тень — та же цифра со сдвигом
  const str = String(v).padStart(3, '0'), lead = 3 - String(v).length;
  g.font = '500 italic 112px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  for (let i = 0; i < 3; i++) { const x = c + (i - 1) * 54; g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillText(str[i], x + 2, 407); g.fillStyle = i < lead ? 'rgba(255,255,255,0.22)' : '#ffffff'; g.fillText(str[i], x, 404); }
  g.fillStyle = '#fff'; g.fillRect(c - 80, 418, 160 * P.nitro, 4);
  setT('speed', v);
}
function drawMap() {
  const g = mc, W = 300, c = W / 2, sc = WM ? 0.3 : 0.42, f0 = PF({}), h0 = f0.h + P.psi, px = f0.x + f0.rx * P.u, pz = f0.z + f0.rz * P.u, cy = W * 0.62;
  const cs = Math.cos(h0), sn = Math.sin(h0);
  // мир → карта: вперёд — вверх
  const to = (x, z) => { const dx = x - px, dz = z - pz, fw = dx * sn + dz * cs, rt = -(dx * cs - dz * sn); return [c + rt * sc, cy - fw * sc]; };
  g.clearRect(0, 0, W, W); g.save(); g.beginPath(); g.arc(c, c, c - 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = 'rgba(14,15,20,0.5)'; g.fillRect(0, 0, W, W);
  if (WM) {
    // карта мира: дороги, пристань, друг
    g.lineJoin = 'round';
    for (const [col, w] of [['rgba(255,255,255,0.22)', 22 * sc * 2], ['rgba(210,214,224,0.85)', 4]]) for (const L of WM.lines) {
      g.beginPath(); const p = L.pts; for (let i = 0; i < p.length; i += 2) { const [x, y] = to(p[i], p[i + 1]); i ? g.lineTo(x, y) : g.moveTo(x, y); } if (L.closed) g.closePath(); g.strokeStyle = col; g.lineWidth = w; g.stroke(); }
    if (WM.lake) { const L = WM.lake; g.beginPath(); for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2, r = 1 + 0.035 * Math.sin(3 * a + 1) + 0.02 * Math.sin(7 * a + 2), [x, y] = to(L.x + Math.cos(a) * L.ax * r, L.z + Math.sin(a) * L.az * r); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.fillStyle = 'rgba(60,170,200,0.55)'; g.fill(); }
    { const m = WM.marina, [x, y] = to(m.x, m.z); g.fillStyle = 'rgba(255,90,40,0.9)'; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill(); }
    mapFriends(R => { if (!R.w || R.w !== wkey()) return null; const [x, y] = to(-R.u, R.s); return [g, x, y, 9]; });
  } else {
  const line = (u, col, w) => { g.beginPath(); for (let s = P.s - 220; s < P.s + 520; s += 8) { const f = road.frame(s, fr2); const [x, y] = to(f.x + f.rx * u, f.z + f.rz * u); s === P.s - 220 ? g.moveTo(x, y) : g.lineTo(x, y); } g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); };
  line(1.75, 'rgba(255,255,255,0.22)', 22 * sc * 2.2); line(1.75, 'rgba(210,214,224,0.85)', 4);
  for (const t of traffic.cars) { const f = road.frame(t.s, fr2), [x, y] = to(f.x + f.rx * t.u, f.z + f.rz * t.u); g.fillStyle = t.dir < 0 ? '#ffcf3a' : '#ffffff'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
  mapFriends(R => { if (R.w || Math.abs(R.s - P.s) >= 600) return null; const f = road.frame(R.s, fr2), [x, y] = to(f.x + f.rx * R.u, f.z + f.rz * R.u); return [g, x, y, 9]; });
  }
  g.restore();
  // игрок — стрелка
  g.save(); g.translate(c, cy); g.beginPath(); g.moveTo(0, -16); g.lineTo(11, 12); g.lineTo(0, 6); g.lineTo(-11, 12); g.closePath(); g.fillStyle = TH.a; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); g.restore();
}
const fr2 = {};

// ---------- цикл ----------
const clock = new THREE.Clock(); let t = 0;
function frame() {
  requestAnimationFrame(frame);
  const rdt = Math.min(clock.getDelta(), 0.05);
  slowT = Math.max(0, slowT - rdt); timeScale += ((slowT > 0 ? 0.3 : 1) - timeScale) * Math.min(1, rdt * (slowT > 0 ? 14 : 3));
  const dt = rdt * timeScale; t += rdt;
  if (!road) return;
  curL = LAT();
  if (playing && !paused) {
    if (drag) dragStep(dt); else { if (lap?.cd > 0) raceHold(); else { physics(dt); if (lap) lapStep(dt); } if (!WM) { trafficStep(dt); contacts(dt); netHits(dt); } remoteContact(); if (playing) scoring(dt); } if (WM) run.odo = (run.odo || 0) + P.v * dt;
    if (NPC_HEAD.mat) { const hn = Math.max(curL.night, lighting.tun || 0); NPC_HEAD.mat.opacity = hn * 0.7; NPC_HEAD.halo.opacity = hn * 0.14; NPC_HEAD.beam.uniforms.uO.value = hn * 0.035; } if (NPC_HEAD.pool) NPC_HEAD.pool.opacity = Math.max(curL.night, lighting.tun || 0) * 0.42;
    if (!P.crashed) for (const c of traffic.cars) if (!c.passed && c.s < P.s - 30) c.passed = true;
    if (WM) WM.update(dt, t, -P.u, P.s, P); else road.update(P.s); updateBounce(dt); placePlayer(dt); updateCamera(dt); lighting(dt, t); if (window.__sm && window.__sm.dbgCam) window.__sm.dbgCam(camera, car);
    // интерфейс: в DOM пишем только изменившееся (каждая запись — пересчёт стилей, на iPad это заметно)
    setT('score', fmt(run.score)); setT('dist', ((WM ? run.odo : P.s - run.s0) / 1000).toFixed(1));
    setT('mult', '×' + run.mult);
    { const on = run.dr > 1; setC('drl', 'on', on); if (on) setT('drl-p', fmt(run.dr * run.mult)); } setC('mult', 'hot', run.mult >= 5);
    setC('chain', 'on', run.combo > 0); setT('chain-pts', fmt(run.chainPts)); setW('chain-t', Math.round(Math.max(0, run.comboT / 3.5 * 100)) + '%');
    drawTacho(); if ((mapF = (mapF + 1) % 2) === 0) drawMap();   // мини-карта — через кадр
    if ((bannerT -= dt) <= 0) $('banner').classList.remove('show');
    audio.update(P, !P.crashed, rdt); fire.update(dt, P, !P.crashed);
  } else if (mapOpen && WM) {
    WM.update(rdt, t, -P.u, P.s, null); mapCam(); lighting(dt, t); mapCam(); scene.fog.near = 4500; scene.fog.far = 16000; drawWorldMap();
  } else if (!playing && (!$('trkm').hidden || !$('tked').hidden)) {
    // меню трасс и конструктор: своя 3D-сцена с трассой, камера облетает её или слушается пальцев
    tvNow = true; tv.idle = (tv.idle || 0) + rdt; tv.auto = !$('trkm').hidden && tv.idle > 3 && !tvG.drag ? 0.045 : 0;
    tv.update(rdt, innerWidth, innerHeight); audio.update(null, false);
    renderer.toneMappingExposure = 1; bloom.strength = 0.1; grade.uniforms.uSunI.value = 0; grade.uniforms.uTint.value.setRGB(1, 1, 1); grade.uniforms.uBlur.value = 0; grade.uniforms.uBars.value = 0; if (grade.uniforms.uStreak) grade.uniforms.uStreak.value = 0;
  } else if (picking) {
    pickDrive(dt); trafficStep(dt);
    if (NPC_HEAD.mat) { const hn = Math.max(curL.night, lighting.tun || 0); NPC_HEAD.mat.opacity = hn * 0.7; NPC_HEAD.halo.opacity = hn * 0.14; NPC_HEAD.beam.uniforms.uO.value = hn * 0.035; } if (NPC_HEAD.pool) NPC_HEAD.pool.opacity = Math.max(curL.night, lighting.tun || 0) * 0.42;
    road.update(P.s); updateBounce(dt); placePlayer(dt); pickCam(dt); lighting(dt, t); audio.update(null, false);
  } else if (wreck > 0 && !playing) {
    // авария: замедленная съёмка, камера медленно облетает машину
    wreck -= rdt; physics(dt); trafficStep(dt); contacts(dt); netHits(dt); road.update(P.s); updateBounce(dt); placePlayer(dt);
    wreckCam.a += rdt * 0.35; const cp = car.position;
    camera.position.set(cp.x + Math.sin(wreckCam.a) * 7.5, cp.y + 1.6, cp.z + Math.cos(wreckCam.a) * 7.5); camera.lookAt(cp.x, cp.y + 0.6, cp.z);
    camera.fov = 42; camera.updateProjectionMatrix(); lighting(dt, t); audio.update(null, false);
  } else if (!playing && $('over').hidden) {
    // меню: машина в гараже на поворотном подиуме; трасса тем временем подгружается у точки старта
    inGarage = true;
    P.v = P.vx = P.vy = P.psi = P.ax = P.ay = P.r = P.slideR = P.slideF = P.spin = P.lock = P.brk = 0; P.u = 5.25; P.steer = 0; if (worldReady) road.update(P.s); updateBounce(dt); placePlayer(dt);
    showroom.idle += dt; if (!showroom.drag && showroom.idle > 3 && !tuning) showroom.yaw += dt * 0.22;
    garage.yaw = showroom.yaw; garage.place(car); updateBounce(dt); car.userData.body.rotation.x = bounce.pitch;
    if (!tuning) {
      const a = 0.62, d = 7.4, cp = Math.cos(showroom.pitch), wide = camera.aspect > 1.2;
      camera.position.set(Math.sin(a) * d * cp, 1.05 + Math.sin(showroom.pitch) * d, Math.cos(a) * d * cp);
      camera.lookAt(0, wide ? -0.2 : 0.2, 0);
      camera.fov = 44; camera.updateProjectionMatrix();
    }
    lighting(dt, t); audio.update(null, false);
    renderer.toneMappingExposure = 0.92; bloom.strength = 0.22; grade.uniforms.uSunI.value = 0; grade.uniforms.uTint.value.setRGB(1, 1, 1); grade.uniforms.uBlur.value = 0;
    for (const o of HL.spots) o.intensity = 0; for (const o of [...HL.beams, ...HL.glows, ...HL.streaks, ...brakeGlow]) o.visible = false;
  } else audio.update(null, false);
  if (!inGarage && HL.beams[0] && !HL.beams[0].visible) for (const o of [...HL.beams, ...HL.glows, ...HL.streaks, ...brakeGlow]) o.visible = true;
  // хост: друг едет, а я в меню или на паузе — поток вокруг друга всё равно живёт
  if (!tTick && worldReady && hostMore()) traffic.update(rdt, null, BIOMES[curL.key].traffic, curL.night, hostMore());
  tTick = false; netTick(rdt); remoteUpdate(dt);
  const FRN = playing && mp.live ? friends().filter(R => wkey() === (R.w || 0)).sort((a, b) => Math.abs(a.s - P.s) - Math.abs(b.s - P.s))[0] : null;   // в табличке — ближайший друг
  if (FRN) { const R = FRN; $('fr').hidden = false; $('fr').style.setProperty('--fc', FR_COL[R.col]); const d = Math.round(R.s - P.s); setT('fr-d', WM ? Math.round(Math.hypot(R.s - P.s, R.u - P.u)) + ' м' : (d >= 0 ? '+' : '−') + Math.abs(d) + ' м'); setT('fr-s', fmt(R.score)); setC('fr', 'crash', R.crashed); }
  else if (!$('fr').hidden) $('fr').hidden = true;
  tuner.update(dt);   // петли капота/дверей доезжают и вне гаража; камера — только в режиме тюнинга
  renderPass.scene = tvNow ? tv.scene : inGarage ? garage.scene : scene; renderPass.camera = tvNow ? tv.camera : camera; inGarage = false; tvNow = false;
  composer.render();
}

// дальние горы: настоящий рельеф Западного Тянь-Шаня (полярная сетка вокруг игрока, см. js/dem.js)
function farMountains() {
  const { na, nr, r0, r1 } = DEM, raw = Uint8Array.from(atob(DEM.data), c => c.charCodeAt(0)), H = new Uint16Array(raw.buffer);
  const pos = [], col = [], uv = [], idx = [], c = new THREE.Color(), rock = new THREE.Color(0x8a8278), grass = new THREE.Color(0x5d6a3c), snowC = new THREE.Color(0xf2f5fa);
  const hAt = (i, j) => H[i * na + ((j + na) % na)] / 20 - 50;
  for (let i = 0; i < nr; i++) {
    const r = r0 * Math.pow(r1 / r0, i / (nr - 1)), fade = Math.min(1, i / (nr * 0.25));
    for (let j = 0; j <= na; j++) {
      const a = j / na * Math.PI * 2, h = hAt(i, j) * fade - 20 * (1 - fade);
      pos.push(Math.sin(a) * r, h, -Math.cos(a) * r); uv.push(j / na * 60, i / nr * 12);
      const sl = Math.abs(hAt(i, j + 1) - hAt(i, j - 1)) / (2 * r * Math.PI * 2 / na) + Math.abs(hAt(Math.min(nr - 1, i + 1), j) - hAt(Math.max(0, i - 1), j)) / (r * 0.05);
      c.copy(grass).lerp(rock, Math.min(1, 0.3 + sl * 1.5 + h / 120)).lerp(snowC, Math.min(1, Math.max(0, (h - 150) / 50) * (sl < 0.9 ? 1 : 0.4)));
      col.push(c.r, c.g, c.b);
      if (i && j < na) { const a0 = (i - 1) * (na + 1) + j, b0 = i * (na + 1) + j; idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: false, map: PHOTO.rocks_d || null, normalMap: PHOTO.rocks_n || null, side: THREE.DoubleSide });
  const haze = { value: new THREE.Color() }, clipZ = { value: -1e9 }; m.userData.haze = haze; m.userData.clipZ = clipZ;
  m.onBeforeCompile = sh => {
    sh.uniforms.uHaze = haze; sh.uniforms.uClipZ = clipZ;
    sh.vertexShader = 'varying float vDist; varying float vWZ;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vDist = length(mvPosition.xyz); vWZ = (modelMatrix * vec4(transformed, 1.0)).z;');
    sh.fragmentShader = 'uniform vec3 uHaze; uniform float uClipZ; varying float vDist; varying float vWZ;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = vColor * mix(vec3(1.0), diffuseColor.rgb * 2.2, 0.5);')
      .replace('#include <color_fragment>', '')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, clamp(1.0 - exp(-vDist / 2600.0), 0.0, 0.88));');
  };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
}

// ---------- машины игрока: сборка один раз, переключение в гараже, цвет кузова ----------
const CARS = {
  porsche: { name: 'Porsche 911 GT3', sub: '992 · оппозитная 6 · 510 л.с. · 0–100 за 3,4 с', url: 'models/porsche.glb', build: () => buildPorsche('porsche') },
  bmw: { name: 'BMW M3 Competition', sub: 'G80 · рядная 6 Twin-Turbo · 510 л.с.', url: 'models/bmw.glb', build: () => buildBMW('bmw') },
  m6: { name: 'BMW M6 Coupé', sub: 'F13 · 4.4 V8 Twin-Turbo · 560 л.с.', url: 'models/m6.glb', build: () => buildM6('m6') },
  m5: { name: 'BMW M5', sub: 'G90 · 4.4 V8 + электро · 727 л.с. · 2025', url: 'models/m5.glb', build: () => buildM5('m5') },
  m5cs: { name: 'BMW M5 CS', sub: 'F90 · 4.4 V8 Twin-Turbo · 635 л.с.', url: 'models/m5cs.glb', build: () => buildM5CS('m5cs') },
  maybach: { name: 'Mercedes-Maybach GLS 600', sub: 'V8 Biturbo · 558 л.с. · E-Active Body Control', url: 'models/maybach.glb', build: () => buildMaybach('maybach'), bounce: true },
  g63: { name: 'Mercedes-AMG G 63', sub: '4.0 V8 Biturbo · 585 л.с. · 2025', url: 'models/g63.glb', build: () => buildG63('g63') },
  smaybach: { name: 'Mercedes-Maybach S 680', sub: 'S-Class · V12 Biturbo · 612 л.с.', url: 'models/smaybach.glb', build: () => buildSMaybach('smaybach') },
  e63: { name: 'Brabus 800 (E 63 S)', sub: 'E 63 S AMG · V8 Biturbo · 800 л.с.', url: 'models/e63.glb', build: () => buildE63('e63') },
  brabus: { name: 'AMG S 63 Coupé', sub: 'Mercedes-AMG · V8 Biturbo · 612 л.с.', url: 'models/brabus.glb', build: () => buildBrabus('brabus') },
  bentayga: { name: 'Bentley Bentayga V8', sub: '4.0 V8 Twin-Turbo · 550 л.с.', url: 'models/bentayga.glb', build: () => buildBentayga('bentayga') },
  gle: { name: 'Mercedes-AMG GLE 63 S Coupé', sub: '4.0 V8 Biturbo · 612 л.с. · 2022', url: 'models/gle.glb', build: () => buildGLE('gle') },
  x7: { name: 'BMW X7 M60i', sub: '4.4 V8 Twin-Turbo · 530 л.с.', url: 'models/x7.glb', build: () => buildX7('x7') },
  sf90: { name: 'Ferrari SF90 Spider', sub: '4.0 V8 Twin-Turbo + 3 электромотора · 1000 л.с. · 0–100 за 2,5 с', url: 'models/sf90.glb', build: () => buildSF90('sf90') },
  f812: { name: 'Ferrari 812 Competizione', sub: '6.5 V12 атмосферный · 830 л.с. · 0–100 за 2,85 с', url: 'models/f812.glb', build: () => buildF812('f812') },
  vantage: { name: 'Aston Martin Vantage 59 AMR', sub: '4.0 V8 Twin-Turbo · 510 л.с. · механика · 2020', url: 'models/vantage.glb', build: () => buildVantage('vantage') },
  cayenne: { name: 'Porsche Cayenne Turbo GT', sub: '4.0 V8 Twin-Turbo · 640 л.с. · 0–100 за 3,3 с · 2022', url: 'models/cayenne.glb', build: () => buildCayenne('cayenne') },
  dbx: { name: 'Aston Martin DBX707', sub: '4.0 V8 Twin-Turbo · 707 л.с. · 0–100 за 3,3 с · 2023', url: 'models/dbx.glb', build: () => buildDBX('dbx') },
  urus: { name: 'Lamborghini Urus SE', sub: 'V8 Twin-Turbo + электромотор · 800 л.с. · 2025', url: 'models/urus.glb', build: () => buildUrus('urus') },
  sterrato: { name: 'Lamborghini Huracán Sterrato', sub: '5.2 V10 · 610 л.с. · внедорожный суперкар · 2024', url: 'models/sterrato.glb', build: () => buildSterrato('sterrato') },
  m4csl: { name: 'BMW M4 CSL', sub: '3.0 рядная шестёрка · 550 л.с. · −100 кг · 2023', url: 'models/m4csl.glb', build: () => buildM4CSL('m4csl') },
  puro: { name: 'Ferrari Purosangue', sub: '6.5 V12 атмосферный · 725 л.с. · 2023', url: 'models/puro.glb', build: () => buildPuro('puro') },
  rr: { name: 'Range Rover', sub: '4.4 V8 Twin-Turbo · 530 л.с. · 2027', url: 'models/rr.glb', build: () => buildRR('rr') },
  batur: { name: 'Bentley Mulliner Batur', sub: 'W12 Twin-Turbo · 740 л.с. · всего 18 штук', url: 'models/batur.glb', build: () => buildBatur('batur') },
};
const DEF_CAR = 'porsche';   // машина по умолчанию (самая лёгкая модель)
const PAINTS = ['orig', '#f2f2ee', '#0b0c0f', '#7c8590', '#b5101b', '#ff6a12', '#e8c21a', '#1f6b3a', '#1d4fbf', '#5b2a86'];
const carCache = {};
// память: каждая машина — десятки текстур 1024² в видеопамяти; раньше все пролистанные в гараже машины оставались там навсегда
// (после 8–10 машин iPad начинал задыхаться и лагать). Держим только текущую и предыдущую, остальные выгружаем.
const recentCars = [];
function releaseCars(keep) {
  const prot = new Set([keep, save.car, ...[...remotes.values()].map(R => R.car)]);
  const i = recentCars.indexOf(keep); if (i >= 0) recentCars.splice(i, 1); recentCars.unshift(keep);
  for (let k = recentCars.length - 1; k >= 2; k--) { const id = recentCars[k]; if (prot.has(id)) continue; recentCars.splice(k, 1); freeCar(id); }
}
function freeCar(id) {
  const src = MODELS.get(id); if (!src || !CARS[id]) return;
  const c = carCache[id]; if (c === car) return;
  if (c?.parent) c.parent.remove(c); delete carCache[id];
  const texs = new Set(), mats = new Set();
  const grab = o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { mats.add(m); for (const k in m) if (m[k]?.isTexture) texs.add(m[k]); } };
  src.traverse(o => { if (o.isMesh) { o.geometry.dispose(); grab(o); } });
  const own = new Set(texs); c?.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) mats.add(m); });
  for (const t of own) t.dispose(); for (const m of mats) m.dispose();
  MODELS.delete(id);
}
// Где ставить камеры «Капот» и «Бампер» у конкретной машины: лучами сверху меряем профиль кузова
// по продольной линии, находим капот и основание лобового стекла (там профиль резко идёт вверх).
function carCams(c) {
  c.updateMatrixWorld(true);
  const meshes = []; c.traverseVisible(o => { if (o.isMesh && !o.isSprite && o.material && o.material.blending !== THREE.AdditiveBlending && !o.material.isShaderMaterial) meshes.push(o); });
  const rc = new THREE.Raycaster(), dn = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
  const box = new THREE.Box3(); for (const m of meshes) box.expandByObject(m, true);
  const top = (x, z) => { o.set(x, box.max.y + 1, z); rc.set(o, dn); const h = rc.intersectObjects(meshes, false)[0]; return h ? h.point.y : -1; };
  const zF = box.max.z, prof = [];
  for (let z = zF - 0.05; z > box.min.z * 0.2; z -= 0.05) prof.push({ z, y: Math.max(top(0.32, z), top(-0.32, z)) });   // в стороне от эмблемы и «гребня» капота
  // крыша — максимум профиля; от её начала идём вперёд по лобовому стеклу, пока профиль круто падает: там основание стекла
  let k = -1, best = 0;   // середина лобового стекла — самый крутой подъём в передней половине (нос не считаем)
  for (let j = 4; j < prof.length; j++) { if (prof[j].z > zF * 0.6 || prof[j].z < 0 || prof[j - 4].y < 0) continue; const d = prof[j].y - prof[j - 4].y; if (d > best) { best = d; k = j; } }
  if (k < 0) k = Math.floor(prof.length / 2);
  while (k > 4 && prof[k - 4].y >= 0 && prof[k].y - prof[k - 4].y > 0.06) k--;   // впереди на 20 см ещё есть спуск больше 6 см
  const base = prof[k], hood = prof[Math.max(0, k - 5)];
  const hz = base.z + 0.22, hy = Math.max(base.y, hood.y) + 0.16;
  return { hood: { z: hz, y: hy }, bumper: { z: zF + 0.08, y: Math.min(0.62, Math.max(0.42, hood.y * 0.55)) }, prof: prof.filter((_, k) => k % 4 === 0).map(p => [+p.z.toFixed(2), +p.y.toFixed(2)]) };
}
function prepCar(id) {
  const c = CARS[id].build() || buildCar('coupe', '#d7ff3a'); c.rotation.order = 'YXZ';
  c.userData.orig = (c.userData.paints || []).map(m => m.color.clone());
  if (!c.userData.hgt) c.userData.hgt = new THREE.Box3().setFromObject(c).getSize(new THREE.Vector3()).y;
  c.userData.cams = carCams(c);
  addPlates(c, id);
  const prev = car, keep = { spots: HL.spots, beams: HL.beams, glows: HL.glows, streaks: HL.streaks, bg: [...brakeGlow] }; car = c;
  HL.spots = []; HL.beams = []; HL.glows = []; HL.streaks = []; HL.fan = null; brakeGlow.length = 0;
  // свечение стоп-сигналов (ореол вокруг фонарей)
  const tb = c.userData.tailBox;
  if (tb) for (const x of [tb.min.x + 0.16, tb.max.x - 0.16]) {
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff2014, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.position.set(x, (tb.min.y + tb.max.y) / 2, tb.min.z - 0.05); g.scale.set(0.9, 0.5, 1); c.userData.body.add(g); brakeGlow.push(g);
  }
  // фары: два прожектора, днём выключены (число источников постоянное — шейдеры не пересобираются)
  buildHeadlights();
  // мягкая тень-пятно под машиной
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(c.userData.wid * 1.5, c.userData.len * 1.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.NormalBlending }));
  sh.material.alphaMap = TEX.glow; sh.position.y = 0.03; sh.renderOrder = 1; c.add(sh);
  c.userData.hl = { spots: HL.spots, beams: HL.beams, glows: HL.glows, streaks: HL.streaks, bg: [...brakeGlow] };
  car = prev; Object.assign(HL, { spots: keep.spots, beams: keep.beams, glows: keep.glows, streaks: keep.streaks }); brakeGlow.splice(0, brakeGlow.length, ...keep.bg); return c;
}
function selectCar(id) {
  if (!CARS[id]) id = DEF_CAR;
  applyCar(id);
  const c = carCache[id] || (carCache[id] = prepCar(id));
  const parent = car?.parent || garage.scene;
  if (car && car !== c) parent.remove(car);
  car = c; parent.add(car);
  Object.assign(HL, { spots: c.userData.hl.spots, beams: c.userData.hl.beams, glows: c.userData.hl.glows, streaks: c.userData.hl.streaks }); brakeGlow.splice(0, brakeGlow.length, ...c.userData.hl.bg); headL = HL.spots;
  save.car = id; persist();
  $('car-name').textContent = CARS[id].name; { const C = CAR_SPECS[id]; $('car-sub').textContent = CARS[id].sub.replace(/ · 0–100 за [\d,]+ с/, '') + (C ? ` · макс. ${C.vmax} км/ч · 0–100 за ${String(C.t100).replace('.', ',')} с` : ''); tuneTag(); }
  if (bounce.on) toggleBounce(); bounce.amp = 0; for (const b of ['btn-bounce', 'btn-bounce2']) $(b).hidden = !CARS[id].bounce;
  setPaint(save.paint?.[id] || '#f2f2ee', false);   // по умолчанию все машины белые
  if (TUNE_ON) applyLook(c, save.look?.[id]);
  mpHello(); releaseCars(id);
}
if (save.paintV !== 2) { save.paint = {}; save.paintV = 2; persist(); }   // один раз сбрасываем старые цвета — стартуем с белых
function setPaint(p, store = true) {
  const u = car.userData; (u.paints || []).forEach((m, i) => m.color.copy(p === 'orig' ? u.orig[i] : new THREE.Color(p)));
  if (store) { save.paint = { ...(save.paint || {}), [save.car]: p }; persist(); mpHello(); }
  for (const b of document.querySelectorAll('#paints button')) b.classList.toggle('on', b.dataset.p === p);
}
{
  const box = $('paints');
  for (const p of PAINTS) { const b = document.createElement('button'); b.dataset.p = p; b.setAttribute('aria-label', p === 'orig' ? 'Заводской цвет' : 'Цвет ' + p); b.style.background = p === 'orig' ? 'conic-gradient(#fff 0 25%, #000 0 50%, #fff 0 75%, #000 0)' : p; b.onclick = () => setPaint(p); box.append(b); }
  // машины, кроме выбранной, грузятся только при переключении — меньше памяти на iPad
  const keys = Object.keys(CARS), step = d => { if (!garage) return; const id = keys[(keys.indexOf(want || save.car) + d + keys.length) % keys.length]; want = id; showroom.idle = 0;
    if (MODELS.has(id)) { want = null; $('btn-run').disabled = !worldReady; selectCar(id); return; }
    $('car-name').textContent = CARS[id].name; $('car-sub').textContent = 'Загрузка…'; $('btn-run').disabled = true;
    loadModels([[id, CARS[id].url]]).then(() => { if (want !== id) return; want = null; $('btn-run').disabled = !worldReady; selectCar(MODELS.has(id) ? id : save.car); }); };
  $('car-prev').onclick = () => step(-1); $('car-next').onclick = () => step(1);
}

// ---------- запуск ----------
// ---------- заставка загрузки: настоящий прогресс по шагам + плавная полоса ----------
const bootUI = (() => {
  let target = 0, shown = 0, done = false, ti = 0, tipT = 0;
  const bar = $('boot-bar'), pct = $('boot-p'), txt = $('boot-t');
  (function tick() {
    if (done && shown > 0.995) return;
    // ползём к цели и чуть дальше (пока идёт шаг), чтобы полоса не стояла
    shown += (Math.min(1, target + (done ? 0 : 0.06)) - shown) * 0.06; if (done) shown += (1 - shown) * 0.2;
    bar.style.width = (shown * 100).toFixed(1) + '%'; pct.textContent = Math.min(100, Math.floor(shown * 100)) + '%';
    requestAnimationFrame(tick);
  })();
  return {
    step(k, label) { target = Math.max(target, k); if (label) txt.textContent = label; },
    finish() { target = 1; done = true; txt.textContent = 'Готово'; setTimeout(() => $('boot').classList.add('out'), 450); setTimeout(() => $('boot').remove(), 1300); },
  };
})();

(async function boot() {
  makeTextures(renderer.capabilities.getMaxAnisotropy());
  road = new Road(scene, ORDER); road.renderer = renderer; road.camera = camera;
  traffic = new Traffic(scene, road);
  // для гаража нужна только выбранная машина — её и ждём; весь мир качается параллельно и не держит заставку
  const sel = CARS[save.car] ? save.car : DEF_CAR;
  const WORLD = [['npc', 'models/npc.glb'], ['trees', 'models/trees.glb'], ['nature', 'models/nature.glb'], ['buildings', 'models/buildings.glb'], ['props', 'models/props.glb'], ['npc2', 'models/npc2.glb'], ['palm', 'models/palm.glb'], ['savanna', 'models/savanna.glb']];
  bootUI.step(0.05, 'Загрузка машины');
  const heroP = loadModels([[sel, CARS[sel].url]]);
  let wDone = 0; const wN = WORLD.length + 1, runBtn = $('btn-run'), runLbl = runBtn.textContent;
  const wTick = () => { if (!worldReady) runBtn.textContent = 'Трасса ' + Math.round(++wDone / wN * 100) + '%'; };
  runBtn.disabled = true; runBtn.textContent = 'Трасса 0%';
  await heroP;   // машина первой — не делит канал с остальным миром
  const worldP = Promise.all([...WORLD.map(it => loadModels([it]).then(wTick)), loadPhoto(renderer.capabilities.getMaxAnisotropy()).then(wTick)]);
  bootUI.step(0.6, 'Сборка гаража');
  garage = makeGarage(renderer);
  skids = new Skids(scene); smoke = new Smoke(scene);
  selectCar(MODELS.has(sel) ? sel : DEF_CAR);
  const seaMat = makeSeaMat();
  sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), seaMat); sea.renderOrder = 2; scene.add(sea);
  ships = new Ships(scene, road); world = new World(scene, road); world.traffic = traffic; track = null;
  ring = farMountains(); scene.add(ring);
  applyGfx();
  pickBiome(BIOMES[save.start] ? save.start : randBiome()); updateEnv(0);
  showBest();
  bootUI.step(0.85, 'Подготовка гаража');
  await new Promise(r => setTimeout(r, 30));
  try { renderer.compile(garage.scene, camera); } catch {}
  frame();
  // ждём пару кадров, чтобы гараж уже был нарисован под заставкой
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  bootUI.finish();
  worldP.then(() => { road.prime(P.s); worldReady = true; runBtn.textContent = runLbl; runBtn.disabled = !!want; });
  // ссылка-приглашение ?room=КОД — сразу входим в комнату друга
  { const room = new URLSearchParams(location.search).get('room'); if (room) { $('mpm').hidden = false; $('mp-code').value = room.toUpperCase().slice(0, 4); mp.join(room); mpUI(); try { history.replaceState(null, '', location.pathname); } catch {} } }
  window.__sm = { world, tv, THREE, track: () => track, startTrack, openTracks, openEditor, ed, raceGo, PRESETS, lapState: () => lap, lapStep: dt => lapStep(dt), startWorld, startDrag, openDrag, dragState: () => drag, dragStep: (n, dt) => { for (let i = 0; i < n && drag && playing; i++) { curL = LAT(); dragStep(dt); } }, save, mp, remotes, sunDir, pickBiome, loadCar: id => loadModels([[id, CARS[id].url]]), prepCar, selectCar, setPaint, grade, bloom, garage, skySys, car, P, road, traffic, ships, input, startRun, renderer, scene, camera, snap: () => { snapCam = true; }, applyGfx, camName: () => CAMS[save.cam].name, flashLights, getCar: () => car, audio, fire, seat: SEAT, tuner, tunePick };
})();
