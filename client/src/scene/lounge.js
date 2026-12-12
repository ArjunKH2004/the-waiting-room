// The lounge interior: floor, walls, panoramic window, seating, kiosk,
// coffee corner, signage. Everything is procedural so it loads instantly;
// see docs/ASSETS.md for replacing pieces with GLB models.
import * as THREE from 'three';
import { mergeStatic } from './mergeStatic.js';
import { uiFont } from '../fonts.js';
import { buildPiano } from './piano.js';
import { buildGames } from './games.js';
import { buildBalcony } from './balcony.js';
import { BALCONY } from '../../../shared/snow.js';
import { SEATS, ROOM, POINTS, TV, SOFA, TEAPOY } from '../../../shared/config.js';
import { terrazzo, carpet, woodPanels, canvasTexture } from './textures.js';
import { dotMatrixSign } from './dotMatrix.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetUrl } from '../api.js';

const W = ROOM.halfWidth;          // half width (x)
const BACK = ROOM.backZ;           // back wall z
const WIN = ROOM.windowZ;          // window wall z
const H = ROOM.ceilingY;

export function buildLounge() {
  const group = new THREE.Group();
  group.name = 'lounge';
  const colliders = [];            // [minX, minZ, maxX, maxZ]
  const add = (mesh, { cast = true, receive = true } = {}) => { mesh.castShadow = cast; mesh.receiveShadow = receive; group.add(mesh); return mesh; };
  const box = (w, h, d, mat, x, y, z, opts) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m, opts); };

  // ---------------------------------------------------------- materials
  const M = {
    floor: new THREE.MeshStandardMaterial({ map: terrazzo(), roughness: 0.55, metalness: 0.0 }), // matte enough that low moon/sun light doesn't streak
    carpet: new THREE.MeshStandardMaterial({ map: carpet(), roughness: 1 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ map: woodPanels(), roughness: 0.7 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xf1eee8, roughness: 0.95, emissive: 0xf1eee8, emissiveIntensity: 0.18 }), // lit from the light strips
    frame: new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.5, metalness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.8 }),
    cushion: new THREE.MeshStandardMaterial({ color: 0x2f5560, roughness: 0.8 }),
    cushion2: new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.85 }),
    counter: new THREE.MeshStandardMaterial({ color: 0x3b3430, roughness: 0.6 }),
    counterTop: new THREE.MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.3 }),
    lightStrip: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e0, emissiveIntensity: 1.2 }),
    plantPot: new THREE.MeshStandardMaterial({ color: 0x5a4a3f, roughness: 0.8 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x3f6b3a, roughness: 0.8, flatShading: true }),
    black: new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.6 }),
  };

  // ---------------------------------------------------------- shell
  const depth = WIN - BACK;
  const midZ = (WIN + BACK) / 2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, depth), M.floor);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, midZ);
  add(floor, { cast: false });
  for (const [x0, x1] of [[-15.6, -3.4], [5, 17.2]]) {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 6.6), M.carpet);
    c.rotation.x = -Math.PI / 2; c.position.set((x0 + x1) / 2, 0.01, 1.1);
    add(c, { cast: false });
  }
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, depth), M.ceiling);
  ceiling.rotation.x = Math.PI / 2; ceiling.position.set(0, H, midZ);
  add(ceiling, { receive: true });
  // Roof slab + canopy over the window so high sun does not flood the room.
  // (its underside, seen from outside over the balcony, is the same pale soffit as the rest of the terminal's roof)
  const soffit = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.8 });
  { const roof = box(W * 2 + 2, 0.6, depth + 6, M.frame, 0, H + 0.4, midZ + 2.5, { receive: false }); roof.material = [M.frame, M.frame, M.frame, soffit, M.frame, M.frame]; } // 10 cm above the ceiling plane: coplanar faces flicker

  // Light strips across the ceiling.
  for (let x = -16; x <= 16; x += 4) box(0.32, 0.04, depth - 3, M.lightStrip, x, H - 0.03, midZ - 0.5, { cast: false });

  // Walls reach 1 m below the floor: at a low sun/moon, a shadow-mapped wall's shadow
  // "lifts off" right at its base, leaving a thin strip of light along the floor.
  // Carrying the wall on under the floor closes that gap. (Nothing below y=0 is visible.)
  const SUB = 1;
  // ...and they run 0.6 m up into the roof slab: a gap between the wall top (ceiling
  // height) and the slab let a thin sheet of high sun through, which landed as a bright
  // strip on the floor along the opposite side of the wall.
  const TOP = 0.6;
  const wallH = H + SUB + TOP, wallY = (H + TOP - SUB) / 2;
  // Back wall with wood feature behind the message board.
  box(W * 2, wallH, 0.3, M.wall, 0, wallY, BACK - 0.15);
  const woodWall = new THREE.Mesh(new THREE.PlaneGeometry(14, H), M.wood);
  woodWall.position.set(0, H / 2, BACK + 0.01); add(woodWall, { cast: false });
  // Skirting.
  box(W * 2, 0.12, 0.04, M.frame, 0, 0.06, BACK + 0.02, { cast: false });

  // Side walls. Left one has an opening to the corridor visitors arrive from.
  box(0.3, wallH, 13.5, M.wall, -W - 0.15, wallY, WIN - 6.75);
  box(0.3, wallH, 4, M.wall, -W - 0.15, wallY, BACK + 2);
  box(0.3, H + TOP - 3.2, 4.5, M.wall, -W - 0.15, 3.2 + (H + TOP - 3.2) / 2, -5.75);
  // ---------------------------------------------------------- arrivals entrance
  // The doorway visitors arrive through (left wall, z -8 .. -3.5): a dark metal portal with a
  // lit sign, glass sliding doors that open as someone walks up, and a warm corridor behind.
  const DZ = -5.75, DW = 4.5, DH = 3.2, wx = -W;     // door centre z, width, height, wall plane
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.35, metalness: 0.75 });
  const glassDoor = new THREE.MeshStandardMaterial({ color: 0xbcd3db, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
  // portal: jambs, a deep header and a sill strip, slightly proud of the wall
  for (const s2 of [-1, 1]) box(0.5, DH + 0.35, 0.22, metal, wx + 0.12, (DH + 0.35) / 2, DZ + s2 * (DW / 2 + 0.11)).rotation.y = Math.PI / 2;
  box(0.5, 0.55, DW + 0.66, metal, wx + 0.12, DH + 0.27, DZ);
  box(0.02, 0.01, DW, M.frame, wx + 0.3, 0.005, DZ, { cast: false });
  // the lit sign in the header, facing into the lounge
  { const sign = dotMatrixSign('ARRIVALS · GATE 0', 0.3, { color: '#f4c430' }); sign.position.set(wx + 0.375, DH + 0.27, DZ); sign.rotation.y = Math.PI / 2; group.add(sign); }
  // glass sliding doors (two leaves), animated in update()
  const doorLeaves = [];
  // Each leaf is exactly half the opening and runs from the sill to the header, so closed they
  // meet in the middle with no gap (the two meeting stiles touch).
  const LH = DH - 0.02, LW = DW / 2 + 0.004; // a hair of overlap at the meeting stiles
  for (const s2 of [-1, 1]) {
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.03, LH - 0.12, LW - 0.1), glassDoor); pane.renderOrder = 2; leaf.add(pane);
    for (const y of [-LH / 2 + 0.06, LH / 2 - 0.06]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, LW), metal); r.position.y = y; leaf.add(r); }
    for (const zEdge of [-s2 * (LW / 2 - 0.025), s2 * (LW / 2 - 0.025)]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, LH, 0.05), metal); st.position.z = zEdge; leaf.add(st); }
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.025), M.steel); handle.position.set(0.04, 0, -s2 * (LW / 2 - 0.16)); leaf.add(handle);
    leaf.position.set(wx - 0.05, 0.01 + LH / 2, DZ + s2 * LW / 2);
    leaf.userData = { closedZ: DZ + s2 * LW / 2, openZ: DZ + s2 * (LW / 2 + DW / 2 - 0.12) };
    group.add(leaf); doorLeaves.push(leaf);
  }
  let doorOpen = 0, doorWant = false;
  // entrance mat
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.6, DW - 0.4), new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 1 }));
  mat.rotation.x = -Math.PI / 2; mat.position.set(wx + 0.95, 0.012, DZ); mat.receiveShadow = true; group.add(mat);
  // corridor: wood-panelled walls, carpet runner, light strips, a lit sign at the end
  {
    // starts just behind the lounge wall (so no wood shows through the wall's face)
    const L = 9, cx = wx - 0.3 - L / 2;
    box(0.5, 0.1, DW, M.floor, wx - 0.1, -0.05 + 0.002, DZ, { cast: false }); // threshold under the doors
    const corrWall = new THREE.MeshStandardMaterial({ map: woodPanels(), roughness: 0.7 });
    const corrCeil = new THREE.MeshStandardMaterial({ color: 0xece6db, roughness: 0.9, emissive: 0xece6db, emissiveIntensity: 0.15 });
    const runner = new THREE.MeshStandardMaterial({ color: 0x3a2f4a, roughness: 1 });
    box(L, 0.1, DW + 1.4, M.floor, cx, -0.05, DZ, { cast: false });
    box(L, 0.01, 1.8, runner, cx - 0.2, 0.006, DZ, { cast: false });
    box(L, 0.3, DW + 1.4, corrCeil, cx, DH + 0.15, DZ, { cast: false });
    for (const s2 of [-1, 1]) box(L, DH, 0.3, corrWall, cx, DH / 2, DZ + s2 * (DW / 2 + 0.85));
    // end wall with a backlit sign
    box(0.3, DH, DW + 1.4, M.wall, wx - L - 0.15, DH / 2, DZ, { cast: false });
    // backlit sign on the end wall: a black housing sized to the text, the text just in front of it
    const endSign = dotMatrixSign('← GATES 1-12', 0.42, { color: '#f4c430' });
    const sw = (endSign.userData.width || 2.4) + 0.24;
    box(0.06, 0.66, sw, M.black, wx - L + 0.03, 2.2, DZ, { cast: false }); // end wall face is at wx - L
    endSign.position.set(wx - L + 0.075, 2.2, DZ); endSign.rotation.y = Math.PI / 2; group.add(endSign);
    for (let i = 0; i < 3; i++) box(1.8, 0.03, 0.18, M.lightStrip, wx - 1.8 - i * 2.8, DH - 0.02, DZ, { cast: false });
    // a little warm light so the corridor reads from the lounge
    const cl = new THREE.PointLight(0xffe2b8, 2.2, 10, 1.4); cl.position.set(wx - 4, DH - 0.5, DZ); group.add(cl);
    group.userData.corridorLight = cl;
  }
  box(0.3, wallH, depth, M.wall, W + 0.15, wallY, midZ);
  // Skirting along the side walls (matches the back wall's).
  box(0.04, 0.12, depth, M.frame, W - 0.02, 0.06, midZ, { cast: false });
  box(0.04, 0.12, 13.5, M.frame, -W + 0.02, 0.06, WIN - 6.75, { cast: false });
  box(0.04, 0.12, 4, M.frame, -W + 0.02, 0.06, BACK + 2, { cast: false });

  // ---------------------------------------------------------- window wall
  // A glass door in the middle of it leads out to the balcony (see balcony.js): the sill,
  // the glass and the centre mullion stop either side of the doorway.
  const sillH = 0.35;
  const DX = BALCONY.door.x, DW2 = BALCONY.door.w / 2, DH2 = BALCONY.door.h;
  for (const [x0, x1] of [[-W, DX - DW2], [DX + DW2, W]]) box(x1 - x0, sillH + SUB, 0.35, M.frame, (x0 + x1) / 2, (sillH - SUB) / 2, WIN);
  box(BALCONY.door.w, SUB, 0.35, M.frame, DX, -SUB / 2, WIN, { cast: false }); // under the threshold
  box(W * 2, 0.25 + TOP, 0.3, M.frame, 0, H - 0.14 + TOP / 2, WIN); // head frame runs up into the roof too
  for (const [x0, x1] of [[-W, DX - DW2], [DX + DW2, W]]) box(x1 - x0, 0.12, 0.2, M.frame, (x0 + x1) / 2, 3.7, WIN); // transom
  for (let x = -W; x <= W + 0.01; x += 4) if (Math.abs(x - DX) > DW2 + 0.2) box(0.14, H, 0.24, M.frame, x, H / 2, WIN);
  // Glass: a faint tint layer plus a reflection layer that strengthens at night.
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fb7c0, transparent: true, opacity: 0.08, roughness: 0.05, metalness: 0, depthWrite: false });
  const reflectMat = new THREE.MeshStandardMaterial({ color: 0x000000, metalness: 1, roughness: 0.04, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.1 });
  // three panes: left of the door, right of it, and above it
  const panes = [[-W, DX - DW2, sillH, H], [DX + DW2, W, sillH, H], [DX - DW2, DX + DW2, DH2, H]];
  const glassGeo = mergeGeometries(panes.map(([x0, x1, y0, y1]) => new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate(-(x0 + x1) / 2, (y0 + y1) / 2, 0)));
  // (translated by -x: the planes are turned to face into the room, which mirrors x)
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.set(0, 0, WIN + 0.02); glass.rotation.y = Math.PI; glass.renderOrder = 2;
  group.add(glass);
  const reflect = new THREE.Mesh(glassGeo, reflectMat);
  reflect.position.set(0, 0, WIN - 0.04); reflect.rotation.y = Math.PI; reflect.renderOrder = 3;
  group.add(reflect);
  const balcony = buildBalcony(group, { M, colliders });
  // (the building below the lounge floor, the rest of the terminal and its roof: scene/terminal.js)

  // ---------------------------------------------------------- columns
  const colGeo = new THREE.CylinderGeometry(0.35, 0.35, H, 20);
  for (const [x, z] of [[-10, 8.4], [10, 8.4], [-10, -6], [10, -6]]) {
    const c = new THREE.Mesh(colGeo, M.wall); c.position.set(x, H / 2, z); add(c);
    colliders.push([x - 0.45, z - 0.45, x + 0.45, z + 0.45]);
  }

  // ---------------------------------------------------------- seating
  const seatObjs = buildSeating(SEATS, M);
  for (const o of seatObjs.meshes) add(o);
  colliders.push(...seatObjs.colliders);

  // ---------------------------------------------------------- piano
  const piano = buildPiano();
  add(piano.group, { cast: true });
  colliders.push(piano.collider);

  // ---------------------------------------------------------- TV corner
  // Sofa for three (back to the room, facing the TV on the left wall), a teapoy, and the TV.
  {
    const fabric = new THREE.MeshStandardMaterial({ color: 0x5b6f63, roughness: 0.9 });
    const fabricDark = new THREE.MeshStandardMaterial({ color: 0x435249, roughness: 0.9 });
    const L = SOFA.seats * 0.68 + 0.3; // length along z
    const g = new THREE.Group(); g.position.set(SOFA.x, 0, SOFA.z); group.add(g);
    const part = (w, h, d, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    part(0.9, 0.28, L, fabricDark, 0.05, 0.14, 0);                               // base
    for (let i = 0; i < SOFA.seats; i++) part(0.66, 0.14, 0.66, fabric, -0.04, 0.37, (i - 1) * 0.68); // seat cushions
    part(0.22, 0.62, L, fabricDark, 0.39, 0.53, 0);                              // back
    for (let i = 0; i < SOFA.seats; i++) part(0.14, 0.42, 0.62, fabric, 0.24, 0.62, (i - 1) * 0.68).rotation.z = 0.12; // back cushions
    for (const s of [-1, 1]) part(0.9, 0.5, 0.18, fabricDark, 0.05, 0.43, s * (L / 2 + 0.06));             // arms
    colliders.push([SOFA.x - 0.42, SOFA.z - L / 2 - 0.16, SOFA.x + 0.52, SOFA.z + L / 2 + 0.16, 0.84]);
    // teapoy: a low round wooden table with a couple of things on it
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.55 });
    const t = new THREE.Group(); t.position.set(TEAPOY.x, 0, TEAPOY.z); group.add(t);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.05, 32), wood); top.position.y = 0.44; t.add(top);
    const shelf = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.03, 32), wood); shelf.position.y = 0.14; t.add(shelf);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 8), wood); leg.position.set(Math.cos(a) * 0.4, 0.22, Math.sin(a) * 0.4); t.add(leg); }
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 14), new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 })); mug.position.set(0.15, 0.52, -0.12); t.add(mug);
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.18), new THREE.MeshStandardMaterial({ color: 0x8c3b33, roughness: 0.8 })); book.position.set(-0.12, 0.49, 0.1); book.rotation.y = 0.4; t.add(book);
    // the TV remote, lying on the teapoy (E / click it to switch the TV on or off)
    const remote = new THREE.Group(); remote.position.set(0.12, 0.475, 0.2); remote.rotation.y = 0.9; t.add(remote);
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.022, 0.2), new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.5 })); remote.add(rBody);
    const rBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 12), new THREE.MeshStandardMaterial({ color: 0xd64541, roughness: 0.4 })); rBtn.position.set(0, 0.013, 0.07); remote.add(rBtn);
    for (let k = 0; k < 6; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.005, 0.01), new THREE.MeshStandardMaterial({ color: 0x5a5d63 })); b.position.set(-0.014 + (k % 2) * 0.028, 0.013, 0.02 - Math.floor(k / 2) * 0.03); remote.add(b); }
    // an invisible, easier-to-hit box around it for the crosshair
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.34), new THREE.MeshBasicMaterial({ visible: false })); remote.add(hit);
    remote.userData.interact = 'remote';
    t.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    colliders.push([TEAPOY.x - 0.55, TEAPOY.z - 0.55, TEAPOY.x + 0.55, TEAPOY.z + 0.55, 0.47]);
  }
  const tv = new THREE.Group(); tv.position.set(TV.x, TV.y, TV.z); tv.rotation.y = Math.PI / 2; group.add(tv); // screen faces +x
  {
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(TV.w + 0.08, TV.h + 0.08, 0.06), new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.35, metalness: 0.3 }));
    bezel.position.z = 0.03; bezel.castShadow = true; tv.add(bezel);
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.12, metalness: 0.6, emissive: 0x000000 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(TV.w, TV.h), screenMat); screen.position.z = 0.062; tv.add(screen);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.01), new THREE.MeshBasicMaterial({ color: 0xff3b30 })); led.position.set(TV.w / 2 - 0.1, -TV.h / 2 - 0.025, 0.065); tv.add(led);
    tv.userData.interact = 'tv'; tv.userData.screenMat = screenMat; tv.userData.led = led;
  }

  // ---------------------------------------------------------- board games (chess, ludo)
  const games = buildGames(group, colliders);

  // ---------------------------------------------------------- kiosk
  const kiosk = new THREE.Group();
  kiosk.position.set(POINTS.kiosk.x, 0, POINTS.kiosk.z);
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.05, 0.45), M.frame); ped.position.y = 0.525; ped.castShadow = true; kiosk.add(ped);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.62, 0.12), M.frame);
  head.position.set(0, 1.32, 0.12); head.rotation.x = -0.45; head.castShadow = true; kiosk.add(head);
  const screenTex = canvasTexture(512, 340, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#16222a'); grd.addColorStop(1, '#0b1216');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f4c430'; g.font = uiFont('bold', 44); g.textAlign = 'center';
    g.fillText('LEAVE A MESSAGE', w / 2, 120);
    g.fillStyle = '#c9d3d8'; g.font = uiFont(400, 28);
    g.fillText('for whoever waits here next', w / 2, 175);
    g.strokeStyle = '#f4c430'; g.lineWidth = 3; g.strokeRect(150, 230, 212, 60);
    g.fillStyle = '#f4c430'; g.font = 'bold 30px monospace'; g.fillText('PRESS  E', w / 2, 271);
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.53), new THREE.MeshStandardMaterial({ map: screenTex, emissive: 0xffffff, emissiveMap: screenTex, emissiveIntensity: 0.9 }));
  screen.position.set(0, 1.32 + 0.025, 0.12 + 0.065); screen.rotation.x = -0.45; kiosk.add(screen);
  group.add(kiosk);
  colliders.push([POINTS.kiosk.x - 0.5, POINTS.kiosk.z - 0.4, POINTS.kiosk.x + 0.5, POINTS.kiosk.z + 0.45]);

  // ---------------------------------------------------------- board frames
  // Board mounts: position of the display surface, size, and facing (ry).
  // Back wall: the live message board, plus "latest" and "most helpful" lists.
  // Right wall: who is in the lounge now, and the visiting history.
  const boards = {
    message: { x: 0, y: 4.35, z: BACK + 0.15, w: 11.2, h: 4.0, ry: 0 },
    latest: { x: -12.6, y: 4.75, z: BACK + 0.15, w: 6.6, h: 2.4, ry: 0 },
    helpful: { x: -12.6, y: 1.95, z: BACK + 0.15, w: 6.6, h: 2.2, ry: 0 },
    here: { x: W - 0.15, y: 4.55, z: -3.4, w: 6.0, h: 2.5, ry: -Math.PI / 2 },
    history: { x: W - 0.15, y: 4.55, z: 3.2, w: 6.0, h: 2.1, ry: -Math.PI / 2 },
  };
  for (const b of Object.values(boards)) {
    // frame sits 11 cm behind the display surface, along the board's facing
    const nx = Math.sin(b.ry), nz = Math.cos(b.ry);
    const f = box(b.w + 0.3, b.h + 0.3, 0.16, M.frame, b.x - nx * 0.11, b.y, b.z - nz * 0.11, { cast: false });
    f.rotation.y = b.ry;
  }
  const titleSign = (text, b, dy) => {
    const m = dotMatrixSign(text, 0.5, { color: '#efe7d6' });
    m.position.set(b.x, b.y + b.h / 2 + dy, BACK + 0.17); group.add(m);
  };
  titleSign('MESSAGES LEFT HERE', boards.message, 0.5);

  // ---------------------------------------------------------- coffee corner
  const cc = new THREE.Group();
  const counter = new THREE.Mesh(new THREE.BoxGeometry(6.6, 1.05, 1.1), M.counter);
  counter.position.set(15.4, 0.525, -9.6); counter.castShadow = counter.receiveShadow = true; cc.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.06, 1.25), M.counterTop);
  top.position.set(15.4, 1.08, -9.55); top.receiveShadow = true; cc.add(top);
  // back counter + machine
  const back = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.95, 0.6), M.counter); back.position.set(15.4, 0.475, -11.5); cc.add(back);
  const machine = new THREE.Group();
  const mBody = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.5), M.steel); mBody.position.y = 0.3; machine.add(mBody);
  const mTop = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.5), M.black); mTop.position.y = 0.64; machine.add(mTop);
  for (const dx of [-0.2, 0.2]) { const g1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10), M.black); g1.position.set(dx, 0.18, 0.28); machine.add(g1); }
  machine.position.set(15, 1.11, -9.55); cc.add(machine);
  machine.traverse((o) => { o.userData.interact = 'coffee'; });
  // cups
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.7 });
  for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.11, 10), cupMat); c.position.set(16.2 + (i % 3) * 0.13, 1.17 + Math.floor(i / 3) * 0.09, -9.35); cc.add(c); }
  // menu board
  const menuTex = canvasTexture(1024, 420, (g, w, h) => {
    g.fillStyle = '#20231f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ece6d6'; g.font = uiFont(600, 64); g.textAlign = 'center';
    g.fillText('COFFEE CORNER', w / 2, 100);
    g.font = uiFont(400, 40); g.fillStyle = '#cfc8b6';
    g.fillText('coffee  ·  tea  ·  water', w / 2, 200);
    g.font = 'italic 34px Georgia, serif'; g.fillStyle = '#a9a28f';
    g.fillText('take your time', w / 2, 300);
  });
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.64), new THREE.MeshStandardMaterial({ map: menuTex, roughness: 0.9 }));
  menu.position.set(15.4, 3.1, BACK + 0.02); cc.add(menu);
  // pendant lamps
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, emissive: 0xffc27a, emissiveIntensity: 0.0, side: THREE.DoubleSide });
  for (const x of [13.4, 15.4, 17.4]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 3.2), M.black); cord.position.set(x, H - 1.6, -9.4); cc.add(cord);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.3, 20, 1, true), lampMat); shade.position.set(x, H - 3.3, -9.4); cc.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M.lightStrip); bulb.position.set(x, H - 3.42, -9.4); cc.add(bulb);
  }
  const coffeeLight = new THREE.PointLight(0xffb870, 2, 9, 1.2); coffeeLight.position.set(15.4, 3.4, -8.8); cc.add(coffeeLight);
  // bin
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.75, 16), M.steel); bin.position.set(11.6, 0.375, -10.9); bin.castShadow = true; cc.add(bin);
  group.add(cc);
  colliders.push([12, -12, 18.8, -8.95], [11.3, -11.2, 11.9, -10.6]);

  // ---------------------------------------------------------- gate desk & signs
  // (the gate desk used to stand here; the recliners by the window replaced it)
  // Dot-matrix signs in a slim black housing, readable from both sides, hung from rods.
  const hangSign = (text, x, y, z, ry, h, color) => {
    const front = dotMatrixSign(text, h, { color });
    const w = front.userData.width;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; group.add(g);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.09), M.black); housing.castShadow = true; g.add(housing);
    front.position.z = 0.046; g.add(front);
    const back = dotMatrixSign(text, h, { color }); back.position.z = -0.046; back.rotation.y = Math.PI; g.add(back);
    for (const dx of [-w * 0.35, w * 0.35]) { const rod = new THREE.Mesh(new THREE.BoxGeometry(0.02, H - y - h / 2, 0.02), M.black); rod.position.set(dx, (H - y) / 2 + h / 4, 0); g.add(rod); }
    return g;
  };
  hangSign('GATE 0', 14.5, 4.6, 6.6, 0, 0.62, '#f4c430');
  hangSign('← GATES 1-12', -17, 4.4, -5.75, Math.PI / 2, 0.5, '#f4c430');
  hangSign('COFFEE →', 9.5, 4.2, -4.5, 0, 0.5, '#f4c430');
  hangSign('MESSAGES', -4.5, 5.3, -4, 0, 0.5, '#f4c430');

  // ---------------------------------------------------------- wall clock
  const clock = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.8, 48), new THREE.MeshStandardMaterial({ map: clockFace(), roughness: 0.6 }));
  clock.add(face);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.05, 8, 48), M.frame); clock.add(rim);
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.02), M.black); hourHand.geometry.translate(0, 0.2, 0.02);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.66, 0.02), M.black); minHand.geometry.translate(0, 0.3, 0.03);
  clock.add(hourHand, minHand);
  clock.position.set(9.2, 4.6, BACK + 0.05);
  group.add(clock);

  // ---------------------------------------------------------- plants
  // Houseplants: Quaternius "Ultimate Home Interior" models (CC0) in
  // client/public/models/plants. A simple procedural plant shows until they load
  // (or if they can't), then the model takes its place.
  const plantLoader = new GLTFLoader();
  const plant = (x, z, s = 1, model = 7, height = 1.6, turn = 0) => {
    const holder = new THREE.Group(); holder.position.set(x, 0, z); group.add(holder);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * s, 0.28 * s, 0.6 * s, 16), M.plantPot); pot.position.y = 0.3 * s; pot.castShadow = pot.receiveShadow = true; holder.add(pot);
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35 * s, 0), M.leaf);
      const a = (i / 7) * Math.PI * 2;
      leaf.position.set(Math.cos(a) * 0.22 * s, (0.9 + (i % 3) * 0.35) * s, Math.sin(a) * 0.22 * s);
      leaf.scale.set(0.8, 1.4, 0.8); leaf.castShadow = true; holder.add(leaf);
    }
    colliders.push([x - 0.4 * s, z - 0.4 * s, x + 0.4 * s, z + 0.4 * s]);
    plantLoader.loadAsync(assetUrl(`/models/plants/houseplant_${model}.glb`)).then((gltf) => {
      const m = gltf.scene;
      m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const box = new THREE.Box3().setFromObject(m);
      const k = height / (box.max.y - box.min.y);
      m.scale.setScalar(k);
      m.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
      m.rotation.y = turn;
      holder.clear(); holder.add(m);
    }).catch(() => {});
  };
  // [x, z, footprint scale, model, height (m), turn]
  plant(-19, 9.2, 1.3, 7, 1.7, 0.4);       // window corners: big leafy monsteras
  plant(19, 9.2, 1.3, 6, 1.6, -0.6);
  plant(-6.3, -11.3, 1, 4, 1.25, 0);       // either side of the message board
  plant(6.3, -11.3, 1, 3, 1.15, 0.8);
  plant(-19.1, -11.2, 1.1, 1, 1.4, 0.3);   // back corner by the entrance
  plant(10.6, 8.4 - 1.0, 0.8, 5, 1.0, 0);  // by the column near the gate desk

  // ---------------------------------------------------------- interior lights
  const lights = [];
  // Ceiling lights: the original five plus three more (games corner, recliners, right-hand side).
  for (const [x, z] of [[-11, 2], [11, 2], [-6, -7], [6, -7], [0, 6], [-6, 1.2], [15.3, 5.6], [16.5, -2.5]]) {
    const l = new THREE.PointLight(0xfff0dc, 2, 24, 1); l.position.set(x, H - 0.6, z); group.add(l); lights.push(l);
  }
  // A soft, even fill from the ceiling (no shadows), so the corners and walls aren't gloomy.
  const fill = new THREE.HemisphereLight(0xfff3e2, 0x3a3128, 0.6); fill.position.set(0, H, 0); group.add(fill);
  // Round recessed downlights in the ceiling (just glowing discs; the light comes from the lights above).
  const downlightMat = new THREE.MeshStandardMaterial({ color: 0xfff6e8, emissive: 0xfff1d8, emissiveIntensity: 1 });
  const downGeo = new THREE.CircleGeometry(0.22, 24).rotateX(Math.PI / 2);
  const rimGeo = new THREE.RingGeometry(0.22, 0.28, 24).rotateX(Math.PI / 2);
  for (const x of [-16, -12, -8, -4, 0, 4, 8, 12, 16]) for (const z of [-8.5, -1.5, 5.5]) {
    const d = new THREE.Mesh(downGeo, downlightMat); d.position.set(x + 2, H - 0.012, z); group.add(d);
    const r = new THREE.Mesh(rimGeo, M.frame); r.position.set(x + 2, H - 0.011, z); group.add(r);
  }

  // the hundreds of plain, unmoving boxes and discs above become a few dozen meshes
  mergeStatic(group, [reflect, glass, hourHand, minHand, screen, ...doorLeaves, ...balcony.leaves]);

  return {
    group, colliders, boards, piano, games, tv, balcony, glassMesh: glass, glass: { glassMat, reflectMat, reflect },
    lights: { points: lights, coffee: coffeeLight, strips: M.lightStrip, lamps: lampMat, downlights: downlightMat, ceiling: M.ceiling, fill },
    clock: { hourHand, minHand }, kioskScreen: screen,
    door: { x: wx, z: DZ },
    /** Slide the entrance doors open while anyone is near them. people: [{x, z}]
     *  Returns 'open' / 'close' on the frame they start moving that way. */
    updateDoors(dt, people) {
      const near = people.some((p) => Math.abs(p.x - wx) < 3.2 && Math.abs(p.z - DZ) < DW / 2 + 1.2);
      const changed = near !== doorWant; doorWant = near;
      doorOpen += ((near ? 1 : 0) - doorOpen) * Math.min(1, dt * 3.2);
      const e = doorOpen * doorOpen * (3 - 2 * doorOpen);
      for (const l of doorLeaves) l.position.z = l.userData.closedZ + (l.userData.openZ - l.userData.closedZ) * e;
      return changed ? (near ? 'open' : 'close') : null; // the doors just started opening / closing
    },
    /** How far open the doors are, 0 (shut) to 1 (wide open). */
    get doorOpen() { return doorOpen * doorOpen * (3 - 2 * doorOpen); },
  };
}

function buildSeating(seats, M) {
  const meshes = [];
  const colliders = [];
  const benches = seats.filter((s) => !s.stool && !s.piano && !s.game && !s.recline && !s.sofa && !s.outdoor && Math.abs(s.yaw % Math.PI) < 0.01);
  const armchairs = seats.filter((s) => !s.stool && !s.piano && !s.game && !s.recline && !s.sofa && !s.outdoor && Math.abs(s.yaw % Math.PI) >= 0.01);
  const recliners = seats.filter((s) => s.recline);
  const stools = seats.filter((s) => s.stool);

  // Airport beam seating: a steel beam on T-legs; each seat a moulded shell (rounded seat and
  // back) on a bracket bolted to the beam, a spine joining back to seat; between the seats,
  // armrests on posts that stand on the beam. Everything rests on something.
  const BEAM_Y = 0.33, BEAM_H = 0.07, BEAM_TOP = BEAM_Y + BEAM_H / 2;
  const SEAT_Y = 0.45, SEAT_T = 0.08, SEAT_BOTTOM = SEAT_Y - SEAT_T / 2;
  const n = benches.length;
  const inst = (geo, mat, count) => { const m = new THREE.InstancedMesh(geo, mat, count); m.castShadow = m.receiveShadow = true; meshes.push(m); return m; };
  const cushions = inst(new RoundedBoxGeometry(0.54, SEAT_T, 0.5, 3, 0.035), M.cushion, n);
  const backs = inst(new RoundedBoxGeometry(0.54, 0.52, 0.06, 3, 0.028), M.cushion, n);
  const brackets = inst(new THREE.BoxGeometry(0.34, SEAT_BOTTOM - BEAM_TOP + 0.01, 0.26), M.frame, n);
  const spines = inst(new THREE.BoxGeometry(0.16, 0.3, 0.035), M.frame, n);
  const m4 = new THREE.Matrix4(); const q = new THREE.Quaternion(); const e = new THREE.Euler(); const one = new THREE.Vector3(1, 1, 1);
  const put = (mesh, i, x, y, z, rx, yaw) => { q.setFromEuler(e.set(rx, yaw, 0, 'YXZ')); m4.compose(new THREE.Vector3(x, y, z), q, one); mesh.setMatrixAt(i, m4); };
  benches.forEach((s, i) => {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    put(cushions, i, s.x, SEAT_Y, s.z, 0, s.yaw);
    put(backs, i, s.x - fx * 0.27, 0.76, s.z - fz * 0.27, -0.12, s.yaw);
    put(brackets, i, s.x, (BEAM_TOP + SEAT_BOTTOM) / 2, s.z, 0, s.yaw);
    put(spines, i, s.x - fx * 0.235, 0.56, s.z - fz * 0.235, -0.12, s.yaw); // behind the seat's back edge, up into the back
  });

  // Row frames: a beam and T-legs per row.
  // Group seats into rows: same z, and contiguous in x (two rows can share a z across the aisle).
  const rows = new Map();
  const sorted = [...benches].sort((a, b) => a.z - b.z || a.x - b.x);
  let key = 0, prev = null;
  for (const s of sorted) {
    if (!prev || Math.abs(prev.z - s.z) > 0.01 || s.x - prev.x > 1.5) key++;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(s); prev = s;
  }
  const armPads = [], armPosts = [];
  for (const list of rows.values()) {
    const xs = list.map((s) => s.x);
    const x0 = Math.min(...xs) - 0.35, x1 = Math.max(...xs) + 0.35;
    const z = list[0].z, f = Math.cos(list[0].yaw) >= 0 ? 1 : -1; // which way the row faces
    const beam = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, BEAM_H, 0.1), M.frame); beam.position.set((x0 + x1) / 2, BEAM_Y, z); beam.castShadow = true; meshes.push(beam);
    const legs = list.length > 4 ? [x0 + 0.25, (x0 + x1) / 2, x1 - 0.25] : [x0 + 0.25, x1 - 0.25];
    for (const lx of legs) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, BEAM_Y, 0.07), M.frame); leg.position.set(lx, BEAM_Y / 2, z); leg.castShadow = true; meshes.push(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.56), M.frame); foot.position.set(lx, 0.02, z - f * 0.02); foot.castShadow = true; meshes.push(foot);
    }
    // armrests between seats (and at both ends), each on a post standing on the beam
    for (let i = 0; i <= list.length; i++) {
      const ax = i === 0 ? list[0].x - 0.31 : i === list.length ? list[list.length - 1].x + 0.31 : (list[i - 1].x + list[i].x) / 2;
      armPads.push([ax, z + f * 0.03]); armPosts.push([ax, z]);
    }
    colliders.push([x0, z - 0.4, x1, z + 0.4, 1.15]); // seat rows: backs too tall to jump
  }
  const ARM_Y = 0.65;
  const pads = inst(new RoundedBoxGeometry(0.06, 0.045, 0.4, 2, 0.018), M.frame, armPads.length);
  const posts = inst(new THREE.BoxGeometry(0.04, ARM_Y - BEAM_TOP, 0.05), M.steel, armPosts.length);
  armPads.forEach(([x, z], i) => put(pads, i, x, ARM_Y, z, 0, 0));
  armPosts.forEach(([x, z], i) => put(posts, i, x, (BEAM_TOP + ARM_Y) / 2, z, 0, 0));

  for (const s of armchairs) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.85), M.cushion2); base.position.y = 0.21; g.add(base);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.1, 0.7), M.cushion2); seat.position.set(0, 0.47, 0.05); g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.18), M.cushion2); back.position.set(0, 0.7, -0.36); g.add(back);
    for (const dx of [-0.42, 0.42]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.25, 0.8), M.cushion2); arm.position.set(dx, 0.55, 0); g.add(arm); }
    g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    g.position.set(s.x, 0, s.z); g.rotation.y = s.yaw; meshes.push(g);
    colliders.push([s.x - 0.5, s.z - 0.5, s.x + 0.5, s.z + 0.5, 0.83]);
  }
  // Recliners: a leather chair with the back tipped right back and the footrest up
  // (the same angles as the lying pose, so whoever lies on one fits it).
  const leather = new THREE.MeshStandardMaterial({ color: 0x6e4129, roughness: 0.55 });
  const leatherDark = new THREE.MeshStandardMaterial({ color: 0x4a2b1b, roughness: 0.6 });
  for (const s of recliners) {
    const g = new THREE.Group();
    const part = (w, h, d, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
    part(0.74, 0.3, 0.72, leatherDark, 0, 0.15, -0.02);                       // base
    part(0.62, 0.12, 0.64, leather, 0, 0.38, 0);                              // seat cushion
    const back = new THREE.Group(); back.position.set(0, 0.42, -0.3); back.rotation.x = -1.0; g.add(back); // tipped back
    const bk = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.15), leather); bk.position.set(0, 0.39, -0.06); back.add(bk);
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.1), leather); pillow.position.set(0, 0.74, 0.04); back.add(pillow);
    part(0.6, 0.1, 0.5, leather, 0, 0.36, 0.56, -0.22);                       // footrest, raised
    part(0.06, 0.26, 0.3, leatherDark, 0, 0.2, 0.42, 0);                      // footrest strut
    for (const dx of [-0.37, 0.37]) part(0.1, 0.24, 0.72, leatherDark, dx, 0.42, -0.02); // armrests
    g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    g.position.set(s.x, 0, s.z); g.rotation.y = s.yaw; meshes.push(g);
    colliders.push([s.x - 0.42, s.z - 0.85, s.x + 0.42, s.z + 0.82, 0.9]);
  }
  for (const s of stools) {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 18), M.cushion2); top.position.y = 0.75; g.add(top);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8), M.steel); pole.position.y = 0.36; g.add(pole);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 18), M.steel); foot.position.y = 0.015; g.add(foot);
    g.traverse((o) => { o.castShadow = true; });
    g.position.set(s.x, 0, s.z); meshes.push(g);
  }
  return { meshes, colliders };
}

function clockFace() {
  return canvasTexture(256, 256, (g, w) => {
    g.fillStyle = '#f5f2ea'; g.fillRect(0, 0, w, w);
    g.translate(w / 2, w / 2);
    g.fillStyle = '#111';
    for (let i = 0; i < 60; i++) {
      g.save(); g.rotate((i / 60) * Math.PI * 2);
      if (i % 5 === 0) g.fillRect(-3, -118, 6, 22); else g.fillRect(-1, -118, 2, 8);
      g.restore();
    }
  });
}
