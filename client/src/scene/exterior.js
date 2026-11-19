// Everything outside the window: apron, taxiway, runway, lights, terminal
// piers, tower, hangars, distant hills and city.
import * as THREE from 'three';
import { APRON, ROOM } from '../../../shared/config.js';
import { asphalt, concrete, grass, runwayMarkings, buildingWindows, glowSprite } from './textures.js';

const G = APRON.groundY;

export function buildExterior() {
  const group = new THREE.Group();
  group.name = 'exterior';
  const lightSets = [];          // { material, base, kind }
  const glow = glowSprite();

  // ---------------------------------------------------------- ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ map: grass(), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = G - 0.05; ground.receiveShadow = true;
  group.add(ground);

  const flat = (w, d, mat, x, z, y = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2; m.position.set(x, G + y, z); m.receiveShadow = true; group.add(m); return m;
  };
  // apron
  flat(900, APRON.taxiwayZ - 20 - ROOM.windowZ + 12, new THREE.MeshStandardMaterial({ map: concrete(), roughness: 0.9 }), 0, (APRON.taxiwayZ - 20 + ROOM.windowZ) / 2 + 6, 0.01);
  // taxiway (along x) and links
  const asph = new THREE.MeshStandardMaterial({ map: asphalt(), roughness: 0.95 });
  flat(2400, 26, asph, 150, APRON.taxiwayZ, 0.02);
  for (const [x, z0, z1] of [[-450, APRON.taxiwayZ, APRON.runwayZ], [800, APRON.taxiwayZ, APRON.runwayZ], [-1060, APRON.runwayZ, APRON.runwayZ + 700], [1300, APRON.runwayZ, APRON.runwayZ + 600]]) {
    const linkMat = new THREE.MeshStandardMaterial({ map: asphalt(8), roughness: 0.95 });
    flat(28, z1 - z0, linkMat, x, (z0 + z1) / 2, 0.025);
  }
  // runway
  const rwMat = new THREE.MeshStandardMaterial({ map: runwayMarkings(), roughness: 0.9 });
  rwMat.map.repeat.set(APRON.runwayLength / 260, 1);
  flat(APRON.runwayLength, APRON.runwayWidth, rwMat, 0, APRON.runwayZ, 0.03);
  // threshold "piano keys"
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.8 });
  for (const end of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      if (i === 5 || i === 6) continue;
      flat(40, 1.8, white, end * (APRON.runwayLength / 2 - 40), APRON.runwayZ - 18 + i * 3.3, 0.04);
    }
  }
  // yellow lead-in lines to the gates + taxiway centreline
  const yellow = new THREE.MeshBasicMaterial({ color: 0xd9ad2b });
  flat(2400, 0.35, yellow, 150, APRON.taxiwayZ, 0.05);
  for (const gte of APRON.gates) {
    flat(0.35, APRON.taxiwayZ - APRON.gateNoseZ, yellow, gte.x, (APRON.taxiwayZ + APRON.gateNoseZ) / 2, 0.05);
    flat(8, 0.35, yellow, gte.x, APRON.gateNoseZ + 2, 0.05);
  }

  // ---------------------------------------------------------- airfield lights (instanced)
  const lightRow = (positions, color, size, kind) => {
    const geo = new THREE.SphereGeometry(size, 6, 4);
    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.InstancedMesh(geo, mat, positions.length);
    const m = new THREE.Matrix4();
    positions.forEach((p, i) => { m.makeTranslation(p[0], G + 0.4, p[1]); mesh.setMatrixAt(i, m); });
    group.add(mesh);
    // A glow sprite cloud for night: Points with additive blending.
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(positions.flatMap((p) => [p[0], G + 0.6, p[1]]), 3));
    const pm = new THREE.PointsMaterial({ color, size: size * 14, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, opacity: 0 });
    const pts = new THREE.Points(pg, pm); group.add(pts);
    lightSets.push({ mat, pm, color: new THREE.Color(color), kind });
  };
  const L = APRON.runwayLength / 2;
  const edge = [];
  for (let x = -L; x <= L; x += 60) { edge.push([x, APRON.runwayZ - 24], [x, APRON.runwayZ + 24]); }
  lightRow(edge, 0xfff2d0, 0.35, 'runway');
  const centre = []; for (let x = -L; x <= L; x += 30) centre.push([x, APRON.runwayZ]);
  lightRow(centre, 0xffffff, 0.2, 'runway');
  const thrG = [], thrR = [];
  for (let z = -20; z <= 20; z += 4) { thrG.push([L + 2, APRON.runwayZ + z]); thrR.push([-L - 2, APRON.runwayZ + z]); thrG.push([-L + 2, APRON.runwayZ + z]); thrR.push([L - 2, APRON.runwayZ + z]); }
  lightRow(thrG, 0x4cff7a, 0.4, 'runway');
  lightRow(thrR, 0xff3b30, 0.4, 'runway');
  // approach lights beyond the eastern threshold
  const appr = []; for (let x = L + 30; x < L + 900; x += 60) for (let z = -6; z <= 6; z += 3) appr.push([x, APRON.runwayZ + z]);
  lightRow(appr, 0xfff2d0, 0.45, 'runway');
  const tE = []; for (let x = -1050; x <= 1350; x += 30) tE.push([x, APRON.taxiwayZ - 13.5], [x, APRON.taxiwayZ + 13.5]);
  lightRow(tE, 0x3b6bff, 0.25, 'taxi');
  const tC = []; for (let x = -1050; x <= 1350; x += 15) tC.push([x, APRON.taxiwayZ]);
  for (const gte of APRON.gates) for (let z = APRON.gateNoseZ + 4; z < APRON.taxiwayZ; z += 8) tC.push([gte.x, z]);
  lightRow(tC, 0x38ff6a, 0.18, 'taxi');

  // ---------------------------------------------------------- apron flood masts
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: 0.6, metalness: 0.5 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffe2b0, emissiveIntensity: 0 });
  const mastHeads = [];
  for (const x of [-120, -60, 0, 60, 120]) {
    const z = 95;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 26, 8), mastMat); mast.position.set(x, G + 13, z); mast.castShadow = true; group.add(mast);
    const head = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 1.2), lampMat); head.position.set(x, G + 26.5, z); group.add(head);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    sp.scale.set(14, 14, 1); sp.position.set(x, G + 26, z - 1); group.add(sp); mastHeads.push(sp);
  }
  // Points straight down onto the apron so it never shines back into the lounge.
  const apronLight = new THREE.SpotLight(0xffe0b0, 0, 120, 1.0, 0.7, 1.2);
  apronLight.position.set(0, G + 26, 95); apronLight.target.position.set(0, G, 96);
  group.add(apronLight, apronLight.target);

  // ---------------------------------------------------------- terminal piers, jet bridges, tower, hangars
  const bldg = new THREE.MeshStandardMaterial({ color: 0xb8b4ab, roughness: 0.85 });
  const darkGlass = (seed, lit) => {
    const em = buildingWindows(32, 4, lit, seed);
    return new THREE.MeshStandardMaterial({ color: 0x2a3a44, roughness: 0.2, metalness: 0.3, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 0 });
  };
  const winMats = [];
  const block = (w, h, d, x, z, y = 0, seed = 1, lit = 0.4) => {
    const gm = darkGlass(seed, lit); winMats.push(gm);
    const mats = [gm, gm, bldg, bldg, gm, gm];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    m.position.set(x, G + y + h / 2, z); m.castShadow = m.receiveShadow = true; group.add(m); return m;
  };
  // the terminal itself continues to both sides
  block(240, 12.6, 22, -151, 0, 0, 3, 0.5); // starts past the arrivals corridor (x < -31), so its windows don't show inside it
  block(240, 12.6, 22, 142, 0, 0, 4, 0.5);
  // piers reaching towards the taxiway
  block(26, 8, 70, -110, 50, 0, 5, 0.35);
  block(26, 8, 90, 150, 60, 0, 6, 0.35);
  // jet bridges from our lounge facade to each gate
  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.6, metalness: 0.2 });
  for (const gte of APRON.gates) {
    const side = Math.sign(gte.x);
    const len = 22;
    const br = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3, len), bridgeMat);
    br.position.set(gte.x - side * 7, G + 4.2, ROOM.windowZ + 2 + len / 2); br.rotation.y = side * 0.18; br.castShadow = true; group.add(br);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3, 0.6), mastMat); leg.position.set(gte.x - side * 5, G + 1.5, ROOM.windowZ + 2 + len * 0.8); group.add(leg);
  }
  // control tower
  const tower = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 48, 16), bldg); shaft.position.y = 24; tower.add(shaft);
  const cabMat = darkGlass(9, 0.9); winMats.push(cabMat);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(9, 7, 6, 16), cabMat); cab.position.y = 51; tower.add(cab);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 1.2, 16), bldg); roof.position.y = 54.6; tower.add(roof);
  const towerBeacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff2a1a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  towerBeacon.scale.set(6, 6, 1); towerBeacon.position.y = 57; tower.add(towerBeacon);
  tower.position.set(-330, G, 70); tower.traverse((o) => { o.castShadow = true; });
  group.add(tower);
  // hangars across the runway
  const hangarMat = new THREE.MeshStandardMaterial({ color: 0x8d949a, roughness: 0.7, metalness: 0.3 });
  for (const [x, z] of [[500, 420], [640, 420], [-700, 440]]) {
    const hgeo = new THREE.CylinderGeometry(40, 40, 110, 24, 1, false, 0, Math.PI);
    const h = new THREE.Mesh(hgeo, hangarMat); h.rotation.z = Math.PI / 2; h.rotation.y = Math.PI / 2; h.scale.set(0.6, 1, 1);
    h.position.set(x, G, z); h.castShadow = true; group.add(h);
  }

  // ---------------------------------------------------------- horizon: hills + city lights
  const hills = new THREE.Group();
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x4f5d5a, roughness: 1, flatShading: true });
  for (let i = 0; i < 46; i++) {
    const a = -0.35 + (i / 45) * (Math.PI + 0.7);
    const r = 3600 + Math.sin(i * 12.9898) * 500;
    const hgt = 120 + Math.abs(Math.sin(i * 78.233)) * 360;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(600 + Math.abs(Math.sin(i * 3.1)) * 500, hgt, 7), hillMat);
    hill.position.set(Math.cos(a) * r, G + hgt / 2 - 20, Math.sin(a) * r * 0.9 + 600);
    hills.add(hill);
  }
  group.add(hills);
  const city = [];
  let s = 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1600; i++) {
    const a = 0.15 + rnd() * (Math.PI - 0.3);
    const r = 1200 + rnd() * 2200;
    city.push(Math.cos(a) * r, G + 2 + rnd() * 30, Math.sin(a) * r + 300);
  }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(city, 3));
  const cityMat = new THREE.PointsMaterial({ color: 0xffd38a, size: 7, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  group.add(new THREE.Points(cg, cityMat));

  let t = 0;
  function update(dt, env) {
    t += dt;
    const n = env.lightsOn; // 0 by day .. 1 at night
    for (const set of lightSets) {
      const k = set.kind === 'runway' ? 0.35 + n * 0.65 : 0.25 + n * 0.75;
      set.mat.color.copy(set.color).multiplyScalar(0.3 + k);
      set.pm.opacity = n * 0.9;
    }
    lampMat.emissiveIntensity = n * 3;
    for (const sp of mastHeads) sp.material.opacity = n * 0.9;
    apronLight.intensity = n * 600;
    for (const m of winMats) m.emissiveIntensity = 0.15 + n * 1.1;
    cityMat.opacity = n * 0.85;
    towerBeacon.material.opacity = (Math.sin(t * 3) > 0.6 ? 1 : 0.1) * (0.3 + n * 0.7);
    hillMat.color.setRGB(0.31 - n * 0.24, 0.36 - n * 0.27, 0.35 - n * 0.24);
  }
  return { group, update };
}
