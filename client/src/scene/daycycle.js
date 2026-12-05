// Continuous day-night cycle driven by the shared clock phase (0..1).
import * as THREE from 'three';
import { createPaintedSky } from './paintedSky.js';
import { glowSprite } from './textures.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function sunDirection(phase, out = new THREE.Vector3()) {
  const th = Math.PI * 2 * (phase - 0.25);     // 0 at 06:00, PI/2 at noon
  const s = Math.sin(th);
  out.set(Math.cos(th), s * 0.82, 0.45 + Math.max(0, s) * 0.35);
  return out.normalize();
}

export function buildDayCycle(scene, renderer) {
  // Painted sky (stars and moon are part of the painting).
  const sky = createPaintedSky();
  scene.add(sky.mesh);
  const u = sky.uniforms;

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  const applied = new THREE.Vector3(); // last direction used for shadows
  sun.target.position.set(0, 0, 4);
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b5f50, 0.8);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2(0xbfd0de, 0.00022);

  const dir = new THREE.Vector3();
  const cWarm = new THREE.Color(0xffa860), cNoon = new THREE.Color(0xfff6ea), cMoon = new THREE.Color(0x8fa6d8);
  const fogDay = new THREE.Color(0xc4d3de), fogDusk = new THREE.Color(0xd99a6c), fogNight = new THREE.Color(0x152648);
  const tmp = new THREE.Color();
  const state = { phase: 0, sunElev: 0, daylight: 1, lightsOn: 0, dusk: 0 };

  function update(phase, time) {
    sunDirection(phase, dir);
    const elev = dir.y;
    const daylight = smooth(-0.08, 0.25, elev);          // 0 night .. 1 day
    const dusk = smooth(-0.12, 0.02, elev) * (1 - smooth(0.05, 0.3, elev)); // golden hour
    const lightsOn = 1 - smooth(-0.05, 0.12, elev);
    Object.assign(state, { phase, sunElev: elev, daylight, lightsOn, dusk });

    u.sunDir.value.copy(dir);
    u.time.value = time;
    u.night.value = lightsOn;
    u.dusk.value = dusk;
    u.daylight.value = daylight;

    // The moon stays on the window side of the sky so it can be seen from the lounge.
    const moonDir = dir.clone().negate(); moonDir.y = Math.abs(moonDir.y) * 0.6 + 0.18; moonDir.z = Math.abs(moonDir.z) + 0.6; moonDir.normalize();
    u.moonDir.value.copy(moonDir);

    // Key light: sun by day, moon by night.
    // Shadows are only re-aimed after the sun has moved ~0.3 degrees: moving them every
    // frame makes every shadow edge crawl.
    const keyDir = elev > -0.03 ? dir : moonDir;
    if (applied.angleTo(keyDir) > 0.005 || applied.lengthSq() === 0) applied.copy(keyDir);
    if (elev > -0.03) {
      sun.position.copy(applied).multiplyScalar(120).add(sun.target.position);
      sun.color.copy(cWarm).lerp(cNoon, smooth(0.0, 0.45, elev));
      sun.intensity = 2.1 * smooth(-0.03, 0.12, elev);
    } else {
      sun.position.copy(applied).multiplyScalar(120).add(sun.target.position);
      sun.color.copy(cMoon);
      sun.intensity = 0.35 * lightsOn;
    }
    hemi.intensity = 0.3 + daylight * 0.6;
    hemi.color.setHSL(0.58, 0.45, 0.35 + daylight * 0.45);
    hemi.groundColor.setHSL(0.08, 0.2, 0.12 + daylight * 0.25);

    tmp.copy(fogNight).lerp(fogDay, daylight).lerp(fogDusk, dusk * 0.7);
    scene.fog.color.copy(tmp);
    renderer.toneMappingExposure = 0.5 + daylight * 0.08 + lightsOn * 0.3;
    u.exposure.value = renderer.toneMappingExposure;
    return state;
  }
  return { update, state, sun, hemi, sky: u };
}
