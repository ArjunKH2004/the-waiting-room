// Kiosk (write + preview + submit), archive browser, people list, sound and help.
// All user-generated text is inserted with textContent - never innerHTML.
import { api } from '../api.js';
import { SplitFlap, wrapText } from '../scene/splitflap.js';
import { LIMITS } from '../../../shared/config.js';
import { showPane, isPaneOpen, onPane } from './options.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k) => k != null)); return e; };
const serialLabel = (n) => `No. ${String(n).padStart(6, '0')}`;

export function openDialog(d) { document.exitPointerLock?.(); if (!d.open) d.showModal(); }
for (const [d, btn] of [['credits', 'cr-close'], ['leanbean', 'lb-close']]) {
  $(btn).onclick = () => $(d).close();
}
// Click on the backdrop closes a dialog.
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

// ------------------------------------------------------------------ kiosk
export function setupKiosk({ getName }) {
  const dlg = $('kiosk');
  const views = { write: $('kiosk-write'), preview: $('kiosk-preview'), done: $('kiosk-done') };
  const show = (v) => Object.entries(views).forEach(([k, n]) => { n.hidden = k !== v; });
  let flap = null, raf = 0;
  const msg = $('k-message');
  msg.maxLength = LIMITS.messageMax;
  msg.oninput = () => { $('k-count').textContent = Array.from(msg.value).length; };
  $('k-anon').onchange = () => { $('k-name').disabled = $('k-anon').checked; };

  const payload = () => ({ name: $('k-name').value, anonymous: $('k-anon').checked, message: msg.value, website: $('k-website').value });
  const displayName = () => ($('k-anon').checked || !$('k-name').value.trim() ? 'ANONYMOUS' : $('k-name').value.trim().slice(0, LIMITS.nameMax));

  $('k-preview').onclick = () => {
    const text = msg.value.replace(/\s+/g, ' ').trim();
    if (!text) { $('k-error').textContent = 'Write something first - even a few words.'; return; }
    if (Array.from(text).length > LIMITS.messageMax) { $('k-error').textContent = `Up to ${LIMITS.messageMax} characters, please.`; return; }
    $('k-error').textContent = '';
    show('preview');
    const canvas = $('k-flap');
    flap = new SplitFlap({ cols: 40, rows: 8, cellW: 22, cellH: 36, gap: 2, pad: 10 });
    canvas.width = flap.canvas.width; canvas.height = flap.canvas.height;
    const lines = [`NO. ------`, `FROM ${displayName()}`, '', ...wrapText(text, 40, 5)];
    flap.setLines(lines, ['#c9c2b0', '#f4c430']);
    $('k-preview-text').textContent = lines.join(' ');
    let lastT = performance.now();
    cancelAnimationFrame(raf);
    const tick = () => { const now = performance.now(); flap.update(Math.min(0.25, (now - lastT) / 1000)); lastT = now; canvas.getContext('2d').drawImage(flap.canvas, 0, 0); if (dlg.open) raf = requestAnimationFrame(tick); };
    tick();
  };
  $('k-edit').onclick = () => { cancelAnimationFrame(raf); show('write'); msg.focus(); };
  $('k-submit').onclick = async () => {
    const btn = $('k-submit'); btn.disabled = true; $('k-error2').textContent = '';
    try {
      const { message, held } = await api.submit(payload());
      $('k-receipt').textContent = `${serialLabel(message.serial)}\n${message.date}  ${message.time} ${message.tz}\nFrom ${message.name}\n\n“${message.body}”`;
      $('k-held').hidden = !held;
      msg.value = ''; $('k-count').textContent = '0';
      show('done');
    } catch (e) { $('k-error2').textContent = e.message; }
    finally { btn.disabled = false; }
  };
  dlg.addEventListener('close', () => cancelAnimationFrame(raf));
  return {
    open() {
      show('write'); $('k-error').textContent = '';
      if (!$('k-name').value) $('k-name').value = getName() || '';
      openDialog(dlg); msg.focus();
    },
  };
}

// ------------------------------------------------------------------ archive
export function setupArchive() {
  const list = $('a-list');
  let oldest = null, loading = false, tab = 'latest';
  const VOTED_KEY = 'wr.helpful';
  const voted = new Set((() => { try { return JSON.parse(localStorage.getItem(VOTED_KEY)) || []; } catch { return []; } })());
  const saveVoted = () => { try { localStorage.setItem(VOTED_KEY, JSON.stringify([...voted].slice(-500))); } catch {} };
  const helpfulLabel = (n) => `▲ Upvote${n ? ` · ${n}` : ''}`;

  function item(m) {
    const li = el('li', { id: `msg-${m.serial}` });
    li.dataset.serial = m.serial;
    li.append(el('div', { className: 'a-meta' }, el('span', { className: 'serial', textContent: serialLabel(m.serial) }), el('span', { textContent: `${m.date}  ${m.time} ${m.tz}` })));
    if (m.status === 'visible') {
      li.append(el('p', { className: 'a-body', textContent: m.body }), el('div', { className: 'a-name', textContent: `— ${m.name}` }));
      const hb = el('button', { className: 'a-helpful', type: 'button', textContent: helpfulLabel(m.helpful) });
      hb.dataset.count = m.helpful || 0;
      hb.setAttribute('aria-pressed', String(voted.has(m.serial)));
      hb.title = 'Upvote this message';
      const note = el('span', { className: 'a-helpful-note' });
      hb.onclick = async () => {
        const on = hb.getAttribute('aria-pressed') !== 'true';
        hb.disabled = true; note.textContent = '';
        try {
          const r = await api.setHelpful(m.serial, on);
          if (on) voted.add(m.serial); else voted.delete(m.serial);
          saveVoted();
          hb.setAttribute('aria-pressed', String(on)); hb.dataset.count = r.helpful; hb.textContent = helpfulLabel(r.helpful);
        } catch (e) { note.textContent = e.message; }
        finally { hb.disabled = false; }
      };
      const rb = el('button', { className: 'a-report ghost', textContent: 'Report', type: 'button' });
      rb.onclick = () => {
        rb.hidden = true;
        const input = el('input', { placeholder: 'What is wrong with it? (optional)', maxLength: 300 });
        const send = el('button', { textContent: 'Send report', type: 'submit', className: 'a-report' });
        const form = el('form', { className: 'a-report-form' }, input, send);
        form.onsubmit = async (e) => {
          e.preventDefault(); send.disabled = true;
          try { await api.reportMessage(m.serial, input.value); form.replaceWith(el('p', { className: 'muted', textContent: 'Thank you. A moderator will look at it.' })); }
          catch (err) { send.disabled = false; send.textContent = err.message; }
        };
        li.append(form); input.focus();
      };
      li.append(el('div', { className: 'a-actions' }, hb, rb, note));
    } else {
      li.append(el('p', { className: 'a-withheld', textContent: m.status === 'pending' ? 'Waiting for a moderator.' : 'Withheld by moderation. The number stays.' }));
    }
    return li;
  }
  async function syncVotes(messages) {
    const serials = messages.filter((m) => m.status === 'visible').map((m) => m.serial);
    if (!serials.length) return;
    try {
      const { voted: mine } = await api.voted(serials);
      for (const sNum of serials) { if (mine.includes(sNum)) voted.add(sNum); else voted.delete(sNum); }
      saveVoted();
      for (const sNum of serials) document.querySelector(`#msg-${sNum} .a-helpful`)?.setAttribute('aria-pressed', String(voted.has(sNum)));
    } catch {}
  }
  async function loadMore() {
    if (loading) return; loading = true; $('a-more').disabled = true;
    try {
      if (tab === 'helpful') {
        const { messages } = await api.helpfulList(50);
        for (const m of messages) list.append(item(m));
        if (!messages.length) list.append(el('li', { className: 'muted', textContent: 'Nothing has been upvoted yet.' }));
        $('a-more').hidden = true; $('a-stats').textContent = '';
        syncVotes(messages);
        return;
      }
      const { messages, stats } = await api.messages(oldest, 25);
      for (const m of messages) list.append(item(m));
      if (messages.length) oldest = messages[messages.length - 1].serial;
      $('a-stats').textContent = stats.total ? `${stats.total} message${stats.total === 1 ? '' : 's'} so far` : '';
      $('a-more').hidden = messages.length < 25;
      if (!list.children.length) list.append(el('li', { className: 'muted', textContent: 'No one has left a message yet.' }));
      syncVotes(messages);
    } catch (e) { list.append(el('li', { className: 'error', textContent: e.message })); }
    finally { loading = false; $('a-more').disabled = false; }
  }
  function setTab(t) {
    tab = t;
    for (const b of document.querySelectorAll('.a-tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
    $('a-jump').hidden = t === 'helpful';
    list.replaceChildren(); oldest = null; loadMore();
  }
  for (const b of document.querySelectorAll('.a-tabs [data-tab]')) b.onclick = () => setTab(b.dataset.tab);
  onPane('archive', { show: () => setTab(tab) });
  $('a-more').onclick = loadMore;
  $('a-jump').onsubmit = async (e) => {
    e.preventDefault();
    const n = parseInt($('a-serial').value, 10); if (!n) return;
    const existing = document.getElementById(`msg-${n}`);
    if (existing) { existing.scrollIntoView({ block: 'center' }); existing.classList.add('flash'); return; }
    try {
      const { message } = await api.message(n);
      list.replaceChildren(); oldest = n + 1; await loadMore();
      const li = document.getElementById(`msg-${message.serial}`); li?.scrollIntoView({ block: 'start' }); li?.classList.add('flash');
    } catch (err) { $('a-stats').textContent = err.message; }
  };
  return {
    async open(opts = {}) {
      const wasOpen = isPaneOpen('archive');
      if (opts.tab) tab = opts.tab;
      showPane('archive');           // its show hook loads the list
      if (wasOpen) setTab(tab);
      if (opts.serial) { $('a-serial').value = opts.serial; $('a-jump').requestSubmit(); }
    },
    live(m) {
      if (!isPaneOpen('archive') || tab !== 'latest') return;
      const existing = document.getElementById(`msg-${m.serial}`);
      if (existing) existing.replaceWith(item(m));
      else if (!list.firstElementChild || Number(list.firstElementChild.dataset.serial) < m.serial) {
        if (list.firstElementChild && !list.firstElementChild.dataset.serial) list.firstElementChild.remove();
        const li = item(m); li.classList.add('flash'); list.prepend(li);
      }
    },
    helpfulLive(serial, count) {
      const b = document.querySelector(`#msg-${serial} .a-helpful`);
      if (b) { b.dataset.count = count; b.textContent = helpfulLabel(count); }
    },
  };
}

// ------------------------------------------------------------------ people
export function setupPeople({ getPeople, isMuted, toggleMute, getHistory = () => [] }) {
  function render() {
    const hist = $('p-history'); hist.replaceChildren();
    const visits = getHistory();
    if (!visits.length) hist.append(el('li', { className: 'muted', textContent: 'No one has passed through yet.' }));
    for (const v of visits) {
      hist.append(el('li', {}, el('span', { className: 'who', textContent: v.name }),
        el('span', { className: 'muted', textContent: `arrived ${v.arrived}${v.left ? ` · left ${v.left}` : ' · still waiting'}` })));
    }
    const ul = $('p-list'); ul.replaceChildren();
    const people = getPeople();
    if (!people.length) { ul.append(el('li', { className: 'muted', textContent: 'Only you, for now.' })); return; }
    for (const p of people) {
      const mute = el('button', { type: 'button', textContent: isMuted(p.id) ? 'Unmute' : 'Mute' });
      mute.onclick = () => { toggleMute(p.id); render(); };
      ul.append(el('li', {}, el('span', { className: 'who', textContent: p.name || 'Someone waiting' }), mute));
    }
  }
  onPane('people', { show: render });
  return { open() { showPane('people'); }, refresh() { if (isPaneOpen('people')) render(); } };
}

// ------------------------------------------------------------------ sound + display
export function setupSound(audio, { quality, setQuality, getQuality }) {
  const s = audio.settings;
  const bindRange = (id, key) => { const i = $(id); i.value = s[key]; i.oninput = () => audio.set(key, Number(i.value)); };
  const bindCheck = (id, key) => { const i = $(id); i.checked = !!s[key]; i.onchange = () => audio.set(key, i.checked); };
  bindRange('s-master', 'master'); bindRange('s-ambience', 'ambience'); bindRange('s-effects', 'effects'); bindRange('s-music', 'music');
  bindCheck('s-muted', 'muted'); bindCheck('s-flaps', 'flaps'); bindCheck('s-voice', 'voice');
  $('s-quality').checked = quality; $('s-quality').onchange = () => setQuality($('s-quality').checked);
  const sync = () => { $('s-muted').checked = audio.settings.muted; $('s-quality').checked = getQuality ? getQuality() : $('s-quality').checked; };
  onPane('settings', { show: sync });
  return { open() { showPane('settings'); } };
}

// ------------------------------------------------------------------ LeanBean
export function setupLeanBean({ getMusicTrack, getCup, onCoffee, onTrack, isPaused, onTogglePause, isLightsOff = () => false, onToggleLights = () => {}, MUSIC, formatStamp }) {
  const dlg = $('leanbean');
  const LINES = ['What can I get you?', 'Take a seat, take your time. What will it be?', 'Coffee, or a song for the room?', 'Quiet tonight. Want me to put something on?'];
  return {
    open() {
      $('lb-line').textContent = `"${LINES[Math.floor(Math.random() * LINES.length)]}"`;
      const cup = getCup();
      $('lb-coffee').textContent = cup ? 'Hand back your cup' : 'Get a coffee';
      $('lb-coffee').onclick = () => { dlg.close(); onCoffee(); };
      $('lb-pause').textContent = isPaused() ? 'Resume music' : 'Pause music';
      $('lb-pause').onclick = () => { dlg.close(); onTogglePause(); };
      $('lb-lights').textContent = isLightsOff() ? 'Lights on' : 'Lights off';
      $('lb-lights').onclick = () => { dlg.close(); onToggleLights(); };
      const cur = isPaused() ? -1 : getMusicTrack();
      $('lb-tracks').replaceChildren(...MUSIC.tracks.map((t, i) => {
        const b = el('button', { type: 'button' },
          el('span', { className: 'lb-no', textContent: String(i + 1) }),
          el('span', { className: 'lb-song' }, el('span', { className: 'lb-title', textContent: t.title }), el('span', { className: 'lb-artist', textContent: t.artist || '' })),
          el('span', { className: 'lb-time', textContent: formatStamp(t.duration) }));
        if (i === cur) b.title = 'Playing now';
        b.setAttribute('aria-current', String(i === cur));
        b.onclick = () => { dlg.close(); onTrack(i); };
        return el('li', {}, b);
      }));
      openDialog(dlg);
    },
  };
}
