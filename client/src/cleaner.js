// Ray, the night cleaner. Comes in through the arrivals doors at 22:00 (in-game), mops his way
// slowly round the whole lounge, and goes home at 07:00. Where he is comes from the shared
// world clock, so everyone sees him in the same place without anything sent over the network.
// He never stops to talk face to face: he mutters to himself and to his mop, and reacts to
// what people do near him while he keeps working. Not a visitor - never counted or listed.
import * as THREE from 'three';
import { Avatar } from './avatar.js';
import { assetUrl } from './api.js';

const LOOK = {
  skin: 'brown', eyes: 'sleepy', brows: 'thick', mouth: 'soft', hair: 'short', hairColor: 'ash',
  outfit: 'overalls', outfitColor: 'navy', hat: 'cap', glasses: 'none', extras: ['moustache'],
  accColors: { hat: 'grey' },
};

// His route: in from the corridor, back wall, then lane after lane across the lounge, and out.
// (Clear of the seats, tables, piano, recliners, counter and pillars.)
const ROUTE = [
  [-21.2, -5.75], [-18.6, -5.75], [-18.6, -9.6], [8.8, -9.6], [8.8, -4.8], [-17.6, -4.8], [-17.6, -2.2],
  [18.4, -2.2], [18.4, 4.4], [-17.6, 4.4], [-17.6, 6.8], [11.45, 6.8], [11.45, 7.7], [18.4, 7.7],
  // finished: back to the doors
  [11.45, 7.7], [11.45, 4.4], [-0.5, 4.4], [-0.5, -4.8], [-18.6, -4.8], [-18.6, -5.75], [-21.2, -5.75],
];
const MOP_END = 13;            // the route index where mopping ends and he walks home
const START = 22 * 60, LENGTH = 9 * 60, GO_HOME = 0.93; // 22:00 for 9 hours; the walk home starts at 93%

const LINES = {
  start: ['Right. Let\'s get this place shining.', 'Evening, floor. Miss me?', 'Another night. Same floor, different footprints.'],
  self: [
    'Steady now, old girl.', // to the mop
    'Funny. Everyone\'s going somewhere. I just go round.',
    'Thirty years of this floor. It\'s never once said thank you.',
    'Coffee stain. Of course it\'s a coffee stain.',
    'Somebody waited right here. You can always tell.',
    'Slow and steady. The floor\'s not going anywhere. Neither am I.',
    'Who brings a frog hat to an airport.',
    'There. You could eat your dinner off that. Don\'t, mind.',
    'My knees were younger when they built this place.',
    'Planes come, planes go. The floor stays.',
    'If you\'re reading this, the floor\'s wet.',
    'Hm hm hm... I never remember the second verse.',
  ],
  near: ['Mind the wet bit.', 'Careful there, it\'s just been done.', 'Go round, go round. That\'s it.', 'Watch your step, friend.', 'Floor\'s wet. Feet are your business.'],
  nearName: (n) => [`Evening, ${n}. Mind the floor.`, `Still here, ${n}? Me too.`, `${n}. Lovely night for waiting.`],
  jump: ['No jumping on my clean floor.', 'Oi. Gravity\'s free, the mop isn\'t.', 'Jumping. On a wet floor. Brave.'],
  dance: ['Ha. Good moves. Floor\'s still wet, mind.', 'Go on then. I\'ll mop round you.', 'Wish I had your knees.'],
  wave: ['Evening.', 'Hello yourself.', 'Hands busy, but - evening.'],
  sigh: ['I know the feeling.', 'Long night for all of us.'],
  piano: ['That\'s nice. Keep it going.', 'Play something slow. Matches the mopping.', 'Now that\'s proper night music.'],
  lightsOff: ['Darker\'s fine. I know this floor by heart.', 'Lights off? Suits me.'],
  lightsOn: ['Ah. Now I can see what I missed.'],
  tv: ['What are we watching then?', 'Turn it up a bit. No - leave it. It\'s late.'],
  tap: ['Can\'t stop, I\'m on a schedule. Sort of.', 'Mop\'s busy, I\'m busy. Talk while I work.', 'You\'re standing on the bit I just did.'],
  nearlyDone: ['Nearly there. Nearly.', 'Last stretch. Don\'t tell the floor.'],
  home: ['Morning\'s coming. That\'s me done.', 'Right. Home, tea, bed.', 'See you tomorrow, floor.'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// route lengths, for walking along it by distance
const SEG = []; let TOTAL = 0, MOP_LEN = 0;
for (let i = 1; i < ROUTE.length; i++) {
  const l = Math.hypot(ROUTE[i][0] - ROUTE[i - 1][0], ROUTE[i][1] - ROUTE[i - 1][1]);
  SEG.push(l); TOTAL += l; if (i <= MOP_END) MOP_LEN += l;
}
function along(dist) {
  let d = Math.max(0, Math.min(TOTAL, dist));
  for (let i = 0; i < SEG.length; i++) {
    if (d <= SEG[i] || i === SEG.length - 1) {
      const k = SEG[i] ? Math.min(1, d / SEG[i]) : 0, [x0, z0] = ROUTE[i], [x1, z1] = ROUTE[i + 1];
      return { x: x0 + (x1 - x0) * k, z: z0 + (z1 - z0) * k, ry: Math.atan2(x1 - x0, z1 - z0), seg: i };
    }
    d -= SEG[i];
  }
  return { x: ROUTE[0][0], z: ROUTE[0][1], ry: 0, seg: 0 };
}
/** Where Ray is at in-world minute m (0..1440), or null when he's off shift. */
export function rayAt(m) {
  const t = (m - START + 1440) % 1440;
  if (t >= LENGTH) return null;
  const f = t / LENGTH;
  const dist = f < GO_HOME ? (f / GO_HOME) * MOP_LEN : MOP_LEN + ((f - GO_HOME) / (1 - GO_HOME)) * (TOTAL - MOP_LEN);
  return { ...along(dist), mopping: f < GO_HOME && f > 0.004, f };
}

export function createCleaner(scene, { onSpeak } = {}) {
  const av = new Avatar({ name: 'Ray', role: 'night shift', look: LOOK });
  av.root.visible = false; av.shadow.visible = true;
  scene.add(av.root);
  av.root.traverse((o) => { o.userData.interact = 'cleaner'; });
  const say = av.say.bind(av);
  const here = { x: 0, z: 0 };
  av.say = (text) => { say(text); onSpeak?.(text, here); };

  // the mop, held in front of him, and his bucket on wheels
  const wood = new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.7 });
  const mopHead = new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 1 });
  // The mop is posed every frame: its head on the floor in front of him, the handle running
  // up through both of his hands (so it always sits in his grip, whatever the sweep).
  const mop = new THREE.Group(); av.root.add(mop);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 8), wood); stick.castShadow = true; mop.add(stick);
  const headG = new THREE.Group(); mop.add(headG);
  const ferrule = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: 0x8a8d93, roughness: 0.4, metalness: 0.6 })); ferrule.position.y = 0.06; headG.add(ferrule);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.13), mopHead); pad.position.y = 0.025; headG.add(pad);
  for (let i = 0; i < 11; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.3), mopHead); st.position.set(-0.2 + i * 0.04, 0.017, (i % 2 ? 0.03 : -0.03)); st.rotation.y = (i - 5) * 0.05; headG.add(st); } // a shaggy string mop
  headG.traverse((o) => { o.castShadow = true; });
  const Y = new THREE.Vector3(0, 1, 0), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), grip = new THREE.Vector3(), headP = new THREE.Vector3(), dir = new THREE.Vector3();
  /** Lean into the work and put both hands on the handle; sweep: -1..1 (left..right). */
  function poseMopping(sweep, working) {
    const b = av.body;
    b.chest.rotation.x += working ? 0.27 : 0.12;               // bent over the mop
    b.head.rotation.x += working ? 0.28 : 0.1;                 // eyes on the floor
    b.chest.rotation.y = sweep * (working ? 0.22 : 0);         // shoulders turn with each stroke
    for (const A of b.arms) {                                   // both arms forward and in, onto the handle
      A.sh.rotation.x = working ? -1.05 + A.side * sweep * 0.12 : -0.8;
      A.sh.rotation.z = -A.side * 0.32 + sweep * 0.08;
    }
    // where his hands are now, in his own space -> the handle runs from the mop head through them
    av.root.updateMatrixWorld(true);
    const [h1, h2] = b.arms.map((A) => A.hand);
    av.root.worldToLocal(h1.getWorldPosition(tmpA)); av.root.worldToLocal(h2.getWorldPosition(tmpB));
    grip.copy(tmpA).add(tmpB).multiplyScalar(0.5);
    headP.set(sweep * 0.34, working ? 0.0 : 0.22, working ? 0.78 : 0.55);
    dir.copy(grip).sub(headP); const toGrip = dir.length(); dir.normalize();
    const len = toGrip + 0.32;                                  // a bit of handle above his hands
    stick.scale.set(1, len, 1);
    stick.position.copy(headP).addScaledVector(dir, len / 2 + 0.05);
    stick.quaternion.setFromUnitVectors(Y, dir);
    headG.position.copy(headP); headG.rotation.set(0, -sweep * 0.5, 0);
  }
  const bucket = new THREE.Group();
  const yel = new THREE.MeshStandardMaterial({ color: 0xe2b53a, roughness: 0.6 });
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.34), yel); b1.position.y = 0.25; bucket.add(b1);
  const water = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.01, 0.28), new THREE.MeshStandardMaterial({ color: 0x6f8f9a, roughness: 0.1, metalness: 0.2 })); water.position.y = 0.41; bucket.add(water);
  const wringer = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.32), new THREE.MeshStandardMaterial({ color: 0x2b2d31 })); wringer.position.set(0.12, 0.47, 0); bucket.add(wringer);
  for (const [x, z] of [[-0.17, -0.13], [0.17, -0.13], [-0.17, 0.13], [0.17, 0.13]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), new THREE.MeshStandardMaterial({ color: 0x15171a })); w.rotation.z = Math.PI / 2; w.position.set(x, 0.035, z); bucket.add(w); }
  bucket.traverse((o) => { o.castShadow = true; o.userData.interact = 'cleaner'; });
  scene.add(bucket); bucket.visible = false;
  // the yellow "wet floor" sign he leaves a little way behind him
  const sign = new THREE.Group();
  // A proper A-frame: two panels leaning together, meeting at the top under a little handle.
  // Your sign artwork on the outside of each panel, plain yellow plastic elsewhere.
  const signTex = new THREE.TextureLoader().load(assetUrl('textures/wet-floor.jpg'));
  signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 4;
  const face = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.55 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0xe8e000, roughness: 0.55 });
  const PW = 0.34, PH = 0.56, TILT = 0.2;               // panel size (m), lean from vertical
  for (const side of [-1, 1]) {
    // faces: +x, -x, +y, -y, +z (front), -z (back); the outside face shows the artwork
    const mats = [plastic, plastic, plastic, plastic, side > 0 ? face : plastic, side > 0 ? plastic : face];
    const p = new THREE.Mesh(new THREE.BoxGeometry(PW, PH, 0.012), mats);
    p.position.set(0, Math.cos(TILT) * PH / 2, side * Math.sin(TILT) * PH / 2);
    p.rotation.x = -side * TILT;                          // tops lean in and meet
    sign.add(p);
  }
  const handle = new THREE.Mesh(new THREE.BoxGeometry(PW * 0.55, 0.045, 0.05), plastic);
  handle.position.y = Math.cos(TILT) * PH + 0.02; sign.add(handle);
  sign.traverse((o) => { o.castShadow = true; });
  scene.add(sign); sign.visible = false;

  let wasOn = false, talkT = 20 + Math.random() * 20, cooldown = 0, mopT = 0, saidNearlyDone = false;
  const nearLast = new Map(); // person id -> time we last spoke to them
  let clock = 0;
  const speak = (text, gap = 8) => { if (cooldown > 0) return false; av.say(text); cooldown = gap; return true; };

  return {
    avatar: av, bucket,
    get on() { return av.root.visible; },
    get pos() { return av.root.visible ? here : null; },
    /** m: in-world minutes since midnight; people: [{ id, x, z, name, self }] */
    update(dt, m, people = []) {
      clock += dt; cooldown -= dt; talkT -= dt;
      const at = rayAt(m);
      const on = !!at;
      av.root.visible = bucket.visible = on;
      if (!on) { if (wasOn) sign.visible = false; wasOn = false; return; }
      if (!wasOn) { wasOn = true; if (at.f < 0.02) speak(pick(LINES.start), 6); saidNearlyDone = false; }
      here.x = at.x; here.z = at.z;
      av.root.position.set(at.x, 0, at.z);
      // turn smoothly into the direction of travel
      const d = ((at.ry - av.root.rotation.y + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      av.root.rotation.y += d * Math.min(1, dt * 2);
      // mopping: the mop swings side to side in front of him; walking home it's carried
      mopT += dt;
      av.update(dt, { speed: at.mopping ? 0.35 : 1.6 });
      poseMopping(at.mopping ? Math.sin(mopT * 1.9) : 0, at.mopping);
      // the bucket trundles along just behind him
      const back = along(Math.max(0, (at.f < GO_HOME ? at.f / GO_HOME * MOP_LEN : MOP_LEN + (at.f - GO_HOME) / (1 - GO_HOME) * (TOTAL - MOP_LEN)) - 0.8));
      bucket.position.set(back.x + Math.cos(back.ry) * 0.45, 0, back.z - Math.sin(back.ry) * 0.45); bucket.rotation.y = back.ry;
      // and the wet floor sign stays put a few metres back, moving up every half minute or so
      if (at.mopping) {
        const step = Math.floor(clock / 30);
        if (sign.userData.step !== step || !sign.visible) {
          sign.userData.step = step;
          const s = along(Math.max(0, at.f / GO_HOME * MOP_LEN - 3.5));
          sign.position.set(s.x - Math.cos(s.ry) * 0.7, 0, s.z + Math.sin(s.ry) * 0.7); sign.rotation.y = s.ry + 0.6; sign.visible = true;
        }
      } else sign.visible = false;
      // talking while he works
      if (at.f > 0.86 && at.f < GO_HOME && !saidNearlyDone) { saidNearlyDone = speak(pick(LINES.nearlyDone), 10); }
      if (at.f > GO_HOME && at.f < GO_HOME + 0.01 && speak(pick(LINES.home), 30)) { /* off home */ }
      for (const p of people) {
        const dd = Math.hypot(p.x - at.x, p.z - at.z);
        if (dd < 2.6 && clock - (nearLast.get(p.id) ?? -1e9) > 45) {
          if (speak(Math.random() < 0.35 && p.name ? pick(LINES.nearName(p.name)) : pick(LINES.near), 10)) nearLast.set(p.id, clock);
        }
      }
      if (talkT <= 0) { talkT = 28 + Math.random() * 30; speak(pick(LINES.self), 6); }
    },
    /** Something happened near (x, z): kind = emote name, 'piano', 'lightsOff', 'lightsOn', 'tv', 'tap'. */
    react(kind, { x, z } = {}) {
      if (!av.root.visible) return;
      const far = x == null ? 0 : Math.hypot(x - here.x, z - here.z);
      const list = LINES[kind]; if (!list) return;
      const range = kind === 'piano' ? 14 : kind === 'lightsOff' || kind === 'lightsOn' || kind === 'tv' ? 99 : 7;
      if (far > range) return;
      if (kind === 'piano' && Math.random() < 0.6) return; // not every time
      speak(pick(list), kind === 'piano' ? 40 : 10);
    },
  };
}
