// Out on the snowy balcony: snowballs you roll by walking into them (they pick up snow and
// grow as they go), snowmen you make by pushing a smaller ball up against a bigger one, and
// snowball fights. A new snowman wakes up and asks the obvious question; walk into one (once
// it has had a few seconds to enjoy being alive) and it falls apart.
//
// Your browser rolls the balls you push and tells the server; the server checks it, keeps the
// lounge's copy and passes it on (server/room.js onSnow). Snowmen are made and knocked over by
// the server so everyone agrees. Thrown snowballs are flown by every browser on its own.
import * as THREE from 'three';
import { SNOW, BALCONY, clampBall, canStack, grownRadius, onBalcony } from '../../shared/snow.js';
import { ROOM } from '../../shared/config.js';
import { snowTexture } from './scene/balcony.js';
import { textSprite } from './avatar.js';

const BODY_R = 0.28;           // how wide a character is, for pushing
const WIN = ROOM.windowZ;
const SNOWMAN_LINE = 'Do you wanna build a snowman?';
const ROLL_SEND_MS = 100;

const SMASH_SPEED = 3.4;  // faster than walking (2.4), i.e. running (4.4)
const ballGeo = new THREE.IcosahedronGeometry(1, 3);
const lumpGeo = new THREE.IcosahedronGeometry(1, 1);
const coalGeo = new THREE.BoxGeometry(1, 1, 1);  // also the scarf end and the twigs, scaled
// shared by every snowman (sized by scaling), so building and melting them allocates nothing
const noseGeo = new THREE.ConeGeometry(0.11, 0.7, 8);
const scarfGeo = new THREE.TorusGeometry(0.82, 0.14, 6, 18);
const splatGeo = new THREE.PlaneGeometry(0.42, 0.42);
const scratch = new THREE.Vector3();

/** A blocky boot print pressed into the snow, to match the blocky people: a square-toed sole
 *  and a heel, drawn as pixels (and kept crisp, no smoothing), darker round the rim. */
function footTexture() {
  const c = document.createElement('canvas'); c.width = 8; c.height = 16;
  const g = c.getContext('2d');
  const rim = 'rgba(112,132,160,0.7)', mid = 'rgba(150,168,192,0.55)';
  const block = (x, y, w, h) => { g.fillStyle = rim; g.fillRect(x, y, w, h); g.fillStyle = mid; g.fillRect(x + 1, y + 1, w - 2, h - 2); };
  block(1, 0, 6, 9);   // sole (toe at the top)
  block(2, 11, 4, 5);  // heel
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
/** A snow angel pressed into the snow, in the same blocky style as the boot prints: head at the
 *  top, wings fanned out from the shoulders, a skirt where the legs swept in and out. */
function angelTexture() {
  const N = 24, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(12, 4, 3.2, 0, Math.PI * 2); g.fill();                     // head
  g.fillRect(9, 7, 6, 9);                                                          // body
  for (const s of [-1, 1]) {                                                       // wings: arms swept from hip to over the head
    g.beginPath(); g.moveTo(12 + s * 2.5, 8.5); g.arc(12 + s * 2.5, 8.5, 9.5, s < 0 ? Math.PI * 0.6 : -Math.PI * 0.42, s < 0 ? Math.PI * 1.42 : Math.PI * 0.4); g.closePath(); g.fill();
  }
  g.beginPath(); g.moveTo(9, 15); g.lineTo(15, 15); g.lineTo(21, 23.5); g.lineTo(3, 23.5); g.closePath(); g.fill(); // skirt
  // blocky: solid pixels, a darker rim where the snow was pushed up
  const im = g.getImageData(0, 0, N, N), d = im.data, on = (x, y) => x >= 0 && y >= 0 && x < N && y < N && d[(y * N + x) * 4 + 3] > 100;
  const keep = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) keep.push(on(x, y));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    if (!keep[y * N + x]) { d[i + 3] = 0; continue; }
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const X = x + a, Y = y + b; return X < 0 || Y < 0 || X >= N || Y >= N || !keep[Y * N + X]; });
    [d[i], d[i + 1], d[i + 2], d[i + 3]] = edge ? [112, 132, 160, 180] : [150, 168, 192, 130];
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
function splatTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  let s = 17; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = 'rgba(250,252,255,0.95)';
  g.beginPath(); g.arc(64, 64, 26, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 14; i++) { // the splash: blobs flung out
    const a = r() * Math.PI * 2, d = 26 + r() * 30, rr = 4 + r() * 9;
    g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rr, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(200,215,230,0.6)';
  for (let i = 0; i < 40; i++) g.fillRect(40 + r() * 48, 40 + r() * 48, 2, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * scene, net (send / now), audio, hud (notice, splat), selfId(), players (Map of remote
 * visitors, each with .avatar.root), colliders (the lounge's, [x0,z0,x1,z1,h]).
 */
export function buildSnowPlay(scene, { net, audio, colliders = [], heard = () => ({ gain: 1, pan: 0 }), onHitSelf = () => {}, doorLeaves = () => [] }) {
  const group = new THREE.Group(); group.name = 'snowPlay'; scene.add(group);
  const snowMat = new THREE.MeshStandardMaterial({ map: snowTexture([2, 2], 13), roughness: 0.9, emissive: 0xdfe8f2, emissiveIntensity: 0.12 });
  const coal = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.7 });
  const carrot = new THREE.MeshStandardMaterial({ color: 0xe8772e, roughness: 0.6 });
  const twig = new THREE.MeshStandardMaterial({ color: 0x5b3e2b, roughness: 0.9 });
  const scarf = new THREE.MeshStandardMaterial({ color: 0xc23b3b, roughness: 0.85 });
  // the balcony's planters and bench: balls bump into them
  const blockers = colliders.filter(([x0, z0, x1, z1]) => onBalcony((x0 + x1) / 2, (z0 + z1) / 2));

  const balls = new Map();   // i -> { i, x, z, r, mesh, tx, tz, owner, ownedUntil, dirty, sentAt, born }
  const men = new Map();     // i -> { i, x, z, rb, rh, ry, at, group, head, ... }
  let selfId = null;

  // ------------------------------------------------------------------ loose balls
  function addBall(b, fresh = false) {
    let o = balls.get(b.i);
    if (!o) {
      const mesh = new THREE.Mesh(ballGeo, snowMat); mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, 0));
      group.add(mesh);
      o = { i: b.i, x: b.x, z: b.z, r: b.r, mesh, tx: b.x, tz: b.z, owner: null, ownedUntil: 0, born: fresh ? 0 : 1 };
      balls.set(b.i, o);
    }
    Object.assign(o, { tx: b.x, tz: b.z, r: b.r });
    if (!fresh && o.born >= 1) { o.x = b.x; o.z = b.z; }
    placeBall(o);
    return o;
  }
  function placeBall(o) {
    const k = o.born < 1 ? o.born * o.born * (3 - 2 * o.born) : 1;
    o.mesh.scale.setScalar(Math.max(0.001, o.r * k));
    o.mesh.position.set(o.x, o.r * k * 0.94, o.z);
  }
  function removeBall(i) { const o = balls.get(i); if (!o) return null; group.remove(o.mesh); balls.delete(i); return o; }
  const axis = new THREE.Vector3(), spin = new THREE.Quaternion();
  function roll(o, dx, dz) {
    const d = Math.hypot(dx, dz); if (d < 1e-5) return;
    axis.set(dz / d, 0, -dx / d);
    spin.setFromAxisAngle(axis, d / Math.max(0.05, o.r));
    o.mesh.quaternion.premultiply(spin);
  }

  // ------------------------------------------------------------------ snowmen
  function addMan(m, { fromHead = null, alive = true } = {}) {
    removeMan(m.i, false);
    const g = new THREE.Group(); g.position.set(m.x, 0, m.z); g.rotation.y = m.ry || 0; group.add(g);
    const body = new THREE.Mesh(ballGeo, snowMat); body.scale.setScalar(m.rb); body.position.y = m.rb * 0.92;
    body.castShadow = body.receiveShadow = true; g.add(body);
    const neckY = m.rb * 1.8;
    const head = new THREE.Group(); head.position.y = neckY + m.rh * 0.85; g.add(head);
    const skull = new THREE.Mesh(ballGeo, snowMat); skull.scale.setScalar(m.rh); skull.castShadow = skull.receiveShadow = true; head.add(skull);
    // face: coal eyes, a carrot nose, a coal smile - pressed into the front of the head
    const front = (x, y) => m.rh * Math.sqrt(Math.max(0, 1 - (x / m.rh) ** 2 - (y / m.rh) ** 2));
    const eyes = [];
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(coalGeo, coal); e.scale.set(m.rh * 0.16, m.rh * 0.16, m.rh * 0.1);
      const x = s * m.rh * 0.32, y = m.rh * 0.22; e.position.set(x, y, front(x, y) - m.rh * 0.02); head.add(e); eyes.push(e);
    }
    const nose = new THREE.Mesh(noseGeo, carrot); nose.scale.setScalar(m.rh);
    nose.rotation.x = Math.PI / 2; nose.position.set(0, 0, m.rh * 1.2); head.add(nose);
    for (let k = -2; k <= 2; k++) {
      const d = new THREE.Mesh(coalGeo, coal); d.scale.setScalar(m.rh * 0.08);
      const x = k * m.rh * 0.14, y = -m.rh * 0.36 + (k * k) * m.rh * 0.035; // a smile
      d.position.set(x, y, front(x, y) - m.rh * 0.01); head.add(d);
    }
    // a scarf round the neck, its end hanging down the front
    const wrap = new THREE.Mesh(scarfGeo, scarf); wrap.scale.setScalar(m.rh);
    wrap.rotation.x = Math.PI / 2; wrap.position.y = neckY + m.rh * 0.08; g.add(wrap);
    const tail = new THREE.Mesh(coalGeo, scarf); tail.scale.set(m.rh * 0.26, m.rh * 0.8, m.rh * 0.08);
    tail.position.set(m.rh * 0.35, neckY - m.rh * 0.35, m.rb * 0.78); tail.rotation.z = 0.15; g.add(tail);
    // coal buttons and twig arms
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(coalGeo, coal); b.scale.setScalar(m.rb * 0.1);
      const a = 0.35 - k * 0.38; b.position.set(0, m.rb * 0.92 + Math.sin(a) * m.rb, Math.cos(a) * m.rb * 0.98); g.add(b);
    }
    const arms = [];
    for (const s of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(s * m.rb * 0.85, m.rb * 1.25, 0); arm.rotation.z = s * -0.55 + (s > 0 ? 0 : 0); g.add(arm);
      const stick = new THREE.Mesh(coalGeo, twig); stick.scale.set(m.rb * 1.1, 0.035, 0.035); stick.position.x = s * m.rb * 0.5; arm.add(stick);
      for (const [f, a] of [[0.85, 0.7], [0.65, -0.6]]) {
        const fi = new THREE.Mesh(coalGeo, twig); fi.scale.set(m.rb * 0.3, 0.025, 0.025);
        fi.position.x = s * m.rb * f; fi.rotation.z = s * a; fi.position.y = 0.04; arm.add(fi);
      }
      arm.userData.base = arm.rotation.z; arms.push(arm);
    }
    const o = { ...m, group: g, head, eyes, arms, neckY, look: 0, bubble: null, bubbleT: 0, blink: 2 + Math.random() * 3, wave: 0,
      intro: fromHead ? 0 : 1, from: fromHead, alive: alive ? 1 : 0, talked: 0, nearAt: 0 };
    if (fromHead) { o.headHome = head.position.clone(); }
    if (!alive) for (const e of eyes) e.scale.y = 0.0001;
    men.set(m.i, o);
    return o;
  }
  function removeMan(i, burst = true) {
    const o = men.get(i); if (!o) return;
    if (o.bubble) { o.bubble.material.map.dispose(); o.bubble.material.dispose(); }
    group.remove(o.group); men.delete(i);
    if (burst) {
      const top = o.neckY + o.rh * 1.7;
      puff(o.x, o.rb, o.z, 90, 2.6, 0.9);
      puff(o.x, o.neckY + o.rh, o.z, 50, 2.2, 0.7);
      for (let k = 0; k < 9; k++) chunk(o.x, 0.3 + Math.random() * top, o.z, 0.08 + Math.random() * 0.16);
      audio.sfx('snowCrumble', heard(o.x, o.z));
    }
  }
  function say(o, text) {
    if (o.bubble) { o.group.remove(o.bubble); o.bubble.material.map.dispose(); o.bubble.material.dispose(); }
    o.bubble = textSprite(text, { bg: 'rgba(245,241,232,0.92)', fg: '#1d1f22' });
    o.bubble.center.set(0.5, 0);
    o.bubble.position.y = o.neckY + o.rh * 2.2 + 0.25;
    o.group.add(o.bubble);
    o.bubbleT = 6; o.wave = 2.4;
    const h = heard(o.x, o.z);
    audio.babble(text, { pitch: 1.55, volume: h.gain });
  }

  // ------------------------------------------------------------------ particles: puffs and chunks
  const PN = 900;
  const pPos = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN);
  const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const flake = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'), grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.6, 'rgba(255,255,255,0.6)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
  })();
  const pMat = new THREE.PointsMaterial({ map: flake, size: 0.11, transparent: true, depthWrite: false, color: 0xf4f7fb });
  const pts = new THREE.Points(pGeo, pMat); pts.frustumCulled = false; group.add(pts);
  for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -999;
  let pNext = 0;
  function puff(x, y, z, n = 26, speed = 1.6, up = 0.6) {
    for (let k = 0; k < n; k++) {
      const i = pNext; pNext = (pNext + 1) % PN;
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2 - 0.2, v = speed * (0.3 + Math.random() * 0.7);
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pVel[i * 3] = Math.cos(a) * Math.cos(e) * v; pVel[i * 3 + 1] = Math.sin(e) * v + up; pVel[i * 3 + 2] = Math.sin(a) * Math.cos(e) * v;
      pLife[i] = 0.5 + Math.random() * 0.6;
    }
  }
  const chunks = [];
  function chunk(x, y, z, s) {
    const m = new THREE.Mesh(lumpGeo, snowMat); m.scale.setScalar(s); m.position.set(x, y, z); m.castShadow = true; group.add(m);
    const a = Math.random() * Math.PI * 2, v = 1.2 + Math.random() * 2;
    chunks.push({ m, s, vx: Math.cos(a) * v, vy: 1.5 + Math.random() * 2.5, vz: Math.sin(a) * v, life: 2.2 + Math.random() });
  }

  // ------------------------------------------------------------------ splats on the window
  // ------------------------------------------------------------------ footprints
  // Everyone out on the balcony leaves a trail of boot prints that slowly fill back in. They're
  // one instanced mesh (a ring of FP_N prints, the oldest reused first), so it's one draw call.
  const FP_N = 220, FP_LIFE = 90, FP_STEP = 0.42;
  const fpMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 0.3).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: footTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), FP_N);
  fpMesh.frustumCulled = false; fpMesh.renderOrder = 1; group.add(fpMesh);
  const fpBorn = new Float32Array(FP_N).fill(-1e9), fpRot = new Float32Array(FP_N), fpX = new Float32Array(FP_N), fpZ = new Float32Array(FP_N);
  const fpM = new THREE.Matrix4(), fpQ = new THREE.Quaternion(), fpP = new THREE.Vector3(), fpS = new THREE.Vector3(), fpUp = new THREE.Vector3(0, 1, 0);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < FP_N; i++) fpMesh.setMatrixAt(i, zero);
  let fpNext = 0, fpClock = 0, fpFade = 0;
  const walkers = new Map(); // id -> { x, z, left }
  const putPrint = (i, k) => {
    fpQ.setFromAxisAngle(fpUp, fpRot[i]); fpP.set(fpX[i], 0.016, fpZ[i]); fpS.setScalar(k);
    fpMesh.setMatrixAt(i, k > 0 ? fpM.compose(fpP, fpQ, fpS) : zero);
  };
  function stepPrints(dt, people) {
    fpClock += dt;
    let changed = false;
    for (const p of people) {
      if (!onBalcony(p.x, p.z) || p.z < WIN + 0.3 || (p.y || 0) > 0.05) { walkers.delete(p.id); continue; }
      const w = walkers.get(p.id);
      if (!w) { walkers.set(p.id, { x: p.x, z: p.z, left: false, seen: fpClock }); continue; }
      w.seen = fpClock;
      const dx = p.x - w.x, dz = p.z - w.z, d = Math.hypot(dx, dz);
      if (d < FP_STEP) continue;
      if (d > 2) { w.x = p.x; w.z = p.z; continue; } // jumped (teleport, reconnect): no trail
      const yaw = Math.atan2(dx, dz), side = w.left ? 1 : -1;
      const i = fpNext; fpNext = (fpNext + 1) % FP_N;
      fpX[i] = p.x + Math.cos(yaw) * side * 0.1; fpZ[i] = p.z - Math.sin(yaw) * side * 0.1;
      fpRot[i] = yaw + Math.PI; fpBorn[i] = fpClock; putPrint(i, 1); // (+PI: the texture's toe is at -z)
      w.x = p.x; w.z = p.z; w.left = !w.left; changed = true;
    }
    for (const [id, w] of walkers) if (fpClock - w.seen > 5) walkers.delete(id);
    // fill back in: shrink away over their last 20 s (checked twice a second, not every frame)
    if ((fpFade += dt) > 0.5) {
      fpFade = 0;
      for (let i = 0; i < FP_N; i++) {
        const age = fpClock - fpBorn[i];
        if (age < FP_LIFE - 20 || age > FP_LIFE + 1) continue;
        putPrint(i, Math.max(0, (FP_LIFE - age) / 20)); changed = true;
      }
    }
    if (changed) fpMesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ snow angels
  // Lying back in the snow (the 'angel' emote) presses an angel into it: it shows as the arms and
  // legs sweep, stays a couple of minutes, then fills back in. Each client sees the emote, so
  // everyone gets the same angel without any extra messages.
  const ANGEL_LIFE = 150, ANGEL_MAX = 8;
  const angelTex = angelTexture(), angelGeo = new THREE.PlaneGeometry(1.75, 1.75).rotateX(-Math.PI / 2);
  const angels = [], making = new Map(); // id -> the angel being pressed in now
  function stepAngels(dt, people) {
    for (const p of people) {
      const b = p.avatar?.body, t = b?.emote === 'angel' ? b.emoteT : -1;
      let a = making.get(p.id);
      if (t < 0.6 || b.angelCut) { if (a) making.delete(p.id); continue; }
      if (!a) {
        if (b.angelStamped || !onBalcony(p.x, p.z) || p.z < WIN + 0.3) continue;
        b.angelStamped = true;
        const yaw = p.avatar.root?.rotation.y || 0;
        const m = new THREE.Mesh(angelGeo, new THREE.MeshBasicMaterial({ map: angelTex, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
        m.position.set(p.x - Math.sin(yaw) * 0.42, 0.017, p.z - Math.cos(yaw) * 0.42); m.rotation.y = yaw; m.renderOrder = 1;
        group.add(m);
        a = { m, life: ANGEL_LIFE, depth: 0 }; angels.push(a); making.set(p.id, a);
        if (angels.length > ANGEL_MAX) { const o = angels.shift(); o.m.removeFromParent(); o.m.material.dispose(); }
      }
      a.depth = Math.max(a.depth, Math.min(1, (t - 0.6) / 3)); // deeper with each sweep
    }
    for (let k = angels.length - 1; k >= 0; k--) {
      const a = angels[k]; a.life -= dt;
      a.m.material.opacity = a.depth * Math.min(1, a.life / 30);
      if (a.life <= 0) { a.m.removeFromParent(); a.m.material.dispose(); angels.splice(k, 1); }
    }
  }

  const splatTex = splatTexture();
  const splats = [];
  /** A splat on the window - or, if it hit the shut balcony door, stuck to that door leaf so it
   *  slides away with it when the door opens (instead of hanging in the air). */
  function glassSplat(x, y, z) {
    const m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.95 }));
    m.rotation.z = Math.random() * 6; m.renderOrder = 4;
    const leaf = Math.abs(x - BALCONY.door.x) < BALCONY.door.w / 2 + 0.05 && y < BALCONY.door.h
      ? doorLeaves().find((l) => Math.abs(l.position.x - x) <= BALCONY.door.w / 4 + 0.05) : null;
    let minY = 0.4;
    if (leaf) {
      leaf.updateWorldMatrix(true, false);
      const at = leaf.worldToLocal(scratch.set(x, y, 0));
      m.position.set(at.x, at.y, 0.035); // on the leaf's outer face
      minY = 0.12 - leaf.position.y;     // (its own coordinates: no lower than the bottom rail)
      leaf.add(m);
    } else { m.position.set(x, y, z); group.add(m); }
    splats.push({ m, life: 22, minY });
    if (splats.length > 14) { const o = splats.shift(); o.m.removeFromParent(); o.m.material.dispose(); }
  }

  // ------------------------------------------------------------------ thrown snowballs
  const flying = [];
  function launch(by, x, y, z, vx, vy, vz) {
    const m = new THREE.Mesh(lumpGeo, snowMat); m.scale.setScalar(0.085); m.position.set(x, y, z); group.add(m);
    flying.push({ by, m, vx, vy, vz, t: 0 });
  }
  function land(f, kind, hitId = null) {
    const p = f.m.position;
    group.remove(f.m);
    if (kind === 'glass') glassSplat(p.x, p.y, WIN + 0.07);
    puff(p.x, p.y, p.z, kind === 'player' ? 34 : 22, kind === 'player' ? 1.8 : 1.3, 0.4);
    audio.sfx('snowHit', heard(p.x, p.z));
    if (kind === 'player' && hitId === selfId) onHitSelf();
  }

  // ------------------------------------------------------------------ the API
  return {
    group,
    get balls() { return balls; }, get men() { return men; }, // (for the console and tests)
    setSelf(id) { selfId = id; },
    /** The lounge's snow, as the server sent it on arrival. */
    setState(st) {
      for (const i of [...balls.keys()]) removeBall(i);
      for (const i of [...men.keys()]) removeMan(i, false);
      for (const b of st?.balls || []) addBall(b);
      for (const m of st?.men || []) addMan(m, { alive: true });
    },
    onMsg(m, now, people) {
      switch (m.a) {
        case 'ball': {
          const o = balls.get(m.i);
          if (m.by && m.by === selfId) return;
          if (o && !m.by) { // the server putting one of ours right
            Object.assign(o, { x: m.x, z: m.z, tx: m.x, tz: m.z, r: m.r, owner: null, ownedUntil: 0, dirty: false }); placeBall(o); return;
          }
          const b = addBall(m, !o && m.fresh);
          if (m.by) { b.owner = m.by; b.ownedUntil = now + 800; }
          return;
        }
        case 'man': {
          const head = balls.get(m.rm?.[0]);
          const from = head ? { x: head.x, y: head.mesh.position.y, z: head.z, q: head.mesh.quaternion.clone() } : null;
          for (const i of m.rm || []) removeBall(i);
          if (m.melted != null) removeMan(m.melted, true);
          addMan(m.man, { fromHead: from, alive: false });
          audio.sfx('snowStack', heard(m.man.x, m.man.z));
          return;
        }
        case 'break': removeMan(m.i, true); return;
        case 'smash': { // a big ball run into: it bursts
          const b = removeBall(m.i); if (!b) return;
          puff(b.x, b.r, b.z, Math.round(40 + b.r * 80), 2.4, 0.8);
          for (let k = 0; k < 4 + Math.round(b.r * 8); k++) chunk(b.x + (Math.random() - 0.5) * b.r, 0.1 + Math.random() * b.r * 1.6, b.z + (Math.random() - 0.5) * b.r, 0.06 + Math.random() * b.r * 0.3);
          audio.sfx('snowCrumble', heard(b.x, b.z));
          return;
        }
        case 'throw': {
          launch(m.id, m.x, m.y, m.z, m.vx, m.vy, m.vz);
          const who = people.find((p) => p.id === m.id);
          if (who?.avatar) { who.avatar.body.playEmote('throw'); who.avatar.body.emoteLen = 0.7; }
          audio.sfx('snowThrow', heard(m.x, m.z));
          return;
        }
        default:
      }
    },

    /** You throw a snowball from (x, y, z) with velocity v. */
    throwBall(x, y, z, v) {
      launch(selfId, x, y, z, v.x, v.y, v.z);
      net.send({ t: 'snow', a: 'throw', x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), vx: +v.x.toFixed(2), vy: +v.y.toFixed(2), vz: +v.z.toFixed(2) });
      audio.sfx('snowThrow', { gain: 0.8, pan: 0 });
    },

    /**
     * After you move (from px, pz to s.x, s.z): push any ball you walked into, bump into
     * snowmen (or knock one over), and keep you out of the balls you're not pushing.
     */
    afterMove(s, px, pz, now) {
      if (!onBalcony(s.x, s.z) && s.z < WIN) return;
      const mx = s.x - px, mz = s.z - pz, ml = Math.hypot(mx, mz);
      for (const b of balls.values()) {
        if (b.stacking) continue;
        const R = b.r + BODY_R;
        const dx = b.x - s.x, dz = b.z - s.z, d = Math.hypot(dx, dz);
        if (d >= R || d < 1e-6) continue;
        const theirs = b.owner && b.owner !== selfId && now < b.ownedUntil;
        // running (Shift) into a big one smashes it
        if (ml > 1e-4 && !theirs && dx * mx + dz * mz > 0 && (s.speed || 0) > SMASH_SPEED && b.r >= SNOW.smashMin) {
          if (!b.smashing) { b.smashing = true; net.send({ t: 'snow', a: 'smash', i: b.i }); setTimeout(() => { b.smashing = false; }, 1500); }
        } else if (ml > 1e-4 && !theirs && dx * mx + dz * mz > 0) {
          // pushed: the ball rolls on ahead of you, steered a little towards where you're walking
          let ux = dx / d + (mx / ml) * 0.6, uz = dz / d + (mz / ml) * 0.6; const ul = Math.hypot(ux, uz); ux /= ul; uz /= ul;
          let nx = s.x + ux * R, nz = s.z + uz * R;
          // other balls: stack onto a bigger one, or bump against it
          for (const c of balls.values()) {
            if (c === b) continue;
            const cd = Math.hypot(nx - c.x, nz - c.z), touch = b.r + c.r;
            if (cd >= touch) continue;
            if (canStack(b, c) && !c.stacking) { b.stacking = c.stacking = true; net.send({ t: 'snow', a: 'stack', i: b.i, j: c.i }); setTimeout(() => { b.stacking = c.stacking = false; }, 1500); }
            nx = c.x + ((nx - c.x) / (cd || 1)) * touch; nz = c.z + ((nz - c.z) / (cd || 1)) * touch;
          }
          for (const o of men.values()) {
            const cd = Math.hypot(nx - o.x, nz - o.z), touch = b.r + o.rb;
            if (cd < touch) { nx = o.x + ((nx - o.x) / (cd || 1)) * touch; nz = o.z + ((nz - o.z) / (cd || 1)) * touch; }
          }
          for (const [x0, z0, x1, z1] of blockers) {
            const cx = Math.max(x0, Math.min(nx, x1)), cz = Math.max(z0, Math.min(nz, z1)), cd = Math.hypot(nx - cx, nz - cz);
            if (cd < b.r) { if (cd > 1e-5) { nx = cx + ((nx - cx) / cd) * b.r; nz = cz + ((nz - cz) / cd) * b.r; } else { nx = b.x; nz = b.z; } }
          }
          const at = clampBall(nx, nz, b.r);
          const moved = Math.hypot(at.x - b.x, at.z - b.z);
          if (moved > 1e-4) {
            roll(b, at.x - b.x, at.z - b.z);
            b.x = b.tx = at.x; b.z = b.tz = at.z;
            b.r = grownRadius(b.r, moved);
            Object.assign(b, clampBall(b.x, b.z, b.r)); b.tx = b.x; b.tz = b.z;
            b.owner = selfId; b.ownedUntil = now + 800; b.dirty = true;
            placeBall(b);
          }
        }
        // whatever happened, you don't walk into the ball
        const ex = s.x - b.x, ez = s.z - b.z, e = Math.hypot(ex, ez) || 1;
        if (e < b.r + BODY_R) { s.x = b.x + (ex / e) * (b.r + BODY_R); s.z = b.z + (ez / e) * (b.r + BODY_R); }
      }
      for (const o of men.values()) {
        const R = o.rb + BODY_R;
        const dx = o.x - s.x, dz = o.z - s.z, d = Math.hypot(dx, dz);
        if (d >= R) continue;
        if (ml > 1e-4 && dx * mx + dz * mz > 0 && now - o.at > SNOW.grace && !o.breaking) {
          o.breaking = true; net.send({ t: 'snow', a: 'break', i: o.i });
          setTimeout(() => { o.breaking = false; }, 1500);
        }
        const e = d || 1; s.x = o.x - (dx / e) * R; s.z = o.z - (dz / e) * R;
      }
    },

    /** people: [{ id, x, z, y, avatar }] - you and everyone else, for hits and for snowmen to look at. */
    update(dt, now, people, self) {
      // send where the balls you're rolling have got to
      for (const b of balls.values()) {
        if (b.dirty && b.owner === selfId && now - (b.sentAt || 0) >= ROLL_SEND_MS) {
          b.dirty = false; b.sentAt = now;
          net.send({ t: 'snow', a: 'push', i: b.i, x: +b.x.toFixed(3), z: +b.z.toFixed(3), r: +b.r.toFixed(3) });
        }
        // balls someone else is rolling glide to where they've been seen; new ones grow in
        if (b.owner !== selfId || now > b.ownedUntil) {
          const k = Math.min(1, dt * 12), nx = b.x + (b.tx - b.x) * k, nz = b.z + (b.tz - b.z) * k;
          if (Math.abs(nx - b.x) + Math.abs(nz - b.z) > 1e-5) { roll(b, nx - b.x, nz - b.z); b.x = nx; b.z = nz; placeBall(b); }
        }
        if (b.born < 1) { b.born = Math.min(1, b.born + dt * 1.6); placeBall(b); }
      }
      // snowmen: settle the head on, wake up, look at whoever is nearest, blink, talk
      for (const o of men.values()) {
        if (o.intro < 1) {
          o.intro = Math.min(1, o.intro + dt * 2.2);
          const e = o.intro * o.intro * (3 - 2 * o.intro);
          if (o.from) {
            const local = o.group.worldToLocal(scratch.set(o.from.x, o.from.y, o.from.z));
            o.head.position.lerpVectors(local, o.headHome, e);
            o.head.position.y += Math.sin(e * Math.PI) * 0.35; // hops up
          }
          if (o.intro >= 1) { o.head.position.copy(o.headHome || o.head.position); o.wakeAt = now + 650; }
        } else if (!o.alive && now >= (o.wakeAt || 0)) {
          o.alive = 0.001; // eyes open...
        }
        if (o.alive > 0 && o.alive < 1) {
          o.alive = Math.min(1, o.alive + dt * 3);
          for (const e of o.eyes) e.scale.y = o.rh * 0.16 * o.alive;
          if (o.alive >= 1 && !o.talked) { o.talked = now; say(o, SNOWMAN_LINE); }
        }
        if (o.alive < 1) continue;
        // who's nearest?
        let best = null, bd = 7;
        for (const p of people) { const d = Math.hypot(p.x - o.x, p.z - o.z); if (d < bd) { bd = d; best = p; } }
        let want = 0;
        if (best) {
          const world = Math.atan2(best.x - o.x, best.z - o.z);
          want = ((world - o.group.rotation.y + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          want = Math.max(-1.3, Math.min(1.3, want));
          // you came over to say hello: it asks again (it only knows the one line)
          if (best.self && bd < o.rb + 2 && now - o.talked > 45000) { o.talked = now; say(o, SNOWMAN_LINE); }
        }
        o.look += (want - o.look) * Math.min(1, dt * 3);
        o.head.rotation.y = o.look;
        // blink
        o.blink -= dt;
        const shut = o.blink < 0.12 && o.blink > 0;
        for (const e of o.eyes) e.scale.y = o.rh * 0.16 * (shut ? 0.15 : 1);
        if (o.blink <= 0) o.blink = 2.5 + Math.random() * 4;
        // talking: a little bob, and a wave of the twig arm
        if (o.wave > 0) {
          o.wave -= dt;
          o.head.position.y = (o.headHome?.y ?? o.head.position.y) + Math.abs(Math.sin(o.wave * 9)) * 0.03;
          o.arms[1].rotation.z = o.arms[1].userData.base + Math.sin(o.wave * 10) * 0.35 * Math.min(1, o.wave);
        }
        if (o.bubble) {
          o.bubbleT -= dt;
          o.bubble.material.opacity = Math.min(1, o.bubbleT);
          if (o.bubbleT <= 0) { o.group.remove(o.bubble); o.bubble.material.map.dispose(); o.bubble.material.dispose(); o.bubble = null; }
        }
      }
      // thrown snowballs
      for (let k = flying.length - 1; k >= 0; k--) {
        const f = flying[k], p = f.m.position;
        let done = null, hitId = null;
        const steps = 3, h = dt / steps;
        for (let st = 0; st < steps && !done; st++) {
          f.vy -= SNOW.gravity * h;
          const ox = p.x, oz = p.z;
          p.x += f.vx * h; p.y += f.vy * h; p.z += f.vz * h; f.t += h;
          // people
          for (const q of people) {
            if (q.id === f.by) continue;
            const top = q.top ?? 1.85, feet = q.y || 0;
            if (Math.hypot(q.x - p.x, q.z - p.z) < 0.36 && p.y > feet + 0.1 && p.y < feet + top) { done = 'player'; hitId = q.id; break; }
          }
          if (done) break;
          // snowmen and loose balls
          for (const o of men.values()) {
            if (Math.hypot(o.x - p.x, o.rb * 0.92 - p.y, o.z - p.z) < o.rb + 0.06) { done = 'snow'; break; }
            const hy = o.neckY + o.rh * 0.85;
            if (Math.hypot(o.x - p.x, hy - p.y, o.z - p.z) < o.rh + 0.06) { done = 'snow'; o.wave = 1; break; }
          }
          if (done) break;
          for (const b of balls.values()) if (Math.hypot(b.x - p.x, b.r * 0.94 - p.y, b.z - p.z) < b.r + 0.06) { done = 'snow'; break; }
          if (done) break;
          // the window (unless it's sailing through the open door)
          if (oz >= WIN + 0.05 && p.z < WIN + 0.05) {
            const inDoor = Math.abs(p.x - BALCONY.door.x) < BALCONY.door.w / 2 && p.y < BALCONY.door.h && (self?.doorOpen ?? 0) > 0.7;
            const atDoor = Math.abs(p.x - BALCONY.door.x) < BALCONY.door.w / 2 && p.y < BALCONY.door.h;
            if (!inDoor && Math.abs(p.x) < ROOM.halfWidth && (p.y > 0.35 || atDoor) && p.y < ROOM.ceilingY) { p.z = atDoor ? WIN - 0.12 : WIN + 0.08; done = 'glass'; break; }
          }
          // the railing
          const onDeck = p.x > BALCONY.minX && p.x < BALCONY.maxX && p.z < BALCONY.maxZ && p.z > WIN;
          if (p.y < BALCONY.railH + 0.12 && p.y > 0 && p.z > WIN && ((oz <= BALCONY.maxZ && p.z > BALCONY.maxZ && Math.abs(p.x) < BALCONY.maxX) || (Math.abs(ox) <= BALCONY.maxX && Math.abs(p.x) > BALCONY.maxX && p.z < BALCONY.maxZ))) { done = 'snow'; break; }
          // the floor (the deck, or the lounge floor if it came through the door), the canopy
          if (p.y <= 0.04 && (onDeck || p.z < WIN)) { p.y = 0.04; done = 'snow'; break; }
          if (p.y > ROOM.ceilingY - 0.1 && p.z < 16.5) { done = 'snow'; break; }
          if (p.z < WIN && (p.z < ROOM.backZ + 0.2 || Math.abs(p.x) > ROOM.halfWidth - 0.2)) { done = 'snow'; break; }
          if (p.y < -5 || f.t > 5) { done = 'gone'; break; }
        }
        f.m.rotation.x += dt * 8;
        if (done) { flying.splice(k, 1); if (done === 'gone') group.remove(f.m); else land(f, done === 'player' ? 'player' : done, hitId); }
      }
      stepPrints(dt, people);
      stepAngels(dt, people);
      // puffs
      let live = false;
      for (let i = 0; i < PN; i++) {
        if (pLife[i] <= 0) continue;
        live = true;
        pLife[i] -= dt;
        if (pLife[i] <= 0) { pPos[i * 3 + 1] = -999; continue; }
        pVel[i * 3 + 1] -= 4.5 * dt;
        pVel[i * 3] *= 1 - 2 * dt; pVel[i * 3 + 2] *= 1 - 2 * dt;
        pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] = Math.max(0.02, pPos[i * 3 + 1] + pVel[i * 3 + 1] * dt); pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      }
      if (live) pGeo.attributes.position.needsUpdate = true;
      // chunks of a knocked-over snowman: tumble, bounce once, shrink away
      for (let k = chunks.length - 1; k >= 0; k--) {
        const c = chunks[k];
        c.life -= dt; c.vy -= 9.8 * dt;
        c.m.position.x += c.vx * dt; c.m.position.y += c.vy * dt; c.m.position.z += c.vz * dt;
        if (c.m.position.y < c.s * 0.7) { c.m.position.y = c.s * 0.7; c.vy = Math.abs(c.vy) * 0.25; c.vx *= 0.5; c.vz *= 0.5; }
        c.m.rotation.x += c.vx * dt; c.m.rotation.z += c.vz * dt;
        if (c.life < 0.8) c.m.scale.setScalar(c.s * Math.max(0.001, c.life / 0.8));
        if (c.life <= 0) { group.remove(c.m); chunks.splice(k, 1); }
      }
      // splats slide slowly down the glass and fade
      for (let k = splats.length - 1; k >= 0; k--) {
        const o = splats[k]; o.life -= dt;
        o.m.position.y = Math.max(o.minY, o.m.position.y - dt * 0.006);
        o.m.material.opacity = Math.min(0.95, o.life / 4);
        if (o.life <= 0) { o.m.removeFromParent(); o.m.material.dispose(); splats.splice(k, 1); }
      }
    },
  };
}
