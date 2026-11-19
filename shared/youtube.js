// Pull a YouTube video id (and start time) out of whatever link someone pastes:
// youtube.com/watch?v=, youtu.be/, /shorts/, /live/, /embed/, m. and music. hosts, &t=1m30s.
export function parseYouTube(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim().slice(0, 500);
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return { id: text, start: 0 };
  let u;
  try { u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else { const m = /^\/(shorts|live|embed|v)\/([^/?#]+)/.exec(u.pathname); if (m) id = m[2]; }
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  return { id, start: parseStart(u.searchParams.get('t') || u.searchParams.get('start')) };
}

function parseStart(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Math.min(Number(t), 86400);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  return m ? Math.min((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0), 86400) : 0;
}
