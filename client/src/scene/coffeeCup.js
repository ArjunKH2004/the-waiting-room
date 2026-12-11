// The coffee cup LeanBean hands out: a CC0 ceramic mug (models/cup/LICENSE.txt) with coffee in
// it that goes down a little with every sip, and steam rising off the top while there is any left.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetUrl } from '../api.js';

const MODEL_URL = '/models/cup/coffee_cup.glb';
export const CUP_H = 0.13;       // height in the hand anchor's space (the old paper cup was 0.11)
export const SIPS = 6;           // a full cup
// Model space (from the file): upright, y from -0.68 (base) to 1.31 (rim); the round body is
// centred on x = -0.44, z = 0 with radius 0.88; the handle sticks out towards +x.
const M = { base: -0.68, rim: 1.31, cx: -0.44, r: 0.88, wall: 0.09 };
const K = CUP_H / (M.rim - M.base);

const coffeeMat = new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.25 });
const fallbackMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.4 });
const fallbackGeo = new THREE.CylinderGeometry(0.045, 0.04, CUP_H, 14);
const coffeeGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

let modelP = null;
const loadModel = () => (modelP ||= new GLTFLoader().loadAsync(assetUrl(MODEL_URL)).then((g) => {
  g.scene.traverse((o) => { if (o.isMesh) { o.material.roughness = 0.35; o.raycast = () => {}; } });
  return g.scene;
}).catch((err) => { console.warn('[Cup] model failed to load, using a plain cup:', err); return null; }));

/** A cup to put in a hand: centred on its middle, handle towards -z (towards the hand). */
export function makeCup() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(fallbackGeo, fallbackMat); group.add(fallback);
  const coffee = new THREE.Mesh(coffeeGeo, coffeeMat); coffee.raycast = () => {};
  let fill = 1;
  const place = () => {
    // a little below the rim when full, down to just above the base
    coffee.visible = fill > 0.001;
    const top = CUP_H / 2 - 0.012, bottom = -CUP_H / 2 + 0.012;
    coffee.position.y = bottom + (top - bottom) * fill;
    const r = (M.r - M.wall) * K * (0.86 + 0.14 * fill); // the mug narrows a little towards the base
    coffee.scale.set(r, 1, r);
  };
  place();
  group.add(coffee);
  loadModel().then((model) => {
    if (!model) return;
    const m = model.clone();
    m.scale.setScalar(K);
    m.rotation.y = Math.PI / 2; // handle from +x round to -z
    // after the turn, the body's centre (x = cx) lands at z = -cx: shift it back to the middle
    m.position.set(0, -(M.base + M.rim) / 2 * K, M.cx * K);
    group.remove(fallback); group.add(m);
  });
  return {
    group,
    get fill() { return fill; },
    setFill(f) { fill = Math.max(0, Math.min(1, f)); place(); },
    /** World position of the coffee's surface (for the steam). */
    surface(out) { return coffee.getWorldPosition(out); },
  };
}

// ------------------------------------------------------------------ steam
const steamTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,0.85)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const _p = new THREE.Vector3();

/** Wisps of steam that rise from the cup and drift off. Sprites live in `parent` (the avatar root). */
export function makeSteam(parent, count = 4) {
  const wisps = [];
  for (let i = 0; i < count; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
    sp.raycast = () => {}; sp.visible = false; sp.renderOrder = 2;
    sp.userData = { phase: i / count, sway: Math.random() * 6 };
    parent.add(sp); wisps.push(sp);
  }
  let t = Math.random() * 10;
  return {
    /** strength 0..1 (0 hides it); cup: the object returned by makeCup(). */
    update(dt, cup, strength) {
      t += dt;
      const on = strength > 0.01 && cup.group.visible;
      if (!on) { for (const sp of wisps) sp.visible = false; return; }
      parent.updateWorldMatrix(true, false);
      cup.surface(_p); parent.worldToLocal(_p);
      for (const sp of wisps) {
        const u = (t * 0.42 + sp.userData.phase) % 1; // 0 at the surface, 1 where it has faded
        const drift = Math.sin(t * 1.7 + sp.userData.sway) * 0.02 * u;
        sp.position.set(_p.x + drift, _p.y + 0.02 + u * 0.24, _p.z + Math.cos(t * 1.3 + sp.userData.sway) * 0.012 * u);
        sp.scale.setScalar(0.035 + u * 0.09);
        sp.material.opacity = Math.sin(u * Math.PI) * 0.34 * strength;
        sp.visible = true;
      }
    },
    dispose() { for (const sp of wisps) { parent.remove(sp); sp.material.dispose(); } },
  };
}
