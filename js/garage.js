import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

// Гараж-студия для главного меню: чёрный глянцевый пол с отражением, поворотный подиум,
// тёмные грани-панели и рейки, ночные окна и световые полосы на потолке.
const W = 26, D = 20, H = 7.5;

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const rnd = (() => { let a = 99; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); })();

export function makeGarage(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment(renderer);   // студийное окружение для отражений, приглушённое (иначе стены и кузов пересвечены)
  room.traverse(o => { if (o.isLight) o.intensity *= 0.3; if (o.isMesh && o.material.isMeshBasicMaterial) o.material.color.multiplyScalar(0.3); });
  scene.environment = pm.fromScene(room, 0.03).texture; pm.dispose();
  const add = (geo, mat, x = 0, y = 0, z = 0, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); return m; };

  // --- пол: зеркало + полупрозрачный тёмный полированный бетон поверх (размытое «мокрое» отражение)
  const mirror = new Reflector(new THREE.PlaneGeometry(W, D), { textureWidth: 1024, textureHeight: 1024, color: 0x5a5a5a, multisample: 4 });
  mirror.rotation.x = -Math.PI / 2; scene.add(mirror);
  const floorTex = canvasTex(1024, 1024, (c, w, h) => {
    c.fillStyle = '#121315'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = 16 + rnd() * 12 | 0; c.fillStyle = `rgba(${v},${v},${v + 1},0.35)`; c.fillRect(rnd() * w, rnd() * h, 2, 2); }
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 3; for (let x = 0; x <= w; x += 128) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); c.beginPath(); c.moveTo(0, x); c.lineTo(w, x); c.stroke(); }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(3, 2.3);
  const floor = add(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.88 }), 0, 0.004, 0);
  floor.receiveShadow = true;

  // --- поворотный подиум
  const podM = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.34, metalness: 0.8 });
  const pod = add(new THREE.CylinderGeometry(3.4, 3.5, 0.12, 96), podM, 0, 0.06, 0); pod.receiveShadow = true;
  const ringM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(3) });
  const ring = add(new THREE.TorusGeometry(3.45, 0.022, 8, 160).rotateX(Math.PI / 2), ringM, 0, 0.12, 0);
  const lines = new THREE.Group(); scene.add(lines);
  const lineM = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.4, metalness: 0.6 });
  for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 3.1), lineM); m.position.set(0, 0.122, 0); m.rotation.y = i / 24 * Math.PI; m.geometry.translate(0, 0, 0); lines.add(m); }
  lines.children.forEach(m => { m.position.y = 0.122; });

  // --- задняя стена: снизу белые грани, сверху деревянные рейки
  const facet = canvasTex(1024, 512, (c, w, h) => {
    c.fillStyle = '#1a1b1e'; c.fillRect(0, 0, w, h);
    const pts = []; for (let j = 0; j <= 4; j++) for (let i = 0; i <= 8; i++) pts.push([i / 8 * w + (i % 8 && j % 4 ? (rnd() - 0.5) * 60 : 0), j / 4 * h + (i % 8 && j % 4 ? (rnd() - 0.5) * 50 : 0)]);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) {
      const a = pts[j * 9 + i], b = pts[j * 9 + i + 1], d = pts[(j + 1) * 9 + i], e = pts[(j + 1) * 9 + i + 1];
      for (const tri of [[a, b, e], [a, e, d]]) { const v = 20 + rnd() * 16 | 0; c.fillStyle = `rgb(${v},${v},${v + 1})`; c.beginPath(); c.moveTo(...tri[0]); c.lineTo(...tri[1]); c.lineTo(...tri[2]); c.closePath(); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.7)'; c.lineWidth = 2; c.stroke(); }
    }
  });
  const wood = canvasTex(1024, 256, (c, w, h) => {
    for (let x = 0; x < w; x += 16) { const v = rnd(); c.fillStyle = `rgb(${14 + v * 10 | 0},${14 + v * 10 | 0},${15 + v * 10 | 0})`; c.fillRect(x, 0, 14, h);
      for (let k = 0; k < 6; k++) { c.fillStyle = 'rgba(255,255,255,0.02)'; c.fillRect(x + rnd() * 12, 0, 1, h); } c.fillStyle = '#000'; c.fillRect(x + 14, 0, 2, h); }
  });
  wood.wrapS = THREE.RepeatWrapping; wood.repeat.x = 3;
  const facetM = new THREE.MeshStandardMaterial({ map: facet, roughness: 0.6 }), woodM = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.55 });
  add(new THREE.PlaneGeometry(W, 4.2), facetM, 0, 2.1, -D / 2);
  add(new THREE.PlaneGeometry(W, H - 4.2), woodM, 0, 4.2 + (H - 4.2) / 2, -D / 2);
  add(new THREE.BoxGeometry(W, 0.08, 0.12), new THREE.MeshStandardMaterial({ color: 0x111215, metalness: 0.8, roughness: 0.3 }), 0, 4.2, -D / 2 + 0.06);
  const skirt = new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.5, metalness: 0.4 });
  add(new THREE.BoxGeometry(W, 0.18, 0.06), skirt, 0, 0.09, -D / 2 + 0.03); add(new THREE.BoxGeometry(0.06, 0.18, D), skirt, -W / 2 + 0.03, 0.09, 0);
  // левая стена — тоже грани, правая и передняя — стекло с видом наружу
  add(new THREE.PlaneGeometry(D, 4.2), facetM, -W / 2, 2.1, 0, Math.PI / 2);
  add(new THREE.PlaneGeometry(D, H - 4.2), woodM, -W / 2, 4.2 + (H - 4.2) / 2, 0, Math.PI / 2);
  const outside = canvasTex(2048, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#000'); g.addColorStop(0.62, '#0c0d10'); g.addColorStop(0.63, '#050506'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(20,22,26,0.6)'; c.beginPath(); c.moveTo(0, h * 0.63); for (let x = 0; x <= w; x += 32) c.lineTo(x, h * (0.5 + 0.08 * Math.sin(x * 0.004) + 0.04 * Math.sin(x * 0.013))); c.lineTo(w, h * 0.63); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.8)'; for (let x = 0; x < w; x += 6) { const th = 10 + rnd() * 30; c.fillRect(x, h * 0.63 - th, 7, th); }
  });
  const outM = new THREE.MeshBasicMaterial({ map: outside, color: new THREE.Color(1, 1, 1).multiplyScalar(1.6), fog: false });
  add(new THREE.PlaneGeometry(D + 30, H + 6), outM, W / 2 + 6, H / 2, 0, -Math.PI / 2);
  add(new THREE.PlaneGeometry(W + 30, H + 6), outM, 0, H / 2, D / 2 + 6, Math.PI);
  const glassM = new THREE.MeshStandardMaterial({ color: 0xdfe8f0, roughness: 0.02, metalness: 0.2, transparent: true, opacity: 0.12, depthWrite: false, envMapIntensity: 2 });
  add(new THREE.PlaneGeometry(D, H), glassM, W / 2, H / 2, 0, -Math.PI / 2);
  add(new THREE.PlaneGeometry(W, H), glassM, 0, H / 2, D / 2, Math.PI);
  const frameM = new THREE.MeshStandardMaterial({ color: 0x1a1c20, metalness: 0.7, roughness: 0.35 });
  for (let z = -D / 2; z <= D / 2; z += 2.5) add(new THREE.BoxGeometry(0.14, H, 0.14), frameM, W / 2, H / 2, z);
  for (let x = -W / 2; x <= W / 2; x += 2.6) add(new THREE.BoxGeometry(0.14, H, 0.14), frameM, x, H / 2, D / 2);
  for (const y of [0.15, 2.8, H - 0.1]) { add(new THREE.BoxGeometry(0.16, 0.12, D), frameM, W / 2, y, 0); add(new THREE.BoxGeometry(W, 0.12, 0.16), frameM, 0, y, D / 2); }
  // наклонные стойки-тросы у окна, как в салоне
  for (let z = -D / 2 + 1.25; z < D / 2; z += 5) { const m = add(new THREE.CylinderGeometry(0.02, 0.02, H * 1.05, 6), frameM, W / 2 - 0.6, H / 2, z); m.rotation.z = 0.12; }

  // --- потолок: тёмный, со световыми полосами и точечными светильниками
  add(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9 }), 0, H, 0);
  const panelM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(1.6) });
  for (const x of [-7.5, -2.5, 2.5, 7.5]) add(new THREE.BoxGeometry(1.1, 0.05, D - 3), panelM, x, H - 0.03, 0);
  const dotM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.88).multiplyScalar(5) });
  for (let x = -10; x <= 10; x += 4) add(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 16), dotM, x, H - 0.02, -D / 2 + 1.4);
  // балки
  for (let z = -D / 2 + 2; z < D / 2; z += 4) add(new THREE.BoxGeometry(W, 0.5, 0.3), frameM, 0, H - 0.25, z);

  // --- свет
  scene.add(new THREE.HemisphereLight(0xeef3ff, 0x2a2a28, 0.4));
  const sun = new THREE.DirectionalLight(0xfff3e2, 1.6); sun.position.set(14, 10, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const key = new THREE.SpotLight(0xffffff, 26, 24, 0.8, 1.0, 2); key.position.set(-3.5, H - 0.3, -2.5); key.target.position.set(0, 0, 0); 
  scene.add(key, key.target);
  const rim = new THREE.SpotLight(0xd8e6ff, 50, 24, 0.6, 0.8, 2); rim.position.set(-6, 4.5, -6); rim.target.position.set(0, 0.6, 0); scene.add(rim, rim.target);

  return {
    scene, yaw: 0.6,
    place(car) {
      car.position.set(0, 0.12, 0); car.rotation.set(0, this.yaw, 0);
      lines.rotation.y = this.yaw; ring.rotation.y = this.yaw;
    },
  };
}
