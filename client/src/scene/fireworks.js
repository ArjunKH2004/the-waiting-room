// New Year fireworks over the airfield, in an 8-bit style: square pixel sparks in a NES-like
// palette, and chiptune whistles, bangs and crackles (audio.js, firework()).
//
//  - A big show at midnight on 1 January 2027 in the lounge's time zone (ten minutes, a
//    finale at the end), whatever the time of day in the lounge.
//  - From then until the end of 5 January (real days, same zone), a display every in-world
//    night (19:30 to 05:00), in waves.
//
// Every rocket - when it goes up, where, how high, its colour and shape - is drawn from the
// shared clock, so everyone in a lounge sees the same bursts at the same moment with nothing
// sent over the network. Each burst also lights the scene: one coloured light at the
// brightest bursts, so the lounge, the balcony snow and the airfield flash with them.
// Add ?fireworks to the page address to see a display now, whatever the date or the time.
import * as THREE from 'three';
import { dayPhase, mulberry32, DEFAULT_CLOCK } from '../../../shared/timeline.js';
import { ROOM } from '../../../shared/config.js';

const SLOT = 0.3;                 // s: the schedule is drawn in slots this long
const RISE = [1.6, 2.5];          // s from launch to burst
const LIFE = 3.2;                 // s a burst stays visible
const SHOW_LEN = 10 * 60e3;       // the midnight show (ms)
const DAYS = 5;                   // nightly displays on 1-5 January
const NIGHT_FROM = 19.5, NIGHT_TO = 5; // in-world hours
const G = -5.2;                   // ground under the airfield
const DROP = 1.1;                 // m/s^2: how fast the sparks sink (willows faster)
const MAX = 6000;                 // points drawn at most
const SOUND_SPEED = 343;
// NES-like colours
const PALETTE = ['#fc3c3c', '#3cfc5c', '#3c8cfc', '#fcfc3c', '#fc74fc', '#3cfcfc', '#fca03c', '#ffffff', '#b8f818', '#a87cfc']
  .map((c) => new THREE.Color(c));
const KINDS = ['peony', 'peony', 'ring', 'willow', 'crackle', 'double'];

/** Midnight, 1 January `year`, in `timeZone`, as epoch ms (as in countdown.js). */
function newYearAt(year, timeZone) {
  const guess = Date.UTC(year, 0, 1);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(guess).map((p) => [p.type, +p.value || 0]));
  return guess - (Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second) - guess);
}

/** Rockets per second at time ms (0 = none): the midnight show from `ny` (epoch ms of midnight,
 *  1 January), then every in-world night until DAYS days later. */
export function fireworksRate(ms, ny, clock = DEFAULT_CLOCK) {
  if (ms >= ny && ms < ny + SHOW_LEN) {
    const t = (ms - ny) / 1000;
    if (t < 45) return 3.2;                         // the first minute: everything at once
    if (t > SHOW_LEN / 1000 - 70) return 4;         // the finale
    return 1.3 + 1.1 * Math.max(0, Math.sin(t * Math.PI * 2 / 50)) ** 2;
  }
  if (ms < ny || ms >= ny + DAYS * 86400e3) return 0;
  const h = dayPhase(ms, clock) * 24;
  if (!(h >= NIGHT_FROM || h < NIGHT_TO)) return 0;
  // waves: a volley every minute or so, quieter in between
  return 0.18 + 1.3 * Math.max(0, Math.sin(ms / 1000 * Math.PI * 2 / 70)) ** 3;
}
export { newYearAt };

export function buildFireworks(scene, { timeZone = 'Asia/Kolkata', audio = null, clock = DEFAULT_CLOCK, year = 2027, listener = () => null } = {}) {
  const forced = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fireworks');
  const NY = newYearAt(year, timeZone);
  const rate = (ms) => (forced ? 1.1 + 0.9 * Math.max(0, Math.sin(ms / 1000 * Math.PI * 2 / 40)) ** 2 : fireworksRate(ms, NY, clock));

  /** The rocket drawn for slot k, or null. Pure: the same for everyone. */
  const cache = new Map();
  function rocket(k) {
    if (cache.has(k)) return cache.get(k);
    const t0 = k * SLOT * 1000;
    const r = mulberry32((k * 7919 + 1013) ^ 0x5bd1e995);
    let out = null;
    if (r() < rate(t0) * SLOT) {
      const launch = t0 / 1000 + r() * SLOT;
      const rise = RISE[0] + r() * (RISE[1] - RISE[0]);
      const x = -230 + r() * 460, z = 170 + r() * 140, h = 40 + r() * 45;
      const kind = KINDS[Math.floor(r() * KINDS.length)];
      const c1 = PALETTE[Math.floor(r() * PALETTE.length)], c2 = PALETTE[Math.floor(r() * PALETTE.length)];
      const n = kind === 'ring' ? 48 : kind === 'willow' ? 70 : 84;
      out = { k, launch, rise, burst: launch + rise, x, z, h, kind, c1, c2, n, speed: 30 + r() * 12, tilt: r() * Math.PI, spin: r() * Math.PI * 2, seed: k, played: 0 };
    }
    cache.set(k, out);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return out;
  }

  // ------------------------------------------------------------------ the points
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3), size = new Float32Array(MAX), alpha = new Float32Array(MAX);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { scale: { value: 600 } },
    vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vColor; varying float vAlpha; uniform float scale;
      void main() { vColor = color; vAlpha = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(2.0, floor(size * scale / -mv.z)); gl_Position = projectionMatrix * mv; }`,
    // square, hard-edged pixels, solid colour (so they hold their own against the painted sky),
    // fading out by transparency
    fragmentShader: `varying vec3 vColor; varying float vAlpha; void main() { gl_FragColor = vec4(vColor, vAlpha); }`,
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, toneMapped: false,
  });
  const points = new THREE.Points(geo, mat); points.frustumCulled = false; points.renderOrder = 2;
  scene.add(points);

  // the light the bursts throw on everything: no fall-off with distance, so it reaches the lounge
  const light = new THREE.PointLight(0xffffff, 0, 0, 0);
  light.position.set(0, 60, 200);
  scene.add(light);
  const lightCol = new THREE.Color(), tmpC = new THREE.Color();

  let n = 0;
  const put = (x, y, z, c, k, s) => {
    if (n >= MAX || k <= 0.01) return;
    pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = z;
    col[n * 3] = c.r; col[n * 3 + 1] = c.g; col[n * 3 + 2] = c.b; alpha[n] = Math.min(1, k); size[n] = s; n++;
  };
  const trailC = new THREE.Color(1, 0.85, 0.5), flashC = new THREE.Color(1, 0.95, 0.85);
  const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  // where spark i of rocket R is t seconds after the burst (drag, then gravity)
  const DRAG = 1.25;
  const dirOf = (R, i, out) => {
    if (R.kind === 'ring') {
      const a = (i / R.n) * Math.PI * 2;
      out.set(Math.cos(a), Math.sin(a), 0).applyAxisAngle(AX, R.tilt).applyAxisAngle(UP, R.spin);
    } else { // even spread over a sphere, jittered
      const y = 1 - 2 * (i + 0.5) / R.n, rr = Math.sqrt(1 - y * y), a = i * 2.39996 + R.seed;
      const j = 0.85 + 0.3 * hash(R.seed, i);
      out.set(Math.cos(a) * rr * j, y * j, Math.sin(a) * rr * j);
    }
    return out;
  };
  const AX = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), cam = new THREE.Vector3();

  function update(dt, nowMs, env = { lightsOn: 1 }, renderer = null, camera = null) {
    n = 0;
    const now = nowMs / 1000;
    let glow = 0, gx = 0, gy = 0, gz = 0;
    lightCol.setRGB(0, 0, 0);
    const kFrom = Math.floor((now - RISE[1] - LIFE - SLOT) / SLOT), kTo = Math.floor(now / SLOT);
    const ear = listener();
    for (let k = kFrom; k <= kTo; k++) {
      const R = rocket(k);
      if (!R || now < R.launch) continue;
      const by = G + R.h;
      if (now < R.burst) { // going up: a short trail of sparks
        const u = (now - R.launch) / R.rise, e = 1 - (1 - u) * (1 - u);
        for (let s = 0; s < 6; s++) {
          const ee = Math.max(0, e - s * 0.018);
          put(R.x + Math.sin(R.k + ee * 6) * 0.6, G + R.h * ee, R.z, trailC, 1 - s * 0.15, 1.6);
        }
        if (ear && R.played === 0) { R.played = 1; sound(R, 'launch', ear, now - R.launch); }
        continue;
      }
      const t = now - R.burst;
      if (t > LIFE) continue;
      if (ear && R.played < 2) { R.played = 2; sound(R, R.kind === 'crackle' ? 'crackle' : 'bang', ear, t); }
      const fade = Math.max(0, 1 - t / LIFE) ** 1.4;
      const spread = R.speed * (1 - Math.exp(-DRAG * t)) / DRAG;
      const fall = R.kind === 'willow' ? 2.6 : 1;
      for (let i = 0; i < R.n; i++) {
        dirOf(R, i, d);
        const c = (R.kind === 'double' && i % 2) ? R.c2 : R.c1;
        // crackle: sparks flicker on and off in the second half; others twinkle as they fade
        let k2 = fade * 1.6;
        if (R.kind === 'crackle' && t > 1) k2 *= hash(i, Math.floor(t * 18)) > 0.45 ? 1.4 : 0;
        else if (t > LIFE * 0.6) k2 *= hash(i, Math.floor(t * 10)) > 0.3 ? 1 : 0.2;
        const px = R.x + d.x * spread, py = by + d.y * spread - DROP * fall * t * t, pz = R.z + d.z * spread;
        put(px, py, pz, c, k2, 2.6);
        // a short tail, one step back along its path
        const sb = R.speed * (1 - Math.exp(-DRAG * Math.max(0, t - 0.12))) / DRAG, tb = Math.max(0, t - 0.12);
        put(R.x + d.x * sb, by + d.y * sb - DROP * fall * tb * tb, R.z + d.z * sb, R.kind === 'willow' ? trailC : c, k2 * 0.5, 2);
        if (R.kind === 'double' && i % 3 === 0) put(R.x + d.x * spread * 0.55, py - d.y * spread * 0.45, R.z + d.z * spread * 0.55, R.c1, k2 * 0.8, 2);
      }
      if (t < 0.25) put(R.x, by, R.z, flashC, (1 - t / 0.25), 12);
      // the light it throws: a bright flash, then the glow of the sparks
      const b = Math.exp(-t * 3.2) * 1.4 + fade * 0.35;
      glow += b; gx += R.x * b; gy += by * b; gz += R.z * b;
      tmpC.copy(R.c1).lerp(R.kind === 'double' ? R.c2 : R.c1, 0.5).multiplyScalar(b);
      lightCol.add(tmpC);
    }
    geo.setDrawRange(0, n);
    for (const a of ['position', 'color', 'size', 'alpha']) geo.attributes[a].needsUpdate = true;
    points.visible = n > 0;
    if (renderer && camera) {
      const h = renderer.domElement.height; // (device pixels)
      mat.uniforms.scale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    }
    // light: at the brightness-weighted middle of the bursts, in their mixed colour; brighter
    // the darker it is
    if (glow > 0.001) {
      light.position.set(gx / glow, gy / glow, gz / glow);
      light.color.copy(lightCol.multiplyScalar(1 / glow));
      light.intensity = Math.min(2.6, glow * 1.1) * (0.25 + 0.75 * (env.lightsOn ?? 1));
    } else light.intensity = 0;
    if (camera) camera.getWorldPosition(cam);
  }

  // the sound, delayed by how far away it went off (sound takes ~0.7 s to cross 230 m)
  let lastWhistle = 0;
  function sound(R, kind, ear, late) {
    if (!audio) return;
    if (kind === 'launch') { // in a finale, not every rocket gets its own whistle
      const at = performance.now(); if (at - lastWhistle < 220) return; lastWhistle = at;
    }
    const by = G + R.h;
    const dist = Math.hypot(R.x - ear.x, by - ear.y, R.z - ear.z);
    const delay = dist / SOUND_SPEED - late;
    if (delay < -0.3) return; // came in long after: don't play it now
    const gain = Math.min(1, (180 / Math.max(120, dist)) ** 1.2);
    const pan = THREE.MathUtils.clamp((R.x - ear.x) / Math.max(60, dist), -0.8, 0.8);
    audio.firework?.(kind, { delay: Math.max(0, delay), gain, pan, muffled: ear.z < ROOM.windowZ - 0.2, rise: R.rise, seed: R.k });
  }

  return {
    update, points, light,
    /** Is a display on now (for the HUD or tests)? */
    active: (ms) => rate(ms) > 0,
    dispose() { scene.remove(points); scene.remove(light); geo.dispose(); mat.dispose(); },
  };
}
