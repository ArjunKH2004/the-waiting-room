// Lounge music: a playlist of separate songs, played back to back on a loop. Each file is
// already processed for the lounge (slowed 10%, band-limited, a big empty-hall reverb: see
// docs/ASSETS.md), so the browser just plays it. The playlist is treated as one long
// timeline: `start` is where each song begins on it. The position is shared, so everyone in a
// lounge hears the same song at the same moment.
const SONGS = [
  { title: 'Last Christmas', artist: 'Wham!', url: '/music/last-christmas.mp3', duration: 292.31 },
  { title: 'All I Want For Christmas Is You', artist: 'Mariah Carey', url: '/music/all-i-want-for-christmas.mp3', duration: 268.54 },
  { title: 'Jingle Bell Rock', artist: 'Bobby Helms', url: '/music/jingle-bell-rock.mp3', duration: 144.88 },
  { title: 'Let It Snow! Let It Snow! Let It Snow!', artist: 'Frank Sinatra', url: '/music/let-it-snow.mp3', duration: 173.06 },
  { title: 'Feliz Navidad', artist: 'José Feliciano', url: '/music/feliz-navidad.mp3', duration: 202.11 },
  { title: "Rockin' Around The Christmas Tree", artist: 'Brenda Lee', url: '/music/rockin-around-the-christmas-tree.mp3', duration: 135.44 },
];
let at = 0;
export const MUSIC = {
  tracks: SONGS.map((t) => { const out = { ...t, start: at }; at += t.duration; return out; }),
  duration: at, // the whole playlist
};

/**
 * Seconds into the playlist (it loops). state is null (follow the shared clock) or
 * { base, startedAt, paused }: the playlist was at `base` seconds at `startedAt` and has
 * run since, unless paused (then it holds at `base`).
 */
export function musicPosition(state, nowMs) {
  const d = MUSIC.duration;
  let pos;
  if (!state) pos = nowMs / 1000;
  else pos = state.paused ? state.base : state.base + (nowMs - state.startedAt) / 1000;
  return ((pos % d) + d) % d;
}
export function trackAt(pos) {
  let i = 0;
  for (let k = 0; k < MUSIC.tracks.length; k++) if (pos >= MUSIC.tracks[k].start) i = k;
  return i;
}
export const formatStamp = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
