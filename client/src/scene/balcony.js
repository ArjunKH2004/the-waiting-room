// The balcony beyond the window wall: a glass door in the middle of the window (two leaves
// that slide apart as someone walks up), a deck under deep snow with a glass-and-steel
// railing, snow piled in the corners, two snowy planters, a bench, fairy lights along the
// rail and a pair of lanterns by the door. The snowballs and snowmen are in snowPlay.js.
import * as THREE from 'three';
import { ROOM } from '../../../shared/config.js';
import { BALCONY } from '../../../shared/snow.js';
import { canvasTexture, glowSprite } from './textures.js';
import { dotMatrixSign } from './dotMatrix.js';

const WIN = ROOM.windowZ;
const { minX: X0, maxX: X1, maxZ: Z1, railH } = BALCONY;
const Z0 = WIN + 0.18; // the deck starts at the outside face of the window wall

function rnd(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

/** Fresh snow: white with soft blue-grey hollows and a few glints. */
export function snowTexture(repeat = [1, 1], seed = 5) {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#f3f6f9'; g.fillRect(0, 0, w, h);
    const r = rnd(seed);
    for (let i = 0; i < 260; i++) { // gentle hollows
      const x = r() * w, y = r() * h, s = 6 + r() * 22;
      const grd = g.createRadialGradient(x, y, 0, x, y, s);
      grd.addColorStop(0, `rgba(170,190,212,${0.08 + r() * 0.1})`); grd.addColorStop(1, 'rgba(170,190,212,0)');
      g.fillStyle = grd; g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(150,170,195,${0.08 + r() * 0.12})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    for (let i = 0; i < 160; i++) { g.fillStyle = 'rgba(255,255,255,0.95)'; g.fillRect(r() * w, r() * h, 1, 1); }
  }, { repeat });
}

/**
 * Builds the balcony into the lounge group (its plain parts get merged with the rest).
 * Returns the door leaves (they move, so keep them out of the merge), lights to switch with
 * the day, and updateDoor(dt, people).
 */
export function buildBalcony(group, { M, colliders }) {
  const add = (m, cast = true, receive = true) => { m.castShadow = cast; m.receiveShadow = receive; group.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, cast = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m, cast); };

  // snow stays white even in shade: a little light of its own
  const snowMat = new THREE.MeshStandardMaterial({ map: snowTexture([5, 3]), roughness: 0.92, color: 0xffffff, emissive: 0xdfe8f2, emissiveIntensity: 0.1 });
  const snowLump = new THREE.MeshStandardMaterial({ map: snowTexture([1, 1], 9), roughness: 0.95, color: 0xffffff, emissive: 0xdfe8f2, emissiveIntensity: 0.12 });
  const slab = new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.4, metalness: 0.7 });
  const railGlass = new THREE.MeshStandardMaterial({ color: 0xcfe3ea, roughness: 0.08, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.7 });
  const pot = new THREE.MeshStandardMaterial({ color: 0x5a4a3f, roughness: 0.8 });
  const needles = new THREE.MeshStandardMaterial({ color: 0x2f5f3a, roughness: 0.85, flatShading: true });

  // ------------------------------------------------------------- the deck
  const D = Z1 + 0.25 - Z0, cz = (Z0 + Z1 + 0.25) / 2, W = X1 - X0 + 0.5;
  box(W, 0.4, D, slab, 0, -0.2, cz);                                          // concrete slab
  const deck = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, D - 0.05), snowMat); // the snow on it
  deck.rotation.x = -Math.PI / 2; deck.position.set(0, 0.012, cz); add(deck, false);
  box(W + 0.06, 0.1, 0.06, slab, 0, -0.35, Z1 + 0.27);                        // drip edge
  // steel brackets underneath, back to the facade
  for (let x = X0 + 1; x <= X1 - 0.9; x += 4) {
    const br = box(0.16, 0.16, 6.4, steel, x, -1.9, WIN + 3.1);
    br.rotation.x = -0.52;
  }

  // ------------------------------------------------------------- the railing
  const posts = [];
  for (let x = X0; x <= X1 + 0.01; x += 2) posts.push([x, Z1]);
  for (let z = Z0 + 1.6; z < Z1 - 0.1; z += 2) { posts.push([X0, z]); posts.push([X1, z]); }
  for (const [x, z] of posts) box(0.08, railH, 0.08, steel, x, railH / 2, z);
  const rail = (len, x, z, alongX) => {
    box(alongX ? len : 0.1, 0.07, alongX ? 0.1 : len, steel, x, railH, z);
    box(alongX ? len + 0.06 : 0.2, 0.08, alongX ? 0.2 : len + 0.06, snowLump, x, railH + 0.07, z, false); // snow on the rail
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.1, railH - 0.16), railGlass);
    pane.position.set(x, (railH - 0.16) / 2 + 0.06, z); if (!alongX) pane.rotation.y = Math.PI / 2;
    pane.renderOrder = 2; group.add(pane);
    box(alongX ? len : 0.05, 0.05, alongX ? 0.05 : len, steel, x, 0.04, z, false); // bottom shoe
  };
  rail(X1 - X0, 0, Z1, true);
  rail(Z1 - Z0, X0, (Z0 + Z1) / 2, false);
  rail(Z1 - Z0, X1, (Z0 + Z1) / 2, false);

  // ------------------------------------------------------------- drifts and snowy things
  const r = rnd(21);
  const lump = (x, z, sx, sy, sz) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), snowLump);
    m.scale.set(sx, sy, sz); m.position.set(x, 0, z); return add(m, false);
  };
  // drifts banked against the railing and into the corners
  for (let x = X0 + 0.6; x < X1 - 0.4; x += 0.9 + r() * 0.7) lump(x, Z1 - 0.12, 0.5 + r() * 0.5, 0.12 + r() * 0.12, 0.35 + r() * 0.2);
  for (const sx of [-1, 1]) {
    for (let z = Z0 + 0.6; z < Z1 - 0.3; z += 0.9 + r() * 0.7) lump(sx * (X1 - 0.12), z, 0.3 + r() * 0.2, 0.1 + r() * 0.12, 0.5 + r() * 0.5);
    lump(sx * (X1 - 0.35), Z1 - 0.35, 0.9, 0.38, 0.9);                       // the far corners
    lump(sx * (X1 - 0.3), Z0 + 0.35, 0.7, 0.26, 0.55);                       // the corners by the wall
  }
  // snow along the foot of the window wall (but not across the doorway)
  for (const sx of [-1, 1]) for (let x = 1.9; x < X1 - 0.6; x += 0.8 + r() * 0.5) lump(sx * x, Z0 + 0.06, 0.4 + r() * 0.3, 0.08 + r() * 0.08, 0.2);

  // planters with little snowy firs along the wall: either side of the door, and on down
  for (const px of [-15, -9, -3.3, 3.3, 9, 15]) {
    const x = px, z = Z0 + 0.7;
    box(0.9, 0.55, 0.9, pot, x, 0.275, z);
    box(0.94, 0.08, 0.94, snowLump, x, 0.58, z, false);
    [[0.75, 0.95], [0.58, 1.35], [0.4, 1.72], [0.22, 2.02]].forEach(([w, y]) => {
      box(w, 0.4, w, needles, x, y, z);
      box(w * 0.92, 0.07, w * 0.92, snowLump, x, y + 0.22, z, false);        // snow on each tier
    });
    colliders.push([x - 0.5, z - 0.5, x + 0.5, z + 0.5]);
  }
  // a bench against each end railing, cushioned with snow (their seats are in config.js)
  for (const sx of [-1, 1]) {
    const x = sx * (X1 - 0.55), z = Z1 - 3.2, L = 2.2;
    box(0.5, 0.06, L, wood, x, 0.45, z);
    box(0.06, 0.5, L, wood, x + sx * 0.24, 0.75, z);
    for (const s of [-1, 1]) box(0.46, 0.45, 0.06, steel, x, 0.225, z + s * (L / 2 - 0.15));
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, L - 0.1), snowLump); cushion.position.set(x, 0.53, z); add(cushion, false);
    colliders.push([x - 0.3, z - L / 2, x + 0.3, z + L / 2, 0.58]);
  }

  // ------------------------------------------------------------- the door
  const DW = BALCONY.door.w, DH = BALCONY.door.h, dx = BALCONY.door.x;
  // jambs and a header, matching the window frame
  for (const s of [-1, 1]) box(0.16, ROOM.ceilingY, 0.3, M.frame, dx + s * (DW / 2 + 0.08), ROOM.ceilingY / 2, WIN);
  box(DW + 0.32, 0.16, 0.3, M.frame, dx, DH + 0.08, WIN);
  box(DW, 0.04, 0.36, M.frame, dx, 0.01, WIN, false); // threshold
  // door stops on the inside face of the jambs and header: the leaves close against them (they
  // reach 6 cm in behind each leaf's edge), so there's no slit of daylight round a shut door
  for (const sx of [-1, 1]) box(0.22, DH + 0.16, 0.022, M.frame, dx + sx * (DW / 2 + 0.05), (DH + 0.16) / 2, WIN - 0.161, false);
  box(DW + 0.32, 0.22, 0.022, M.frame, dx, DH + 0.05, WIN - 0.161, false);
  const doorGlass = new THREE.MeshStandardMaterial({ color: 0xbcd3db, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false });
  const leaves = [];
  const LW = DW / 2 + 0.004, LH = DH - 0.02;
  for (const s of [-1, 1]) {
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(LW - 0.1, LH - 0.12, 0.03), doorGlass); pane.renderOrder = 2; leaf.add(pane);
    for (const y of [-LH / 2 + 0.06, LH / 2 - 0.06]) { const rl = new THREE.Mesh(new THREE.BoxGeometry(LW, 0.12, 0.05), steel); rl.position.y = y; leaf.add(rl); }
    for (const e of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, LH, 0.05), steel); st.position.x = e * (LW / 2 - 0.025); leaf.add(st); }
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.5, 0.04), M.steel); handle.position.set(-s * (LW / 2 - 0.16), 0, -0.04); leaf.add(handle);
    const closedX = dx + s * LW / 2, openX = dx + s * (LW / 2 + DW / 2 - 0.14);
    leaf.position.set(closedX, 0.02 + LH / 2, WIN - 0.2); // just inside the glass, so it slides in front of the fixed panes
    leaf.userData = { closedX, openX };
    group.add(leaf); leaves.push(leaf);
  }
  // a sign over the door, just inside the glass: a slim dark box lit on both faces, so it reads
  // from the lounge and from the balcony too
  {
    const SZ = WIN - 0.18, SD = 0.05;
    const inside = dotMatrixSign('BALCONY ❄', 0.24, { color: '#f4c430' });
    const w = inside.userData.width;
    box(w + 0.06, 0.3, SD, M.frame, dx, DH + 0.42, SZ, false);
    inside.position.set(dx, DH + 0.42, SZ - SD / 2 - 0.002); inside.rotation.y = Math.PI; group.add(inside);
    const outside = new THREE.Mesh(inside.geometry, inside.material);
    outside.position.set(dx, DH + 0.42, SZ + SD / 2 + 0.002); group.add(outside);
  }

  // ------------------------------------------------------------- lanterns and fairy lights
  const lanternGlow = new THREE.MeshStandardMaterial({ color: 0xffe2a8, emissive: 0xffc46a, emissiveIntensity: 1.4 });
  for (const x of [dx - DW / 2 - 0.55, dx + DW / 2 + 0.55, -18, -12, -6.2, 6.2, 12, 18]) {
    box(0.26, 0.05, 0.26, steel, x, 2.41, WIN + 0.3, false);     // cap
    box(0.22, 0.04, 0.22, steel, x, 2.09, WIN + 0.3, false);     // base
    box(0.2, 0.28, 0.2, lanternGlow, x, 2.25, WIN + 0.3, false); // the lit glass
    box(0.04, 0.3, 0.04, steel, x, 2.25, WIN + 0.16, false);     // bracket to the wall
    box(0.3, 0.05, 0.3, snowLump, x, 2.455, WIN + 0.3, false);
  }
  const lamp = new THREE.PointLight(0xffcf8a, 0, 14, 1.6); lamp.position.set(dx, 2.6, WIN + 1.4); group.add(lamp);
  // warm fairy lights strung along the top rail
  // (two point clouds - the bulbs and their glow - so a hundred-odd bulbs are two draw calls)
  const cols = [0xffd36a, 0xff8a6b, 0x9fe0a8, 0x9cc3ff, 0xfff4dc].map((c) => new THREE.Color(c));
  const run = [];
  for (let x = X0; x <= X1 + 0.01; x += 0.5) run.push([x, Z1]);
  for (let z = Z0 + 0.4; z < Z1; z += 0.5) { run.push([X0, z]); run.push([X1, z]); }
  const NB = run.length, bPos = new Float32Array(NB * 3), bCol = new Float32Array(NB * 3), gCol = new Float32Array(NB * 3);
  run.forEach(([x, z], i) => { bPos.set([x, railH + 0.17, z], i * 3); cols[i % cols.length].toArray(bCol, i * 3); });
  const bGeo = new THREE.BufferGeometry(); bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3)); bGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
  const gGeo = new THREE.BufferGeometry(); gGeo.setAttribute('position', bGeo.attributes.position); gGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
  const bulbPts = new THREE.Points(bGeo, new THREE.PointsMaterial({ size: 0.07, vertexColors: true }));
  const glowPts = new THREE.Points(gGeo, new THREE.PointsMaterial({ size: 0.34, map: glowSprite(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glowPts.renderOrder = 3; group.add(bulbPts, glowPts);

  let open = 0, want = false, t = 0;
  return {
    leaves, lamp,
    /** Slide the balcony door open while anyone is near it. Returns 'open'/'close' as it starts moving. */
    updateDoor(dt, people) {
      const near = people.some((p) => Math.abs(p.x - dx) < DW / 2 + 1 && Math.abs(p.z - WIN) < 2.4);
      const changed = near !== want; want = near;
      open += ((near ? 1 : 0) - open) * Math.min(1, dt * 3.2);
      const e = open * open * (3 - 2 * open);
      for (const l of leaves) l.position.x = l.userData.closedX + (l.userData.openX - l.userData.closedX) * e;
      return changed ? (near ? 'open' : 'close') : null;
    },
    /** Lanterns come on as it gets dark; the fairy lights twinkle. */
    update(dt, env) {
      t += dt;
      const dark = 1 - (env?.daylight ?? 0);
      lamp.intensity = 6 * Math.max(0.15, dark);
      lanternGlow.emissiveIntensity = 0.4 + 1.2 * dark;
      // twinkle: additive glow, so dimming its colour fades it
      const base = 0.25 + 0.35 * dark;
      for (let i = 0; i < NB; i++) {
        const k = base * (0.75 + 0.25 * Math.sin(t * 1.3 + i * 1.7));
        gCol[i * 3] = bCol[i * 3] * k; gCol[i * 3 + 1] = bCol[i * 3 + 1] * k; gCol[i * 3 + 2] = bCol[i * 3 + 2] * k;
      }
      gGeo.attributes.color.needsUpdate = true;
    },
    door: { x: dx, z: WIN },
    /** How far open the door is, 0 (shut) to 1. */
    get doorOpen() { return open * open * (3 - 2 * open); },
  };
}
