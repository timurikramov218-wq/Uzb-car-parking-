import * as THREE from 'three';

// Тюнинг в стиле Forza: у моделей кузов цельный, поэтому капот, двери и багажник «вырезаем» из
// треугольников по зонам (зоны меряем по самому кузову: профиль крыши, борта, зад), каждую деталь вешаем
// на свою петлю. Под капотом — собранный из примитивов моторный отсек, сзади — багажное отделение.

const MID = { porsche: 'rear', sf90: 'rear' };   // мотор сзади: спереди багажник, сзади крышка мотора
const REAR_LID = { porsche: [-2.12, -1.35], sf90: [-1.98, -0.5] };   // крышка мотора 911 вместе с антикрылом
const TWO_DOOR = new Set(['porsche', 'm6', 'brabus', 'f812', 'sf90', 'batur', 'vantage', 'sterrato', 'm4csl']);
const HATCH = new Set(['maybach', 'g63', 'bentayga', 'x7', 'gle', 'cayenne', 'rr', 'dbx', 'urus', 'puro']);   // пятая дверь (подъём вместе со стеклом)
const ENGINE_NAME = {
  porsche: ['PORSCHE', '4.0 BOXER'], sf90: ['FERRARI', 'V8 HYBRID'], f812: ['FERRARI', 'V12 6.5'], batur: ['BENTLEY', 'W12'], dbx: ['ASTON MARTIN', '4.0 V8'], urus: ['LAMBORGHINI', 'V8 HYBRID'], sterrato: ['LAMBORGHINI', 'V10 5.2'], m4csl: ['BMW M', 'S58 3.0'], puro: ['FERRARI', 'V12 6.5'],
  bentayga: ['BENTLEY', 'V8'], bmw: ['M POWER', 'S58 TWIN TURBO'], m6: ['M POWER', 'S63 V8'], m5: ['M POWER', 'S68 V8 HYBRID'],
  m5cs: ['M POWER', 'S63 V8'], x7: ['BMW', 'N63 V8'], maybach: ['MAYBACH', 'V8 BITURBO'], smaybach: ['MAYBACH', 'V12 BITURBO'],
  g63: ['AMG', 'V8 BITURBO'], gle: ['AMG', 'V8 BITURBO'], e63: ['BRABUS', '800'], brabus: ['AMG', 'V8 BITURBO'],
  vantage: ['ASTON MARTIN', '4.0 V8'], cayenne: ['PORSCHE', '4.0 V8 TURBO'], rr: ['RANGE ROVER', 'ELECTRIC'],
};

const v3 = () => new THREE.Vector3();

// ---------- измерения кузова ----------
function measure(car, id) {
  const u = car.userData, body = u.body;
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const meshes = [];
  body.traverse(o => {
    if (!o.isMesh || o.isSprite || !o.visible) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    if (ms.some(m => !m || m.isShaderMaterial || m.blending === THREE.AdditiveBlending || m.isSpriteMaterial)) return;
    meshes.push(o);
  });
  const box = new THREE.Box3(), p = v3(), M = new THREE.Matrix4();
  for (const o of meshes) {
    M.multiplyMatrices(inv, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) { p.fromBufferAttribute(pos, i).applyMatrix4(M); box.expandByPoint(p); }
  }
  // замеры лучами в координатах кузова (кэш по сетке): верх, зад, борт
  const rc = new THREE.Raycaster(), o3 = v3(), d3 = v3(), W = body.matrixWorld;
  const cast = (ox, oy, oz, dx, dy, dz) => {
    o3.set(ox, oy, oz).applyMatrix4(W); d3.set(dx, dy, dz).transformDirection(W); rc.set(o3, d3);
    const h = rc.intersectObjects(meshes, false)[0]; return h ? h.point.applyMatrix4(inv) : null;
  };
  const memo = f => { const m = new Map(); return (...a) => { const k = a.map(x => Math.round(x * 20)).join(','); if (!m.has(k)) m.set(k, f(...a)); return m.get(k); }; };
  const prof = memo(z => { let y = box.min.y; for (const x of [0.32, -0.32]) { const h = cast(x, box.max.y + 1, z, 0, -1, 0); if (h && h.y > y) y = h.y; } return y; });
  // зад кузова (у G — мимо запаски)
  const backZ = memo(y => { let z = box.max.z; for (const x of id === 'g63' ? [0.72, -0.72] : [0.3, -0.3]) { const h = cast(x, y, box.min.z - 1, 0, 0, 1); if (h && h.z < z) z = h.z; } return z; });
  const sideX = memo((z, y) => { const sx = 1; const a = cast(box.max.x + 1, y, z, -1, 0, 0), b = cast(box.min.x - 1, y, z, 1, 0, 0); return Math.max(a ? Math.abs(a.x) : 0, b ? Math.abs(b.x) : 0) || box.max.x; });
  return { meshes, inv, box, prof, backZ, sideX };
}

// основание лобового (или заднего) стекла: самый крутой подъём профиля, потом идём к краю, пока круто
// (идём от края машины к середине с шагом dir; подъём = насколько точка выше той, что на 20 см ближе к краю)
function glassBase(prof, zEdge, zMid, dir) {
  let best = 0, bz = (zEdge + zMid) / 2;
  for (let z = zEdge; dir > 0 ? z < zMid : z > zMid; z += 0.05 * dir) { const d = prof(z) - prof(z - 0.2 * dir); if (d > best) { best = d; bz = z; } }
  let z = bz; while (Math.abs(z - zEdge) > 0.1 && prof(z) - prof(z - 0.1 * dir) > 0.03) z -= 0.05 * dir;
  return z;
}

// ---------- зоны деталей ----------
function zones(car, id, S) {
  const u = car.userData, { box, prof, backZ, sideX } = S;
  const wf = u.wheels.filter(w => w.front || w.m.position.z > 0), wr = u.wheels.filter(w => !(w.front || w.m.position.z > 0));
  const zf = wf.length ? wf.reduce((a, w) => a + w.m.position.z, 0) / wf.length : box.max.z * 0.65;
  const zr = wr.length ? wr.reduce((a, w) => a + w.m.position.z, 0) / wr.length : box.min.z * 0.65;
  const R = u.R || 0.35, H = box.max.y, half = box.max.x;
  // спереди: от носа к лобовому
  const zWs = glassBase(prof, Math.min(box.max.z - 0.3, zf + 0.25), 0, -1);   // от передней оси назад (перепад носа не считаем)
  let zNose = zWs + 0.1; while (zNose < box.max.z - 0.05 && (zNose < zf - 0.1 || prof(zNose + 0.1) > prof(zNose) - 0.035)) zNose += 0.05;
  const Z = {};
  const front = { kind: 'lid', z0: zWs + 0.03, z1: zNose - 0.06, hw: half - 0.2, hinge: [0, prof(zWs) - 0.02, zWs - 0.02], axis: 'x', ang: -1.05 };
  // сзади: седан — крышка багажника до заднего стекла; SUV — пятая дверь целиком
  let rear;
  if (id === 'g63') {
    // G-класс: задняя дверь с запаской распашная, петли справа
    const zb = backZ(H * 0.45);
    rear = { kind: 'hatch', y0: R * 1.5, y1: H - 0.16, hw: half - 0.1, depth: 0.16, hinge: [-(half - 0.1), 0, zb + 0.05], axis: 'y', ang: 1.45 };
  } else if (HATCH.has(id)) {
    const yb = Math.max(R * 2 + 0.05, H * 0.42), zRoofEnd = backZ(H - 0.1);
    rear = { kind: 'hatch', y0: yb, y1: H - 0.04, hw: half - 0.12, depth: 0.3, hinge: [0, H - 0.04, zRoofEnd + 0.12], axis: 'x', ang: 1.25 };
  } else {
    const zRw = glassBase(prof, box.min.z + 0.45, 0, 1);   // заднее стекло кончается за задней осью; перепад бампера пропускаем
    let zTail = zRw - 0.1; while (zTail > box.min.z + 0.05 && (zTail > zr + 0.1 || prof(zTail - 0.1) > prof(zTail) - 0.035)) zTail -= 0.05;
    rear = { kind: 'lid', z0: zTail + 0.06, z1: zRw - 0.03, hw: half - 0.2, hinge: [0, prof(zRw) - 0.02, zRw + 0.02], axis: 'x', ang: MID[id] ? 1.0 : 1.1 };
  }
  const o = REAR_LID[id]; if (o) rear = { kind: 'lid', z0: o[0], z1: o[1], hw: half - 0.2, hinge: [0, prof(o[1]) - 0.02, o[1] + 0.02], axis: 'x', ang: 0.95 };
  if (MID[id]) { Z.engine = rear; Z.trunk = front; } else { Z.engine = front; Z.trunk = rear; }
  Z.engine.name = 'engine'; Z.trunk.name = 'trunk';
  // двери: от заднего края переднего колеса до стойки (или до заднего колеса)
  const zA = zf - R - (TWO_DOOR.has(id) ? 0.28 : 0.22), zEnd = zr + R + 0.16;
  const y0 = R * 1.05, yTop = z => prof(z) - 0.1;
  const cuts = TWO_DOOR.has(id) ? [[zA, Math.max(zEnd + 0.15, zA - 1.4)]] : [[zA, zA - 1.08], [zA - 1.1, Math.max(zEnd, zA - 2.05)]];
  cuts.forEach(([a, b], i) => {
    for (const sx of [1, -1]) {
      const nm = 'door' + (i ? 'R' : 'F') + (sx > 0 ? 'L' : 'R');
      const yA = yTop(a), kz = (yTop(b) - yA) / (b - a), top = z => yA + (z - a) * kz;
      Z[nm] = { name: nm, kind: 'door', sx, z0: b, z1: a, y0, yTop: top, plane: [0, 1, -kz, -yA + kz * a], depth: 0.22, hinge: [sx * (sideX(a, H * 0.5) - 0.04), 0, a], axis: 'y', ang: -sx * 1.1 };
    }
  });
  return { Z, zf, zr, zWs, zNose, R, H, half };
}

// плоскости разреза и габарит зоны (режем только треугольники рядом с зоной)
function cutPlanes(z, S) {
  const B = S.box, big = 99;
  if (z.kind === 'lid') { const z0 = Math.min(z.z0, z.z1), z1 = Math.max(z.z0, z.z1);
    return { pl: [[0, 0, 1, -z0], [0, 0, 1, -z1], [1, 0, 0, -z.hw], [1, 0, 0, z.hw]], box: [-z.hw, -big, z0, z.hw, big, z1] }; }
  if (z.kind === 'hatch') return { pl: [[0, 1, 0, -z.y0], [0, 1, 0, -z.y1], [1, 0, 0, -z.hw], [1, 0, 0, z.hw]], box: [-z.hw, z.y0, -big, z.hw, z.y1, B.min.z + 1.5] };
  const top = Math.max(z.yTop(z.z0), z.yTop(z.z1));
  return { pl: [[0, 0, 1, -z.z0], [0, 0, 1, -z.z1], [0, 1, 0, -z.y0], z.plane], box: [z.sx > 0 ? 0.25 : -big, z.y0, z.z0, z.sx > 0 ? big : -0.25, top, z.z1] };
}

function inZone(z, c, n, S) {
  const ax = Math.abs(c.x);
  if (z.kind === 'lid') {
    if (c.z < Math.min(z.z0, z.z1) || c.z > Math.max(z.z0, z.z1) || ax > z.hw) return false;
    const t = ax / z.hw, top = S.prof(c.z);
    return c.y > top - 0.07 - 0.22 * t * t && Math.abs(n.y) > 0.2;
  }
  if (z.kind === 'hatch') {
    if (c.y < z.y0 || c.y > z.y1 || ax > z.hw) return false;
    return c.z < S.backZ(c.y) + z.depth;
  }
  if (z.kind === 'door') {
    if (Math.sign(c.x) !== z.sx || c.z < z.z0 || c.z > z.z1 || c.y < z.y0 || c.y > z.yTop(c.z)) return false;
    return ax > S.sideX(c.z, c.y) - z.depth;
  }
  return false;
}

// ---------- разрезка мешей ----------
function split(car, id) {
  const S = measure(car, id), info = zones(car, id, S), u = car.userData, body = u.body;
  const parts = {};
  for (const k in info.Z) {
    const z = info.Z[k], pivot = new THREE.Group(); pivot.position.fromArray(z.hinge); body.add(pivot); pivot.updateMatrixWorld(true);
    parts[k] = { ...z, pivot, t: 0, tgt: 0, meshes: [] };
  }
  const keys = Object.keys(parts);
  const M = new THREE.Matrix4(), a = v3(), b = v3(), c = v3(), n = v3(), ctr = v3(), e1 = v3(), e2 = v3();
  for (const k of keys) Object.assign(parts[k], cutPlanes(parts[k], S));
  for (const o of S.meshes) {
    const g = o.geometry; if (!g.attributes.position || g.attributes.position.count < 3) continue;
    M.multiplyMatrices(S.inv, o.matrixWorld);
    const pos = g.attributes.position, N = pos.count, idx = g.index ? g.index.array : null, cnt = idx ? idx.length : N;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: cnt, materialIndex: 0 }];
    // вершины в координатах кузова (+ новые вершины на линиях разреза)
    const PL = new Float32Array(N * 3); for (let i = 0; i < N; i++) { a.fromBufferAttribute(pos, i).applyMatrix4(M); PL[i * 3] = a.x; PL[i * 3 + 1] = a.y; PL[i * 3 + 2] = a.z; }
    const ext = [], EP = [];
    const px = (r, k) => r < N ? PL[r * 3 + k] : EP[(r - N) * 3 + k];
    const addV = (ra, rb, t) => { ext.push(ra, rb, t); for (let k = 0; k < 3; k++) EP.push(px(ra, k) + (px(rb, k) - px(ra, k)) * t); return N + ext.length / 3 - 1; };
    let tri = [], mat = [];
    for (const gr of groups) for (let i = gr.start; i < Math.min(cnt, gr.start + gr.count); i += 3) { tri.push(idx ? idx[i] : i, idx ? idx[i + 1] : i + 1, idx ? idx[i + 2] : i + 2); mat.push(gr.materialIndex); }
    const classify = () => {
      const nt = mat.length, hits = new Int8Array(nt), cntZ = new Int32Array(keys.length);
      for (let t = 0; t < nt; t++) {
        const r0 = tri[t * 3], r1 = tri[t * 3 + 1], r2 = tri[t * 3 + 2];
        a.set(px(r0, 0), px(r0, 1), px(r0, 2)); b.set(px(r1, 0), px(r1, 1), px(r1, 2)); c.set(px(r2, 0), px(r2, 1), px(r2, 2));
        ctr.copy(a).add(b).add(c).multiplyScalar(1 / 3); n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
        let hit = -1; for (let j = 0; j < keys.length; j++) if (inZone(parts[keys[j]], ctr, n, S)) { hit = j; break; }
        hits[t] = hit; if (hit >= 0) cntZ[hit]++;
      }
      return { hits, cntZ, nt };
    };
    let { hits, cntZ, nt } = classify();
    if (!cntZ.some(x => x > 0)) continue;
    const painted = (Array.isArray(o.material) ? o.material : [o.material]).some(m => (u.paints || []).includes(m));
    if (nt < 4000 && !painted) {
      // мелкая деталь (ручка, уплотнитель, зеркало) — целиком в ту зону, где её больше половины, или остаётся на месте: так нет «осколков»
      let best = -1; for (let j = 0; j < keys.length; j++) if (cntZ[j] > nt * 0.5) best = j; hits.fill(best);
      if (best < 0) continue;
    } else {
      // большой слитый меш (лак, стекло): режем треугольники ровно по плоскостям зон — чистый «стык панелей»
      const T2 = [], M2 = [], d = [0, 0, 0];
      const clip = (t3, pl, out) => {
        for (let i = 0; i < 3; i++) { const r = t3[i]; let v = pl[0] * px(r, 0) + pl[1] * px(r, 1) + pl[2] * px(r, 2) + pl[3]; if (Math.abs(v) < 1e-6) v = 0; d[i] = v; }
        if (!(d[0] > 0 || d[1] > 0 || d[2] > 0) || !(d[0] < 0 || d[1] < 0 || d[2] < 0)) { out.push(t3); return; }
        const A = [], Bq = [];
        for (let i = 0; i < 3; i++) {
          const j = (i + 1) % 3, di = d[i], dj = d[j];
          if (di >= 0) A.push(t3[i]); if (di <= 0) Bq.push(t3[i]);
          if (di * dj < 0) { const r = addV(t3[i], t3[j], di / (di - dj)); A.push(r); Bq.push(r); }
        }
        for (const poly of [A, Bq]) for (let k = 1; k + 1 < poly.length; k++) out.push([poly[0], poly[k], poly[k + 1]]);
      };
      for (let t = 0; t < nt; t++) {
        let list = [[tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]]];
        let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
        for (const r of list[0]) { const x = px(r, 0), y = px(r, 1), z = px(r, 2); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (const k of keys) {
          const bx = parts[k].box; if (x1 < bx[0] - 0.01 || x0 > bx[3] + 0.01 || y1 < bx[1] - 0.01 || y0 > bx[4] + 0.01 || z1 < bx[2] - 0.01 || z0 > bx[5] + 0.01) continue;
          for (const pl of parts[k].pl) { const out = []; for (const t3 of list) clip(t3, pl, out); list = out; }
        }
        for (const t3 of list) { T2.push(t3[0], t3[1], t3[2]); M2.push(mat[t]); }
      }
      tri = T2; mat = M2; ({ hits, cntZ, nt } = classify());
    }
    // атрибуты: исходные + новые вершины на разрезах (интерполяция)
    let attrs = g.attributes;
    if (ext.length) {
      attrs = {}; const E = ext.length / 3;
      for (const nm in g.attributes) {
        const at = g.attributes[nm], sz = at.itemSize, arr = new Float32Array((N + E) * sz);
        for (let i = 0; i < N; i++) for (let k = 0; k < sz; k++) arr[i * sz + k] = at.getComponent ? at.getComponent(i, k) : [at.getX(i), at.getY(i), at.getZ(i), at.getW(i)][k];
        for (let e = 0; e < E; e++) { const ra = ext[e * 3], rb = ext[e * 3 + 1], t = ext[e * 3 + 2]; for (let k = 0; k < sz; k++) arr[(N + e) * sz + k] = arr[ra * sz + k] + (arr[rb * sz + k] - arr[ra * sz + k]) * t; }
        attrs[nm] = new THREE.BufferAttribute(arr, sz, false);
      }
    }
    const mis = [...new Set(mat)];
    const build = j => { const ix = [], gs = []; for (const mi of mis) { const s0 = ix.length; for (let t = 0; t < nt; t++) if (hits[t] === j && mat[t] === mi) ix.push(tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]); if (ix.length > s0) gs.push([s0, ix.length - s0, mi]); } return { ix, gs }; };
    const multi = Array.isArray(o.material);
    const mk = ({ ix, gs }) => { const ng = new THREE.BufferGeometry(); for (const nm in attrs) ng.setAttribute(nm, attrs[nm]); ng.setIndex(ix); if (multi) for (const [s0, l, mi] of gs) ng.addGroup(s0, l, mi); ng.computeBoundingSphere(); ng.computeBoundingBox(); return ng; };
    o.geometry = mk(build(-1));
    keys.forEach((k, j) => {
      const B2 = build(j); if (!B2.ix.length) return;
      const P = parts[k], m = new THREE.Mesh(mk(B2), o.material);
      m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder;
      // та же мировая поза, но внутри петли
      const rel = new THREE.Matrix4().copy(P.pivot.matrixWorld).invert().multiply(o.matrixWorld);
      rel.decompose(m.position, m.quaternion, m.scale); P.pivot.add(m); P.meshes.push(m);
    });
  }
  // разрез виден изнутри — покраска двусторонняя
  for (const m of u.paints || []) m.side = THREE.DoubleSide;
  for (const k of keys) if (!parts[k].meshes.length) { body.remove(parts[k].pivot); delete parts[k]; }
  const bay = buildBay(id, info, parts.engine, S), tub = buildTub(info, parts.trunk, S);
  if (bay) body.add(bay); if (tub) body.add(tub);
  return { parts, info, bay, tub };
}

// ---------- моторный отсек ----------
function labelTex(top, sub, acc) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#2a2c31'); gr.addColorStop(1, '#0e0f12'); g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = 'rgba(255,255,255,0.06)'; for (let x = -256; x < 512; x += 10) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 256, 256); g.stroke(); }
  g.fillStyle = acc; g.fillRect(40, 168, 432, 6);
  g.fillStyle = '#d8dade'; g.font = '800 64px Arial, sans-serif'; g.textAlign = 'center'; g.fillText(top, 256, 120);
  g.font = '700 30px Arial, sans-serif'; g.fillStyle = '#9da2aa'; g.fillText(sub, 256, 222);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function buildBay(id, info, P, S) {
  if (!P) return null;
  const rear = P.kind !== 'lid' || P.hinge[2] < 0;
  const zA = Math.min(P.z0 ?? 0, P.z1 ?? 0), zB = Math.max(P.z0 ?? 0, P.z1 ?? 0);
  const L = Math.max(0.6, zB - zA - 0.08), W = Math.min(1.5, P.hw * 2 - 0.05), zc = (zA + zB) / 2;
  const topY = Math.min(S.prof(zc), S.prof(zA + 0.1), S.prof(zB - 0.1)) - 0.06, floorY = Math.max(info.R * 0.9, topY - 0.55);
  const G = new THREE.Group(); G.position.set(0, 0, zc); G.visible = false; G.userData.bay = true;
  const mat = (c, r = 0.6, m = 0.2) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const dark = mat(0x16171a, 0.75, 0.1), alu = mat(0x9ea3aa, 0.35, 0.9), black = mat(0x0b0c0e, 0.5, 0.2), hose = mat(0x18191b, 0.8, 0);
  const acc = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.3, metalness: 0.85 });
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; G.add(o); return o; };
  // ванна отсека: дно, бока, стенки (изнутри)
  const tub = new THREE.BoxGeometry(W, topY - floorY, L); tub.translate(0, (topY + floorY) / 2, 0);
  add(tub, new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.85, side: THREE.BackSide }), 0, 0, 0);
  const h = topY - floorY, ey = floorY + h * 0.38;
  const [brand, sub] = ENGINE_NAME[id] || ['ENGINE', 'V8'];
  const ln = Math.min(L * 0.62, 0.95), ew = Math.min(W * 0.62, 0.78);
  // блок и головки
  add(new THREE.BoxGeometry(ew * 0.8, h * 0.45, ln), alu, 0, floorY + h * 0.25, 0);
  // декоративная крышка с надписью
  const cover = new THREE.MeshStandardMaterial({ map: labelTex(brand, sub, '#c8102e'), roughness: 0.35, metalness: 0.3 });
  const capGeo = new THREE.BoxGeometry(ew * 0.72, 0.07, ln * 0.82, 1, 1, 1);
  const cap = add(capGeo, [black, black, cover, black, black, black], 0, floorY + h * 0.56, 0, rear ? 0 : 0, rear ? Math.PI : 0, 0);
  // впуск: ресивер и патрубки по бокам
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.08, 0.1, ln * 0.85), acc, s * ew * 0.42, floorY + h * 0.48, 0);
    for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10), acc, s * ew * 0.5, floorY + h * 0.4, -ln * 0.3 + i * ln * 0.2, 0, 0, s * 0.9);
    // воздушные фильтры (короба) и патрубки к ним
    add(new THREE.BoxGeometry(0.2, 0.14, 0.3), black, s * W * 0.38, floorY + h * 0.55, (rear ? -1 : 1) * L * 0.3);
    const p = add(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 14), hose, s * W * 0.27, floorY + h * 0.55, (rear ? -1 : 1) * L * 0.12, Math.PI / 2, 0, 0); p.userData.hose = true;
    // чашки стоек и распорка
    add(new THREE.CylinderGeometry(0.075, 0.085, 0.08, 18), dark, s * (W / 2 - 0.12), topY - 0.07, (rear ? 1 : -1) * L * 0.32);
  }
  const brace = add(new THREE.CylinderGeometry(0.02, 0.02, W - 0.24, 12), acc, 0, topY - 0.04, (rear ? 1 : -1) * L * 0.32, 0, 0, Math.PI / 2);
  // расширительный бачок, бачок омывателя, аккумулятор, радиатор
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 16), new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.35, transparent: true, opacity: 0.85 }), W * 0.32, floorY + h * 0.72, (rear ? 1 : -1) * L * 0.05);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 14), mat(0x2060d0, 0.4), W * 0.32, floorY + h * 0.72 + 0.075, (rear ? 1 : -1) * L * 0.05);
  add(new THREE.BoxGeometry(0.22, 0.16, 0.16), black, -W * 0.32, floorY + h * 0.66, (rear ? 1 : -1) * L * 0.05);
  add(new THREE.BoxGeometry(W * 0.86, h * 0.7, 0.05), mat(0x1c1d20, 0.5, 0.6), 0, floorY + h * 0.45, (rear ? -1 : 1) * (L / 2 - 0.08));
  // турбины (для этапа 3 — видны)
  const turbo = new THREE.Group(); G.add(turbo);
  for (const s of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.035, 12, 24), mat(0xb0a690, 0.35, 0.9)); t.position.set(s * ew * 0.55, floorY + h * 0.3, (rear ? -1 : 1) * ln * 0.45); t.rotation.y = Math.PI / 2; turbo.add(t);
  }
  turbo.visible = false;
  G.userData.parts = { cover, cap, brace, acc, hoseM: hose, turbo };
  return G;
}
function buildTub(info, P, S) {
  if (!P || P.kind !== 'lid') return null;
  const zA = Math.min(P.z0, P.z1), zB = Math.max(P.z0, P.z1), L = Math.max(0.5, zB - zA - 0.06), W = Math.min(1.4, P.hw * 2 - 0.05), zc = (zA + zB) / 2;
  const topY = Math.min(S.prof(zc), S.prof(zA + 0.08), S.prof(zB - 0.08)) - 0.05, floorY = Math.max(info.R * 1.2, topY - 0.45);
  const G = new THREE.Group(); G.position.set(0, 0, zc); G.visible = false;
  const tub = new THREE.BoxGeometry(W, topY - floorY, L); tub.translate(0, (topY + floorY) / 2, 0);
  const carpet = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95, side: THREE.BackSide });
  G.add(new THREE.Mesh(tub, carpet));
  return G;
}

// ---------- применение настроек тюнинга к отсеку ----------
const STAGE_COL = [0x8a8f96, 0x8a8f96, 0xc8102e, 0x1e6bff];
export function applyLook(car, look = {}) {
  const u = car.userData;
  // диски: оттенок всех материалов колеса, кроме суппортов/дисков
  if (!u.rimMats) {
    // обод: снаружи колеса (у наружной плоскости шины) и большого радиуса; тормозной диск — глубже и меньше
    const rim = [], cal = [], bb = new THREE.Box3(), inv = new THREE.Matrix4();
    for (const w of u.wheels || []) {
      w.m.updateMatrixWorld(true); inv.copy(w.m.matrixWorld).invert();
      const side = Math.sign(w.m.position.x) || 1, R = u.R || 0.35, info = [];
      w.m.traverse(o => {
        if (!o.isMesh || o === w.blur) return;
        bb.copy(o.geometry.boundingBox || o.geometry.computeBoundingBox() || o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        info.push({ o, out: side > 0 ? bb.max.x : -bb.min.x, rad: Math.max(bb.max.y - bb.min.y, bb.max.z - bb.min.z) / 2 });
      });
      const face = Math.max(...info.map(i => i.out));
      for (const { o, out, rad } of info) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) {
          if (!m || m === u.blurMat || m.isShaderMaterial || m.blending === THREE.AdditiveBlending) continue;
          const nm = (o.name || '') + '|' + (m.name || '');
          if (/^cal|calli|caliper/i.test(o.name || '') || /calli|caliper/i.test(m.name || '')) { if (!/iron|disk|disc|rotor/i.test(nm)) cal.push(m); continue; }
          if (/iron|disk|disc|rotor|brake|tire|tyre|rubber|protector|sidewall/i.test(nm)) continue;
          const l = m.color.r * 0.3 + m.color.g * 0.59 + m.color.b * 0.11;
          if (!m.map && l < 0.25 && m.roughness > 0.7 && rad > R * 0.93) continue;   // резина
          if (rad < R * 0.66 || out < face - 0.12) continue;   // диск тормоза, ступица изнутри
          rim.push(m);
        }
      }
    }
    u.rimMats = [...new Set(rim)].map(m => ({ m, c: m.color.clone(), r: m.roughness, mt: m.metalness }));
    u.calMats = [...new Set(cal)].map(m => ({ m, c: m.color.clone() }));
  }
  const RIM = RIMS[look.rim || 0];
  for (const r of u.rimMats) {
    if (!RIM.c) { r.m.color.copy(r.c); r.m.roughness = r.r; r.m.metalness = r.mt; continue; }
    // светлые части окрашиваем, тёмные (резина в общей текстуре) почти не меняются
    r.m.color.set(RIM.c); if (!r.m.map) { r.m.metalness = RIM.mt; r.m.roughness = RIM.r; }
  }
  const CAL = CALS[look.cal || 0];
  for (const r of u.calMats) r.m.color.copy(CAL.c ? new THREE.Color(CAL.c) : r.c);
  // покрытие кузова
  const F = FINISH[look.fin || 0];
  for (const m of u.paints || []) {
    if (!m.userData.fin0) m.userData.fin0 = { r: m.roughness, mt: m.metalness, cc: m.clearcoat ?? 0, ccr: m.clearcoatRoughness ?? 0 };
    const o = m.userData.fin0;
    m.roughness = F.r ?? o.r; m.metalness = F.mt ?? o.mt;
    if ('clearcoat' in m) { m.clearcoat = F.cc ?? o.cc; m.clearcoatRoughness = F.ccr ?? o.ccr; }
    m.needsUpdate = true;
  }
}
export const RIMS = [
  { n: 'Заводские' }, { n: 'Серебро', c: '#d9dde2', mt: 1, r: 0.28 }, { n: 'Графит', c: '#4a4e55', mt: 0.9, r: 0.35 },
  { n: 'Чёрный глянец', c: '#141518', mt: 0.6, r: 0.18 }, { n: 'Чёрный мат', c: '#18191b', mt: 0.3, r: 0.7 },
  { n: 'Бронза', c: '#8a6a3c', mt: 1, r: 0.32 }, { n: 'Золото', c: '#d4af37', mt: 1, r: 0.22 }, { n: 'Хром', c: '#ffffff', mt: 1, r: 0.04 },
];
export const CALS = [
  { n: 'Заводские' }, { n: 'Красные', c: '#d0101b' }, { n: 'Жёлтые', c: '#f2c200' }, { n: 'Синие', c: '#1f5fe0' },
  { n: 'Чёрные', c: '#1a1b1e' }, { n: 'Зелёные', c: '#1f9a4a' }, { n: 'Оранжевые', c: '#ff6a12' },
];
export const FINISH = [
  { n: 'Заводское' }, { n: 'Глянец', r: 0.18, mt: 0.1, cc: 1, ccr: 0.03 }, { n: 'Металлик', r: 0.3, mt: 0.75, cc: 1, ccr: 0.05 },
  { n: 'Перламутр', r: 0.22, mt: 0.5, cc: 1, ccr: 0.02 }, { n: 'Мат', r: 0.62, mt: 0.15, cc: 0, ccr: 0.5 }, { n: 'Сатин', r: 0.42, mt: 0.45, cc: 0.3, ccr: 0.3 },
];
export function stageBay(car, stage = 0) {
  const T = car.userData.tune; if (!T?.bay) return;
  const p = T.bay.userData.parts; p.acc.color.setHex(STAGE_COL[stage] ?? STAGE_COL[0]); p.hoseM.color.setHex(stage >= 2 ? 0x1e4fd8 : 0x18191b);
  p.turbo.visible = stage >= 3;
}

// ---------- режим тюнинга: камера, касания, анимация ----------
export function makeTuner({ canvas, camera, getCar, carId, onPick }) {
  const st = { on: false, yaw: 0.6, pitch: 0.25, dist: 7, tgt: new THREE.Vector3(0, 0.7, 0), want: null, focus: null, drag: null };
  const rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pts = new Map(); let pinch = null, moved = 0;
  const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  canvas.addEventListener('pointerdown', e => {
    if (!st.on) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0;
    if (pts.size === 2) { st.drag = null; pinch = { d: spread(), z: st.dist }; } else st.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY };
  });
  addEventListener('pointermove', e => {
    if (!st.on) return; const q = pts.get(e.pointerId); if (q) { q.x = e.clientX; q.y = e.clientY; }
    if (pinch && pts.size >= 2) { st.dist = Math.min(11, Math.max(2.2, pinch.z * pinch.d / spread())); moved = 99; return; }
    const d = st.drag; if (!d || d.id !== e.pointerId) return;
    st.yaw -= (e.clientX - d.x) * 0.008; st.pitch = Math.max(-0.05, Math.min(1.35, st.pitch + (e.clientY - d.y) * 0.005));
    d.x = e.clientX; d.y = e.clientY; moved = Math.max(moved, Math.hypot(e.clientX - d.x0, e.clientY - d.y0)); st.want = null;
  });
  const up = e => {
    if (!st.on) return; pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
    const d = st.drag; if (d && d.id === e.pointerId) { st.drag = null; if (moved < 8 && e.target === canvas) tap(e.clientX, e.clientY); }
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = null; st.drag = null; });
  canvas.addEventListener('wheel', e => { if (!st.on) return; e.preventDefault(); st.dist = Math.min(11, Math.max(2.2, st.dist * Math.exp(e.deltaY * 0.0012))); }, { passive: false });

  function tap(x, y) {
    const car = getCar(), r = canvas.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    rc.setFromCamera(ndc, camera);
    const list = []; car.traverseVisible(o => { if (o.isMesh && !o.isSprite) { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!m.isShaderMaterial && m.blending !== THREE.AdditiveBlending && !(m.transparent && m.opacity < 0.3 && !m.transmission)) list.push(o); } });
    const h = rc.intersectObjects(list, false)[0]; if (!h) return onPick(null);
    let what = 'body';
    for (const w of car.userData.wheels) { let o = h.object; while (o) { if (o === w.m) { what = 'wheel'; st.wheel = w; break; } o = o.parent; } }
    const T = car.userData.tune;
    if (T) for (const k in T.parts) { let o = h.object; while (o) { if (o === T.parts[k].pivot) { what = k; break; } o = o.parent; } }
    if (what === 'body' && T) { // промах мимо открытой двери — по проёму: ближайшая деталь у точки касания
      const p = car.userData.body.worldToLocal(h.point.clone());
      if (T.bay?.visible && Math.abs(p.z - T.bay.position.z) < 0.6 && Math.abs(p.x) < 0.7) what = 'engine';
    }
    onPick(what, h);
  }
  function enter() { st.on = true; st.want = { yaw: getCar().rotation.y + 0.75, pitch: 0.26, dist: 7.2, at: [0, 0.65, 0] }; }
  function exit(snap) { st.on = false; const T = getCar()?.userData.tune; if (T) for (const k in T.parts) { T.parts[k].tgt = 0; if (snap) T.parts[k].t = 0; } if (snap) { st.kx = st.ky = 0; st.dm = 1; if (camera.view?.enabled) camera.clearViewOffset(); update(0); } }
  function toggle(k, v) { const T = getCar().userData.tune, P = T?.parts[k]; if (!P) return false; P.tgt = v ?? (P.tgt ? 0 : 1); return P.tgt > 0; }
  function focus(kind) {
    const car = getCar(), u = car.userData, T = u.tune, ry = car.rotation.y;
    const P = T?.parts[kind];
    if ((kind === 'engine' || kind === 'trunk') && P) {
      const z = P.hinge[2] < 0 || P.kind === 'hatch' ? -1 : 1;
      st.want = { yaw: ry + (z > 0 ? 0.4 : Math.PI - 0.4), pitch: kind === 'engine' ? 0.72 : 0.42, dist: kind === 'engine' ? 4.4 : 5, at: [0, 0.75, z * u.len * 0.32] };
    } else if (kind === 'wheel' && st.wheel) { const w = st.wheel.m.position; st.want = { yaw: ry + Math.sign(w.x) * (Math.PI / 2 - Math.sign(w.z) * 0.35), pitch: 0.1, dist: 3, at: [w.x, 0.36, w.z] }; }
    else if (kind?.startsWith('door') && P) st.want = { yaw: ry + P.sx * (Math.PI / 2 + 0.45), pitch: 0.28, dist: 5.2, at: [P.sx * 0.4, 0.8, P.z1 - 0.7] };
    else st.want = { yaw: st.yaw, pitch: 0.26, dist: 7.2, at: [0, 0.65, 0] };
  }
  function update(dt) {
    const car = getCar(); if (!car) return;
    const T = car.userData.tune;
    if (T) {
      let open = false;
      for (const k in T.parts) {
        const P = T.parts[k]; P.t += (P.tgt - P.t) * (1 - Math.exp(-dt * 5)); if (Math.abs(P.t - P.tgt) < 1e-3) P.t = P.tgt;
        const e = P.t * P.t * (3 - 2 * P.t); P.pivot.rotation.set(0, 0, 0); P.pivot.rotation[P.axis] = P.ang * e; if (P.t > 0.001) open = true;
      }
      if (T.bay) T.bay.visible = (T.parts.engine?.t || 0) > 0.001;
      if (T.tub) T.tub.visible = (T.parts.trunk?.t || 0) > 0.001;
      st.anyOpen = open;
    }
    // открыта панель справа — сдвигаем кадр, чтобы машина была левее и не пряталась под панелью
    const [sx, sy] = st.on && st.shift ? st.shift : [0, 0], f = Math.min(1, dt * 4);
    st.kx = (st.kx || 0) + (sx - (st.kx || 0)) * f; st.ky = (st.ky || 0) + (sy - (st.ky || 0)) * f;
    if (Math.abs(st.kx) + Math.abs(st.ky) > 0.002) camera.setViewOffset(1000, 1000, st.kx * 1000, st.ky * 1000, 1000, 1000);
    else if (camera.view?.enabled) { st.kx = st.ky = 0; camera.clearViewOffset(); }
    if (!st.on) return;
    if (st.want) {
      const W = st.want, k = 1 - Math.exp(-dt * 3);
      let dy = W.yaw - st.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); st.yaw += dy * k;
      st.pitch += (W.pitch - st.pitch) * k; st.dist += (W.dist - st.dist) * k;
      car.updateMatrixWorld(); st.tgt.lerp(car.localToWorld(new THREE.Vector3().fromArray(W.at)), k);
      if (Math.abs(dy) < 0.01 && Math.abs(W.dist - st.dist) < 0.02) st.want = null;
    }
    const cp = Math.cos(st.pitch);
    st.dm = (st.dm || 1) + ((st.dmul || 1) - (st.dm || 1)) * Math.min(1, dt * 4); const D = st.dist * st.dm;
    camera.position.set(st.tgt.x + Math.sin(st.yaw) * D * cp, Math.max(0.25, st.tgt.y + Math.sin(st.pitch) * D), st.tgt.z + Math.cos(st.yaw) * D * cp);
    camera.lookAt(st.tgt); if (camera.fov !== 42) { camera.fov = 42; camera.updateProjectionMatrix(); }
  }
  return { st, enter, exit, toggle, focus, update };
}

// разрезать один раз на машину (лениво — при первом входе в тюнинг)
export function prepTune(car, id) {
  if (car.userData.tune !== undefined) return car.userData.tune;
  if (!car.userData.model) return (car.userData.tune = null);
  try { car.userData.tune = split(car, id); } catch (e) { console.warn('tune split', e); car.userData.tune = null; }
  return car.userData.tune;
}
