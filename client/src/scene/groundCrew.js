// Ground crew on the apron outside the windows, working each gate in step with its plane
// (shared/timeline.js), so every visitor sees the same thing:
//  - a marshaller with glowing orange wands waves the arriving jet in, crosses the wands
//    for "stop", then steps aside;
//  - while it's parked, a baggage tug with two carts drives up and two handlers carry
//    bags between the carts and the hold; the tug leaves before departure;
//  - at pushback a little tug pushes from the nose and a wing walker walks the wingtip.
// They are local scenery (nothing is sent over the network) and never counted as visitors.
import * as THREE from 'three';
import { Avatar } from '../avatar.js';
import { AIRCRAFT, aircraftState } from '../../../shared/timeline.js';
import { APRON } from '../../../shared/config.js';

const G = APRON.groundY;
const PARK_Z = APRON.gateNoseZ + 19;   // where a parked jet's centre stands
const NOSE = 19.5;                      // jet centre -> nose (m)
const CREW = { skin: 'brown', eyes: 'dots', brows: 'straight', mouth: 'flat', hair: 'short', hairColor: 'black',
  outfit: 'raincoat', outfitColor: 'mustard', hat: 'cap', glasses: 'none', extras: ['headphones'],
  accColors: { hat: 'orange', headphones: 'orange' } };
const crewLook = (i) => ({ ...CREW, skin: ['brown', 'tan', 'light', 'deep', 'olive', 'warm'][i % 6], hairColor: ['black', 'espresso', 'brown'][i % 3] });

const mod = (a, n) => ((a % n) + n) % n;
/** Which segment of its timeline a plane is in, and how far through it (0..1). */
function where(plane, nowMs, clock) {
  const t = mod((nowMs - clock.epochMs) / 1000 - plane.offset, plane.path.duration);
  const segs = plane.path.segs;
  let i = 0; while (i < segs.length - 1 && segs[i].t1 <= t) i++;
  const s = segs[i];
  return { seg: i, s, u: Math.min(1, Math.max(0, (t - s.t0) / Math.max(1e-6, s.t1 - s.t0))), secIn: t - s.t0, secLeft: s.t1 - t };
}

function vehicle(color, w, h, l) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), new THREE.MeshStandardMaterial({ color, roughness: 0.6 })); body.position.y = 0.35 + h / 2; g.add(body);
  const wheelM = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), wheelM); wh.rotation.z = Math.PI / 2; wh.position.set(sx * (w / 2), 0.32, sz * (l / 2 - 0.45)); g.add(wh); }
  g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  return g;
}
function cart() {
  const g = vehicle(0x9aa0a6, 1.5, 0.12, 2.6);
  const bagM = [0x34373d, 0x8e3b2e, 0x24365c, 0x5b6b3a, 0x6b4a33].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.65), bagM[i % 5]); b.position.set(-0.38 + (i % 2) * 0.76, 0.82 + Math.floor(i / 4) * 0.56, -0.9 + (i % 4) * 0.62); b.rotation.y = (i % 3 - 1) * 0.15; b.castShadow = true; g.add(b); }
  return g;
}

/** A person: an Avatar on the apron, its nametag hidden (too far to read). */
function person(group, i) {
  const av = new Avatar({ look: crewLook(i) });
  if (av.label) av.label.visible = false;
  av.root.raycast = () => {}; av.root.traverse((o) => { o.raycast = () => {}; });
  group.add(av.root);
  return av;
}
/** Glowing orange marshalling wands in both hands. */
function giveWands(av) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff6a00, emissiveIntensity: 1.4, toneMapped: false });
  for (const A of av.body.arms) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8), mat);
    w.position.set(0, -0.14, 0.12); w.rotation.x = Math.PI / 2;
    A.hand.add(w);
  }
}
function suitcase(av) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.14), new THREE.MeshStandardMaterial({ color: 0x8e3b2e, roughness: 0.8 }));
  b.position.set(0, -0.18, 0.02); av.body.arms[1].hand.add(b); return b;
}
const face = (av, x, z, tx, tz) => { av.root.position.set(x, G, z); av.root.rotation.y = Math.atan2(tx - x, tz - z); };

export function buildGroundCrew(scene) {
  const group = new THREE.Group(); scene.add(group);
  const gates = AIRCRAFT.filter((a) => a.id.startsWith('gate')).map((plane, gi) => {
    const gx = APRON.gates[gi].x;
    const marshal = person(group, gi * 5); giveWands(marshal);
    const loaders = [person(group, gi * 5 + 1), person(group, gi * 5 + 2)];
    const bags = loaders.map(suitcase);
    const walker = person(group, gi * 5 + 3);
    const tug = vehicle(0xe2b53a, 1.6, 0.9, 2.4); group.add(tug);
    const carts = [cart(), cart()]; carts.forEach((c) => group.add(c));
    const pushTug = vehicle(0xe0e0dc, 2.4, 0.7, 3.6); group.add(pushTug);
    return { plane, gx, marshal, loaders, bags, walker, tug, carts, pushTug, t: Math.random() * 10 };
  });

  return {
    group,
    /** nowMs: shared clock; env: the day cycle (for night glow) */
    update(dt, nowMs, clock, near = true) {
      group.visible = near;
      if (!near) return;
      for (const g of gates) {
        g.t += dt;
        const w = where(g.plane, nowMs, clock), ph = w.s.phase;
        const st = aircraftState(g.plane, nowMs, clock);
        const finalIn = ph === 'taxi' && Math.abs(st.x - g.gx) < 0.5 && st.z < APRON.taxiwayZ - 21 && st.z > PARK_Z;
        const parked = ph === 'parked';
        const pushing = ph === 'pushback';

        // --- marshaller: in front of the nose while it comes in, then a few seconds of "stop"
        const m = g.marshal, mx = g.gx, mz = APRON.gateNoseZ - 4.5;
        const stopping = parked && w.secIn < 7;
        m.root.visible = finalIn || stopping || (parked && w.secIn < 14);
        if (m.root.visible) {
          const stepAside = parked && w.secIn >= 7 ? Math.min(1, (w.secIn - 7) / 6) : 0;
          face(m, mx - stepAside * 7, mz, mx, PARK_Z);
          m.update(dt, { speed: stepAside > 0 && stepAside < 1 ? 1.4 : 0 });
          for (const A of m.body.arms) {
            if (finalIn) { A.sh.rotation.z = A.side * (2.55 + Math.sin(g.t * 5) * 0.35); A.sh.rotation.x = -0.25 + Math.sin(g.t * 5) * 0.25; } // "come forward"
            else if (stopping) { A.sh.rotation.z = A.side * 2.95; A.sh.rotation.x = -0.15; }                              // wands crossed: stop
          }
        }

        // --- baggage: tug and carts drive in, handlers carry bags to and from the hold
        const inT = parked ? Math.min(1, Math.max(0, (w.secIn - 10) / 20)) : 0;
        const outT = parked ? Math.min(1, Math.max(0, (40 - w.secLeft) / 20)) : 0;
        const away = parked ? (1 - inT) + outT : 1;              // 0 = at the plane, 1 = driven off
        const show = parked && away < 1;
        g.tug.visible = show; g.carts.forEach((c) => { c.visible = show; });
        const bx = g.gx + 8 + away * 40, bz = PARK_Z + 3;
        g.tug.position.set(bx, G, bz - 3.2); g.tug.rotation.y = 0;
        g.carts.forEach((c, i) => { c.position.set(bx, G, bz + i * 3.1); });
        const working = parked && inT >= 1 && outT <= 0;
        g.loaders.forEach((L, i) => {
          L.root.visible = working;
          if (!working) return;
          const period = 7.5, ph2 = mod(g.t / period + i * 0.5, 1);
          const k = ph2 < 0.5 ? ph2 * 2 : 2 - ph2 * 2;              // 0 at the cart, 1 at the hold
          const x0 = g.gx + 7.1, x1 = g.gx + 2.9, z = bz + i * 3.1 - 0.4;
          const x = x0 + (x1 - x0) * (k * k * (3 - 2 * k));
          face(L, x, z, ph2 < 0.5 ? x1 : x0, z);
          L.update(dt, { speed: (k > 0.02 && k < 0.98) ? 1.3 : 0 });
          g.bags[i].visible = ph2 < 0.5;                            // carrying a bag over, coming back empty
          const R = L.body.arms[1]; R.sh.rotation.x = g.bags[i].visible ? -0.15 : R.sh.rotation.x;
        });

        // --- pushback: a tug at the nose and a wing walker
        g.pushTug.visible = g.walker.root.visible = pushing;
        if (pushing) {
          const fx = Math.sin(st.yaw), fz = Math.cos(st.yaw);
          g.pushTug.position.set(st.x + fx * (NOSE + 3.4), G, st.z + fz * (NOSE + 3.4)); g.pushTug.rotation.y = st.yaw;
          const rx = fz, rz = -fx;                                    // to the plane's right
          face(g.walker, st.x + rx * 17.5 + fx * 2, st.z + rz * 17.5 + fz * 2, st.x + rx * 17.5 + fx * 30, st.z + rz * 17.5 + fz * 30);
          g.walker.update(dt, { speed: 1.2 });
          const A = g.walker.body.arms[0]; A.sh.rotation.z = -2.6;     // one arm up: "clear on this side"
        }
      }
    },
  };
}
