// The terminal building itself, seen from the balcony and from outside: two storeys along the
// whole frontage - the apron level (glazed, with baggage roller doors) and the departures
// level our lounge is part of (a glass curtain wall matching the lounge's window) - under one
// long roof that overhangs the front, with a pale fascia, a lit TERMINAL 1 sign, slim columns
// and downlights under the overhang, rooftop plant, and proper jet bridges (a rotunda, a
// windowed tunnel sloping down to the aircraft door, a wheeled leg and a cab).
import * as THREE from 'three';
import { APRON, ROOM } from '../../../shared/config.js';
import { canvasTexture } from './textures.js';
import { uiFont } from '../fonts.js';
import { mergeStatic } from './mergeStatic.js';

const G = APRON.groundY;
const FRONT = ROOM.windowZ;          // the departures-level glass line
const ROOF_Y = ROOM.ceilingY + 0.1;  // underside of the roof (matches the lounge's)
const ROOF_T = 0.6;
const EAVE_Z = 16.5;                 // how far the roof overhangs (matches the lounge's canopy)
const BACK = -14;
const WINGS = [[-271, -31], [22, 262]];      // departures-level wings either side of the lounge (x)
const SEAMS = [[-31, -ROOM.halfWidth - 0.3], [ROOM.halfWidth + 0.3, 22]]; // facade between a wing and the lounge
const X0 = -271, X1 = 262;
const PIERS = [[-110, 85, 61], [150, 105, 71]]; // [centre x, far end z, texture seed]
const PIER_W = 26;

function rnd(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

/** One storey of curtain wall: 8 bays of 4 m, as a colour map and a matching night-glow map. */
function curtainWall(seed, { h = 7.7, transom = 3.7, ground = false } = {}) {
  const W = 1024, H = ground ? 168 : 248, bay = W / 8, px = H / h;
  const r = rnd(seed);
  const plan = Array.from({ length: 8 }, (_, i) => ({ door: ground && (i === 2 || i === 6), lit: r() < 0.8, warm: 0.6 + r() * 0.4, people: Math.floor(r() * 3) }));
  const paint = (g, glow) => {
    g.fillStyle = glow ? '#000' : '#2b3a43'; g.fillRect(0, 0, W, H);
    plan.forEach((b, i) => {
      const x = i * bay;
      if (b.door) { // a baggage-hall roller door
        if (!glow) {
          g.fillStyle = '#9aa0a5'; g.fillRect(x + 8, H * 0.22, bay - 16, H * 0.78);
          g.fillStyle = '#7d8388'; for (let y = H * 0.22; y < H; y += 6) g.fillRect(x + 8, y, bay - 16, 2);
          g.fillStyle = '#e0b43a'; g.fillRect(x + 8, H * 0.22, bay - 16, 5);
        }
        return;
      }
      if (glow) {
        if (!b.lit) return;
        const grd = g.createLinearGradient(0, 0, 0, H);
        grd.addColorStop(0, `rgba(255,236,200,${0.9 * b.warm})`); grd.addColorStop(0.25, `rgba(255,222,170,${0.55 * b.warm})`); grd.addColorStop(1, `rgba(255,214,160,${0.28 * b.warm})`);
        g.fillStyle = grd; g.fillRect(x, ground ? H * 0.2 : 0, bay, H);
      } else {
        // glass: sky reflected at the top, the room's ceiling lights and floor glimpsed inside
        const grd = g.createLinearGradient(0, 0, 0, H);
        grd.addColorStop(0, '#5f7684'); grd.addColorStop(0.5, '#34464f'); grd.addColorStop(1, '#26323a');
        g.fillStyle = grd; g.fillRect(x, ground ? H * 0.2 : 0, bay, H);
        g.fillStyle = 'rgba(230,236,240,0.35)'; g.fillRect(x + 10, (ground ? H * 0.24 : 6), bay - 20, 3);
      }
      // a few figures inside
      for (let k = 0; k < b.people; k++) {
        const fx = x + 18 + ((k * 37 + i * 13) % (bay - 36)), fh = (ground ? 1.7 : 1.75) * px;
        g.fillStyle = glow ? 'rgba(0,0,0,0.55)' : 'rgba(20,26,30,0.6)';
        g.fillRect(fx, H - fh - (ground ? 0 : 2), 7, fh); g.fillRect(fx - 1, H - fh - 7, 9, 8);
      }
    });
    if (glow) return;
    // frame: mullions every 4 m (and a slimmer one mid-bay), the transom, the sill
    g.fillStyle = '#24272b';
    for (let i = 0; i <= 8; i++) g.fillRect(i * bay - 3, 0, 6, H);
    for (let i = 0; i < 8; i++) if (!plan[i].door) g.fillRect(i * bay + bay / 2 - 1.5, ground ? H * 0.2 : 0, 3, H);
    if (!ground) { g.fillRect(0, H - transom * px - 3, W, 5); g.fillRect(0, H - 0.35 * px, W, 0.35 * px); }
    // apron level: a concrete band at the top (the departures floor slab)
    if (ground) { g.fillStyle = '#b9b5ad'; g.fillRect(0, 0, W, H * 0.2); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, H * 0.2 - 3, W, 3); }
  };
  const map = canvasTexture(W, H, (g) => paint(g, false), { repeat: [1, 1] });
  const glow = canvasTexture(W, H, (g) => paint(g, true), { repeat: [1, 1] });
  return { map, glow };
}

export function buildTerminal(parent) {
  const group = new THREE.Group(); group.name = 'terminal';
  parent.add(group);
  const glassMats = [];
  const add = (m, cast = true) => { m.castShadow = cast; m.receiveShadow = true; group.add(m); return m; };
  const box = (w, h, d, mat, x, y, z, cast = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m, cast); };
  const cladding = new THREE.MeshStandardMaterial({ color: 0xb9b5ad, roughness: 0.85 });
  const soffit = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.8 });
  const fasciaMat = new THREE.MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.35, metalness: 0.35 });
  const roofTop = new THREE.MeshStandardMaterial({ color: 0x8e9297, roughness: 0.9 });
  const columnMat = new THREE.MeshStandardMaterial({ color: 0xeeece7, roughness: 0.45, metalness: 0.2 });
  const plant = new THREE.MeshStandardMaterial({ color: 0x9da2a7, roughness: 0.6, metalness: 0.4 });

  // Only two patterns per storey are painted; every stretch of wall uses a clone of one (the
  // same image on the GPU, with its own repeat and offset), so it's 8 canvases, not 26.
  const patterns = new Map();
  const wallMat = (seed, a, len, opts) => {
    const key = `${opts.ground ? 'g' : 'u'}${seed % 2}`;
    if (!patterns.has(key)) patterns.set(key, curtainWall(seed, opts));
    const base = patterns.get(key), map = base.map.clone(), glow = base.glow.clone();
    map.repeat.set(len / 32, 1); glow.repeat.set(len / 32, 1);
    // keep the mullions on the lounge's 4 m grid (x = -20, -16 ...), wherever this stretch starts
    map.offset.x = glow.offset.x = (((a % 4) + 4) % 4) / 32;
    const m = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0.1, roughness: 0.25, metalness: 0.25 });
    glassMats.push(m); return m;
  };

  // ------------------------------------------------------------- apron level (all along)
  {
    const len = X1 - X0, h = -G - 0.06;
    const front = wallMat(31, X0, len, { h, ground: true });
    const mats = [cladding, cladding, cladding, cladding, front, cladding];
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, FRONT + 0.4 - BACK), mats);
    m.position.set((X0 + X1) / 2, G + h / 2, (FRONT + 0.4 + BACK) / 2); add(m);
    // a kerb strip and a little canopy over each roller door's bay row
    box(len, 0.25, 1.2, cladding, (X0 + X1) / 2, G + 0.125, FRONT + 1, false);
  }

  // ------------------------------------------------------------- departures level wings
  for (const [a, b] of WINGS) {
    const len = b - a, h = ROOF_Y - 0.06;
    const front = wallMat(a < 0 ? 41 : 42, a, len, { h });
    const mats = [cladding, cladding, cladding, cladding, front, cladding];
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, FRONT - BACK), mats);
    m.position.set((a + b) / 2, h / 2, (FRONT + BACK) / 2); add(m);
  }
  // the short stretches of facade between each wing and the lounge
  for (const [a, b] of SEAMS) {
    const len = b - a, h = ROOF_Y - 0.06;
    const front = wallMat(47, a, len, { h });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, h), front);
    m.position.set((a + b) / 2, h / 2, FRONT); add(m, false);
  }

  // ------------------------------------------------------------- the roof, overhanging the front
  for (const [a, b] of [[X0, -ROOM.halfWidth - 1], [ROOM.halfWidth + 1, X1]]) { // meets the lounge's own roof (x = +-21)
    const len = b - a, cx = (a + b) / 2;
    const mats = [roofTop, roofTop, roofTop, soffit, roofTop, roofTop];
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, ROOF_T, EAVE_Z - BACK), mats);
    m.position.set(cx, ROOF_Y + ROOF_T / 2, (EAVE_Z + BACK) / 2); add(m);
  }
  // the fascia: one pale band along the whole front, a lip of it turned down under the eave
  box(X1 - X0 + 0.6, 1.1, 0.35, fasciaMat, (X0 + X1) / 2, ROOF_Y + 0.3, EAVE_Z + 0.17);
  box(X1 - X0 + 0.6, 0.14, 0.9, fasciaMat, (X0 + X1) / 2, ROOF_Y + 0.85, EAVE_Z - 0.1, false); // capping
  // columns holding up the overhang along the wings (clear of the jet bridges)
  for (let x = -248; x <= 248; x += 16) {
    if (Math.abs(x) < 34 || PIERS.some(([px]) => Math.abs(x - px) < PIER_W / 2 + 1)) continue;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, ROOF_Y - G, 12), columnMat);
    c.position.set(x, G + (ROOF_Y - G) / 2, EAVE_Z - 1.2); add(c);
  }
  // downlights under the overhang
  const downMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff0d6, emissiveIntensity: 0 });
  for (let x = X0 + 4; x < X1; x += 8) {
    if (Math.abs(x) < ROOM.halfWidth + 1) continue; // the lounge's own canopy has its lights below
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 12), downMat); d.position.set(x, ROOF_Y - 0.02, EAVE_Z - 3); add(d, false);
  }
  for (let x = -14; x <= 14; x += 7) { // over our balcony
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 12), downMat); d.position.set(x, ROOF_Y - 0.02, EAVE_Z - 2); add(d, false);
  }

  // ------------------------------------------------------------- TERMINAL 1, on the fascia
  const signGlow = [];
  const sign = (text, x, w) => {
    const draw = (glow) => canvasTexture(1024, 96, (g, W, H) => {
      g.clearRect(0, 0, W, H);
      g.font = uiFont(700, 64); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = glow ? '#fff4dc' : '#1f3550'; g.fillText(text, W / 2, H / 2 + 3);
    });
    const map = draw(false), em = draw(true);
    const mat = new THREE.MeshStandardMaterial({ map, transparent: true, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 0, roughness: 0.5 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 96 / 1024), mat);
    m.position.set(x, ROOF_Y + 0.3, EAVE_Z + 0.36); group.add(m); signGlow.push(mat);
  };
  sign('TERMINAL 1  ·  DEPARTURES', -62, 13);
  sign('TERMINAL 1  ·  DEPARTURES', 64, 13);
  sign('GATE A', -28, 4.5);
  sign('GATE B', 30, 4.5);

  // ------------------------------------------------------------- rooftop plant
  const r = rnd(5);
  for (let i = 0; i < 18; i++) {
    const side = i % 2 ? 1 : -1, x = side * (40 + r() * 200), z = BACK + 3 + r() * 12;
    const w = 3 + r() * 4, d = 2 + r() * 3, h = 1.2 + r() * 1.4;
    box(w, h, d, plant, x, ROOF_Y + ROOF_T + h / 2, z);
    if (r() < 0.6) for (let k = 0; k < 2; k++) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 14), roofTop); f.position.set(x - w / 4 + k * w / 2, ROOF_Y + ROOF_T + h + 0.06, z); add(f, false); }
  }
  // a parapet along the back edge, so the roof reads as a roof from the apron
  box(X1 - X0, 0.7, 0.3, cladding, (X0 + X1) / 2, ROOF_Y + ROOF_T + 0.35, BACK + 0.15);

  // ------------------------------------------------------------- piers out towards the taxiway
  // Two concourses in the same dress as the frontage: glazed apron and departures levels
  // down both sides and across the end, under a roof with a fascia all round.
  for (const [cx, end, seed] of PIERS) {
    const w = PIER_W, z0 = FRONT + 0.4, len = end - z0, cz = (z0 + end) / 2;
    const lowH = -G - 0.06, upH = ROOF_Y - 0.06;
    const lowSide = wallMat(seed, z0, len, { h: lowH, ground: true }), upSide = wallMat(seed + 1, z0, len, { h: upH });
    const lowEnd = wallMat(seed + 2, cx - w / 2, w, { h: lowH, ground: true }), upEnd = wallMat(seed + 3, cx - w / 2, w, { h: upH });
    const low = new THREE.Mesh(new THREE.BoxGeometry(w, lowH, len), [lowSide, lowSide, cladding, cladding, lowEnd, cladding]);
    low.position.set(cx, G + lowH / 2, cz); add(low);
    const up = new THREE.Mesh(new THREE.BoxGeometry(w, upH, len), [upSide, upSide, cladding, cladding, upEnd, cladding]);
    up.position.set(cx, upH / 2, cz); add(up);
    // the roof (deep enough to hide the frontage's fascia where it runs into it), overhanging
    const rz0 = EAVE_Z + 0.9, rLen = end + 1.4 - rz0, PT = 1.0;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 2.8, PT, rLen), [fasciaMat, fasciaMat, roofTop, soffit, fasciaMat, fasciaMat]);
    roof.position.set(cx, ROOF_Y + PT / 2, rz0 + rLen / 2); add(roof);
    // where it meets the frontage's overhang
    box(w + 2.8, PT, rz0 - FRONT, roofTop, cx, ROOF_Y + PT / 2 + 0.002, (rz0 + FRONT) / 2);
    // rooftop plant
    for (let k = 0; k < 3; k++) box(4, 1.6, 3, plant, cx + (k % 2 ? 4 : -5), ROOF_Y + PT + 0.8, z0 + 14 + k * len / 3.4);
  }

  // ------------------------------------------------------------- jet bridges
  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.55, metalness: 0.25 });
  const bridgeWin = canvasTexture(256, 32, (g, W, H) => { g.fillStyle = '#c9c6bf'; g.fillRect(0, 0, W, H); g.fillStyle = '#2b3a43'; for (let x = 6; x < W; x += 32) g.fillRect(x, 9, 22, 12); });
  bridgeWin.wrapS = THREE.RepeatWrapping;
  const bridgeSide = new THREE.MeshStandardMaterial({ map: bridgeWin, roughness: 0.5, metalness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.7 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.9 });
  // A parked jet stands nose-in at x = gate, its nose at gateNoseZ, so its front door (on the
  // left as it faces us, i.e. the -x side) is about 2 m out and 5 m back. Each bridge leaves
  // the building just to that side and runs out to the door, with the cab turned square to it.
  const DOOR_Z = APRON.gateNoseZ + 4.8, FUSE_R = 2.1;
  for (const gte of APRON.gates) {
    const cabAt = new THREE.Vector3(gte.x - FUSE_R - 0.6 - 1.2, 0, DOOR_Z);
    const near = new THREE.Vector3(gte.x - 6, 0, FRONT + 3);
    const yaw = Math.atan2(cabAt.x - near.x, cabAt.z - near.z);
    const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const len = near.distanceTo(cabAt);
    const far = cabAt;
    const floorNear = -0.15, floorFar = G + 2.9; // level with the departures floor, down to the aircraft door
    // the rotunda against the building, and a short fixed link into it
    const rot = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 3.3, 20), bridgeMat); rot.position.set(near.x, floorNear + 1.6, near.z); add(rot);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.18, 20), dark); cap.position.set(near.x, floorNear + 3.3, near.z); add(cap, false);
    box(2.6, 2.9, near.z - (FRONT + 0.4), bridgeMat, near.x, floorNear + 1.45, (FRONT + 0.4 + near.z) / 2);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, floorNear - G, 12), dark); post.position.set(near.x, (G + floorNear) / 2, near.z); add(post);
    // the tunnel, sloping down
    const tl = len - 2.2, mid = near.clone().addScaledVector(dir, 1.9 + tl / 2);
    const drop = floorNear - floorFar, pitch = Math.atan2(drop, tl);
    const tunnel = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.9, Math.hypot(tl, drop)), [bridgeSide, bridgeSide, bridgeMat, bridgeMat, bridgeMat, bridgeMat]);
    bridgeWin.repeat.set(1, 1);
    tunnel.position.set(mid.x, (floorNear + floorFar) / 2 + 1.45, mid.z);
    tunnel.rotation.order = 'YXZ'; tunnel.rotation.y = yaw; tunnel.rotation.x = pitch; add(tunnel);
    // ribs along it (where the telescoping sections overlap)
    for (const k of [0.35, 0.68]) {
      const p = near.clone().addScaledVector(dir, 1.9 + tl * k), y = floorNear - drop * k + 1.45;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(3.05, 3.15, 0.25), bridgeMat); rib.position.set(p.x, y, p.z); rib.rotation.order = 'YXZ'; rib.rotation.y = yaw; rib.rotation.x = pitch; add(rib);
    }
    // the drive leg and its wheels, near the far end
    const legAt = near.clone().addScaledVector(dir, 1.9 + tl * 0.78), legTop = floorNear - drop * 0.78;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, legTop - G - 0.6, 0.5), dark); leg.position.set(legAt.x, (G + 0.6 + legTop) / 2, legAt.z); add(leg);
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 0.8), dark); bogie.position.set(legAt.x, G + 0.75, legAt.z); bogie.rotation.y = yaw; add(bogie);
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.35, 14), tyre); w.rotation.z = Math.PI / 2;
      w.position.set(legAt.x + Math.cos(yaw) * s * 0.9, G + 0.42, legAt.z - Math.sin(yaw) * s * 0.9); add(w);
    }
    // the cab, with its black bellows facing the aircraft
    // the cab, turned to face the fuselage (+x), with its black bellows against the door
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.1, 2.4), bridgeMat); cab.position.set(far.x, floorFar + 1.55, far.z); cab.rotation.y = Math.PI / 2; add(cab);
    const bell = new THREE.Mesh(new THREE.BoxGeometry(2.9, 2.7, 0.6), dark); bell.position.set(far.x + 1.5, floorFar + 1.55, far.z); bell.rotation.y = Math.PI / 2; add(bell);
  }

  // hundreds of columns, lights, ribs and boxes: one draw call per material instead
  mergeStatic(group);

  return {
    update(env) {
      const n = env.lightsOn;
      for (const m of glassMats) m.emissiveIntensity = 0.08 + n * 0.9;
      downMat.emissiveIntensity = n * 2.2;
      for (const m of signGlow) m.emissiveIntensity = 0.2 + n * 1.6;
    },
  };
}
