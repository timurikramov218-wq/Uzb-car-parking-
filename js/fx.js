import * as THREE from 'three';

// Следы шин на асфальте (кольцевой буфер полосок) и дым из-под колёс (частицы с мягким краем).
export class Skids {
  constructor(scene, cap = 900) {
    const g = new THREE.PlaneGeometry(0.26, 1).rotateX(-Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(g, m, cap); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh); this.cap = cap; this.i = 0; this.last = new Map();
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.sc = new THREE.Vector3();
  }
  reset() { this.mesh.count = 0; this.i = 0; this.last.clear(); }
  // id — колесо; p — точка контакта; on — скользит ли сейчас
  mark(id, p, on) {
    const l = this.last.get(id);
    if (!on) { this.last.delete(id); return; }
    if (l) {
      const dx = p.x - l.x, dz = p.z - l.z, d = Math.hypot(dx, dz);
      if (d < 0.25) return;
      if (d < 4) {
        this.p.set((p.x + l.x) / 2, (p.y + l.y) / 2 + 0.03, (p.z + l.z) / 2);
        this.q.setFromEuler(this.e.set(0, Math.atan2(dx, dz), 0)); this.sc.set(1, 1, d + 0.05);
        this.mesh.setMatrixAt(this.i, this.m4.compose(this.p, this.q, this.sc));
        this.i = (this.i + 1) % this.cap; this.mesh.count = Math.max(this.mesh.count, this.i || this.cap);
        this.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.last.set(id, p.clone());
  }
}

export class Smoke {
  constructor(scene, cap = 420) {
    this.cap = cap; this.i = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3); this.life = new Float32Array(cap); this.a = new Float32Array(cap); this.sz = new Float32Array(cap);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('alpha', new THREE.BufferAttribute(this.a, 1)); g.setAttribute('size', new THREE.BufferAttribute(this.sz, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0xd8d8d8) }, uScale: { value: 420 } },
      vertexShader: `attribute float alpha; attribute float size; varying float vA; uniform float uScale;
        void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * uScale / max(0.5, -mv.z); }`,
      fragmentShader: `varying float vA; uniform vec3 uColor;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0; if (d > 1.0) discard; float a = vA * (1.0 - d) * (1.0 - d); gl_FragColor = vec4(uColor, a); }`,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 2; scene.add(this.pts);
  }
  reset() { this.life.fill(0); this.a.fill(0); }
  emit(p, v, k = 1) {
    const i = this.i; this.i = (i + 1) % this.cap;
    this.pos.set([p.x + (Math.random() - 0.5) * 0.3, p.y + 0.15, p.z + (Math.random() - 0.5) * 0.3], i * 3);
    this.vel.set([v.x * 0.25 + (Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 0.9, v.z * 0.25 + (Math.random() - 0.5) * 1.6], i * 3);
    this.life[i] = 1.4 + Math.random() * 0.8; this.sz[i] = 0.6 * k; this.a[i] = 0;
  }
  update(dt, brightness) {
    this.mat.uniforms.uColor.value.setScalar(0.25 + 0.6 * brightness);
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) { this.a[i] = 0; continue; }
      this.life[i] -= dt; const j = i * 3;
      this.vel[j] *= 1 - dt * 1.5; this.vel[j + 2] *= 1 - dt * 1.5; this.vel[j + 1] *= 1 - dt * 0.6;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.sz[i] += dt * 1.7; this.a[i] = Math.min(0.3, this.life[i] * 0.25);
    }
    const g = this.pts.geometry; g.attributes.position.needsUpdate = g.attributes.alpha.needsUpdate = g.attributes.size.needsUpdate = true;
  }
}
