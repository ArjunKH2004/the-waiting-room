// Santa's sleigh: in December (and up to Twelfth Night), on most in-world nights, it flies
// once across the sky outside the windows - Santa waving from his seat, a sack of presents
// behind him, eight reindeer and Rudolph out in front. The night and the moment are worked
// out from the shared clock, so everyone sees the same pass at the same time. Santa is a
// blocky character like the visitors, a little bigger and bulkier. Add ?santa to the page
// address to have him fly past straight away (and then again every minute), whatever the
// date or the time of day.
import * as THREE from 'three';
import { BlockyBody } from '../blocky.js';
import { santaArt } from '../presetArt.js';
import { pix, pixelTexture, shade } from '../pixelArt.js';
import { ROOM } from '../../../shared/config.js';
import { dayValue, mulberry32, DEFAULT_CLOCK } from '../../../shared/timeline.js';

const PASS = 52;                         // seconds across the sky
const NIGHT_FROM = 21 / 24, NIGHT_LEN = 7 / 24; // he comes between 21:00 and 04:00 (in-world)...
const NIGHTS = 0.7;                      // ...on about seven nights in ten
const LANE_Z = ROOM.windowZ + 34, LOW_Y = 12; // nearest point: 34 m out, 12 m up
const TEAM_SCALE = 1.5;
const BELLS_LEN = 44.07;                  // public/sounds/sleigh-bells.mp3, centred on the pass                  // the whole team, so it reads at that distance
const DOPPLER_C = 45;  // m/s: a much slowed-down speed of sound, so the bells' Doppler shift is audible

// Santa: the visitors' proportions, but broader, deeper and 15% taller.
const SANTA_DIMS = {
  head: [0.6, 0.54, 0.54], torso: [0.52, 0.44, 0.36], arm: [0.16, 0.38, 0.16], hand: 0.18,
  leg: [0.19, 0.32, 0.21], shoe: [0.22, 0.12, 0.28],
};
const SANTA_SCALE = 1.32;

/** Where the sleigh is u (0..1) of the way through a pass: x runs left to right, slowing
 *  as it passes the windows; it swoops down from the sky and climbs away again. */
function pathAt(u) {
  const s = 2 * u - 1;
  const x = 280 * (0.5 * s * s * s + 0.5 * s);
  const k = Math.min(1, Math.abs(x) / 280);
  return new THREE.Vector3(x, LOW_Y + 45 * k ** 2, LANE_Z + 90 * k ** 2);
}

/** How far (0..1) through tonight's pass the sleigh is at day value v, or -1. A pass belongs
 *  to the night that starts at 21:00 on in-world day n; whether he comes, and when, is drawn
 *  from n, so every visitor gets the same answer. */
function passAt(v, clock) {
  const n = Math.floor(v - NIGHT_FROM);
  const r = mulberry32(n * 7919 + 17);
  if (r() > NIGHTS) return -1;
  const len = PASS * 1000 / clock.dayLengthMs;
  const start = n + NIGHT_FROM + r() * (NIGHT_LEN - len);
  const u = (v - start) / len;
  return u >= 0 && u < 1 ? u : -1;
}

function inSeason(ms, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric', day: 'numeric' })
    .formatToParts(new Date(ms)).map((q) => [q.type, +q.value]));
  return p.month === 12 || (p.month === 1 && p.day <= 6);
}

export function buildSanta(scene, { timeZone = 'Asia/Kolkata', audio = null, clock = DEFAULT_CLOCK } = {}) {
  const forced = new URLSearchParams(location.search).has('santa');
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const team = new THREE.Group(); team.scale.setScalar(TEAM_SCALE); root.add(team); // built facing +z

  const disposables = [];
  const tex = (c) => { const t = pixelTexture(c); disposables.push(t); return t; };
  const solid = (hex, seed, amount = 0.08, extra = {}) => {
    const P = pix(16, 16, seed); P.fill(hex, amount);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.8, map: tex(P.c), ...extra }); disposables.push(m); return m;
  };
  const box = (size, m, parent, pos, rot) => {
    const g = new THREE.BoxGeometry(...size); disposables.push(g);
    const mesh = new THREE.Mesh(g, m); mesh.position.set(...pos); if (rot) mesh.rotation.set(...rot);
    parent.add(mesh); return mesh;
  };

  // ------------------------------------------------------------------ the sleigh
  const RED = '#b82127', GOLD = '#e2b33c';
  const red = solid(RED, 1), redD = solid(shade(RED, 0.72), 2), gold = solid(GOLD, 3, 0.1, { metalness: 0.4, roughness: 0.45 });
  const seatM = solid('#3d6b3a', 4), wood = solid('#6b4428', 5);
  const sleigh = new THREE.Group(); team.add(sleigh);
  // runners, curling up at the front
  for (const sx of [-0.72, 0.72]) {
    box([0.08, 0.08, 3.0], gold, sleigh, [sx, 0.04, 0.1]);
    box([0.08, 0.08, 0.36], gold, sleigh, [sx, 0.2, 1.68], [-0.9, 0, 0]);
    box([0.08, 0.3, 0.08], gold, sleigh, [sx, 0.44, 1.78]);
    box([0.08, 0.08, 0.2], gold, sleigh, [sx, 0.6, 1.7]);
    for (const z of [-0.8, 0.75]) box([0.07, 0.42, 0.07], gold, sleigh, [sx, 0.27, z]); // struts
  }
  // the body: a deep red tub, taller at the back, with a curled dash at the front
  box([1.5, 0.12, 2.4], redD, sleigh, [0, 0.5, 0]);                       // floor
  for (const sx of [-1, 1]) box([0.12, 0.62, 2.4], red, sleigh, [sx * 0.75, 0.86, 0]); // sides
  box([1.62, 1.15, 0.14], red, sleigh, [0, 1.1, -1.2]);                   // high back
  box([1.5, 0.75, 0.14], red, sleigh, [0, 0.95, 1.2], [-0.25, 0, 0]);       // dash
  box([1.5, 0.16, 0.34], red, sleigh, [0, 1.38, 1.33]);                     // dash curl
  for (const sx of [-1, 1]) { // gold trim along the top edges
    box([0.16, 0.07, 2.44], gold, sleigh, [sx * 0.75, 1.19, 0]);
    box([0.1, 0.1, 0.1], gold, sleigh, [sx * 0.8, 1.72, -1.2]);
  }
  box([1.66, 0.08, 0.18], gold, sleigh, [0, 1.7, -1.2]);
  box([1.54, 0.07, 0.38], gold, sleigh, [0, 1.48, 1.33]);
  box([1.38, 0.22, 0.6], seatM, sleigh, [0, 0.67, -0.25]);                 // the seat
  box([1.38, 0.62, 0.14], seatM, sleigh, [0, 1.0, -1.08]);                 // and its back cushion

  // the sack of presents, behind the seat, with a few boxes poking out
  const sack = new THREE.Group(); sack.position.set(0, 1.45, -1.55); sleigh.add(sack);
  const sackM = solid('#8a5a3a', 6, 0.1);
  box([1.1, 0.95, 0.75], sackM, sack, [0, 0, 0]);
  box([0.9, 0.2, 0.6], sackM, sack, [0, 0.56, 0]);
  box([0.18, 0.12, 0.18], solid('#d8c38a', 7), sack, [0.4, 0.62, 0.1]);   // the tie
  for (const [c, size, pos, ry] of [
    ['#2f7d4a', [0.36, 0.34, 0.36], [-0.26, 0.78, 0.05], 0.3],
    ['#2c5fa8', [0.3, 0.28, 0.3], [0.2, 0.8, -0.1], -0.4],
    ['#d8b23a', [0.24, 0.26, 0.24], [0.02, 0.88, 0.2], 0.1],
  ]) {
    const g = box(size, solid(c, size[0] * 100, 0.06), sack, pos, [0, ry, 0]);
    box([size[0] + 0.02, size[1] + 0.02, 0.06], solid('#c62a2e', 8), g, [0, 0, 0]); // ribbon
    box([0.06, size[1] + 0.02, size[2] + 0.02], solid('#c62a2e', 8), g, [0, 0, 0]);
  }
  // a little lantern on the dash
  const lampM = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb040, emissiveIntensity: 1.6 }); disposables.push(lampM);
  box([0.06, 0.3, 0.06], wood, sleigh, [0.62, 1.66, 1.38]);
  box([0.16, 0.2, 0.16], lampM, sleigh, [0.62, 1.88, 1.38]);

  // ------------------------------------------------------------------ Santa
  const santa = new BlockyBody({ hair: 'none', hat: 'none', extras: [] }, { art: santaArt, dims: SANTA_DIMS, scale: SANTA_SCALE });
  santa.group.position.set(0, 0.56, -0.32);
  sleigh.add(santa.group);
  santa.playEmote('wave'); santa.emoteLen = Infinity;

  // ------------------------------------------------------------------ reindeer
  const fur = solid('#8b5e3c', 10, 0.1), furD = solid('#6a4329', 11, 0.1), cream = solid('#e9dcc4', 12, 0.06);
  const antler = solid('#d9c7a2', 13, 0.06), hoof = solid('#2a211c', 14, 0.05), eye = solid('#15120f', 15, 0.02);
  const harness = solid('#a3262b', 16, 0.06);
  const noseM = new THREE.MeshStandardMaterial({ color: 0xff3a2a, emissive: 0xff2010, emissiveIntensity: 2.2 }); disposables.push(noseM);
  const deer = [];
  function reindeer(x, z, rudolph) {
    const g = new THREE.Group(); g.position.set(x, 0, z); team.add(g);
    const body = new THREE.Group(); body.position.y = 1.05; g.add(body);
    box([0.42, 0.44, 1.0], fur, body, [0, 0, 0]);
    box([0.36, 0.12, 0.8], cream, body, [0, -0.2, 0.02]);                // pale belly
    box([0.44, 0.1, 0.12], harness, body, [0, 0.0, 0.32]);               // girth strap
    box([0.12, 0.14, 0.1], cream, body, [0, 0.12, -0.54]);               // tail
    // neck and head
    const neck = new THREE.Group(); neck.position.set(0, 0.16, 0.42); body.add(neck);
    box([0.24, 0.48, 0.26], fur, neck, [0, 0.2, 0.06], [0.45, 0, 0]);
    box([0.32, 0.1, 0.32], harness, neck, [0, 0.06, 0.02], [0.45, 0, 0]);  // collar...
    box([0.09, 0.09, 0.09], gold, neck, [0, -0.02, 0.2]);                   // ...with a bell
    const head = new THREE.Group(); head.position.set(0, 0.48, 0.2); neck.add(head);
    box([0.3, 0.28, 0.34], fur, head, [0, 0, 0]);
    box([0.22, 0.18, 0.22], furD, head, [0, -0.05, 0.25]);                // muzzle
    box(rudolph ? [0.12, 0.12, 0.08] : [0.08, 0.07, 0.05], rudolph ? noseM : hoof, head, [0, -0.02, 0.38]);
    for (const s of [-1, 1]) {
      box([0.05, 0.06, 0.04], eye, head, [s * 0.1, 0.06, 0.17]);
      box([0.12, 0.06, 0.06], furD, head, [s * 0.2, 0.1, -0.06], [0, 0, s * 0.4]); // ears
      { // antlers: a beam with a couple of tines
        const a = new THREE.Group(); a.position.set(s * 0.1, 0.14, -0.04); a.rotation.z = -s * 0.35; head.add(a);
        box([0.05, 0.34, 0.05], antler, a, [0, 0.17, 0]);
        box([0.05, 0.16, 0.05], antler, a, [s * 0.05, 0.26, 0.07], [0.6, 0, 0]);
        box([0.05, 0.14, 0.05], antler, a, [0, 0.36, -0.03], [-0.5, 0, 0]);
        box([0.14, 0.05, 0.05], antler, a, [s * 0.06, 0.33, 0]);
      }
    }
    // legs: pivot at the top, a hoof at the bottom
    const legs = [];
    for (const [lx, lz, front] of [[-0.13, 0.38, true], [0.13, 0.38, true], [-0.13, -0.38, false], [0.13, -0.38, false]]) {
      const hip = new THREE.Group(); hip.position.set(lx, -0.16, lz); body.add(hip);
      box([0.1, 0.62, 0.1], furD, hip, [0, -0.31, 0]);
      box([0.11, 0.1, 0.12], hoof, hip, [0, -0.64, 0.01]);
      legs.push({ hip, front, left: lx < 0 });
    }
    const d = { g, body, neck, legs, phase: Math.random() * 6 };
    deer.push(d);
    return d;
  }
  const PAIR_GAP = 1.75, FIRST = 3.2;
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) reindeer(sx * 0.5, FIRST + i * PAIR_GAP, false);
  reindeer(0, FIRST + 4 * PAIR_GAP, true);
  // the traces: from the dash, past each pair, to Rudolph's collar
  const lead = FIRST + 4 * PAIR_GAP;
  for (const sx of [-1, 1]) {
    const len = FIRST + 3 * PAIR_GAP - 1.5;
    box([0.04, 0.04, len], harness, team, [sx * 0.5 - sx * 0.27, 1.12, 1.5 + len / 2]);
  }
  box([0.04, 0.04, PAIR_GAP + 0.4], harness, team, [0, 1.12, lead - PAIR_GAP / 2 - 0.2]);
  box([1.1, 0.04, 0.04], harness, team, [0, 1.12, FIRST + 3 * PAIR_GAP + 0.5]);
  // reins from Santa's hands to the front pair
  for (const sx of [-1, 1]) {
    const from = new THREE.Vector3(sx * 0.25, 1.4, 0.25), to = new THREE.Vector3(sx * 0.4, 1.25, FIRST);
    const r = box([0.03, 0.03, from.distanceTo(to)], solid('#5a3a24', 17, 0.05), team, [0, 0, 0]);
    r.position.copy(from).lerp(to, 0.5); r.lookAt(to);
  }

  // a soft magical glow, so the team shows against the night sky
  const glowing = new Set();
  team.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false;
    for (const m of [o.material].flat()) {
      if (!m.map || glowing.has(m)) continue;
      glowing.add(m); m.emissive = new THREE.Color(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = 0.32;
    }
  });

  // ------------------------------------------------------------------ sparkles
  // A trail of glittering specks shed from the runners: they drift down, twinkle and fade.
  // One Points object in world space (a ring of SPARKS), so it costs a single draw call.
  const SPARKS = 700, LIFE = 3.4;
  const sPos = new Float32Array(SPARKS * 3), sVel = new Float32Array(SPARKS * 3);
  const sAge = new Float32Array(SPARKS).fill(LIFE), sCol = new Float32Array(SPARKS * 3), sTint = new Float32Array(SPARKS * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3).setUsage(THREE.DynamicDrawUsage));
  disposables.push(sparkGeo);
  const glint = document.createElement('canvas'); glint.width = glint.height = 32;
  {
    const g = glint.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,240,200,0.8)'); r.addColorStop(1, 'rgba(255,220,150,0)');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32);
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(15, 2, 2, 28); g.fillRect(2, 15, 28, 2); // a little four-point star
  }
  const glintTex = new THREE.CanvasTexture(glint); disposables.push(glintTex);
  const sparkMat = new THREE.PointsMaterial({
    size: 1.5, map: glintTex, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
  });
  disposables.push(sparkMat);
  const sparks = new THREE.Points(sparkGeo, sparkMat); sparks.frustumCulled = false; sparks.visible = false;
  scene.add(sparks);
  const TINTS = [[1, 0.86, 0.45], [1, 1, 1], [1, 0.7, 0.35], [0.85, 0.92, 1]];
  let nextSpark = 0, sparkDebt = 0, sparksAlive = 0;
  const emitAt = new THREE.Vector3();
  function stepSparks(dt, emitting) {
    if (emitting) {
      sparkDebt += dt * 190; // specks a second
      while (sparkDebt >= 1) { // mostly from under the runners, a few off the sack
        sparkDebt -= 1;
        const i = nextSpark; nextSpark = (nextSpark + 1) % SPARKS;
        const side = Math.random() < 0.8 ? (Math.random() < 0.5 ? -0.72 : 0.72) : 0;
        emitAt.set(side + (Math.random() - 0.5) * 0.3, side ? 0.05 : 1.6, -1.4 - Math.random() * 0.6);
        sleigh.localToWorld(emitAt);
        sPos[i * 3] = emitAt.x; sPos[i * 3 + 1] = emitAt.y; sPos[i * 3 + 2] = emitAt.z;
        sVel[i * 3] = (Math.random() - 0.5) * 0.8; sVel[i * 3 + 1] = -0.4 - Math.random() * 0.9; sVel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
        const t = TINTS[(Math.random() * TINTS.length) | 0];
        sTint[i * 3] = t[0]; sTint[i * 3 + 1] = t[1]; sTint[i * 3 + 2] = t[2];
        sAge[i] = Math.random() * 0.3;
      }
    }
    sparksAlive = 0;
    const now = performance.now() / 1000;
    for (let i = 0; i < SPARKS; i++) {
      if (sAge[i] >= LIFE) { sCol[i * 3] = sCol[i * 3 + 1] = sCol[i * 3 + 2] = 0; continue; }
      sparksAlive++;
      sAge[i] += dt;
      sVel[i * 3 + 1] -= 0.25 * dt;                                  // they settle slowly
      sPos[i * 3] += sVel[i * 3] * dt; sPos[i * 3 + 1] += sVel[i * 3 + 1] * dt; sPos[i * 3 + 2] += sVel[i * 3 + 2] * dt;
      const fade = Math.max(0, 1 - sAge[i] / LIFE) ** 1.3;
      const tw = 0.55 + 0.45 * Math.sin(now * 14 + i * 2.3);        // twinkle
      const b = fade * tw;
      sCol[i * 3] = sTint[i * 3] * b; sCol[i * 3 + 1] = sTint[i * 3 + 1] * b; sCol[i * 3 + 2] = sTint[i * 3 + 2] * b;
    }
    sparks.visible = sparksAlive > 0;
    if (sparks.visible) { sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true; }
  }

  // ------------------------------------------------------------------ flying
  let inSeasonCache = { at: -1, v: false };
  const cam = new THREE.Vector3(), here = new THREE.Vector3(), ahead = new THREE.Vector3();
  const startedAt = Date.now();

  function update(dt, nowMs, camera) {
    let u;
    if (forced) {
      u = (((Date.now() - startedAt) / 1000 + 3) % 60) / PASS; // first pass right away, then every minute
    } else {
      if (Math.abs(nowMs - inSeasonCache.at) > 60_000) inSeasonCache = { at: nowMs, v: inSeason(nowMs, timeZone) };
      if (!inSeasonCache.v) { root.visible = false; audio?.sleigh(0); if (sparksAlive) stepSparks(dt, false); return; }
      u = passAt(dayValue(nowMs, clock), clock);
    }
    if (u < 0 || u >= 1) { root.visible = false; audio?.sleigh(0); if (sparksAlive) stepSparks(dt, false); return; }
    root.visible = true;

    here.copy(pathAt(u)); ahead.copy(pathAt(Math.min(1, u + 0.004)));
    if (u > 0.996) ahead.subVectors(here, pathAt(u - 0.004)).add(here);
    root.position.copy(here);
    const dx = ahead.x - here.x, dy = ahead.y - here.y, dz = ahead.z - here.z;
    const flat = Math.hypot(dx, dz);
    team.rotation.set(0, 0, 0);
    root.rotation.set(-Math.atan2(dy, flat) * 0.8, Math.atan2(dx, dz), 0, 'YXZ');
    // bank into the curve a little
    const turn = THREE.MathUtils.clamp((ahead.z - here.z) * 0.04, -0.2, 0.2);
    root.rotation.z = -turn;

    // the team gallops through the air, each one in its own stride
    const t = performance.now() / 1000;
    for (const d of deer) {
      const ph = t * 7.5 + d.phase;
      d.body.position.y = 1.05 + Math.sin(ph * 2) * 0.05;
      d.body.rotation.x = Math.sin(ph) * 0.06;
      d.neck.rotation.x = Math.sin(ph + 0.6) * 0.1;
      for (const L of d.legs) {
        const a = ph + (L.front ? 0 : Math.PI) + (L.left ? 0.35 : 0);
        L.hip.rotation.x = L.front ? -0.7 + Math.sin(a) * 0.55 : 0.7 + Math.sin(a) * 0.55; // stretched out, flying
      }
    }
    sleigh.position.y = Math.sin(t * 1.7) * 0.06;
    sleigh.rotation.z = Math.sin(t * 1.1) * 0.03;

    // Santa waves at the windows: he turns his head towards the lounge as he goes by
    santa.update(dt, { sitting: true, seatHeight: 0.22 });
    if (camera) {
      camera.getWorldPosition(cam);
      santa.head.updateWorldMatrix(true, false);
      const local = santa.group.worldToLocal(cam.clone());
      santa.head.rotation.y = THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -1.1, 1.1);
      // the sleigh bells: the recording runs across the middle of the pass, louder as he nears
      const dist = cam.distanceTo(here);
      // Doppler: the bells sound higher while he's coming towards you and drop as he passes,
      // from how fast he's closing on you (his velocity is ahead - here over 0.004 of the pass),
      // with sound slowed to DOPPLER_C so the shift can be heard.
      const closing = (dx * (cam.x - here.x) + dy * (cam.y - here.y) + dz * (cam.z - here.z))
        / (0.004 * PASS * Math.max(dist, 1e-3)); // m/s, + = towards you
      const rate = THREE.MathUtils.clamp(DOPPLER_C / (DOPPLER_C - closing), 0.85, 1.18);
      audio?.sleigh(Math.min(1, (60 / Math.max(60, dist)) ** 1.3), u * PASS - (PASS - BELLS_LEN) / 2, rate);
    } else {
      audio?.sleigh(0);
    }
    root.updateMatrixWorld(true);
    stepSparks(dt, true);
  }

  return { update, group: root, dispose() { scene.remove(root); scene.remove(sparks); for (const d of disposables) d.dispose?.(); santa.dispose(); } };
}
