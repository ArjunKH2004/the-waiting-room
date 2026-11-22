// Two-person actions: the little card for picking one (handshake, high five...) to offer
// someone, and the card that asks you whether to accept someone else's offer.
import { COOP } from '../../../shared/config.js';

const KINDS = Object.keys(COOP);

export function createCoopUi({ onPick, onAnswer }) {
  let el = null, mode = null, timer = 0, tick = 0;

  function close() {
    clearTimeout(timer); clearInterval(tick);
    if (el) { const e = el; e.classList.add('gone'); setTimeout(() => e.remove(), 300); }
    el = null; mode = null;
  }
  function card(title) {
    close();
    el = document.createElement('div'); el.className = 'coop-card'; el.setAttribute('role', 'dialog');
    const h = document.createElement('div'); h.className = 'coop-title'; h.textContent = title;
    el.append(h);
    document.getElementById('hud').append(el);
    return el;
  }
  const button = (key, label, fn, cls = '') => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'coop-btn ' + cls;
    const k = document.createElement('kbd'); k.textContent = key;
    b.append(k, document.createTextNode(label));
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    return b;
  };

  return {
    get open() { return mode != null; },
    /** Pick something to do with `name`. */
    choose(name) {
      const c = card(`Do something with ${name}`);
      mode = 'choose';
      const row = document.createElement('div'); row.className = 'coop-row';
      KINDS.forEach((k, i) => row.append(button(String(i + 1), COOP[k].label, () => { close(); onPick(k); })));
      const x = button('Esc', 'Never mind', close, 'quiet');
      c.append(row, x);
      timer = setTimeout(close, 12_000);
    },
    /** `name` offers you `kind`: accept or not (it lapses after a while). */
    ask(name, kind, { from }) {
      const c = card(`${name} ${COOP[kind].ask}`);
      mode = 'ask';
      const answer = (ok) => { close(); onAnswer(from, ok); };
      const row = document.createElement('div'); row.className = 'coop-row';
      row.append(button('Y', 'Accept', () => answer(true), 'yes'), button('N', 'No thanks', () => answer(false), 'quiet'));
      const bar = document.createElement('div'); bar.className = 'coop-timer';
      c.append(row, bar); c.dataset.from = from;
      const t0 = performance.now(), LIFE = 15_000;
      tick = setInterval(() => { bar.style.transform = `scaleX(${Math.max(0, 1 - (performance.now() - t0) / LIFE)})`; }, 100);
      timer = setTimeout(() => answer(false), LIFE);
      this.answer = answer;
    },
    /** A key press while a card is up. Returns true if the card used it. */
    key(k) {
      if (mode === 'choose') {
        const i = Number(k) - 1;
        if (KINDS[i]) { close(); onPick(KINDS[i]); return true; }
        if (k === 'escape') { close(); return true; }
      } else if (mode === 'ask') {
        if (k === 'y') { this.answer(true); return true; }
        if (k === 'n' || k === 'escape') { this.answer(false); return true; }
      }
      return false;
    },
    /** The person who asked left: drop their card. */
    dropFrom(id) { if (mode === 'ask' && el?.dataset.from === id) close(); },
    close,
  };
}
