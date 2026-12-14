import * as THREE from 'three';

// Небо «как в жизни»:
//  • атмосфера — физическое однократное рассеяние (Рэлей + Ми) по лучу через слой воздуха планеты;
//    считается в маленькую текстуру-развёртку только когда меняется солнце, поэтому дёшево;
//  • солнце с потемнением к краю диска и ореолом, луна с фазой и «морями»;
//  • облака: кучевые с самозатенением (тёмные низы, светящиеся края против солнца) и перистые высокие;
//  • ночью звёзды с мерцанием, Млечный Путь и засветка от города у горизонта.

// ---------- воздушная перспектива: туман светлее и теплее в сторону солнца (для всех материалов) ----------
export const FOG = { dir: { value: new THREE.Vector3(0, 1, 0) }, col: { value: new THREE.Color(0, 0, 0) } };
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogDir;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z; vFogDir = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogDir; uniform vec3 fogSunDir; uniform vec3 fogSunColor;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear; uniform float fogFar;\n #endif\n#endif';
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float fogSun = pow( max( dot( normalize( vFogDir ), fogSunDir ), 0.0 ), 6.0 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor + fogSunColor * fogSun, fogFactor );
#endif`;
export function fogHook(sh) { sh.uniforms.fogSunDir = FOG.dir; sh.uniforms.fogSunColor = FOG.col; }
THREE.Material.prototype.onBeforeCompile = fogHook;

// ---------- бесшовная текстура шума (R, B — fbm, G — ячеистый шум для «клубов») ----------
function noiseTexture(N = 256) {
  const rnd = (() => { let a = 1234567; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const lattice = (p) => { const g = new Float32Array(p * p); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g; };
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const vnoise = (g, p, x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = fade(x - xi), yf = fade(y - yi), i0 = ((xi % p) + p) % p, j0 = ((yi % p) + p) % p, i1 = (i0 + 1) % p, j1 = (j0 + 1) % p;
    const a = g[j0 * p + i0], b = g[j0 * p + i1], c = g[j1 * p + i0], d = g[j1 * p + i1]; return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf; };
  const worleyPts = (p) => { const pts = []; for (let j = 0; j < p; j++) for (let i = 0; i < p; i++) pts.push([i + rnd(), j + rnd()]); return pts; };
  const worley = (pts, p, x, y) => { const xi = Math.floor(x), yi = Math.floor(y); let m = 9;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ci = ((xi + di) % p + p) % p, cj = ((yi + dj) % p + p) % p, q = pts[cj * p + ci], dx = xi + di + (q[0] - ci) - x, dy = yi + dj + (q[1] - cj) - y; m = Math.min(m, dx * dx + dy * dy); }
    return Math.sqrt(m); };
  const oct = [4, 8, 16, 32, 64].map(p => ({ p, g: lattice(p), g2: lattice(p) })), wo = [6, 12, 24].map(p => ({ p, pts: worleyPts(p) }));
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, b = 0, amp = 0.5, tot = 0;
    for (const o of oct) { const k = o.p / N; r += vnoise(o.g, o.p, x * k, y * k) * amp; b += vnoise(o.g2, o.p, x * k, y * k) * amp; tot += amp; amp *= 0.5; }
    let w = 0; amp = 0.55; let wt = 0;
    for (const o of wo) { const k = o.p / N; w += (1 - Math.min(1, worley(o.pts, o.p, x * k, y * k) * 1.2)) * amp; wt += amp; amp *= 0.5; }
    const i = (y * N + x) * 4; data[i] = r / tot * 255; data[i + 1] = w / wt * 255; data[i + 2] = b / tot * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// ---------- атмосфера: однократное рассеяние ----------
const ATMOS = /* glsl */`
  #define PI 3.141592653589793
  uniform vec3 uSun; uniform float uRay, uMie, uG;
  vec2 rsi(vec3 r0, vec3 rd, float sr) { float a = dot(rd, rd), b = 2.0 * dot(rd, r0), c = dot(r0, r0) - sr * sr, d = b * b - 4.0 * a * c; if (d < 0.0) return vec2(1e5, -1e5); return vec2((-b - sqrt(d)) / (2.0 * a), (-b + sqrt(d)) / (2.0 * a)); }
  vec3 atmosphere(vec3 r) {
    const float rP = 6371e3, rA = 6471e3, shR = 8e3, shM = 1.2e3;
    vec3 r0 = vec3(0.0, rP + 400.0, 0.0), kR = vec3(5.5e-6, 13.0e-6, 22.4e-6) * uRay; float kM = 21e-6 * uMie;
    vec2 p = rsi(r0, r, rA); if (p.x > p.y) return vec3(0.0);
    vec2 gnd = rsi(r0, r, rP); if (gnd.x > 0.0) p.y = min(p.y, gnd.x); p.x = max(p.x, 0.0);
    const int I = 16, J = 6;
    float ds = (p.y - p.x) / float(I), t = 0.0, odR = 0.0, odM = 0.0; vec3 tR = vec3(0.0), tM = vec3(0.0);
    float mu = dot(r, uSun), mm = mu * mu, gg = uG * uG;
    float pR = 3.0 / (16.0 * PI) * (1.0 + mm), pM = 3.0 / (8.0 * PI) * ((1.0 - gg) * (mm + 1.0)) / (pow(1.0 + gg - 2.0 * mu * uG, 1.5) * (2.0 + gg));
    for (int i = 0; i < I; i++) {
      vec3 ip = r0 + r * (t + ds * 0.5); float h = length(ip) - rP;
      float sR = exp(-h / shR) * ds, sM = exp(-h / shM) * ds; odR += sR; odM += sM;
      float js = rsi(ip, uSun, rA).y / float(J), jt = 0.0, jR = 0.0, jM = 0.0;
      for (int j = 0; j < J; j++) { vec3 jp = ip + uSun * (jt + js * 0.5); float jh = length(jp) - rP; jR += exp(-jh / shR) * js; jM += exp(-jh / shM) * js; jt += js; }
      vec3 att = exp(-(kM * 1.1 * (odM + jM) + kR * (odR + jR)));
      tR += sR * att; tM += sM * att; t += ds;
    }
    return 22.0 * (pR * kR * tR + pM * kM * tM);
  }
`;
const DIR_FROM_UV = /* glsl */`
  vec3 dirFromUv(vec2 uv) { float v = uv.y * 2.0 - 1.0, el = sign(v) * v * v * PI * 0.5, az = (uv.x - 0.5) * 2.0 * PI; return vec3(sin(az) * cos(el), sin(el), cos(az) * cos(el)); }
`;

export class SkySystem {
  constructor(renderer) {
    this.renderer = renderer;
    this.noise = noiseTexture(256);
    // развёртка неба 256×128 (HDR)
    this.lut = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    this.lutMat = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uRay: { value: 1 }, uMie: { value: 1 }, uG: { value: 0.76 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: ATMOS + DIR_FROM_UV + 'varying vec2 vUv; void main(){ vec3 d = dirFromUv(vUv); d.y = max(d.y, -0.02) + 0.001; gl_FragColor = vec4(atmosphere(normalize(d)), 1.0); }',
      depthTest: false, depthWrite: false,
    });
    this.lutScene = new THREE.Scene(); this.lutCam = new THREE.Camera();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lutMat); q.frustumCulled = false; this.lutScene.add(q);
    this.key = '';

    const U = this.uniforms = {
      uLUT: { value: this.lut.texture }, uNoise: { value: this.noise }, uTime: { value: 0 },
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uGlow: { value: 1 }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uMoon: { value: new THREE.Vector3(0, 1, 0) },
      uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uLightCol: { value: new THREE.Color(1, 1, 1) },
      uNight: { value: 0 }, uCover: { value: 0.3 }, uCirrus: { value: 0.3 }, uShift: { value: new THREE.Vector2() },
      uFog: { value: new THREE.Color(0.6, 0.7, 0.8) }, uFogSun: FOG.col, uHaze: { value: 0.3 }, uPollution: { value: new THREE.Color(0, 0, 0) }, uSkyI: { value: 1 }, uDark: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */`
        #define PI 3.141592653589793
        uniform sampler2D uLUT, uNoise; uniform float uTime, uNight, uCover, uCirrus, uHaze, uSkyI, uDark;
        uniform vec3 uSun, uMoon, uLightDir, uSunCol, uLightCol, uFog, uFogSun, uPollution; uniform vec2 uShift; uniform float uGlow;
        varying vec3 vDir;
        float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
        vec3 skyLUT(vec3 d) { float el = asin(clamp(d.y, -1.0, 1.0)), v = sign(el) * sqrt(abs(el) / (PI * 0.5)); return texture2D(uLUT, vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, v * 0.5 + 0.5)).rgb * uSkyI; }
        float cloudD(vec2 p) {
          vec2 w = texture2D(uNoise, p * 0.05 + uShift * 0.2).br - 0.5;
          vec2 q = p * 0.11 + w * 0.5 + uShift;
          float n = texture2D(uNoise, q).r * 0.5 + texture2D(uNoise, q * 2.03 + 0.31).g * 0.28 + texture2D(uNoise, q * 4.1 + 0.7).r * 0.14 + texture2D(uNoise, q * 8.3 + 0.2).g * 0.08;
          float lo = 0.78 - uCover * 0.55; return smoothstep(lo, lo + 0.2, n);
        }
        float stars(vec3 d, float sc, float thr) {
          vec3 q = d * sc, id = floor(q), f = fract(q) - 0.5; float h = hash13(id);
          if (h < thr) return 0.0;
          vec3 o = (hash33(id) - 0.5) * 0.6; float r = length(f - o);
          float tw = 0.65 + 0.35 * sin(uTime * (2.0 + h * 5.0) + h * 80.0);
          return pow(max(0.0, 1.0 - r * 3.2), 4.0) * (h - thr) / (1.0 - thr) * tw;
        }
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = skyLUT(d);
          float up = max(d.y, 0.0);
          // ночь: тёмно-синий фон, засветка города у горизонта
          col += mix(vec3(0.0035, 0.0055, 0.012), vec3(0.0012, 0.002, 0.0055), sqrt(up)) * uNight;
          col += uPollution * exp(-up * 7.0) * 0.55;
          // звёзды и Млечный Путь
          float clearN = uNight * smoothstep(0.0, 0.2, d.y);
          if (clearN > 0.001) {
            vec3 mwN = normalize(vec3(0.28, 0.55, -0.79)); float band = exp(-pow(dot(d, mwN) / 0.2, 2.0));
            float mwn = texture2D(uNoise, vec2(atan(d.z, d.x) * 0.9, d.y * 1.6)).r;
            vec3 st = vec3(stars(d, 230.0, 0.955)) * 2.2 + vec3(stars(d, 520.0, 0.93)) * 0.55 * (1.0 + band * 3.0);
            st *= mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash13(floor(d * 230.0)));
            col += (st + vec3(0.06, 0.07, 0.11) * band * smoothstep(0.35, 0.8, mwn) * 0.35) * clearN * max(0.25, 1.0 - length(uPollution) * 6.0);
          }
          // солнце: диск с потемнением к краю + ореол
          float mu = dot(d, uSun), ang = acos(clamp(mu, -1.0, 1.0));
          float disk = smoothstep(0.0105, 0.0092, ang), limb = 0.55 + 0.45 * sqrt(max(0.0, 1.0 - pow(ang / 0.0105, 2.0)));
          vec3 sunC = uSunCol * (disk * limb * 90.0 * mix(0.35, 1.0, uGlow) + (exp(-ang * 70.0) * 0.9 + exp(-ang * 14.0) * 0.12) * uGlow) * smoothstep(-0.02, 0.01, d.y) * (1.0 - uNight * 0.97);
          // луна: фаза и тёмные «моря»
          float ma = acos(clamp(dot(d, uMoon), -1.0, 1.0)), mR = 0.0135; vec3 moonC = vec3(0.0);
          if (uNight > 0.01) {
            vec3 mt = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), mb = cross(mt, uMoon);
            vec2 mq = vec2(dot(d - uMoon, mt), dot(d - uMoon, mb)) / mR; float mr2 = dot(mq, mq);
            if (mr2 < 1.0) {
              vec3 n = vec3(mq, sqrt(1.0 - mr2)); float lit = smoothstep(-0.05, 0.2, dot(n, normalize(vec3(0.62, 0.18, 0.76))));
              float mare = texture2D(uNoise, mq * 0.18 + 0.4).r; float alb = 0.55 + 0.45 * smoothstep(0.62, 0.42, mare);
              moonC = vec3(1.0, 0.97, 0.92) * lit * alb * 3.2 * smoothstep(1.0, 0.94, mr2);
            }
            moonC += vec3(0.55, 0.65, 0.85) * (exp(-ma * 38.0) * 0.12 + exp(-ma * 8.0) * 0.015);
            moonC *= uNight;
          }
          // облака: слой на высоте, кривизна Земли — через +0.06 к d.y
          float cA = 0.0; vec3 cC = vec3(0.0);
          if (d.y > -0.01) {
            float k = 1.0 / (max(d.y, 0.0) + 0.06); vec2 p = d.xz * k * 1.6;
            float c = cloudD(p);
            vec3 L = uLightDir; vec2 sd = normalize(L.xz + 1e-4) * (0.35 + (1.0 - max(L.y, 0.0)) * 0.9);
            float sh = cloudD(p + sd * 0.25) + cloudD(p + sd * 0.55) * 0.8 + cloudD(p + sd * 0.95) * 0.6;
            float lightT = exp(-sh * 1.25);
            float lm = dot(d, L), hg = (1.0 - 0.36) / pow(1.0 + 0.36 - 1.2 * lm, 1.5) * 0.08;
            vec3 zen = skyLUT(vec3(0.0, 1.0, 0.0)) + vec3(0.004, 0.006, 0.012) * uNight, hor = skyLUT(normalize(vec3(d.x, 0.08, d.z)));
            vec3 amb = mix(hor, zen, 0.5) * 1.1 + uPollution * 0.9;
            float powder = 1.0 - exp(-c * 3.0);
            cC = amb * (0.75 - c * 0.25) + uLightCol * (lightT * powder * 1.6 + hg * (1.0 - c * 0.6) * 4.0) * uDark;
            cA = c * smoothstep(0.0, 0.1, d.y);
            // перистые: тонкие вытянутые волокна выше кучевых
            vec2 pc = d.xz / (up + 0.12) * 0.09 + uShift * 0.35;
            float ci = texture2D(uNoise, pc * vec2(0.6, 2.6)).b * 0.65 + texture2D(uNoise, pc * vec2(1.7, 6.0) + 0.5).r * 0.35;
            float cia = smoothstep(0.52, 0.85, ci) * uCirrus * smoothstep(0.0, 0.18, d.y) * (1.0 - cA);
            cC = mix(cC, amb * 1.2 + uLightCol * (0.8 + hg * 6.0) * uDark, cia / max(cA + cia, 1e-3) * step(0.0, cia));
            cA = cA + cia * 0.6;
            // даль: облака у горизонта тонут в дымке
            float far = 1.0 - exp(-k * 0.05);
            cC = mix(cC, col, far * 0.85); cA *= 1.0 - far * 0.4;
          }
          col = col + sunC + moonC;
          col = mix(col, cC, clamp(cA, 0.0, 1.0));
          // горизонт: лёгкая дымка в цвет тумана, ниже горизонта — туман
          vec3 fogC = uFog + uFogSun * pow(max(mu, 0.0), 6.0);
          col = mix(col, fogC, uHaze * exp(-up * 16.0));
          col = mix(col, fogC, smoothstep(0.0, -0.06, d.y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), this.material); this.mesh.scale.setScalar(4000); this.mesh.frustumCulled = false; this.mesh.renderOrder = -10;
    this.envMesh = new THREE.Mesh(this.mesh.geometry, this.material); this.envMesh.scale.setScalar(500);
  }
  // p: { sun (Vector3), ray, mie, night, cover, cirrus, fog (Color), pollution (Color), dark, time }
  update(p) {
    const U = this.uniforms;
    U.uSun.value.copy(p.sun); U.uTime.value = p.time % 1000;
    U.uShift.value.set(p.time * 0.0016, p.time * 0.0007);
    U.uNight.value = p.night; U.uCover.value = p.cover; U.uCirrus.value = p.cirrus; U.uFog.value.copy(p.fog); U.uPollution.value.copy(p.pollution); U.uDark.value = p.dark;
    U.uHaze.value = 0.22 + p.mie * 0.06;
    U.uGlow.value = p.glow ?? 1; U.uSkyI.value = p.skyI ?? 1;
    // цвет солнечного диска: пропускание атмосферы (закат — краснее)
    const el = Math.max(-0.5, THREE.MathUtils.radToDeg(Math.asin(p.sun.y))), am = 1 / (Math.sin(THREE.MathUtils.degToRad(el)) + 0.50572 * Math.pow(el + 6.07995, -1.6364));
    const T = [5.5e-6, 13e-6, 22.4e-6].map(k => Math.exp(-(k * p.ray * 8000 + 21e-6 * p.mie * 1.1 * 1200) * am));
    U.uSunCol.value.setRGB(T[0], T[1], T[2]);
    FOG.dir.value.copy(p.sun); FOG.col.value.setRGB(T[0], T[1], T[2]).multiplyScalar(0.55 * (0.3 + 0.7 * (p.glow ?? 1)) * THREE.MathUtils.smoothstep(p.sun.y, -0.05, 0.05) * p.dark);
    // луна напротив солнца, высоко
    const az = Math.atan2(p.sun.x, p.sun.z) + 2.6; U.uMoon.value.set(Math.sin(az) * Math.cos(0.55), Math.sin(0.55), Math.cos(az) * Math.cos(0.55)).normalize();
    // свет для облаков: днём — солнце (через атмосферу), ночью — луна
    if (p.sun.y > -0.03) { U.uLightDir.value.copy(p.sun); U.uLightCol.value.setRGB(T[0], T[1], T[2]).multiplyScalar(1.4 * THREE.MathUtils.smoothstep(p.sun.y, -0.03, 0.04)); }
    else { U.uLightDir.value.copy(U.uMoon.value); U.uLightCol.value.setRGB(0.05, 0.06, 0.08); }
    // атмосферу пересчитываем, только когда меняется солнце/дымка
    const gl = Math.round((p.glow ?? 1) * 20) / 20, key = [p.sun.x, p.sun.y, p.sun.z, p.ray, p.mie, gl].map(v => v.toFixed(3)).join();
    if (key !== this.key) {
      this.key = key; const L = this.lutMat.uniforms; L.uSun.value.copy(p.sun); L.uRay.value = p.ray; L.uMie.value = p.mie * (0.4 + 0.6 * gl); L.uG.value = 0.76 + 0.08 * (1 - gl);   // меньше ореола вокруг солнца
      const r = this.renderer, prev = r.getRenderTarget(); r.setRenderTarget(this.lut); r.render(this.lutScene, this.lutCam); r.setRenderTarget(prev);
      return true;
    }
    return false;
  }
}
