// Values shared by the server and the client. Keep this file dependency-free
// (apart from snow.js, which is too).
import { BALCONY } from './snow.js';

export const LIMITS = {
  messageMax: 180,          // characters in a board message
  nameMax: 24,              // characters in a display name
  chatMax: 160,             // characters in a chat line
  bubbleMax: 52,            // characters in a speech bubble (C)
  roomCapacity: 24,         // visitors per lounge instance (see docs/DECISIONS.md)
  facePx: 256,              // face texture is FACE_PX x FACE_PX PNG
  faceMaxBytes: 220_000,    // max decoded PNG size
};

// Movement area of the lounge interior (metres). The window wall is at +z.
export const ROOM = {
  minX: -19.4, maxX: 19.4,
  minZ: -11.2, maxZ: 9.3,
  floorY: 0,
  ceilingY: 7,
  windowZ: 10,
  backZ: -12,
  halfWidth: 20,
  spawn: { x: -26.6, z: -5.75 },   // inside the arrivals corridor: you walk in through the doors
};

// Where you can walk: the lounge, the doorway in the left wall, and the arrivals corridor.
export const WALK_AREAS = [
  { minX: ROOM.minX, maxX: ROOM.maxX, minZ: ROOM.minZ, maxZ: ROOM.maxZ }, // the lounge
  { minX: -20.6, maxX: ROOM.minX + 0.01, minZ: -7.55, maxZ: -3.95 },       // the doorway
  { minX: -28.7, maxX: -20.55, minZ: -8.3, maxZ: -3.2 },                  // the corridor
  // the glass door in the middle of the window wall, and the snowy balcony beyond it
  { minX: BALCONY.door.x - BALCONY.door.w / 2 + 0.32, maxX: BALCONY.door.x + BALCONY.door.w / 2 - 0.32, minZ: ROOM.maxZ - 0.01, maxZ: BALCONY.minZ + 0.26 },
  { minX: BALCONY.minX + 0.3, maxX: BALCONY.maxX - 0.3, minZ: BALCONY.minZ + 0.25, maxZ: BALCONY.maxZ - 0.3 },
];
/** The nearest walkable point to (x, z). */
export function clampWalk(x, z) {
  let best = null, bd = Infinity;
  for (const a of WALK_AREAS) {
    const cx = Math.min(a.maxX, Math.max(a.minX, x)), cz = Math.min(a.maxZ, Math.max(a.minZ, z));
    const d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d === 0) return { x, z };
    if (d < bd) { bd = d; best = { x: cx, z: cz }; }
  }
  return best;
}
export const inCorridor = (x) => x < -20.3;

// Exterior layout (metres). The lounge is one storey above the apron.
export const APRON = {
  groundY: -5.2,
  runwayZ: 230,
  runwayWidth: 45,
  runwayLength: 3600,
  taxiwayZ: 140,
  gates: [ { name: 'A', x: -28 }, { name: 'B', x: 30 } ],
  gateNoseZ: 25,
};

// The upright piano on the right-hand carpet; its keys face -x (towards the seats).
// Playable from the bench: notes C3 (MIDI 48) to A#5 (82).
export const PIANO = { x: 15.3, z: 1.1, benchGap: 0.95, low: 48, high: 82 };

// TV corner on the left: a flatscreen on the left wall, a three-seat sofa facing it,
// an armchair and a teapoy (coffee table) in between.
export const TV = { x: -19.93, y: 2.55, z: 0.7, w: 3.2, h: 1.8 };
export const SOFA = { x: -14.55, z: 0.7, seats: 3 };
export const TEAPOY = { x: -16.7, z: 0.7 };
// What the TV shows when nobody has put anything on: this video, muted and looping.
export const TV_DEFAULT = 'dQw4w9WgXcQ';

// Board games on the left-hand carpet: a chess table for two and a ludo table for four.
export const GAME_TABLES = {
  chess: { x: -6.05, z: -0.55, seats: 2, size: 0.9 },
  ludo: { x: -6.05, z: 2.65, seats: 4, size: 1.05 },
};

// Seats. Each seat: position of the seat surface centre and facing yaw (rotation.y).
// yaw 0 faces +z (towards the windows), Math.PI faces the back wall.
function buildSeats() {
  const seats = [];
  const rowDefs = [
    // [z, yaw, xStart, count]
    [3.2, 0, -15, 7], [3.2, 0, 5.4, 7],
    [-0.4, 0, 5.4, 7],
    [-1.25, Math.PI, 5.4, 7],
    // (the two back-to-back rows on the left carpet made way for the TV corner)
  ];
  for (const [z, yaw, x0, count] of rowDefs) {
    for (let i = 0; i < count; i++) {
      seats.push({ id: seats.length, x: +(x0 + i * 0.9 + (i >= 4 ? 0.35 : 0)).toFixed(2), z, yaw });
    }
  }
  // A pair of armchairs by the window, facing the runway.
  seats.push({ id: seats.length, x: -3.2, z: 7.6, yaw: 0.25 });
  seats.push({ id: seats.length, x: 3.2, z: 7.6, yaw: -0.25 });
  // Coffee corner stools (facing the counter).
  for (let i = 0; i < 3; i++) seats.push({ id: seats.length, x: 13.6 + i * 1.3, z: -7.9, yaw: Math.PI, stool: true });
  // The piano bench, facing the keys (+x). You get on and off from behind it (out).
  const bx = +(PIANO.x - PIANO.benchGap).toFixed(2);
  seats.push({ id: seats.length, x: bx, z: PIANO.z, yaw: Math.PI / 2, piano: true, out: { x: +(bx - 0.9).toFixed(2), z: PIANO.z } });
  // TV corner: three sofa seats facing the TV (-x), and an armchair angled towards it.
  for (let i = 0; i < SOFA.seats; i++) seats.push({ id: seats.length, x: SOFA.x, z: +(SOFA.z + (i - 1) * 0.68).toFixed(2), yaw: -Math.PI / 2, sofa: true, h: 0.46 });
  seats.push({ id: seats.length, x: -16.6, z: 2.45, yaw: Math.PI + 0.55 });
  // Board-game chairs (seat.game / seat.side), facing their table; you get up behind the chair.
  const chair = (game, side, dx, dz) => {
    const t = GAME_TABLES[game], x = +(t.x + dx).toFixed(2), z = +(t.z + dz).toFixed(2);
    const yaw = Math.atan2(-dx, -dz), n = Math.hypot(dx, dz);
    seats.push({ id: seats.length, x, z, yaw, game, side, h: 0.47, out: { x: +(x + (dx / n) * 0.75).toFixed(2), z: +(z + (dz / n) * 0.75).toFixed(2) } });
  };
  chair('chess', 0, -0.8, 0); chair('chess', 1, 0.8, 0);                                // white, black
  chair('ludo', 0, 0, -0.85); chair('ludo', 1, 0.85, 0); chair('ludo', 2, 0, 0.85); chair('ludo', 3, -0.85, 0); // red, green, yellow, blue
  // Recliners by the window (where the gate desk used to be), facing the runway: you lie
  // back on them (seat.recline). You get on and off past the footrest.
  for (const x of [12.3, 13.8, 15.3, 16.8, 18.3]) seats.push({ id: seats.length, x, z: 6.0, yaw: 0, recline: true, h: 0.44, out: { x, z: 7.6 } });
  // The snowy benches out on the balcony, one against each end railing, facing back along
  // the deck: two places on each (seat.outdoor - the benches themselves are in balcony.js).
  const bz = BALCONY.maxZ - 3.2;
  for (const sx of [1, -1]) {
    const bx2 = sx * (BALCONY.maxX - 0.6);
    for (const dz of [-0.5, 0.5]) seats.push({ id: seats.length, x: bx2, z: bz + dz, yaw: -sx * Math.PI / 2, outdoor: true, h: 0.56, out: { x: +(bx2 - sx * 0.85).toFixed(2), z: bz + dz } });
  }
  return seats;
}
export const SEATS = buildSeats();

export const POINTS = {
  kiosk: { x: 0, z: -7.4 },
  board: { x: 0, z: -11.6 },
  coffee: { x: 15, z: -10.3 },
};

export const EMOTES = ['wave', 'nod', 'shrug', 'sigh', 'dance', 'jump', 'sip', 'angel']; // sip: only with a coffee in hand; angel: only out in the snow

// Two-person actions: one visitor offers, the other accepts, and both play it together.
// gap: metres between the two (centre to centre); len: seconds the animation lasts.
export const COOP = {
  handshake: { label: 'Handshake', ask: 'wants to shake hands', gap: 0.95, len: 2.6 },
  highfive: { label: 'High five', ask: 'wants a high five', gap: 0.8, len: 1.9 },
  fistbump: { label: 'Fist bump', ask: 'wants a fist bump', gap: 1.0, len: 2.0 },
  // side: each steps this far to their own left, so heads go past each other (over the shoulder)
  hug: { label: 'Hug', ask: 'wants a hug', gap: 0.66, side: 0.26, len: 3.0 },
};
export const COOP_RANGE = 3.2; // how close you need to be to offer one

// Notes left behind: tucked into a seat for whoever sits there next. One per seat.
export const NOTE = { max: 140, days: 30, reportsToHide: 2 };
/** Seats a note can be tucked into (not the piano bench or the game chairs). */
export const noteSeat = (s) => !!s && !s.game && !s.piano;

// Sitting still in a seat this long (seconds, no keys or mouse), you doze off. A while
// before that you get drowsy (a tired face). Doze state: false, 'drowsy' or true (asleep).
export const DOZE_AFTER = 45;
export const DROWSY_AFTER = 30;
/** The doze state in a message: true (asleep), 'drowsy', or false. */
export const dozeState = (v) => (v === 'drowsy' ? 'drowsy' : !!v);
/** Seats you can doze off in. */
export const dozeSeat = (s) => !!s && !s.game && !s.piano;

/** Two seats side by side, facing the same way: whoever sits in them shares a pot of tea.
 *  (Stools at the coffee counter already have the counter, so they don't count.) */
export function seatNeighbours(a, b) {
  if (!a || !b || a === b || a.game || b.game || a.piano || b.piano || a.stool || b.stool || a.outdoor || b.outdoor) return false;
  if (Math.abs(a.yaw - b.yaw) > 0.01) return false;
  return Math.hypot(a.x - b.x, a.z - b.z) <= 1.6;
}
