// In-world overlay: clock, presence count, prompts, captions, chat.
const $ = (id) => document.getElementById(id);

export function createHud({ onChat }) {
  const hud = $('hud');
  let captionTimer = 0, noticeTimer = 0;
  const handlers = {};

  $('chat-form').onsubmit = (e) => {
    e.preventDefault();
    const v = $('chat-input').value.trim();
    if (v) onChat(v);
    $('chat-input').value = '';
    $('chat-input').blur();
  };
  $('chat-input').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('chat-input').value = ''; $('chat-input').blur(); } e.stopPropagation(); });

  function chatLine(who, text, system = false) {
    const li = document.createElement('li');
    if (system) li.className = 'system';
    if (who) { const b = document.createElement('b'); b.textContent = who; li.append(b); }
    li.append(document.createTextNode(text));
    const log = $('chat-log'); log.append(li);
    while (log.children.length > 30) log.firstElementChild.remove();
    setTimeout(() => li.classList.add('old'), 25_000);
  }

  // ---- C: speech bubble input that follows your character's head
  const bubble = $('say-bubble'), sayInput = $('say-input'), sayCount = $('say-count');
  let onDraft = null;
  let relock = false;
  const closeBubble = (keep = true) => {
    if (bubble.hidden) return;
    // Finished: the text stays above your head for a few seconds. Erased (Esc): gone.
    onDraft?.(keep ? sayInput.value.trim() : '', true);
    bubble.hidden = true; sayInput.value = ''; onDraft = null; sayInput.blur();
    // Go back to mouse-look if it was on before the bubble opened (works after Enter;
    // browsers may refuse after Esc, then a click resumes it).
    if (relock) { relock = false; const c = $('scene'); try { c.requestPointerLock()?.catch?.(() => {}); } catch {} }
  };
  sayInput.addEventListener('input', () => {
    const n = Array.from(sayInput.value).length;
    sayCount.textContent = `${n}/52`; sayCount.classList.toggle('full', n >= 52);
    onDraft?.(sayInput.value); // live: others see it as you type
  });
  sayInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); closeBubble(true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeBubble(false); }
  });
  sayInput.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== sayInput) closeBubble(); }, 0));

  return {
    handlers,
    openBubble(draft) {
      // Free the mouse while typing: with pointer lock on, the browser swallows Esc
      // (it only releases the mouse), so Esc could not close the bubble.
      relock = document.pointerLockElement != null;
      if (relock) document.exitPointerLock();
      onDraft = draft || null; bubble.hidden = false; sayInput.value = ''; sayCount.textContent = '0/52'; sayCount.classList.remove('full'); sayInput.focus(); },
    get bubbleOpen() { return !bubble.hidden; },
    placeBubble(x, y) { bubble.style.left = `${Math.round(x)}px`; bubble.style.top = `${Math.round(y)}px`; },
    show() { hud.hidden = false; this.pointerLock(document.pointerLockElement != null); },
    pointerLock(on) {
      $('crosshair').hidden = !on;
    },
    hide() { hud.hidden = true; },
    time(t) { $('hud-time').textContent = t; },
    setCounts(lounge, total, loungeId) {
      if (loungeId) this.loungeId = loungeId;
      const others = lounge - 1;
      let text = others <= 0 ? 'no one else is here right now' : others === 1 ? '1 other person is waiting here' : `${others} other people are waiting here`;
      if (total > lounge) text += ` · ${total} in all lounges`;
      $('hud-people').textContent = text;
    },
    connection(s) {
      const map = { connecting: 'Connecting…', reconnecting: 'Connection lost - trying again…', replaced: 'You opened the lounge in another tab.', closed: '' , connected: '' };
      $('hud-conn').textContent = map[s] ?? '';
    },
    prompt(label) {
      const p = $('prompt');
      if (!label) { p.hidden = true; return; }
      if (p.dataset.label !== label) { p.replaceChildren(Object.assign(document.createElement('kbd'), { textContent: 'E' }), document.createTextNode(label)); p.dataset.label = label; }
      p.hidden = false;
    },
    caption(text) {
      const c = $('caption'); c.textContent = text; c.hidden = false; c.style.opacity = 1;
      clearTimeout(captionTimer);
      captionTimer = setTimeout(() => { c.style.opacity = 0; setTimeout(() => { c.hidden = true; }, 1000); }, 7000 + text.length * 60);
    },
    notice(text) { chatLine(null, text, true); clearTimeout(noticeTimer); },
    chatLine: (who, text) => chatLine(who, text),
    focusChat() { $('chat-input').focus(); },
    readBoards({ here = [], history = [] }) {
      chatLine(null, 'In the lounge now:', true);
      for (const p of here) chatLine(null, `${p.name}${p.self ? ' (you)' : ''} - here since ${p.arrived || '?'} - ${String(p.status || '').toLowerCase()}`, true);
      chatLine(null, 'Recently:', true);
      for (const v of history) chatLine(null, `${v.name} - arrived ${v.arrived}${v.left ? `, left ${v.left}` : ', still waiting'}`, true);
    },
    openKiosk: () => handlers.kiosk?.(),
    openLeanBean: () => handlers.leanbean?.(),
    openArchive: (opts) => handlers.archive?.(opts),
    helpfulLive: (serial, count) => handlers.helpfulLive?.(serial, count),
    openPeople: () => handlers.people?.(),
    openHelp: () => handlers.help?.(),
    peopleChanged: () => handlers.peopleChanged?.(),
    archiveLive: (m) => handlers.archiveLive?.(m),
  };
}
