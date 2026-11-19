// The departure/arrival boards and the permanent message board.
import * as THREE from 'three';
import { SplitFlap, wrapText } from './splitflap.js';
import { dotMatrixSign } from './dotMatrix.js';

/** Every split-flap board in the lounge (the app turns off drawing for those out of view). */
export const BOARD_DISPLAYS = [];

const pad = (s, n) => { const a = Array.from(String(s)); return a.length >= n ? a.slice(0, n).join('') : s + ' '.repeat(n - a.length); };

/** A group placed and turned like the board; children use board-local coordinates. */
function holder(b, group) {
  const g = new THREE.Group(); g.position.set(b.x, b.y, b.z); g.rotation.y = b.ry || 0; group.add(g); return g;
}
function mount(display, b, group) {
  const mat = new THREE.MeshStandardMaterial({ map: display.texture, emissive: 0xffffff, emissiveMap: display.texture, emissiveIntensity: 0.55, roughness: 0.6 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), mat);
  holder(b, group).add(mesh);
  display.mesh = mesh; BOARD_DISPLAYS.push(display);
  return mesh;
}
function boardTitle(text, b, group, color = '#f4c430') {
  const m = dotMatrixSign(text, 0.42, { color, pad: 1 });
  m.position.set(-b.w / 2 + m.userData.width / 2, b.h / 2 + 0.36, 0.005);
  holder(b, group).add(m);
}

/** Right wall: who is in this lounge right now, and the visiting history
 *  (recent arrivals and departures, kept by the server). */
export function buildPeopleBoards(group, mounts) {
  const cols = 50;
  const here = new SplitFlap({ cols, rows: 8, cellW: 30, cellH: 44, gap: 3, headerH: 70, header: [['NAME', 0], ['ARRIVED', 26], ['STATUS', 36]] });
  const hist = new SplitFlap({ cols, rows: 6, cellW: 30, cellH: 44, gap: 3, headerH: 70, header: [['IN', 0], ['OUT', 7], ['NAME', 14], ['STATUS', 40]] });
  mount(here, mounts.here, group);
  mount(hist, mounts.history, group);
  boardTitle('IN THE LOUNGE NOW', mounts.here, group, '#7fd88f');
  boardTitle('VISITING HISTORY', mounts.history, group);
  const COLOR = { WAITING: '#7fd88f', SEATED: '#efe9da', WALKING: '#efe9da', 'WITH COFFEE': '#f2c27a', AWAY: '#8a867c', DEPARTED: '#8a867c' };
  let lastHere = '', lastHist = '';
  let hereRows = [], histRows = [];
  return {
    displays: [here, hist],
    /** people: [{ name, arrived, status, self }] */
    setHere(people) {
      const shown = people.slice(0, 8);
      if (people.length > 8) shown[7] = { name: `+ ${people.length - 7} MORE`, arrived: '', status: '' };
      const lines = shown.map((p) => `${pad((p.name || 'VISITOR').toUpperCase() + (p.self ? ' (YOU)' : ''), 25)} ${pad(p.arrived || '', 9)} ${p.status || ''}`);
      const key = lines.join('|');
      if (key === lastHere) return;
      lastHere = key; hereRows = shown;
      here.setLines(lines, shown.map((p) => (p.self ? '#f4c430' : COLOR[p.status] || '#efe9da')));
    },
    /** visits: [{ name, arrived, left }] newest first */
    setHistory(visits) {
      const shown = visits.slice(0, 6);
      const lines = shown.map((v) => `${pad(v.arrived, 6)} ${pad(v.left || '--:--', 6)} ${pad(v.name.toUpperCase(), 25)} ${v.left ? 'DEPARTED' : 'WAITING'}`);
      const key = lines.join('|');
      if (key === lastHist) return;
      lastHist = key; histRows = shown;
      hist.setLines(lines.length ? lines : ['', '', '   NO ONE HAS PASSED THROUGH YET'], shown.map((v) => (v.left ? '#8a867c' : '#7fd88f')));
    },
    get hereRows() { return hereRows; }, get historyRows() { return histRows; },
    update(dt) { return here.update(dt) + hist.update(dt); },
  };
}

const trunc = (text, n) => { const a = Array.from(String(text).replace(/\s+/g, ' ').toUpperCase()); return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const serial6 = (n) => String(n).padStart(6, '0');

export const BOARD_COLS = 40;
export const LIVE_SECONDS = 10;   // a newly received message stays on the big board this long
const IDLE_SECONDS = 20;          // between live messages, older ones resurface this slowly

/** The big board: every message the lounge receives appears here live for 10 seconds
 *  (several arriving together queue up). When nothing new comes in, older messages
 *  resurface one at a time so the board is never blank. */
export function buildMessageBoard(group, mount2) {
  const disp = new SplitFlap({ cols: BOARD_COLS, rows: 9, cellW: 44, cellH: 70, gap: 4, pad: 22 });
  mount(disp, mount2, group);
  let pool = [];           // visible messages for idle rotation
  let live = [];           // queue of just-received messages
  let current = null, isLive = false, timer = 0, poolIndex = -1;

  function linesFor(m, fresh) {
    if (!m) return ['', '', '      THE BOARD IS EMPTY', '', '            FOR NOW', '', '', '', ''];
    const serial = `NO. ${serial6(m.serial)}${fresh ? '  NEW' : ''}`;
    const when = `${m.date}  ${m.time} ${m.tz}`;
    const head = serial + ' '.repeat(Math.max(1, BOARD_COLS - Array.from(serial).length - when.length)) + when;
    return [head, `FROM ${m.name}`, '', ...wrapText(m.body, BOARD_COLS, 6)];
  }
  function show(m, fresh) {
    current = m; isLive = fresh; timer = 0;
    disp.setLines(linesFor(m, fresh), [fresh ? '#7fd88f' : '#c9c2b0', '#f4c430']);
  }
  function next() {
    if (live.length) return show(live.shift(), true);
    if (!pool.length) return show(null, false);
    poolIndex = (poolIndex + 1) % pool.length;
    show(pool[poolIndex], false);
  }
  return {
    display: disp,
    get current() { return current; },
    setMessages(list) { pool = list.filter((m) => m.status === 'visible'); poolIndex = -1; if (!isLive) next(); },
    /** A message was created or changed. New visible messages go live. */
    upsert(m, { isNew = false } = {}) {
      const i = pool.findIndex((q) => q.serial === m.serial);
      if (m.status !== 'visible') {
        if (i >= 0) pool.splice(i, 1);
        live = live.filter((q) => q.serial !== m.serial);
        if (current && current.serial === m.serial) next();
        return;
      }
      if (i >= 0) pool[i] = { ...pool[i], ...m }; else pool.unshift(m);
      if (isNew) { live.push(m); if (!isLive) next(); }
    },
    update(dt) {
      timer += dt;
      if (isLive ? timer > LIVE_SECONDS : (timer > IDLE_SECONDS || (live.length && timer > 0))) next();
      return disp.update(dt);
    },
  };
}

/** The two list boards on the back wall: the 8 latest messages (newest on top, in
 *  green) and the 8 marked most helpful. */
export function buildMessageLists(group, mounts) {
  const cols = 50, rows = 8;
  const latestD = new SplitFlap({ cols, rows, cellW: 30, cellH: 44, gap: 3, headerH: 70, header: [['NO.', 0], ['FROM', 7], ['MESSAGE', 19]] });
  const helpfulD = new SplitFlap({ cols, rows, cellW: 30, cellH: 44, gap: 3, headerH: 70, header: [['VOTES', 0], ['NO.', 8], ['MESSAGE', 15]] });
  mount(latestD, mounts.latest, group);
  mount(helpfulD, mounts.helpful, group);
  boardTitle('LATEST MESSAGES', mounts.latest, group, '#7fd88f');
  boardTitle('MOST UPVOTED', mounts.helpful, group);
  let latest = [], helpful = [];
  const render = () => {
    latestD.setLines(
      latest.length ? latest.map((m) => `${serial6(m.serial)} ${pad(trunc(m.name, 11), 11)} ${trunc(m.body, 31)}`) : ['', '', '   NO MESSAGES YET'],
      latest.map((_, i) => (i === 0 ? '#7fd88f' : '#efe9da')),
    );
    helpfulD.setLines(
      helpful.length ? helpful.map((m) => `${String(m.helpful).padStart(4)} +  ${serial6(m.serial)} ${trunc(m.body, 35)}`) : ['', '', '   NOTHING UPVOTED YET'],
      helpful.map((_, i) => (i === 0 ? '#f4c430' : '#efe9da')),
    );
  };
  render();
  return {
    displays: [latestD, helpfulD],
    get latest() { return latest; }, get helpful() { return helpful; },
    set({ latest: l, helpful: h }) { if (l) latest = l.slice(0, rows); if (h) helpful = h.slice(0, rows); render(); },
    /** New or changed message (from the live feed). */
    upsert(m) {
      if (m.status !== 'visible') { latest = latest.filter((x) => x.serial !== m.serial); helpful = helpful.filter((x) => x.serial !== m.serial); render(); return true; }
      const i = latest.findIndex((x) => x.serial === m.serial);
      if (i >= 0) latest[i] = { ...latest[i], ...m };
      else if (!latest.length || m.serial > latest[0].serial) latest = [m, ...latest].slice(0, rows);
      render(); return false;
    },
    /** A helpful count changed; returns true if the top list should be refetched. */
    helpfulChanged(serial, count) {
      for (const list of [latest, helpful]) for (const m of list) if (m.serial === serial) m.helpful = count;
      const inTop = helpful.some((m) => m.serial === serial);
      const min = helpful.length < rows ? 0 : helpful[helpful.length - 1].helpful;
      if (inTop) { helpful = helpful.filter((m) => m.helpful > 0).sort((a, b) => b.helpful - a.helpful || b.serial - a.serial); render(); }
      return !inTop && count >= min;
    },
    update(dt) { return latestD.update(dt) + helpfulD.update(dt); },
  };
}

/** Right wall, under the people boards: one number - how many people have waited here so far
 *  (each person counted once, however often they come back). */
export function buildVisitorBoard(group, { x = 19.84, z = -0.1, y = 2.05, w = 2.6 } = {}) {
  const cols = 7;
  const disp = new SplitFlap({ cols, rows: 1, cellW: 60, cellH: 92, gap: 5, pad: 14 });
  const h = (w * disp.canvas.height) / disp.canvas.width;
  const b = { x, y, z, w, h, ry: -Math.PI / 2 };
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, h + 0.24, 0.14), new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.5, metalness: 0.6 }));
  frame.position.set(x + 0.08, y, z); frame.rotation.y = -Math.PI / 2; group.add(frame);
  mount(disp, b, group);
  // the line above it, centred
  const hb = holder(b, group);
  ['PEOPLE WHO HAVE', 'WAITED HERE'].forEach((text, i) => {
    const t = dotMatrixSign(text, 0.24, { color: '#efe7d6', pad: 1 });
    t.position.set(0, h / 2 + 0.52 - i * 0.28, 0.005); hb.add(t);
  });
  let last = '';
  return {
    displays: [disp],
    /** stats: { visits, people } from the server */
    set(stats) {
      const line = String(Math.max(0, Math.floor(stats?.people || 0))).padStart(cols, '0');
      if (line === last) return; last = line;
      disp.setLines([line], ['#f4c430']);
    },
    update(dt) { return disp.update(dt); },
  };
}
