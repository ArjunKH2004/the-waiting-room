// Weather outside the big window: rain falling over the apron, drops and runs on the glass,
// an overcast sky, fog, thunderstorms (lightning and thunder) and snow. Each visitor sees the
// weather where they are, or one they picked in Options (see shared/weather.js).
import * as THREE from 'three';
import { APRON, ROOM } from '../../../shared/config.js';

const W = ROOM.halfWidth, SILL = 0.35, GLASS_H = ROOM.ceilingY - SILL;

// What each kind of weather does at full strength (intensity scales some of it).
function targetFor(kind, i = 1) {
  const t = { overcast: 0, rain: 0, glass: 0, fog: 0.00022, snow: 1, storm: 0 };
  switch (kind) {
    case 'cloudy': t.overcast = 0.35 + 0.45 * i; t.fog = 0.0006; break;
    case 'fog': t.overcast = 0.95; t.fog = 0.011; break;
    case 'drizzle': t.overcast = 0.8; t.rain = 0.18 + 0.2 * i; t.glass = 0.35 + 0.2 * i; t.fog = 0.0025; t.snow = 0; break;
    case 'rain': t.overcast = 0.85 + 0.12 * i; t.rain = 0.35 + 0.65 * i; t.glass = 0.55 + 0.45 * i; t.fog = 0.0025 + 0.0025 * i; t.snow = 0; break;
    case 'storm': t.overcast = 0.98; t.rain = 1; t.glass = 1; t.fog = 0.005; t.snow = 0; t.storm = 1; break;
    case 'snow': t.overcast = 0.85; t.fog = 0.0025 + 0.002 * i; t.snow = 1.25 + 0.75 * i; break;
    default: break;
  }
  return t;
}

// ------------------------------------------------------------------ rain over the apron
function buildRain(scene, count = 9000) {
  const box = { x0: -95, x1: 95, z0: ROOM.windowZ + 1.5, z1: 95, y0: APRON.groundY, h: 46 };
  const pos = new Float32Array(count * 2 * 3), tip = new Float32Array(count * 2);
  let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    // more drops close to the window, where they can be seen
    const z = box.z0 + Math.pow(r(), 1.8) * (box.z1 - box.z0);
    const x = box.x0 + r() * (box.x1 - box.x0), y = r() * box.h;
    for (let k = 0; k < 2; k++) { pos.set([x, y, z], (i * 2 + k) * 3); tip[i * 2 + k] = k; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { time: { value: 0 }, speed: { value: 17 }, len: { value: 0.9 }, base: { value: box.y0 }, height: { value: box.h }, lean: { value: 0.12 }, color: { value: new THREE.Color(0xaab6c4) }, opacity: { value: 0.3 } },
    vertexShader: /* glsl */`
      attribute float tip;
      uniform float time, speed, len, base, height, lean;
      varying float vTip;
      void main() {
        vec3 p = position;
        float y = mod(p.y - time * speed * (0.85 + 0.3 * fract(p.x * 7.13)), height);
        vec3 w = vec3(p.x + lean * y, base + y, p.z);
        w += vec3(lean, 1.0, 0.0) * len * tip;
        vTip = tip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; uniform float opacity;
      varying float vTip;
      void main() { gl_FragColor = vec4(color, opacity * (1.0 - vTip * 0.85)); }`,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 1;
  scene.add(lines);
  return {
    update(t, amount, light) {
      lines.visible = amount > 0.01;
      if (!lines.visible) return;
      geo.setDrawRange(0, Math.ceil(count * Math.min(1, amount)) * 2);
      mat.uniforms.time.value = t;
      mat.uniforms.opacity.value = 0.16 + 0.2 * amount;
      mat.uniforms.color.value.setRGB(0.32 + 0.4 * light, 0.36 + 0.42 * light, 0.42 + 0.44 * light);
    },
  };
}

// ------------------------------------------------------------------ drops on the glass
function buildGlassDrops(group) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { time: { value: 0 }, amount: { value: 0 }, light: { value: 1 }, size: { value: new THREE.Vector2(W * 2, GLASS_H) } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float time, amount, light; uniform vec2 size;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      // Round beads that land, sit a while and dry off.
      float beads(vec2 p, float cells, float seed) {
        vec2 g = p * cells, id = floor(g), f = fract(g) - 0.5;
        float h = hash(id + seed);
        if (h > amount * 0.9) return 0.0;
        vec2 off = vec2(hash(id + seed + 1.3), hash(id + seed + 2.7)) - 0.5;
        float life = fract(time * (0.05 + 0.08 * h) + h * 17.0);
        float r = (0.06 + 0.15 * hash(id + seed + 5.1)) * smoothstep(0.0, 0.04, life);
        float d = length((f - off * 0.5) * vec2(1.0, 0.85));
        return smoothstep(r, r * 0.55, d) * (1.0 - smoothstep(0.75, 1.0, life));
      }
      // A bead that has grown heavy runs down, leaving a thin wet trail.
      float runs(vec2 p) {
        float colW = 0.11;
        float cx = floor(p.x / colW), hx = hash(vec2(cx, 3.1));
        if (hx > amount * 0.32) return 0.0;
        float fx = (fract(p.x / colW) - 0.5) * colW + (hash(vec2(cx, 9.7)) - 0.5) * colW * 0.6;
        float sp = 0.25 + hx * 1.2;
        float hy = size.y * (1.15 - fract(time * sp * 0.05 + hx * 13.0) * 1.3);
        float dy = p.y - hy;
        float wob = sin(p.y * 9.0 + hx * 40.0) * 0.004;
        float trail = (dy > 0.0 && dy < 0.9) ? (1.0 - dy / 0.9) * 0.45 * smoothstep(0.006, 0.0015, abs(fx + wob)) : 0.0;
        float head = smoothstep(0.022, 0.011, length(vec2(fx + wob, dy * 0.7)));
        return max(trail, head);
      }
      void main() {
        vec2 p = vUv * size;
        float a = max(max(beads(p, 7.0, 0.0), beads(p, 13.0, 4.2)), beads(p, 23.0, 9.1) * 0.8);
        a = max(a, runs(p));
        vec3 day = vec3(0.86, 0.9, 0.95), night = vec3(0.55, 0.5, 0.42);
        vec3 col = mix(night, day, light);
        float alpha = a * (0.13 + 0.1 * light) + amount * 0.03;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, alpha * min(1.0, amount * 3.0));
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, GLASS_H), mat);
  plane.position.set(0, SILL + GLASS_H / 2, ROOM.windowZ + 0.06); plane.rotation.y = Math.PI;
  plane.renderOrder = 4; plane.visible = false;
  plane.raycast = () => {}; // never in the way of the crosshair
  group.add(plane);
  return {
    update(t, amount, light) {
      plane.visible = amount > 0.01;
      mat.uniforms.time.value = t; mat.uniforms.amount.value = amount; mat.uniforms.light.value = light;
    },
  };
}

/**
 * scene: the THREE scene; group: the lounge group (the glass belongs to it);
 * day: the day cycle ({ sun, hemi }); sky: the painted sky uniforms; snow: the snowfall.
 * onThunder(strength): play a roll of thunder.
 */
export function buildWeather(scene, { group, day, sky, snow, onThunder = () => {} }) {
  const rain = buildRain(scene);
  const drops = buildGlassDrops(group);
  const cur = targetFor('clear');
  let want = targetFor('clear');
  let t = 0, flash = 0, nextBolt = 8, pending = [];
  const grey = new THREE.Color();
  const state = { kind: 'clear', intensity: 0, gloom: 0, flash: 0 };

  return {
    state, cur,
    /** Change the weather; it eases in over several seconds (at once with now = true). */
    set(kind, intensity = 1, { now = false } = {}) {
      state.kind = kind; state.intensity = intensity;
      want = targetFor(kind, intensity);
      if (now) Object.assign(cur, want);
    },
    /** Call after the day cycle has set the lights for this frame. */
    update(dt, env) {
      t += dt;
      const k = Math.min(1, dt * 0.25);
      for (const key of Object.keys(cur)) cur[key] += (want[key] - cur[key]) * (key === 'fog' ? Math.min(1, dt * 0.18) : k);

      // Lightning in a storm: a double flicker now and then, thunder a moment later.
      if (cur.storm > 0.5) {
        nextBolt -= dt;
        if (nextBolt <= 0) {
          nextBolt = 7 + Math.random() * 16;
          const near = Math.random();
          pending.push({ at: 0, v: 0.6 + near * 0.4 }, { at: 0.12, v: 0 }, { at: 0.19, v: 0.4 + near * 0.5 });
          setTimeout(() => onThunder(0.35 + near * 0.65), (3.2 - near * 2.6) * 1000);
        }
      }
      for (const b of pending) b.at -= dt;
      while (pending.length && pending[0].at <= 0) flash = Math.max(flash, pending.shift().v);
      flash = Math.max(0, flash - dt * 7);
      state.flash = flash;

      const light = env.daylight;
      const oc = cur.overcast;
      sky.overcast.value = oc;
      sky.flash.value = flash;
      // Under cloud the sun is weaker and the shadows fade; a flash lights everything up.
      day.sun.intensity *= 1 - 0.8 * oc;
      day.hemi.intensity = day.hemi.intensity * (1 - 0.25 * oc) + flash * 2.5;
      scene.fog.density = cur.fog;
      grey.setRGB(0.6, 0.63, 0.67).multiplyScalar(0.25 + 0.75 * light);
      scene.fog.color.lerp(grey, Math.min(1, oc * 0.7 + cur.fog * 40));
      state.gloom = oc * light; // a dark day: the lounge lights come up a little

      rain.update(t, cur.rain, light);
      drops.update(t, cur.glass, light);
      snow.setAmount?.(cur.snow);
    },
  };
}
