// Beside the arrival menu: messages earlier visitors left at the kiosk, drifting slowly past
// in two columns (one up, one down). Only messages that passed moderation are shown.
const MAX_CHARS = 240;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function card(m) {
  const body = m.body.length > MAX_CHARS ? m.body.slice(0, MAX_CHARS - 1).trimEnd() + '…' : m.body;
  const c = el('figure', 'in-note');
  c.append(el('blockquote', 'in-body', body), el('figcaption', 'in-sign', `${m.name === 'ANONYMOUS' ? 'Anonymous' : m.name}${m.date ? ' · ' + m.date : ''}`));
  return c;
}

/** Fill the two columns from the /api/messages/board response. */
export function fillIntroNotes(data) {
  const cols = [...document.querySelectorAll('#intro .intro-notes')];
  if (!cols.length || !data) return;
  const seen = new Set(), list = [];
  for (const m of [...(data.messages || []), ...(data.helpful || []), ...(data.latest || [])]) {
    if (m?.status !== 'visible' || !m.body || seen.has(m.serial)) continue;
    seen.add(m.serial); list.push(m);
  }
  if (list.length < 2) return; // too few to make columns worth showing
  cols.forEach((col, i) => {
    const mine = list.filter((_, j) => j % cols.length === i);
    const track = col.querySelector('.in-track');
    // the list twice over, so the drift can loop without a seam
    track.replaceChildren(...mine.map(card), ...mine.map((m) => { const c = card(m); c.setAttribute('aria-hidden', 'true'); return c; }));
    track.style.setProperty('--dur', `${Math.max(40, mine.length * 14)}s`);
    col.hidden = false;
  });
}
