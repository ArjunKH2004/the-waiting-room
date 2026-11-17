// LeanBean, the barista at the coffee corner. Not a visitor: runs locally in each
// browser, is never counted or listed, and only reacts to you.
import * as THREE from 'three';
import { Avatar } from './avatar.js';

const LOOK = { skin: 'tan', eyes: 'round', brows: 'straight', mouth: 'smirk', hair: 'curly', hairColor: 'espresso', outfit: 'jacket', outfitColor: 'teal', hat: 'flower', glasses: 'round', extras: ['headphones', 'blush'] };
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
  let ry = 0, greetCooldown = 0, busy = 0, idleT = 8;
  return {
    avatar: av,
    stool,
    /** self: { x, z } of the local visitor (or null) */
    update(dt, self) {
      greetCooldown -= dt; busy -= dt; idleT -= dt;
      let target = home.ry;
      if (self) {
        const dx = self.x - home.x, dz = self.z - home.z, d = Math.hypot(dx, dz);
        if (d < 7) target = Math.atan2(dx, dz);
        if (d < 3.6 && greetCooldown <= 0 && busy <= 0) { av.say(pick(GREETINGS)); av.playEmote('wave'); greetCooldown = 90; }
        if (d > 8) greetCooldown = Math.min(greetCooldown, 20);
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
    playing(title) { av.say(`Putting on ${title}.`); av.playEmote('nod'); },
    paused() { av.say('Quiet for a bit, then.'); },
    resumed() { av.say('Back on.'); av.playEmote('nod'); },
  };
}
