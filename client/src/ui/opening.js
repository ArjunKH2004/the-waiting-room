// The opening: before the arrival screen, a short letter types itself out over a moving
// Starry Night. Press any key (or tap) to begin; "skip" or Esc shows it all at once;
// "come on in" fades the letter away; the sky stays behind the arrival menu (#intro) until closeOpening().
import { assetUrl } from '../api.js';

const LETTER = [
  'hey.',
  'may i ask you something?',
  "have you ever felt like you've been waiting for life to move forward?",
  'i have.',
  "i've been waiting for things. some for longer than i'd like to admit. some never really came to an end, some never got an answer, and some are still somewhere in between.",
  "it's a strange feeling, carrying so many unfinished things with you. not quite moving on, not quite holding on. just waiting, and waiting, and waiting.",
  'i suppose i wanted to make a little space for that feeling.',
  "somewhere you don't have to be in a hurry. somewhere you can sit with your thoughts, meet a stranger, share a coffee, leave a few words behind, or simply watch the sky change.",
  'no destinations. no deadlines. nothing to catch up with.',
  "maybe waiting feels a little different when you're not doing it alone.",
  { text: 'come on in.', cls: 'op-last' },
  { text: '- savyasachi', cls: 'op-sign' },
];
const SOUND_KEY = 'wr.letterSound';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ typewriter sound
// Tiny synthesised key clicks (no audio files): a short filtered noise tap per letter, a
// softer thump for spaces, and a low knock when a paragraph ends.
function typewriterSound() {
  let ctx = null, noise = null;
  let on = true; try { on = localStorage.getItem(SOUND_KEY) !== 'off'; } catch {}
  const ensure = () => {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC();
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    return ctx;
  };
  const tap = (freq, gain, len = 0.03) => {
    if (!on || !ensure()) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.4;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(ctx.destination); src.start(t); src.stop(t + len + 0.01);
  };
  return {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch {} return on; },
    wake() { if (on) ensure(); if (ctx?.state === 'suspended') ctx.resume(); },
    key(ch) { if (ch === ' ') tap(700, 0.05, 0.025); else tap(1900 + Math.random() * 1400, 0.07 + Math.random() * 0.04); },
    end() { tap(240, 0.12, 0.09); },
    close() { ctx?.close?.(); },
  };
}

/** Into the lounge: the starry sky fades out and the 3D view starts drawing again. */
export function closeOpening() {
  document.body.classList.remove('opening-on', 'sky-menu');
  const root = document.getElementById('opening');
  if (!root) return;
  root.classList.add('leaving');
  root.querySelector('.op-sky')?.pause();
  setTimeout(() => root.remove(), 1000);
}

/** Show the opening; resolves once the visitor has come in (or right away if it can't run). */
export function runOpening() {
  const root = document.getElementById('opening');
  if (!root) return Promise.resolve();
  return new Promise((resolve) => {
    const snd = typewriterSound();
    // ---- background: the painted night sky, moving
    const sky = root.querySelector('.op-sky');
    const webm = sky.canPlayType('video/webm; codecs="vp9"');
    const still = assetUrl('/sky/starry-night-still.jpg');
    sky.poster = still; root.style.backgroundImage = `url("${still}")`; // shown until the video plays
    sky.src = assetUrl(webm ? '/sky/starry-night-loop.webm' : '/sky/starry-night-loop.mp4');
    sky.muted = true; sky.loop = true; sky.playsInline = true;
    if (!reduceMotion()) sky.play().catch(() => {});
    sky.addEventListener('playing', () => root.classList.add('sky-on'), { once: true });

    // ---- the Waiting Room logo, borrowed from the arrival screen (ids renamed so its
    // clip paths still work while that screen is hidden)
    const logo = document.querySelector('#intro .logo');
    if (logo) {
      root.querySelector('.op-logo').innerHTML = logo.outerHTML.replace(/_intro\b/g, '_open');
      root.querySelector('.op-brand').innerHTML = logo.outerHTML.replace(/_intro\b/g, '_brand'); // the same mark, small, top left
    }
    // Nothing of the lounge shows while the letter covers the screen, so its 3D view pauses
    // until the visitor comes in (app.js checks this class each frame).
    document.body.classList.add('opening-on');

    const letter = root.querySelector('.op-letter');
    const start = root.querySelector('.op-start');
    const skipBtn = root.querySelector('.op-skip');
    const enterBtn = root.querySelector('.op-enter');
    const soundBtn = root.querySelector('.op-sound');
    const touch = matchMedia('(pointer: coarse)').matches;
    root.querySelector('.op-press').textContent = touch ? 'tap anywhere to begin' : 'press any key to begin';
    const soundLabel = () => { soundBtn.textContent = snd.on ? 'typewriter sound: on' : 'typewriter sound: off'; soundBtn.setAttribute('aria-pressed', String(snd.on)); };
    soundLabel();

    let stage = 'start', timer = 0, para = 0, char = 0, cur = null, hurry = false;
    const paras = LETTER.map((p) => (typeof p === 'string' ? { text: p } : p));

    const caret = el('span', 'op-caret'); caret.setAttribute('aria-hidden', 'true');
    // Keep the line being typed in view: once it passes ~70% of the way down, glide the
    // letter up so it sits nearer the middle again.
    let glideUntil = 0;
    function follow() {
      const now = performance.now();
      if (now < glideUntil) return;
      const box = letter.getBoundingClientRect(), at = caret.getBoundingClientRect().bottom;
      if (at < box.top + box.height * 0.7) return;
      const smooth = !reduceMotion();
      letter.scrollTo({ top: letter.scrollTop + at - (box.top + box.height * 0.55), behavior: smooth ? 'smooth' : 'auto' });
      glideUntil = now + (smooth ? 600 : 0);
    }
    function nextParagraph() {
      if (cur) { cur.classList.add('done'); snd.end(); }
      if (para >= paras.length) return finish();
      const p = paras[para];
      cur = el('p', 'op-p' + (p.cls ? ' ' + p.cls : ''));
      cur.append(el('span', 'op-t'), caret);
      letter.append(cur);
      char = 0; hurry = false;
      follow();
      timer = setTimeout(type, para === 0 ? 500 : 0);
    }
    function type() {
      const p = paras[para], t = p.text;
      if (hurry) { cur.firstChild.textContent = t; char = t.length; }
      if (char < t.length) {
        const ch = t[char++];
        cur.firstChild.firstChild ? cur.firstChild.firstChild.appendData(ch) : (cur.firstChild.textContent = ch);
        snd.key(ch);
        follow();
        const prev = t[char - 2];
        // a little human rhythm: quick letters, a breath at commas, longer at full stops
        let wait = 28 + Math.random() * 30;
        if (ch === ',') wait += 160; else if (/[.?]/.test(ch) && t[char] === ' ') wait += 380; else if (ch === ' ' && prev === '.') wait += 40;
        timer = setTimeout(type, wait);
        return;
      }
      follow();
      para++;
      const pause = paras[para]?.cls === 'op-sign' ? 700 : /\?$/.test(t) ? 1500 : t.length < 20 ? 1100 : 850;
      timer = setTimeout(nextParagraph, hurry ? 250 : pause);
    }
    function finish(jump = false) {
      clearTimeout(timer);
      stage = 'done';
      letter.querySelectorAll('.op-p').forEach((p) => p.classList.add('done'));
      letter.querySelector('.op-last')?.classList.remove('done');
      caret.remove();
      skipBtn.hidden = true;
      letter.append(enterBtn); // the way in, right under the signature
      enterBtn.hidden = false;
      requestAnimationFrame(() => { enterBtn.classList.add('show'); letter.scrollTo({ top: letter.scrollHeight, behavior: jump || reduceMotion() ? 'auto' : 'smooth' }); });
      enterBtn.focus({ preventScroll: true });
      try { localStorage.setItem('wr.letterRead', '1'); } catch {}
    }
    function skip() {
      if (stage === 'start') begin();
      clearTimeout(timer);
      letter.replaceChildren(...paras.map((p) => el('p', 'op-p done' + (p.cls ? ' ' + p.cls : ''), p.text)));
      finish(true); // skipped: straight to the end
    }
    function begin() {
      if (stage !== 'start') return;
      stage = 'letter';
      snd.wake();
      root.classList.add('reading');
      start.setAttribute('aria-hidden', 'true');
      timer = setTimeout(nextParagraph, 900);
    }
    function comeIn() {
      if (stage === 'gone') return;
      stage = 'gone';
      clearTimeout(timer);
      // The letter fades; the sky stays on as the backdrop of the arrival menu (and the
      // character editor) until the visitor walks into the lounge: see closeOpening().
      root.classList.add('menu');
      document.body.classList.add('sky-menu');
      off();
      root.querySelectorAll('button').forEach((b) => { b.tabIndex = -1; });
      setTimeout(() => snd.close(), 1000);
      resolve();
    }

    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target === soundBtn || e.target === skipBtn || e.target === enterBtn) { if (e.key === 'Enter' || e.key === ' ') return; }
      if (stage === 'start') { e.preventDefault(); begin(); return; }
      if (stage === 'letter') {
        if (e.key === 'Escape') { e.preventDefault(); skip(); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hurry = true; }
        return;
      }
      if (stage === 'done' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); comeIn(); }
    };
    const onPointer = (e) => {
      if (e.target.closest('button')) return;
      if (stage === 'start') begin();
      else if (stage === 'letter') hurry = true; // tap to finish the paragraph being typed
    };
    const off = () => { removeEventListener('keydown', onKey, true); root.removeEventListener('pointerdown', onPointer); };
    addEventListener('keydown', onKey, true);
    root.addEventListener('pointerdown', onPointer);
    skipBtn.onclick = (e) => { e.stopPropagation(); skip(); };
    enterBtn.onclick = (e) => { e.stopPropagation(); comeIn(); };
    soundBtn.onclick = (e) => { e.stopPropagation(); snd.toggle(); if (snd.on) snd.wake(); soundLabel(); };
  });
}
