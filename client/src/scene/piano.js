// The lounge's upright piano: a glossy black upright with a real 30-key keyboard
// (C3..F5) whose keys go down as they are played, and its bench.
import * as THREE from 'three';
import { PIANO } from '../../../shared/config.js';

const WHITE_W = 0.072;              // width of a white key (m)
const BLACK_STEPS = new Set([1, 3, 6, 8, 10]);

export function buildPiano() {
  const g = new THREE.Group();
  g.userData.interact = 'piano';

  const lacquer = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.22, metalness: 0.15 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.55 });
  const felt = new THREE.MeshStandardMaterial({ color: 0x6d1420, roughness: 1 });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xf3efe4, roughness: 0.35 });
  const ebony = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.3 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 0.9 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.9, side: THREE.DoubleSide });

  // Built facing +z (keys towards +z), then turned so the keys face -x.
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };

  // Keyboard layout: one white key per natural note.
  const notes = [];
  let whites = 0;
  for (let n = PIANO.low; n <= PIANO.high; n++) if (!BLACK_STEPS.has(n % 12)) whites++;
  const kbW = whites * WHITE_W;
  const caseW = kbW + 0.2;

  box(caseW, 1.28, 0.56, lacquer, 0, 0.64, -0.22);                 // upper case
  box(caseW, 0.07, 0.36, lacquer, 0, 0.69, 0.2);                    // key bed
  for (const sx of [-1, 1]) {
    box(0.09, 0.2, 0.4, lacquer, sx * (kbW / 2 + 0.055), 0.8, 0.18); // cheeks
    box(0.07, 0.64, 0.07, lacquer, sx * (caseW / 2 - 0.06), 0.32, 0.32); // front legs
    box(0.08, 0.04, 0.5, lacquer, sx * (caseW / 2 - 0.06), 0.02, 0.1);   // toe blocks
  }
  box(kbW, 0.012, 0.02, felt, 0, 0.745, 0.03);                      // key slip felt
  box(kbW + 0.02, 0.16, 0.03, lacquer, 0, 0.93, 0.07).rotation.x = -0.18; // fallboard (open)
  const desk = box(0.62, 0.22, 0.012, wood, 0, 1.06, 0.07); desk.rotation.x = -0.25; // music desk
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), paper);
  sheet.position.set(0, 1.07, 0.082); sheet.rotation.x = -0.25; g.add(sheet);
  box(caseW + 0.04, 0.035, 0.6, lacquer, 0, 1.3, -0.22);           // lid
  for (const px of [-0.07, 0.07]) {                                   // pedals
    const p = box(0.035, 0.018, 0.12, brass, px, 0.06, 0.1); p.rotation.x = -0.12;
  }
  const lamp = new THREE.Group();                                     // a little brass lamp
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 0.08, 16, 1, true), brass);
  shade.position.set(0, 0.2, 0.05); shade.rotation.x = 0.5; lamp.add(shade);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), brass); stem.position.y = 0.1; lamp.add(stem);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2a8 }));
  bulb.position.set(0, 0.18, 0.07); lamp.add(bulb);
  lamp.position.set(caseW / 2 - 0.16, 1.32, -0.3); g.add(lamp);

  // Keys
  const whiteGeo = new THREE.BoxGeometry(WHITE_W - 0.004, 0.03, 0.3);
  const blackGeo = new THREE.BoxGeometry(WHITE_W * 0.58, 0.035, 0.18);
  let w = 0;
  for (let n = PIANO.low; n <= PIANO.high; n++) {
    let key;
    if (BLACK_STEPS.has(n % 12)) {
      key = new THREE.Mesh(blackGeo, ebony);
      key.position.set(-kbW / 2 + w * WHITE_W, 0.785, 0.13);
    } else {
      key = new THREE.Mesh(whiteGeo, ivory);
      key.position.set(-kbW / 2 + (w + 0.5) * WHITE_W, 0.755, 0.2);
      w++;
    }
    key.castShadow = false; key.receiveShadow = true;
    key.userData.restY = key.position.y;
    g.add(key);
    notes[n] = key;
  }

  // Bench (world: between the piano and the player's way in)
  const bench = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.07, 0.36), lacquer); top.position.y = 0.46; bench.add(top);
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.03, 0.32), felt); cushion.position.y = 0.51; bench.add(cushion);
  for (const sx of [-0.37, 0.37]) for (const sz of [-0.14, 0.14]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.05), lacquer); leg.position.set(sx, 0.22, sz); bench.add(leg);
  }
  bench.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  bench.position.set(0, 0, PIANO.benchGap);
  g.add(bench);

  g.position.set(PIANO.x, 0, PIANO.z);
  g.rotation.y = -Math.PI / 2; // keys face -x

  // Collision box in world space: the case and keyboard (the bench stays walkable).
  const halfW = caseW / 2 + 0.02;
  const collider = [PIANO.x - 0.42, PIANO.z - halfW, PIANO.x + 0.52, PIANO.z + halfW];

  const pressed = new Map(); // note -> count of holders
  return {
    group: g,
    collider,
    /** Show a key going down (on) or coming back up. */
    press(n, on) {
      const key = notes[n]; if (!key) return;
      const c = Math.max(0, (pressed.get(n) || 0) + (on ? 1 : -1));
      pressed.set(n, c);
      key.position.y = key.userData.restY - (c > 0 ? 0.012 : 0);
      key.rotation.x = c > 0 ? 0.04 : 0;
    },
    releaseAll() { for (const n of pressed.keys()) { pressed.set(n, 0); this.press(n, false); } },
  };
}
