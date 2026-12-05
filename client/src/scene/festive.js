// Seasonal touches: a voxel Christmas tree by the coffee corner and a light
// snowfall outside the windows.
import * as THREE from 'three';
import { APRON, ROOM } from '../../../shared/config.js';
import { glowSprite } from './textures.js';
import { pix, pixelTexture, shade } from '../pixelArt.js';

export function buildChristmasTree(group, colliders, { x = 10.1, z = -10.2 } = {}) {
  const tree = new THREE.Group(); tree.position.set(x, 0, z); group.add(tree);
  const solid = (hex, seed, amt = 0.1) => { const P = pix(16, 16, seed); P.fill(hex, amt); return new THREE.MeshStandardMaterial({ map: pixelTexture(P.c), roughness: 0.85 }); };
  const box = (w, h, d, mat, px, py, pz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(px, py, pz); m.castShadow = true; m.receiveShadow = true; tree.add(m); return m; };

  // pot + trunk
  box(0.7, 0.45, 0.7, solid('#8e3b3b', 3), 0, 0.225, 0);
  box(0.74, 0.08, 0.74, solid('#d8b26a', 4, 0.05), 0, 0.42, 0);
  box(0.22, 0.4, 0.22, solid('#6b4a33', 5), 0, 0.6, 0);
  // tiers of needles, stepping in
  const greens = ['#2f6b3a', '#357a40', '#3b8a47', '#428f4c'];
  const tiers = [[1.7, 0.75], [1.4, 1.25], [1.1, 1.7], [0.8, 2.1], [0.5, 2.45]];
  tiers.forEach(([w, y], i) => {
    box(w, 0.5, w, solid(greens[i % greens.length], 10 + i, 0.14), 0, y, 0);
    box(w * 0.75, 0.12, w * 0.75, solid(shade(greens[i % greens.length], 0.85), 20 + i, 0.1), 0, y - 0.28, 0);
  });
  // star
  const starMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, emissive: 0xf4c430, emissiveIntensity: 1.2, roughness: 0.4 });
  box(0.24, 0.24, 0.08, starMat, 0, 2.86, 0).rotation.z = Math.PI / 4;
  box(0.24, 0.24, 0.08, starMat, 0, 2.86, 0);
  const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: 0xffd36a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 }));
  starGlow.scale.set(1.1, 1.1, 1); starGlow.position.set(0, 2.86, 0); tree.add(starGlow);

  // baubles and fairy lights on the tier faces
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const baubleCols = [0xc0392b, 0xd8b26a, 0x3f63a8, 0xe9e6df];
  const lightCols = [0xffd36a, 0xff6b6b, 0x7fd88f, 0x7fb3ff, 0xfff4dc];
  const lights = [];
  tiers.slice(0, 4).forEach(([w, y]) => {
    for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      for (let k = 0; k < 3; k++) {
        const along = (rnd() - 0.5) * (w - 0.2);
        const px = fx ? fx * (w / 2 + 0.03) : along, pz = fz ? fz * (w / 2 + 0.03) : along, py = y + (rnd() - 0.5) * 0.35;
        if (k === 0) {
          box(0.11, 0.11, 0.11, new THREE.MeshStandardMaterial({ color: baubleCols[Math.floor(rnd() * 4)], roughness: 0.3, metalness: 0.4 }), px, py, pz);
        } else {
          const c = lightCols[Math.floor(rnd() * lightCols.length)];
          const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 1 });
          box(0.06, 0.06, 0.06, m, px, py, pz).castShadow = false;
          lights.push({ m, phase: rnd() * 6.28, speed: 0.6 + rnd() * 1.2 });
        }
      }
    }
  });
  // presents
  const present = (w, h, d, col, ribbon, px, pz, ry) => {
    const b = box(w, h, d, solid(col, 30 + px * 10, 0.06), px, h / 2, pz); b.rotation.y = ry;
    const r = new THREE.MeshStandardMaterial({ color: ribbon, roughness: 0.5 });
    const rb1 = box(w + 0.01, h + 0.01, 0.05, r, px, h / 2, pz); rb1.rotation.y = ry;
    const rb2 = box(0.05, h + 0.01, d + 0.01, r, px, h / 2, pz); rb2.rotation.y = ry;
  };
  present(0.36, 0.28, 0.36, '#3f63a8', 0xe9e6df, 0.75, 0.55, 0.3);
  present(0.28, 0.36, 0.28, '#c0392b', 0xd8b26a, -0.7, 0.6, -0.2);
  present(0.42, 0.22, 0.3, '#3b8a47', 0xc0392b, 0.15, 0.95, 0.1);

  const glow = new THREE.PointLight(0xffc27a, 0, 5, 1.5); glow.position.set(0, 1.6, 0.9); tree.add(glow);
  colliders.push([x - 0.95, z - 0.95, x + 0.95, z + 1.25]);

  let t = 0;
  return {
    update(dt, env) {
      t += dt;
      for (const L of lights) L.m.emissiveIntensity = (0.5 + 0.5 * Math.sin(t * L.speed + L.phase)) * (0.8 + env.lightsOn * 1.6);
      starMat.emissiveIntensity = 1 + env.lightsOn * 1.2 + Math.sin(t * 1.3) * 0.15;
      starGlow.material.opacity = 0.35 + env.lightsOn * 0.5;
      glow.intensity = 0.4 + env.lightsOn * 1.4;
    },
  };
}

/** Light snow over the apron, only outside the window wall. */
export function buildSnow(scene, { count = 8000, usual = 4500 } = {}) {
  const box = { x0: -90, x1: 90, y0: APRON.groundY, y1: APRON.groundY + 45, z0: ROOM.windowZ + 1, z1: 110 };
  const pos = new Float32Array(count * 3), drift = new Float32Array(count);
  let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = box.x0 + r() * (box.x1 - box.x0);
    pos[i * 3 + 1] = box.y0 + r() * (box.y1 - box.y0);
    pos[i * 3 + 2] = box.z0 + r() * (box.z1 - box.z0);
    drift[i] = r() * 6.28;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // a soft round flake
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'); const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.PointsMaterial({ map: tex, size: 0.26, sizeAttenuation: true, transparent: true, depthWrite: false, opacity: 0.85, color: 0xffffff });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  let t = 0, amount = 1;
  geo.setDrawRange(0, usual);
  return {
    /** How much snow: 0 none, 1 the usual light Christmas snow, 2 a proper snowfall. */
    setAmount(a) {
      amount = Math.max(0, a);
      pts.visible = amount > 0.02;
      geo.setDrawRange(0, Math.min(count, Math.round(usual * Math.max(amount, 0.02))));
      mat.opacity = 0.85 * Math.min(1, amount);
    },
    update(dt, env) {
      if (!pts.visible) return;
      t += dt;
      const a = geo.attributes.position.array;
      for (let i = 0, n = Math.min(count, geo.drawRange.count); i < n; i++) {
        a[i * 3 + 1] -= (0.7 + (i % 7) * 0.06) * (amount > 1.2 ? 1.25 : 1) * dt; // slow fall
        a[i * 3] += Math.sin(t * 0.5 + drift[i]) * 0.25 * dt + 0.08 * dt;   // gentle sway + breeze
        if (a[i * 3 + 1] < box.y0) { a[i * 3 + 1] = box.y1; a[i * 3] = box.x0 + ((i * 7.31 + t * 13) % (box.x1 - box.x0)); }
        if (a[i * 3] > box.x1) a[i * 3] = box.x0;
      }
      geo.attributes.position.needsUpdate = true;
      // a little brighter under the night lights, never glaring
      mat.color.setScalar(0.75 + env.lightsOn * 0.15);
    },
  };
}

/** Christmas lights wound round the lounge's four pillars. The bulbs glow on their own
 *  (a soft halo each, plus the night-time bloom) and twinkle gently. They are not part of
 *  the room lighting, so LeanBean's light switch doesn't turn them off. */
export function buildPillarLights(group, { pillars = [[-10, 8.4], [10, 8.4], [-10, -6], [10, -6]], radius = 0.35, height = 7 } = {}) {
  const COLORS = [0xff4d4d, 0xffc24a, 0x4dd17a, 0x4da3ff, 0xff7ad1, 0xfff1c9];
  const TURNS = 5.5, PER = 64, BOTTOM = 0.5, TOP = height - 0.35;
  const bulbs = [];
  for (const [px, pz] of pillars) {
    for (let i = 0; i < PER; i++) {
      const f = i / (PER - 1), a = f * TURNS * Math.PI * 2 + px * 0.3;
      const r = radius + 0.035;
      bulbs.push({ x: px + Math.cos(a) * r, y: BOTTOM + f * (TOP - BOTTOM), z: pz + Math.sin(a) * r, ci: (i + Math.round(px)) % COLORS.length, c: COLORS[(i + Math.round(px)) % COLORS.length], phase: Math.random() * Math.PI * 2, speed: 0.7 + Math.random() * 1.6 });
    }
  }
  // the wire: a thin dark helix per pillar
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x1e3a24 });
  for (const [px, pz] of pillars) {
    const pts = [];
    for (let i = 0; i <= 220; i++) { const f = i / 220, a = f * TURNS * Math.PI * 2 + px * 0.3; pts.push(new THREE.Vector3(px + Math.cos(a) * (radius + 0.02), BOTTOM + f * (TOP - BOTTOM), pz + Math.sin(a) * (radius + 0.02))); }
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 400, 0.006, 4), wireMat));
  }
  // bulbs: one instanced mesh, unlit (they are the light), coloured per bulb
  const bulbMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 8, 6), bulbMat, bulbs.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  bulbs.forEach((b, i) => { m4.makeTranslation(b.x, b.y, b.z); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, col.setHex(b.c)); });
  mesh.raycast = () => {};
  group.add(mesh);
  // halos: soft additive glow sprites around every bulb (so they glow by day too)
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(bulbs.flatMap((b) => [b.x, b.y, b.z]), 3));
  const colors = new Float32Array(bulbs.length * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const halo = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.55, map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false }));
  halo.raycast = () => {};
  group.add(halo);

  // Each pillar also casts a soft, slowly changing coloured glow on the floor and walls
  // around it (warm ambient light; not part of the room lights, so it stays on).
  const glows = pillars.map(([px, pz], i) => {
    // set back from the pillar, towards the middle of the room, so it washes the floor and
    // nearby walls instead of making a hot spot on the pillar itself
    const n = Math.hypot(px, pz) || 1;
    const l = new THREE.PointLight(0xffb070, 1, 10, 1.1); l.position.set(px - (px / n) * 1.6, 3.2, pz - (pz / n) * 1.6);
    l.userData.hue = i * 0.17; group.add(l); return l;
  });

  let t = 0;
  return {
    /** low graphics: no extra lights (the bulbs still glow and twinkle) */
    setQuality(high) { for (const l of glows) l.visible = high; },
    update(dt, env) {
      t += dt;
      const nightGlow = env?.lightsOn ?? 1;
      for (const l of glows) {
        const h = (l.userData.hue + t * 0.025) % 1;
        l.color.setHSL(h, 0.75, 0.6);
        l.intensity = 1.1 + nightGlow * 1.8 + Math.sin(t * 1.3 + l.userData.hue * 9) * 0.2;
      }
      const night = env?.lightsOn ?? 1;
      const haloStrength = 0.45 + night * 0.45;
      // every half second each bulb moves on to the next colour, so the colours chase up the string
      const step = Math.floor(t / 0.5);
      for (let i = 0; i < bulbs.length; i++) {
        const b = bulbs[i];
        b.c = COLORS[(b.ci + step) % COLORS.length];
        const k = 0.55 + 0.45 * Math.max(0, Math.sin(t * b.speed + b.phase)); // gentle twinkle
        col.setHex(b.c).multiplyScalar(0.6 + k * 0.9);
        mesh.setColorAt(i, col);
        colors[i * 3] = col.r * k * haloStrength; colors[i * 3 + 1] = col.g * k * haloStrength; colors[i * 3 + 2] = col.b * k * haloStrength;
      }
      mesh.instanceColor.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
  };
}
