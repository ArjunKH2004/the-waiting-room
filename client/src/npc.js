// LeanBean, the barista at the coffee corner. Not a visitor: runs locally in each
// browser, is never counted or listed, and only reacts to you.
import * as THREE from 'three';
import { Avatar } from './avatar.js';

const LOOK = {
  skin: 'tan', eyes: 'wide', brows: 'raised', mouth: 'smirk', hair: 'bun', hairColor: 'brown',
  outfit: 'cardigan', outfitColor: 'forest', hat: 'flower', glasses: 'round', extras: ['scarf', 'blush'],
  accColors: { hat: 'purple', glasses: 'red', scarf: 'red' },
};
const GREETINGS = ['Evening. Take your time.', "Hi there. Kettle's always on.", 'Coffee? No rush.', 'Welcome back to the corner.', 'Long wait? Me too, in a way.'];
const SERVING = ['One coffee. Careful, it is hot.', 'Here you go. Stay as long as you like.', 'Made it slow, the way it should be.', 'On the house. Everything here is.', 'Black, like the runway at night.'];
const DONE = ['I will take that cup. Safe travels, whenever.', 'Cup back. Thank you.', 'All gone? Come back any time.'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export function createLeanBean(scene, { onSpeak } = {}) {
  const av = new Avatar({ name: 'LeanBean', role: 'barista', look: LOOK });
  const home = { x: 16.7, z: -10.7, ry: 0 }; // on a stool behind the counter, beside the machine (x 15)
  const machineYaw = Math.atan2(15 - home.x, -9.55 - home.z);
  av.root.position.set(home.x, 0, home.z);
  scene.add(av.root);
  const say = av.say.bind(av);
  av.say = (text) => { say(text); onSpeak?.(text, home); };
  // LeanBean's stool, inside the counter
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.8 });
  const stool = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 18), wood); seat.position.y = 0.72; stool.add(seat);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), steel); pole.position.y = 0.36; stool.add(pole);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 18), steel); foot.position.y = 0.015; stool.add(foot);
  stool.traverse((o) => { o.castShadow = true; });
  stool.position.set(home.x, 0, home.z - 0.05); scene.add(stool);
  stool.traverse((o) => { o.userData.interact = 'talk'; });
  av.root.traverse((o) => { o.userData.interact = 'talk'; });
  const RANGE = 6, WAVE_GAP = 12; // metres; seconds between waves
  let ry = 0, greetCooldown = 0, busy = 0, idleT = 8, talkCooldown = 0, focus = null, clock = 0;
  const seen = new Map(); // visitor id -> { inRange, last (wave time), x, z }
  const queue = [];       // waves waiting for her to turn
  return {
    avatar: av,
    stool,
    /** people: [{ id, x, z, name, self }] - everyone in this lounge, including you. */
    update(dt, people = []) {
      greetCooldown -= dt; busy -= dt; idleT -= dt; talkCooldown -= dt;
      let target = home.ry;
      clock += dt; const now = clock;
      const present = new Set();
      for (const p of people) {
        present.add(p.id);
        const d = Math.hypot(p.x - home.x, p.z - home.z);
        const st = seen.get(p.id) || { inRange: false, last: -1e9 };
        const inRange = d < RANGE;
        // Anyone coming into range: turn to them and wave (each person at most every WAVE_GAP s).
        if (inRange && !st.inRange && now - st.last > WAVE_GAP) { st.last = now; queue.push({ id: p.id, name: p.name, self: p.self, at: now + 0.5 }); focus = p.id; }
        st.inRange = inRange; st.x = p.x; st.z = p.z;
        seen.set(p.id, st);
      }
      for (const id of seen.keys()) if (!present.has(id)) seen.delete(id);
      // Look at whoever arrived most recently, while they stay near; else the nearest person in range.
      let look = focus && seen.get(focus)?.inRange ? seen.get(focus) : null;
      if (!look) { let bd = RANGE; for (const st of seen.values()) { const d = Math.hypot(st.x - home.x, st.z - home.z); if (st.inRange && d < bd) { bd = d; look = st; } } }
      if (look) target = Math.atan2(look.x - home.x, look.z - home.z);
      // Wave once she has turned towards them.
      if (queue.length && now >= queue[0].at && busy <= 0) {
        const g = queue.shift();
        av.playEmote('wave');
        if (talkCooldown <= 0) { av.say(g.self ? pick(GREETINGS) : `Hello, ${g.name || 'there'}.`); talkCooldown = 20; }
      }
      if (busy > 0) target = machineYaw; // turned to the machine
      else if (idleT <= 0) { idleT = 10 + Math.random() * 14; if (Math.random() < 0.5) av.playEmote(Math.random() < 0.7 ? 'nod' : 'sigh'); }
      const diff = ((target - ry + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      ry += diff * Math.min(1, dt * 4);
      av.root.rotation.y = ry;
      av.update(dt, { speed: 0, sitting: true, seatHeight: 0.75 });
    },
    serve() { busy = 1.4; setTimeout(() => { av.say(pick(SERVING)); av.playEmote('nod'); }, 1400); },
    takeBack() { av.say(pick(DONE)); },
    lights(off) { av.say(off ? 'Lights down. Nice and quiet.' : 'There we go.'); av.playEmote('nod'); },
    playing(title) { av.say(`Putting on ${title}.`); av.playEmote('nod'); },
    paused() { av.say('Quiet for a bit, then.'); },
    resumed() { av.say('Back on.'); av.playEmote('nod'); },
  };
}
