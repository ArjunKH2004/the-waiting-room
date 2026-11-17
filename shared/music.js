// Lounge music: one long mix with track start times. The position is shared, so
// everyone in a lounge hears the same song at the same moment.
export const MUSIC = {
  url: '/music/christmas-mall.mp3',
  duration: 1021.0,
  tracks: [
    { title: 'Last Christmas', start: 0 },
    { title: 'All I Want For Christmas Is You', start: 4 * 60 + 18 },
    { title: 'Jingle Bell Rock', start: 8 * 60 },
    { title: 'Let It Snow', start: 10 * 60 + 6 },
    { title: 'Feliz Navidad', start: 12 * 60 },
    { title: "Rockin' Around The Christmas Tree", start: 15 * 60 },
  ],
};

/**
 * Seconds into the mix (it loops). state is null (follow the shared clock) or
 * { base, startedAt, paused }: the mix was at `base` seconds at `startedAt` and has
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
