// Reload open pages after a new deploy. Every minute (and whenever the tab comes back into
// view) we fetch version.json; if its build id differs from the one this page was built with,
// we reload - but only at a calm moment: not while typing, in a menu or dialog, or seated at
// a board game or the piano. A short note tells people what is happening.
import { assetUrl } from './api.js';

/* global __BUILD_ID__ */
const BUILD = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';

export function watchForUpdates({ isBusy = () => false, notice = () => {}, net = null } = {}) {
  if (BUILD === 'dev') return; // the dev server reloads on its own
  let pending = false, told = false;
  async function check() {
    if (pending) return tryReload();
    try {
      const r = await fetch(assetUrl('version.json') + `?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return;
      const { build } = await r.json();
      if (build && build !== BUILD) { pending = true; tryReload(); }
    } catch {}
  }
  function tryReload() {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
    if (typing || document.querySelector('dialog[open]') || isBusy()) {
      if (!told) { told = true; notice('The lounge has been updated - your page will refresh in a moment.'); }
      return;
    }
    notice('The lounge has been updated - refreshing…');
    window.__reloadingForUpdate = true; // no "leave site?" prompt for an update
    setTimeout(() => location.reload(), 1500);
  }
  setInterval(check, 60_000);
  setInterval(() => { if (pending) tryReload(); }, 5_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  // A deploy restarts the game server: everyone reconnects. Check straight away then, and again
  // a little later (the site's own files can finish publishing a minute after the server).
  let wasDown = false;
  net?.addEventListener('status', (e) => {
    if (e.detail === 'reconnecting') wasDown = true;
    if (e.detail === 'connected' && wasDown) { wasDown = false; check(); setTimeout(check, 30_000); setTimeout(check, 90_000); }
  });
}
