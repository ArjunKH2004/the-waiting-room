// Deterministic, shared timeline. Everything here is a pure function of the
// server clock, so every visitor computes the same sky, aircraft, boards and
// announcements without the server streaming any of it.

import { APRON } from './config.js';

export const DEFAULT_CLOCK = {
  dayLengthMs: 40 * 60 * 1000,        // one in-world day every 40 real minutes
  epochMs: Date.UTC(2026, 0, 1),
  phaseOffset: 0.3,                   // shifts which part of the day "now" falls on
};

// ---------- helpers ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mod = (a, n) => ((a % n) + n) % n;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = {
  linear: (u) => u,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  inout: (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2),
};
function angleLerp(a, b, t) {
  let d = mod(b - a + Math.PI, Math.PI * 2) - Math.PI;
  return a + d * t;
}

// ---------- day / night ----------
export function dayValue(nowMs, clock = DEFAULT_CLOCK) {
  return (nowMs - clock.epochMs) / clock.dayLengthMs + clock.phaseOffset;
}
/** 0..1, 0 = midnight, 0.25 = 06:00, 0.5 = noon, 0.75 = 18:00 */
export function dayPhase(nowMs, clock = DEFAULT_CLOCK) {
  return mod(dayValue(nowMs, clock), 1);
}
export function dayIndex(nowMs, clock = DEFAULT_CLOCK) {
  return Math.floor(dayValue(nowMs, clock));
}
/** In-world minutes since midnight (0..1440). */
export function worldMinutes(nowMs, clock = DEFAULT_CLOCK) {
  return dayPhase(nowMs, clock) * 1440;
}
export function formatWorldTime(minutes) {
  const m = Math.floor(mod(minutes, 1440));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function partOfDay(phase) {
  const h = phase * 24;
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 16.5) return 'afternoon';
  if (h >= 16.5 && h < 20) return 'evening';
  return 'night';
}

// ---------- departure & arrival boards ----------
export const DESTINATIONS = [
  'A PLACE CALLED TOMORROW', 'SOMEWHERE UNKNOWN', 'THE LIFE I IMAGINED', 'HOME',
  'A NEW BEGINNING', 'WHERE I SHOULD BE BY NOW', 'ANYWHERE BUT HERE', 'THE NEXT CHAPTER',
  'WHO I USED TO BE', 'SOMEWHERE QUIETER', 'THE OTHER CHOICE', 'LATER',
  'THE ORIGINAL PLAN', 'A SECOND ATTEMPT', 'WHEREVER YOU ARE',
];
export const ORIGINS = [
  'YESTERDAY', 'WHERE YOU STARTED', 'A LONG WAY OFF', 'THE CITY YOU LEFT',
  'AN OLD ADDRESS', 'LAST SUMMER', 'THE HOUSE YOU GREW UP IN', 'NOWHERE IN PARTICULAR',
  'A DIFFERENT TIMELINE', 'THE WAY THINGS WERE', 'FAR AWAY',
];

function flightsForDay(day, kind) {
  const rnd = mulberry32(day * 7919 + (kind === 'dep' ? 11 : 23));
  const places = kind === 'dep' ? DESTINATIONS : ORIGINS;
  const flights = [];
  let t = 4 * 60 + Math.floor(rnd() * 40);
  let n = 0;
  while (t < 24 * 60 + 120) {
    const place = places[Math.floor(rnd() * places.length)];
    const unknown = place === 'SOMEWHERE UNKNOWN' || place === 'NOWHERE IN PARTICULAR';
    let delay = 0;
    const r = rnd();
    if (place === 'HOME' ? r < 0.55 : r < 0.18) delay = 25 + Math.floor(rnd() * 8) * 20;
    flights.push({
      code: `${kind === 'dep' ? 'WR' : 'RW'} ${String(100 + ((day * 37 + n * 13) % 880)).padStart(3, '0')}`,
      place,
      sched: day * 1440 + t,
      delay,
      tba: unknown,
      gate: unknown ? '--' : ['A1', 'A2', 'A3', 'B1', 'B2', 'B4', 'C7', '0'][Math.floor(rnd() * 8)],
    });
    t += 22 + Math.floor(rnd() * 50);
    n++;
  }
  return flights;
}

/** Rows for the departures board. absMinutes = dayValue * 1440 */
export function departureRows(nowMs, clock = DEFAULT_CLOCK, count = 8) {
  const abs = dayValue(nowMs, clock) * 1440;
  const d = Math.floor(abs / 1440);
  const all = [...flightsForDay(d - 1, 'dep'), ...flightsForDay(d, 'dep')];
  const rows = [];
  for (const f of all) {
    const actual = f.sched + f.delay;
    if (f.tba) {
      if (abs < f.sched - 240 || abs > f.sched + 300) continue; // drifts on and off the board
      rows.push({ time: '--:--', place: f.place, code: f.code, gate: f.gate, status: 'TBA', sort: f.sched });
      continue;
    }
    if (abs > actual + 6) continue;
    if (abs < f.sched - 330) continue;
    let status;
    if (abs >= actual) status = 'DEPARTED';
    else if (actual - abs <= 25) status = 'BOARDING';
    else if (f.delay) status = 'DELAYED';
    else if (f.sched - abs <= 100) status = 'ON TIME';
    else status = 'SCHEDULED';
    rows.push({ time: formatWorldTime(f.sched), place: f.place, code: f.code, gate: f.gate, status, sort: f.sched });
  }
  rows.sort((a, b) => a.sort - b.sort);
  return rows.slice(0, count);
}

export function arrivalRows(nowMs, clock = DEFAULT_CLOCK, count = 8) {
  const abs = dayValue(nowMs, clock) * 1440;
  const d = Math.floor(abs / 1440);
  const all = [...flightsForDay(d - 1, 'arr'), ...flightsForDay(d, 'arr')];
  const rows = [];
  for (const f of all) {
    const actual = f.sched + f.delay;
    if (f.tba) {
      if (abs < f.sched - 200 || abs > f.sched + 200) continue;
      rows.push({ time: '--:--', place: f.place, code: f.code, gate: f.gate, status: 'TBA', sort: f.sched });
      continue;
    }
    if (abs > actual + 30) continue;
    if (abs < f.sched - 300) continue;
    let status;
    if (abs >= actual) status = 'LANDED';
    else if (f.delay) status = 'DELAYED';
    else if (f.sched - abs <= 60) status = 'ON TIME';
    else status = 'EXPECTED';
    rows.push({ time: formatWorldTime(f.sched), place: f.place, code: f.code, gate: f.gate, status, sort: f.sched });
  }
  rows.sort((a, b) => a.sort - b.sort);
  return rows.slice(0, count);
}

// ---------- aircraft ----------
// Each aircraft follows a looping path of timed segments. Positions are in
// metres, y is the height of the landing gear contact point.
function pathBuilder(start, startYaw = 0) {
  const segs = [];
  let t = 0;
  let pos = start.slice();
  let lastYaw = startYaw;
  let lastPitch = 0;
  const api = {
    move(to, dur, opts = {}) {
      const dx = to[0] - pos[0], dy = to[1] - pos[1], dz = to[2] - pos[2];
      const h = Math.hypot(dx, dz);
      let yaw = h > 0.01 ? Math.atan2(dx, dz) : lastYaw;
      if (opts.reverse) yaw += Math.PI;
      const pitch = h > 0.01 ? Math.atan2(dy, h) * (opts.reverse ? -1 : 1) : 0;
      segs.push({ t0: t, t1: t + dur, from: pos, to: to.slice(), ease: ease[opts.ease || 'linear'],
        yaw, pitch, prevYaw: lastYaw, prevPitch: lastPitch, turn: opts.turn ?? 5,
        phase: opts.phase || 'taxi', thrust: opts.thrust ?? 0.15, landingLights: !!opts.landingLights });
      t += dur; pos = to.slice(); lastYaw = yaw; lastPitch = pitch;
      return api;
    },
    wait(dur, opts = {}) {
      segs.push({ t0: t, t1: t + dur, from: pos, to: pos, ease: ease.linear, yaw: lastYaw, pitch: lastPitch,
        prevYaw: lastYaw, prevPitch: lastPitch, turn: 0, phase: opts.phase || 'waiting', thrust: opts.thrust ?? 0.05,
        landingLights: !!opts.landingLights, hidden: !!opts.hidden });
      t += dur;
      return api;
    },
    hide(dur) { return api.wait(dur, { hidden: true, phase: 'away', thrust: 0 }); },
    teleport(to, yaw) { pos = to.slice(); lastYaw = yaw; lastPitch = 0; return api; },
    get duration() { return t; },
    segs,
  };
  return api;
}

const G = APRON.groundY;
const RZ = APRON.runwayZ;
const TZ = APRON.taxiwayZ;

function gatePlane(gateX, period) {
  const parkZ = APRON.gateNoseZ + 19;
  const p = pathBuilder([3200, G + 230, RZ], -Math.PI / 2);
  p.move([700, G, RZ], 46, { phase: 'landing', thrust: 0.35, landingLights: true, turn: 0 })
    .move([-250, G, RZ], 34, { ease: 'out', phase: 'rollout', thrust: 0.55, landingLights: true, turn: 0 })
    .move([-420, G, RZ], 22, { ease: 'out', phase: 'taxi', thrust: 0.12 })
    .move([-470, G, (RZ + TZ) / 2], 18, { phase: 'taxi', turn: 8 })
    .move([-430, G, TZ], 14, { phase: 'taxi', turn: 8 })
    .move([gateX - 30, G, TZ], (gateX + 400) / 9, { phase: 'taxi', turn: 8 })
    .move([gateX, G, TZ - 22], 14, { phase: 'taxi', turn: 8 })
    .move([gateX, G, parkZ], 34, { ease: 'out', phase: 'taxi', turn: 6 })
    .wait(310, { phase: 'parked', thrust: 0 })
    .move([gateX, G, TZ - 6], 70, { ease: 'inout', reverse: true, phase: 'pushback', thrust: 0 })
    .wait(25, { phase: 'waiting', thrust: 0.1 })
    .move([gateX + 30, G, TZ], 14, { phase: 'taxi', turn: 8 })
    .move([760, G, TZ], (760 - gateX) / 9, { phase: 'taxi', turn: 8 })
    .move([820, G, (RZ + TZ) / 2], 16, { phase: 'taxi', turn: 8 })
    .move([780, G, RZ], 14, { phase: 'taxi', turn: 8 })
    .wait(45, { phase: 'holding', thrust: 0.12, landingLights: true })
    .move([-420, G, RZ], 38, { ease: 'in', phase: 'takeoff', thrust: 1, landingLights: true, turn: 0 })
    .move([-1500, G + 120, RZ], 20, { phase: 'climb', thrust: 1, landingLights: true, turn: 0 })
    .move([-3600, G + 480, RZ + 300], 30, { phase: 'climb', thrust: 0.9, turn: 6 });
  p.hide(Math.max(0, period - p.duration));
  return p;
}

function throughLanding(period) {
  const p = pathBuilder([3200, G + 230, RZ], -Math.PI / 2);
  p.move([700, G, RZ], 46, { phase: 'landing', thrust: 0.35, landingLights: true, turn: 0 })
    .move([-500, G, RZ], 36, { ease: 'out', phase: 'rollout', thrust: 0.55, landingLights: true, turn: 0 })
    .move([-1000, G, RZ], 60, { ease: 'linear', phase: 'taxi', thrust: 0.12 })
    .move([-1060, G, RZ + 60], 14, { phase: 'taxi', turn: 8 })
    .move([-1060, G, RZ + 600], 70, { phase: 'taxi', turn: 8 });
  p.hide(Math.max(0, period - p.duration));
  return p;
}

function throughTakeoff(period) {
  const p = pathBuilder([1300, G, RZ + 500], Math.PI);
  p.move([1300, G, RZ + 40], 60, { phase: 'taxi', thrust: 0.12, turn: 0 })
    .move([1240, G, RZ], 14, { phase: 'taxi', turn: 8 })
    .wait(30, { phase: 'holding', thrust: 0.12, landingLights: true })
    .move([0, G, RZ], 40, { ease: 'in', phase: 'takeoff', thrust: 1, landingLights: true, turn: 0 })
    .move([-1200, G + 130, RZ], 20, { phase: 'climb', thrust: 1, landingLights: true, turn: 0 })
    .move([-3600, G + 600, RZ - 400], 34, { phase: 'climb', thrust: 0.9, turn: 6 });
  p.hide(Math.max(0, period - p.duration));
  return p;
}

const PERIOD = 900; // seconds
export const AIRCRAFT = [
  { id: 'gateA', livery: 0, path: gatePlane(APRON.gates[0].x, PERIOD), offset: 0 },
  { id: 'gateB', livery: 1, path: gatePlane(APRON.gates[1].x, PERIOD), offset: 300 },
  { id: 'arr', livery: 2, path: throughLanding(PERIOD), offset: 120 },
  { id: 'dep', livery: 3, path: throughTakeoff(PERIOD), offset: 560 },
];
// One aircraft never leaves its remote stand.
export const REMOTE_STAND = { x: -150, z: 88, yaw: Math.PI * 0.82 };

export function aircraftState(plane, nowMs, clock = DEFAULT_CLOCK) {
  const secs = (nowMs - clock.epochMs) / 1000;
  const t = mod(secs - plane.offset, plane.path.duration);
  const segs = plane.path.segs;
  let lo = 0, hi = segs.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (segs[mid].t1 <= t) lo = mid + 1; else hi = mid; }
  const s = segs[lo];
  const u = clamp01((t - s.t0) / Math.max(1e-6, s.t1 - s.t0));
  const k = s.ease(u);
  const x = s.from[0] + (s.to[0] - s.from[0]) * k;
  const y = s.from[1] + (s.to[1] - s.from[1]) * k;
  const z = s.from[2] + (s.to[2] - s.from[2]) * k;
  const blend = s.turn > 0 ? clamp01((t - s.t0) / s.turn) : 1;
  const sb = blend * blend * (3 - 2 * blend);
  return {
    id: plane.id, visible: !s.hidden, x, y, z,
    yaw: angleLerp(s.prevYaw, s.yaw, sb),
    pitch: s.prevPitch + (s.pitch - s.prevPitch) * sb,
    phase: s.phase, thrust: s.thrust, landingLights: s.landingLights,
  };
}

// ---------- announcements ----------
const ANNOUNCEMENTS = [
  '{greeting}. Please keep your belongings with you at all times.',
  'Passengers travelling to {dest}: there is no change to your departure at this time.',
  'Flight {code} to Somewhere Unknown has not yet been assigned a gate. Further information will be displayed when it is available.',
  'We apologise for the delay to the service to Home. We do not yet have a revised time.',
  'Lost property is held at the information desk. It will be kept for as long as it takes.',
  'Passengers are reminded that the clocks in this terminal are correct.',
  'This is a general announcement. There is no further information at this time.',
  'If you are waiting to be met, please continue to wait in the lounge.',
  'The coffee corner is open.',
  'Boarding for {dest} has not yet been called. Please remain in the waiting area.',
  'Would the passenger who has been waiting the longest please make themselves comfortable.',
  'Please do not leave baggage unattended.',
  'The service to The Life I Imagined is now expected to depart later than planned.',
  'Some departures from this lounge do not appear on the board.',
  '{greeting}. Thank you for waiting.',
];
const ANNOUNCE_SLOT_MS = 210_000;
// A small fixed set keeps the number of distinct announcements finite, so each one
// is synthesised (e.g. by ElevenLabs) once and then served from cache.
const ANNOUNCE_CODES = ['WR 104', 'WR 217', 'WR 330', 'WR 509'];

/** Every distinct announcement text that can ever be played (for pre-generating audio). */
export function allAnnouncementTexts(clock = DEFAULT_CLOCK) {
  const texts = new Set();
  // Text depends only on the slot's seeded choices and the part of day, so a few
  // in-world days' worth of slots covers every combination.
  const slotsPerDay = Math.ceil(clock.dayLengthMs / ANNOUNCE_SLOT_MS);
  for (let slot = 0; slot < slotsPerDay * 400; slot++) { const a = announcementForSlot(slot, clock); if (a) texts.add(a.text); }
  return [...texts].sort();
}

export function announcementForSlot(slot, clock = DEFAULT_CLOCK) {
  const rnd = mulberry32(slot * 104729 + 7);
  if (rnd() < 0.3) return null; // some slots stay quiet
  const atMs = clock.epochMs + slot * ANNOUNCE_SLOT_MS + 20_000 + Math.floor(rnd() * 150_000);
  const tmpl = ANNOUNCEMENTS[Math.floor(rnd() * ANNOUNCEMENTS.length)];
  const phase = dayPhase(atMs, clock);
  const pod = partOfDay(phase);
  const greeting = pod === 'night' ? 'Good evening' : `Good ${pod}`;
  const dests = ['A Place Called Tomorrow', 'A New Beginning', 'The Next Chapter', 'Somewhere Quieter', 'The Original Plan'];
  const text = tmpl
    .replace('{greeting}', greeting)
    .replace('{dest}', dests[Math.floor(rnd() * dests.length)])
    .replace('{code}', ANNOUNCE_CODES[Math.floor(rnd() * ANNOUNCE_CODES.length)]);
  return { slot, atMs, text };
}
export function currentAnnouncementSlot(nowMs, clock = DEFAULT_CLOCK) {
  return Math.floor((nowMs - clock.epochMs) / ANNOUNCE_SLOT_MS);
}
