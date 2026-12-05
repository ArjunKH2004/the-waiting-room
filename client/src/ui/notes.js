// Notes left behind: the paper card you read when you find a note tucked into your seat, and
// the one you write your own on. Text is always set with textContent, never as HTML.
import { NOTE } from '../../../shared/config.js';

export function createNotesUi({ onSend, onReport, onTakeBack }) {
  let el = null, mode = null, note = null;

  function close() {
    if (el) { const e = el; e.classList.add('gone'); setTimeout(() => e.remove(), 300); }
    el = null; mode = null; note = null;
  }
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const button = (key, label, fn, cls = '') => {
    const b = mk('button', 'coop-btn ' + cls); b.type = 'button';
    if (key) b.append(mk('kbd', '', key));
    b.append(document.createTextNode(label));
    b.onclick = (e) => { e.stopPropagation(); fn(); };
    return b;
  };
  function card(cls) {
    close();
    el = mk('div', 'note-card ' + cls); el.setAttribute('role', 'dialog');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.getElementById('hud').append(el);
    document.exitPointerLock?.();
    return el;
  }

  return {
    get open() { return mode != null; },
    get mode() { return mode; },
    get noteId() { return note?.id ?? null; },
    /** Show a note found in your seat. */
    read(n) {
      const c = card('reading'); mode = 'read'; note = n;
      c.append(mk('div', 'note-kicker', n.mine ? 'Your note, still tucked into this seat' : 'Someone left a note tucked into this seat'));
      const paper = mk('div', 'note-paper');
      paper.append(mk('p', 'note-body', n.body), mk('p', 'note-sign', `${n.name === 'ANONYMOUS' ? 'Anonymous' : n.name} · ${n.date}`));
      c.append(paper);
      const row = mk('div', 'coop-row');
      row.append(button('Esc', 'Tuck it back', close, 'yes'));
      if (n.mine) row.append(button('', 'Take it back', () => { close(); onTakeBack(n); }, 'quiet'));
      else row.append(button('', 'Report', () => { close(); onReport(n); }, 'quiet'));
      c.append(row);
    },
    /** Write a note to leave in this seat. */
    write({ name }) {
      const c = card('writing'); mode = 'write';
      c.append(mk('div', 'note-kicker', 'Leave a note in this seat for whoever sits here next'));
      const paper = mk('div', 'note-paper');
      const ta = mk('textarea', 'note-input'); ta.maxLength = NOTE.max; ta.rows = 4;
      ta.placeholder = 'A thought, a wish for their journey, something you noticed…';
      const count = mk('div', 'note-count', `0 / ${NOTE.max}`);
      paper.append(ta, count);
      const sign = mk('label', 'note-signas');
      const cb = mk('input'); cb.type = 'checkbox'; cb.checked = true;
      sign.append(cb, mk('span', '', `Sign it with my name (${name || 'Visitor'})`));
      const err = mk('p', 'note-error'); err.setAttribute('role', 'alert');
      const row = mk('div', 'coop-row');
      const send = () => {
        const text = ta.value.replace(/\s+/g, ' ').trim();
        if (!text) { err.textContent = 'Write something first.'; return; }
        err.textContent = ''; sendBtn.disabled = true;
        onSend(text, !cb.checked);
      };
      const sendBtn = button('Enter', 'Tuck it in', send, 'yes');
      row.append(sendBtn, button('Esc', 'Never mind', close, 'quiet'));
      c.append(paper, sign, err, row);
      ta.addEventListener('input', () => { count.textContent = `${Array.from(ta.value).length} / ${NOTE.max}`; });
      ta.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      });
      this.failed = (text) => { if (mode !== 'write') return; err.textContent = text; sendBtn.disabled = false; ta.focus(); };
      ta.focus(); setTimeout(() => ta.focus(), 30);
      this.focus = () => ta.focus();
    },
    failed() {},
    focus() {},
    /** A key press while the reading card is up. */
    key(k) {
      if (mode === 'read' && (k === 'escape' || k === 'n' || k === 'e')) { close(); return true; }
      return false;
    },
    close,
  };
}
