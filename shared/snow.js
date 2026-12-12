// The snowy balcony: where it is, and the rules for rolling snowballs, stacking snowmen and
// throwing snow. Shared by the server (which keeps every lounge's snow in step and checks what
// each browser says it did) and the client (which rolls the balls as you push them).
// Dependency-free, like config.js.

// The balcony all along the window wall, through a glass door in the middle of it.
export const BALCONY = {
  door: { x: 0, w: 2.4, h: 2.7 },              // door opening: centre x, width, height
  minX: -19, maxX: 19, minZ: 10.35, maxZ: 18,  // where you can walk (inside the railing): the lounge's whole window wall
  railH: 1.1,
};

export const SNOW = {
  // ball centres stay this far inside the railing (plus their own radius)
  area: { minX: BALCONY.minX + 0.05, maxX: BALCONY.maxX - 0.05, minZ: BALCONY.minZ + 0.25, maxZ: BALCONY.maxZ - 0.05 },
  startR: 0.2,        // a fresh snowball (radius, m)
  maxR: 0.75,         // as big as they get
  grow: 0.06,         // radius gained per metre rolled (slower as it gets big)
  loose: 6,           // keep at least this many loose balls lying about
  maxBalls: 10,
  maxMen: 4,          // the oldest melts when a fifth is built
  bodyMin: 0.34,      // a snowman's bottom ball must be at least this big...
  headMin: 0.4,       // ...and the head between these fractions of it
  headMax: 0.95,
  smashMin: 0.32,    // run into a ball at least this big (radius) and it smashes
  grace: 4000,        // ms a new snowman stands before it can be knocked over
  throwSpeed: 13,     // m/s
  gravity: 9.8,
  throwGap: 400,      // ms between throws
};

export const onBalcony = (x, z) => z > BALCONY.minZ - 0.05 && x > BALCONY.minX - 0.05 && x < BALCONY.maxX + 0.05;

/** How much a ball grows when rolled `dist` metres. */
export function grownRadius(r, dist) {
  return Math.min(SNOW.maxR, r + Math.max(0, dist) * SNOW.grow * (1 - 0.45 * r / SNOW.maxR));
}

/** Keep a ball's centre inside the balcony (it can't roll through the railing). */
export function clampBall(x, z, r) {
  const A = SNOW.area;
  return { x: Math.min(A.maxX - r, Math.max(A.minX + r, x)), z: Math.min(A.maxZ - r, Math.max(A.minZ + r, z)) };
}

/** Can `head` be pushed up onto `body` to make a snowman? */
export function canStack(head, body) {
  if (!head || !body || body.r < SNOW.bodyMin) return false;
  const k = head.r / body.r;
  return k >= SNOW.headMin && k <= SNOW.headMax;
}

/** A spot for a new ball, clear of the others, the snowmen and the doorway. */
export function freeSpot(st, rand = Math.random, r = SNOW.startR) {
  const A = SNOW.area;
  for (let tries = 0; tries < 40; tries++) {
    const x = A.minX + r + 0.4 + rand() * (A.maxX - A.minX - 2 * r - 0.8);
    const z = A.minZ + r + 1.2 + rand() * (A.maxZ - A.minZ - 2 * r - 1.6);
    if (Math.abs(x - BALCONY.door.x) < 2 && z < A.minZ + 2.2) continue; // not right outside the door
    const clear = st.balls.every((b) => Math.hypot(b.x - x, b.z - z) > b.r + r + 0.9)
      && st.men.every((m) => Math.hypot(m.x - x, m.z - z) > m.rb + r + 0.9);
    if (clear) return { x: +x.toFixed(2), z: +z.toFixed(2) };
  }
  return null;
}

/** Fresh snow: a few small balls lying about, no snowmen. */
export function newSnow(rand = Math.random) {
  const st = { balls: [], men: [], next: 1 };
  while (st.balls.length < SNOW.loose) {
    const at = freeSpot(st, rand); if (!at) break;
    st.balls.push({ i: st.next++, x: at.x, z: at.z, r: SNOW.startR });
  }
  return st;
}

/** Top the balcony back up to SNOW.loose loose balls. Returns the balls added. */
export function topUpSnow(st, rand = Math.random) {
  const added = [];
  while (st.balls.length < SNOW.loose) {
    const at = freeSpot(st, rand); if (!at) break;
    const b = { i: st.next++, x: at.x, z: at.z, r: SNOW.startR };
    st.balls.push(b); added.push(b);
  }
  return added;
}
