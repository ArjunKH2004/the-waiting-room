
// Procedural aircraft that follow the shared timeline. Swap makePlane() for a
// GLB loader to use real models; origin = ground contact, nose along +z.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AIRCRAFT, REMOTE_STAND, aircraftState } from './../../../shared/timeline.js';
import { APRON } from '../../../shared/config.js';
import { glowSprite, canvasTexture } from './textures.js';
import { assetUrl } from '../api.js';

// Fuselage textures: u runs around the cylinder (sides at u=0.25 / 0.75),
// v runs along its length.
function cabinTextures(seed) {
  let r = seed * 99 + 7;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const lit = [];

  for (let y = 20; y < 500; y += 12) lit.push(rnd() < 0.8);

  const draw = (night) => (g, w, h) => {
    g.fillStyle = night ? '#000' : '#eeeeea';
    g.fillRect(0, 0, w, h);

    let i = 0;
    for (let y = 20; y < h - 30; y += 12, i++) {
      if (y > h - 70) continue; // no windows near the cockpit end

      for (const cx of [0.25, 0.75]) {
        g.fillStyle = night ? (lit[i] ? '#ffd890' : '#000') : '#2a2f36';
        g.fillRect(cx * w - 3 + (cx < 0.5 ? -4 : 4), y, 6, 7);
      }
    }
  };

  return {
    map: canvasTexture(256, 512, draw(false)),
    emissive: canvasTexture(256, 512, draw(true))
  };
}

const LIVERIES = [
  { tail: 0x2f5560, stripe: 0x2f5560 },
  { tail: 0xb5523b, stripe: 0xb5523b },
  { tail: 0x3d3f6b, stripe: 0x8e8fb5 },
  { tail: 0xd9a441, stripe: 0x5b5b5b },
  { tail: 0x6b6f73, stripe: 0x6b6f73 },
];

const glow = glowSprite();

function light(color, size) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  s.scale.set(size, size, 1);
  return s;
}

export function makePlane(liveryIdx = 0) {
  const lv = LIVERIES[liveryIdx % LIVERIES.length];
  const g = new THREE.Group();

  const body = new THREE.MeshStandardMaterial({
    color: 0xeeeeea,
    roughness: 0.45,
    metalness: 0.1
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: lv.tail,
    roughness: 0.5
  });
  const grey = new THREE.MeshStandardMaterial({
    color: 0x9a9fa5,
    roughness: 0.5,
    metalness: 0.4
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x222428,
    roughness: 0.6
  });

  const { map: winMap, emissive: winEm } = cabinTextures(liveryIdx);
  const cabin = new THREE.MeshStandardMaterial({
    map: winMap,
    roughness: 0.45,
    emissive: 0xffffff,
    emissiveMap: winEm,
    emissiveIntensity: 0
  });

  const R = 2.0, LEN = 30, Y = 3.4;

  const fus = new THREE.Mesh(
    new THREE.CylinderGeometry(R, R, LEN, 24, 1, true),
    [cabin]
  );
  fus.rotation.x = Math.PI / 2;
  fus.position.y = Y;
  g.add(fus);

  // Windows band on the fuselage: an overlay cylinder slice, using the strip texture
  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(R, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    body
  );
  nose.rotation.x = Math.PI / 2;
  nose.scale.set(1, 1.6, 1);
  nose.position.set(0, Y, LEN / 2);
  g.add(nose);

  const cockpit = new THREE.Mesh(
    new THREE.SphereGeometry(R * 0.7, 16, 8, -0.9, 1.8, 0.9, 0.5),
    dark
  );
  cockpit.position.set(0, Y + 0.25, LEN / 2 + 1.2);
  cockpit.rotation.x = -0.2;
  g.add(cockpit);

  const tailCone = new THREE.Mesh(
    new THREE.CylinderGeometry(R, 0.4, 9, 24, 1, true),
    body
  );
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.set(0, Y + 0.7, -LEN / 2 - 4.5);
  tailCone.geometry.translate(0, 0, 0);
  g.add(tailCone);

  // Wings (swept), from an extruded outline
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 3.2);
  wingShape.lineTo(16.5, -4.8);
  wingShape.lineTo(16.5, -6.4);
  wingShape.lineTo(0, -3.5);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.35,
    bevelEnabled: false
  });
  wingGeo.rotateX(Math.PI / 2);

  for (const side of [1, -1]) {
    const w = new THREE.Mesh(wingGeo, body);
    w.scale.x = side;
    w.position.set(0, Y - 1.1, 0);
    w.rotation.z = side * 0.06;
    g.add(w);

    const eng = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 0.95, 4.2, 18),
      grey
    );
    eng.rotation.x = Math.PI / 2;
    eng.position.set(side * 6, Y - 2.4, 2.6);
    g.add(eng);

    const inlet = new THREE.Mesh(
      new THREE.CircleGeometry(1.0, 18),
      dark
    );
    inlet.position.set(side * 6, Y - 2.4, 4.72);
    g.add(inlet);
  }

  const hShape = new THREE.Shape();
  hShape.moveTo(0, 1.8);
  hShape.lineTo(6.5, -2.0);
  hShape.lineTo(6.5, -3.0);
  hShape.lineTo(0, -2.2);
  hShape.closePath();

  const hGeo = new THREE.ExtrudeGeometry(hShape, {
    depth: 0.2,
    bevelEnabled: false
  });
  hGeo.rotateX(Math.PI / 2);

  for (const side of [1, -1]) {
    const h = new THREE.Mesh(hGeo, body);
    h.scale.x = side;
    h.position.set(0, Y + 0.9, -LEN / 2 - 5);
    g.add(h);
  }

  const fShape = new THREE.Shape();
  fShape.moveTo(0, 0);
  fShape.lineTo(-7, 0);
  fShape.lineTo(-10.5, 7.5);
  fShape.lineTo(-7.8, 7.5);
  fShape.closePath();

  const fin = new THREE.Mesh(
    new THREE.ExtrudeGeometry(fShape, {
      depth: 0.3,
      bevelEnabled: false
    }),
    tailMat
  );
  fin.rotation.y = Math.PI / 2;
  fin.position.set(0.15, Y + 1.2, -LEN / 2 + 0.5);
  g.add(fin);

  const stripe = new THREE.Mesh(
    new THREE.CylinderGeometry(
      R + 0.02,
      R + 0.02,
      LEN * 0.95,
      24,
      1,
      true,
      Math.PI * 0.55,
      Math.PI * 0.9
    ),
    new THREE.MeshStandardMaterial({
      color: lv.stripe,
      roughness: 0.5
    })
  );
  stripe.rotation.x = Math.PI / 2;
  stripe.rotation.y = 0;
  stripe.position.y = Y;
  g.add(stripe);

  // Gear
  for (const [x, z] of [[0, LEN / 2 - 1], [2.6, -1], [-2.6, -1]]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, Y - R + 0.1, 6),
      grey
    );
    leg.position.set(x, (Y - R) / 2, z);
    g.add(leg);

    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 0.5, 12),
      dark
    );
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.5, z);
    g.add(wheel);
  }

  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  // Lights
  const lights = {
    left: light(0xff2a20, 3),
    right: light(0x30ff60, 3),
    tail: light(0xffffff, 2.5),
    beacon: light(0xff3020, 3.5),
    beacon2: light(0xff3020, 3),
    strobeL: light(0xffffff, 5),
    strobeR: light(0xffffff, 5),
    landing: light(0xfff4dc, 14),
  };

  lights.left.position.set(-16.3, Y - 0.3, -5.4);
  lights.strobeL.position.copy(lights.left.position);
  lights.right.position.set(16.3, Y - 0.3, -5.4);
  lights.strobeR.position.copy(lights.right.position);
  lights.tail.position.set(0, Y + 0.7, -LEN / 2 - 9);
  lights.beacon.position.set(0, Y + R + 0.2, 0);
  lights.beacon2.position.set(0, Y - R - 0.2, -3);
  lights.landing.position.set(0, Y - 1.2, LEN / 2 + 2.5);

  Object.values(lights).forEach((l) => g.add(l));

  return { group: g, lights, cabin };
}

// ------------------------------------------------------------------ open-source jet model
// "Jet airplane" by weirdybeardyman (OpenGameArt, CC0), converted to glTF with gear
// up and gear down. Nose along +x, about half real size in the source file.

const JET_BASE_TEX = 'models/aircraft/jet_livery_base.png';
const JET_URLS = {
  down: 'models/aircraft/jet_gear_down.glb',
  up: 'models/aircraft/jet_gear_up.glb'
};

const JET_LENGTH = 39; // metres, roughly a narrow-body airliner
const ENGINE_TINTS = [
  0x9aa0a6,
  0x2f5560,
  0xb5523b,
  0x3d3f6b,
  0x6b6f73
];

// Original liveries (no real airlines), painted onto the model's plain texture:
// tail colour + a "0" emblem (Gate 0), a cheatline along each side, coloured winglets.
// Layout of the texture (fractions): tail fin top-left (0..0.38 x 0..0.16); the two
// fuselage sides are mirrored around y = 0.632 (window rows at ~0.60 and ~0.66).
const JET_LIVERIES = [
  { tail: '#1f5c63', line: '#1f5c63', accent: '#e0b23c', emblem: '#f3e9d2' }, // teal & gold
  { tail: '#a4442b', line: '#a4442b', accent: '#f0c98a', emblem: '#fff4e2' }, // rust & cream
  { tail: '#23365e', line: '#3f7fbf', accent: '#9cc8ea', emblem: '#ffffff' }, // navy & sky
  { tail: '#5e2f55', line: '#5e2f55', accent: '#d98aa0', emblem: '#fbe8ee' }, // plum & rose
  { tail: '#6b6f73', line: '#8a8f94', accent: '#c9ccd0', emblem: '#eeeeee' }, // the plane that never leaves: faded grey
];
const liveryMaps = new Map();
function liveryTexture(baseTex, idx) {
  const key = `${baseTex.uuid}:${idx}`;
  if (liveryMaps.has(key)) return liveryMaps.get(key);
  const L = JET_LIVERIES[idx % JET_LIVERIES.length];
  const img = baseTex.image;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); const W = c.width, H = c.height;
  g.drawImage(img, 0, 0);
  // tail fin
  g.fillStyle = L.tail; g.fillRect(0, 0, W * 0.385, H * 0.16);
  g.fillStyle = L.accent; g.fillRect(0, H * 0.135, W * 0.385, H * 0.012);
  // "0" emblem on both faces of the fin
  g.lineWidth = W * 0.012; g.strokeStyle = L.emblem;
  for (const cx of [0.12, 0.26]) { g.beginPath(); g.ellipse(W * cx, H * 0.065, W * 0.028, H * 0.04, 0, 0, Math.PI * 2); g.stroke(); }
  // cheatline: one band beside each window row (mirrored sides), away from the windows
  const band = (y0, y1, col) => { g.fillStyle = col; g.fillRect(W * 0.0, H * y0, W * 0.98, H * (y1 - y0)); };
  band(0.535, 0.565, L.line); band(0.529, 0.535, L.accent);
  band(0.695, 0.725, L.line); band(0.725, 0.731, L.accent);
  // winglets
  g.fillStyle = L.accent; g.fillRect(W * 0.87, 0, W * 0.09, H * 0.05);
  // put the windows and doors back on top (they are the dark pixels of the base)
  const base = document.createElement('canvas'); base.width = W; base.height = H;
  const bg = base.getContext('2d'); bg.drawImage(img, 0, 0);
  const src = bg.getImageData(0, 0, W, H), dst = g.getImageData(0, 0, W, H);
  for (let i = 0; i < src.data.length; i += 4) {
    const r = src.data[i], gg = src.data[i + 1], b = src.data[i + 2];
    if (r < 120 && gg < 130 && b > r) { dst.data[i] = r; dst.data[i + 1] = gg; dst.data[i + 2] = b; }
  }
  g.putImageData(dst, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = baseTex.flipY; t.anisotropy = 4;
  liveryMaps.set(key, t);
  return t;
}

let jetPromise = null;

function loadJet() {
  if (!jetPromise) {
    const loader = new GLTFLoader();

    // The body texture ships beside the models (the GLBs carry UVs but no image).
    const base = new THREE.TextureLoader().loadAsync(assetUrl(JET_BASE_TEX)).then((t) => {
      t.flipY = false; // glTF UV convention
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }).catch(() => null);

    jetPromise = Promise.all([
      loader.loadAsync(assetUrl(JET_URLS.down)),
      loader.loadAsync(assetUrl(JET_URLS.up)),
      base
    ])
      .then(([down, up, baseTex]) => ({
        down: down.scene,
        up: up.scene,
        baseTex
      }))
      .catch((e) => {
        console.warn(
          'Aircraft models unavailable, keeping the built-in planes.',
          e
        );
        return null;
      });
  }

  return jetPromise;
}

/** Night window glow: an emissive map lit only where the texture has window pixels. */
const windowMaps = new WeakMap();

function windowEmissive(tex) {
  if (windowMaps.has(tex)) return windowMaps.get(tex);

  const img = tex.image;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;

  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);

  const d = g.getImageData(0, 0, c.width, c.height);

  for (let i = 0; i < d.data.length; i += 4) {
    const r = d.data[i];
    const gg = d.data[i + 1];
    const b = d.data[i + 2];

    const win = b > r + 15 && r < 110 && gg < 120;

    d.data[i] = win ? 255 : 0;
    d.data[i + 1] = win ? 214 : 0;
    d.data[i + 2] = win ? 140 : 0;
    d.data[i + 3] = 255;
  }

  g.putImageData(d, 0, 0);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = tex.flipY;

  windowMaps.set(tex, t);
  return t;
}

/** Wraps a jet model (gear up + down) in the same shape as makePlane(): { group, lights, cabinMats }. */
function makeJetPlane(models, liveryIdx) {
  const g = new THREE.Group();
  const cabinMats = [];

  const prep = (src) => {
    const m = src.clone(true);
    m.rotation.y = -Math.PI / 2; // nose from +x to +z

    m.traverse((o) => {
      if (!o.isMesh) return;

      o.castShadow = true;
      o.receiveShadow = true;
      o.material = o.material.clone();
      if (!o.material.map && models.baseTex && /^Livery$/i.test(o.material.name)) {
        o.material.map = models.baseTex;
        o.material.color.setHex(0xffffff);
      }

      if (o.material.map) {
        o.material.emissive = new THREE.Color(0xffffff);
        o.material.emissiveMap = windowEmissive(o.material.map);
        o.material.map = liveryTexture(o.material.map, liveryIdx);
        o.material.emissiveIntensity = 0;
        cabinMats.push(o.material);
      }

      if (/^Engine$/i.test(o.material.name)) {
        o.material.color.setHex(
          ENGINE_TINTS[liveryIdx % ENGINE_TINTS.length]
        );
      }
    });

    return m;
  };

  const down = prep(models.down);
  const up = prep(models.up);

  const holder = new THREE.Group();
  holder.add(down, up);
  g.add(holder);

  // Scale to airliner length and stand the gear-down version on the ground
  const box = new THREE.Box3().setFromObject(down);
  const k = JET_LENGTH / (box.max.z - box.min.z);

  holder.scale.setScalar(k);
  holder.position.y = -box.min.y * k;
  holder.updateMatrixWorld(true);

  up.visible = false;

  // Light positions from the model's own extremes
  const ext = {
    left: null,
    right: null,
    nose: null,
    tail: null,
    top: null
  };

  const v = new THREE.Vector3();

  down.traverse((o) => {
    if (!o.isMesh) return;

    const pos = o.geometry.attributes.position;

    for (let i = 0; i < pos.count; i += 3) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      g.worldToLocal(v);

      if (!ext.left || v.x < ext.left.x) ext.left = v.clone();
      if (!ext.right || v.x > ext.right.x) ext.right = v.clone();
      if (!ext.nose || v.z > ext.nose.z) ext.nose = v.clone();
      if (!ext.tail || v.z < ext.tail.z) ext.tail = v.clone();

      if (
        Math.abs(v.x) < 0.6 &&
        Math.abs(v.z) < 3 &&
        (!ext.top || v.y > ext.top.y)
      ) {
        ext.top = v.clone();
      }
    }
  });

  const lights = {
    left: light(0xff2a20, 3),
    right: light(0x30ff60, 3),
    tail: light(0xffffff, 2.5),
    beacon: light(0xff3020, 3.5),
    beacon2: light(0xff3020, 3),
    strobeL: light(0xffffff, 5),
    strobeR: light(0xffffff, 5),
    landing: light(0xfff4dc, 14),
  };

  // +x is the plane's left (nose along +z), so the red light goes on +x
  lights.left.position.copy(ext.right);
  lights.strobeL.position.copy(ext.right);
  lights.right.position.copy(ext.left);
  lights.strobeR.position.copy(ext.left);
  lights.tail.position.copy(ext.tail);
  lights.beacon.position.copy(
    ext.top || new THREE.Vector3(0, 6, 0)
  ).add(new THREE.Vector3(0, 0.15, 0));
  lights.beacon2.position.set(0, 1.4, -2);
  lights.landing.position.copy(ext.nose).add(new THREE.Vector3(0, -1.2, 0.8));

  Object.values(lights).forEach((l) => g.add(l));

  return {
    group: g,
    lights,
    cabinMats,
    gear: { down, up }
  };
}

export function buildAircraft(scene) {
  const withCabin = (pl) => ({
    ...pl,
    cabinMats: pl.cabinMats || [pl.cabin]
  });

  const planes = AIRCRAFT.map((def) => ({
    def,
    ...withCabin(makePlane(def.livery))
  }));

  for (const p of planes) scene.add(p.group);

  let remote = withCabin(makePlane(4));

  const placeRemote = () => {
    remote.group.position.set(
      REMOTE_STAND.x,
      APRON.groundY,
      REMOTE_STAND.z
    );
    remote.group.rotation.y = REMOTE_STAND.yaw;

    Object.values(remote.lights).forEach((l) => {
      l.visible = false;
    });

    scene.add(remote.group);
  };

  placeRemote();

  // Swap in the open-source jet model once it has loaded.
  loadJet().then((models) => {
    if (!models) return;

    for (const p of planes) {
      const j = makeJetPlane(models, p.def.livery);

      j.group.visible = p.group.visible;
      scene.remove(p.group);
      Object.assign(p, j);
      scene.add(p.group);
    }

    scene.remove(remote.group);
    remote = makeJetPlane(models, 4);
    placeRemote();
  });

  const listener = new THREE.Vector3(0, 1.6, 5);
  const audioStates = [];

  function update(nowMs, clock, env, time) {
    audioStates.length = 0;
    const n = env.lightsOn;

    for (const p of planes) {
      const s = aircraftState(p.def, nowMs, clock);

      p.group.visible = s.visible;
      if (!s.visible) continue;

      p.group.position.set(s.x, s.y, s.z);
      p.group.rotation.set(-s.pitch, s.yaw, 0, 'YXZ');

      const running = s.phase !== 'parked' && s.phase !== 'away';
      const L = p.lights;
      const navOn = running || n > 0.3;

      L.left.visible = L.right.visible = L.tail.visible = navOn;

      const beacon = running && (time * 1.1) % 1 < 0.12;
      L.beacon.visible = L.beacon2.visible = beacon;

      const onRunway = [
        'landing',
        'rollout',
        'takeoff',
        'climb',
        'holding'
      ].includes(s.phase);

      const strobe = onRunway && (time * 0.9) % 1 < 0.05;
      L.strobeL.visible = L.strobeR.visible = strobe;
      L.landing.visible = s.landingLights;
      L.landing.material.opacity = 0.25 + n * 0.75;
      L.landing.scale.setScalar(8 + n * 18);

      for (const k of ['left', 'right', 'tail']) {
        L[k].material.opacity = 0.35 + n * 0.65;
      }

      for (const m of p.cabinMats) {
        m.emissiveIntensity = n * 1.4;
      }

      if (p.gear) {
        const airborne = s.y > APRON.groundY + 12;
        p.gear.down.visible = !airborne;
        p.gear.up.visible = airborne;
      }

      audioStates.push({
        id: p.def.id,
        dist: p.group.position.distanceTo(listener),
        thrust: s.thrust,
        phase: s.phase
      });
    }

    for (const m of remote.cabinMats) {
      m.emissiveIntensity = 0;
    }
  }

  return { update, audioStates };
}
