// Little things that live on the seats:
//  - notes left behind: a folded paper tucked into a seat, waiting for the next person to sit;
//  - tea for two: when two people sit side by side, a small table with a pot of tea and two
//    cups appears between them.
import * as THREE from 'three';

const fwd = (yaw) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });

// ------------------------------------------------------------------ notes in seats
const paperTex = (() => {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#f6efdc'; g.fillRect(0, 0, 128, 96);
  g.strokeStyle = 'rgba(80,90,120,0.35)'; g.lineWidth = 2;
  for (let y = 26; y < 90; y += 14) { g.beginPath(); g.moveTo(10, y); g.lineTo(118 - (y % 28 ? 18 : 0), y); g.stroke(); }
  g.fillStyle = 'rgba(190,70,60,0.8)'; g.beginPath(); g.arc(104, 16, 7, 0, Math.PI * 2); g.fill(); // a little heart-red dot
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const paperMat = new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.85, side: THREE.DoubleSide, emissive: 0x3a3428, emissiveIntensity: 0.25 });
const paperGeo = new THREE.PlaneGeometry(0.17, 0.125);

/** seats: SEATS; heightOf(seat): the seat surface height. */
export function buildSeatNotes(group, seats, heightOf) {
  const papers = new Map(); // seat id -> mesh
  let t = 0;
  function place(seat) {
    const m = new THREE.Group();
    const p = new THREE.Mesh(paperGeo, paperMat); p.castShadow = false;
    // folded in half, standing up out of the gap at the back of the cushion
    const back = new THREE.Mesh(paperGeo, paperMat); back.rotation.x = -0.5; back.position.set(0, 0.002, -0.012);
    m.add(p, back);
    const f = fwd(seat.yaw), h = heightOf(seat);
    const lie = seat.recline ? 0.1 : 0;
    m.position.set(seat.x - f.x * (0.17 - lie) + Math.cos(seat.yaw) * 0.12, h + 0.06, seat.z - f.z * (0.17 - lie) - Math.sin(seat.yaw) * 0.12);
    m.rotation.set(-0.35, seat.yaw, 0.12);
    m.userData.noteSeat = seat.id;
    m.userData.baseY = m.position.y;
    group.add(m);
    return m;
  }
  return {
    /** Which seats have a note now (ids). */
    set(ids) {
      const want = new Set(ids);
      for (const [id, m] of papers) if (!want.has(id)) { group.remove(m); papers.delete(id); }
      for (const id of want) if (!papers.has(id) && seats[id]) papers.set(id, place(seats[id]));
    },
    /** Hide the papers of occupied seats (whoever sits there has it in hand). */
    update(dt, occupied) {
      t += dt;
      for (const [id, m] of papers) {
        m.visible = !occupied.has(id);
        m.position.y = m.userData.baseY + Math.sin(t * 1.3 + id) * 0.004; // the faintest flutter
      }
    },
  };
}

// ------------------------------------------------------------------ tea for two
const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.55 });
const chinaMat = new THREE.MeshStandardMaterial({ color: 0xf5f2ea, roughness: 0.3 });
const potMat = new THREE.MeshStandardMaterial({ color: 0x3f6f78, roughness: 0.35 });
const teaMat = new THREE.MeshStandardMaterial({ color: 0x8c4a1c, roughness: 0.2 });
const steamTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,0.8)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

function teaSet() {
  const root = new THREE.Group();
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 24), woodMat); top.position.y = 0.44;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 10), woodMat); stem.position.y = 0.22;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.025, 20), woodMat); foot.position.y = 0.012;
  root.add(top, stem, foot);
  // the pot: round body, lid with a knob, spout and handle
  const pot = new THREE.Group(); pot.position.set(0, 0.455, -0.05);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), potMat); body.scale.y = 0.8; body.position.y = 0.06;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.02, 14), potMat); lid.position.y = 0.12;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), potMat); knob.position.y = 0.137;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.017, 0.09, 8), potMat); spout.position.set(0.085, 0.075, 0); spout.rotation.z = -0.9;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.009, 6, 14, Math.PI * 1.3), potMat); handle.position.set(-0.075, 0.07, 0); handle.rotation.z = Math.PI * 0.35;
  pot.add(body, lid, knob, spout, handle);
  root.add(pot);
  // two cups on saucers, one towards each person
  const cups = [];
  for (const side of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(side * 0.11, 0.455, 0.08);
    const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.008, 16), chinaMat);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.04, 14, 1, true), chinaMat); cup.position.y = 0.024;
    const base = new THREE.Mesh(new THREE.CircleGeometry(0.022, 12), chinaMat); base.rotation.x = -Math.PI / 2; base.position.y = 0.005;
    const tea = new THREE.Mesh(new THREE.CircleGeometry(0.028, 14), teaMat); tea.rotation.x = -Math.PI / 2; tea.position.y = 0.036;
    const ear = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.004, 5, 10), chinaMat); ear.position.set(side * 0.034, 0.024, 0);
    g.add(saucer, cup, base, tea, ear);
    root.add(g);
    cups.push(g);
  }
  const steam = [];
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
    sp.userData = { cup: cups[i % 2], phase: i * 0.8 };
    root.add(sp); steam.push(sp);
  }
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } o.raycast = () => {}; });
  return { root, steam };
}

/** Tea tables for pairs of seated neighbours. */
export function buildTeaTables(group) {
  const sets = new Map(); // "a-b" -> { root, steam, grow, want }
  let t = 0;
  return {
    /** pairs: [[seatA, seatB], ...] of neighbouring occupied seats. */
    sync(pairs) {
      const keys = new Set();
      for (const [a, b] of pairs) {
        const key = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
        keys.add(key);
        let s = sets.get(key);
        if (!s) {
          s = { ...teaSet(), grow: 0 };
          const d = Math.hypot(a.x - b.x, a.z - b.z), f = fwd(a.yaw);
          // Room between the seats (recliners): the table goes between them. Seats in a row
          // sit close together: it goes just in front, between your knees and theirs.
          const out = d >= 1.2 ? 0 : 0.6;
          s.root.position.set((a.x + b.x) / 2 + f.x * out, 0, (a.z + b.z) / 2 + f.z * out);
          s.root.rotation.y = a.yaw + Math.PI; // the cups face the two of them
          s.root.scale.setScalar(0.001);
          group.add(s.root);
          sets.set(key, s);
        }
        s.want = 1;
      }
      for (const [key, s] of sets) if (!keys.has(key)) s.want = 0;
    },
    update(dt) {
      t += dt;
      for (const [key, s] of sets) {
        s.grow += ((s.want ? 1 : 0) - s.grow) * Math.min(1, dt * (s.want ? 3 : 5));
        const g = s.grow, pop = g < 0.999 && s.want ? 1 + Math.sin(g * Math.PI) * 0.12 : 1;
        s.root.scale.setScalar(Math.max(0.001, g * pop));
        if (!s.want && g < 0.01) { group.remove(s.root); s.root.traverse((o) => o.material?.map === steamTex && o.material.dispose()); sets.delete(key); continue; }
        for (const sp of s.steam) {
          const u = ((t * 0.45 + sp.userData.phase) % 1.6) / 1.6;
          const c = sp.userData.cup.position;
          sp.position.set(c.x + Math.sin(t * 2 + sp.userData.phase * 3) * 0.012, c.y + 0.05 + u * 0.16, c.z);
          sp.scale.setScalar(0.03 + u * 0.06);
          sp.material.opacity = Math.sin(u * Math.PI) * 0.35 * g;
        }
      }
    },
  };
}
