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

// ------------------------------------------------------------------ sound
// The keys are real typewriter strikes (public/sfx/typewriter.wav: twelve key strikes and four
// heavier ones, cut from CC0 recordings by Cassie-OrbitGames on OpenGameArt). A new line - when
// the text wraps, or a paragraph ends - is a carriage return: the margin bell, the carriage
// ratcheting back and a heavy clank. Until the strikes load, letters are a filtered noise tap.
// The scene changes are synthesised:
// night air and a low open chord as the letter begins, and air, a warm chord and three soft
// bells as the letter gives way to the arrival screen.
function typewriterSound() {
  let ctx = null, noise = null, air = null, space = null;
  let on = true; try { on = localStorage.getItem(SOUND_KEY) !== 'off'; } catch {}
  const ensure = () => {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC();
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    air = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const a = air.getChannelData(0); let last = 0;
    for (let i = 0; i < a.length; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; a[i] = last * 3.5; } // soft brown noise
    // a little room: a filtered echo the swells pass through
    const delay = ctx.createDelay(1), fb = ctx.createGain(), damp = ctx.createBiquadFilter(), wet = ctx.createGain();
    delay.delayTime.value = 0.31; fb.gain.value = 0.42; damp.type = 'lowpass'; damp.frequency.value = 2200; wet.gain.value = 0.55;
    space = ctx.createGain();
    space.connect(ctx.destination); space.connect(delay); delay.connect(damp).connect(fb).connect(delay); damp.connect(wet).connect(ctx.destination);
    return ctx;
  };
  const live = () => { if (!on || !ensure()) return false; if (ctx.state === 'suspended') ctx.resume(); return true; };
  // a breath of wind: noise through a band that opens and closes
  const wind = (t, dur, peak, lo, hi) => {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = air; src.loop = true; f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(lo, t); f.frequency.exponentialRampToValueAtTime(hi, t + dur * 0.45); f.frequency.exponentialRampToValueAtTime(lo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(space); src.start(t); src.stop(t + dur + 0.05);
  };
  // a soft chord that swells and fades (two slightly detuned sines per note)
  const pad = (t, freqs, dur, peak) => {
    for (const fr of freqs) for (const det of [-4, 4]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = fr; o.detune.value = det;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(space); o.start(t); o.stop(t + dur + 0.05);
    }
  };
  const bell = (t, fr, peak) => {
    for (const [mul, k] of [[1, 1], [2.76, 0.25], [5.4, 0.08]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = fr * mul;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak * k, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6 / mul);
      o.connect(g).connect(space); o.start(t); o.stop(t + 2.7);
    }
  };
  // ---- the recorded strikes: one sprite, 0.12 s a slot; slots 0-11 keys, 12-15 heavy
  const SLOT = 0.12, KEYS = 12, HEAVY = [12, 13, 14, 15];
  let strikes = null, keyBus = null, lastKey = -1;
  const loadStrikes = () => {
    if (strikes !== null) return; strikes = false;
    // a typewriter's body: a little warmth, the phone recording's fizz taken off the top
    keyBus = ctx.createBiquadFilter(); keyBus.type = 'lowpass'; keyBus.frequency.value = 6500;
    const body = ctx.createBiquadFilter(); body.type = 'lowshelf'; body.frequency.value = 260; body.gain.value = 5;
    keyBus.connect(body).connect(ctx.destination);
    fetch(assetUrl('/sfx/typewriter.wav')).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { strikes = buf; }).catch(() => {});
  };
  const strike = (slot, t, gain, rate = 1, dest = keyBus) => {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = strikes; src.playbackRate.value = rate; g.gain.value = gain;
    src.connect(g).connect(dest); src.start(t, slot * SLOT, SLOT / rate);
  };
  // the carriage return: bell, the carriage running back (a ratchet of small clicks and a
  // slide), then the clank as it hits the stop and the platen turns up a line
  const carriageReturn = () => {
    if (!live()) return;
    const t = ctx.currentTime;
    for (const [mul, k] of [[1, 1], [2.71, 0.3], [5.2, 0.1]]) { // the margin bell: small, bright
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 2380 * mul;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * k, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1 / mul);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 1.2);
    }
    const run = 0.34, t0 = t + 0.1;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); // the slide
    src.buffer = noise; src.loop = true; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.9;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t0 + run);
    src.connect(f).connect(g).connect(ctx.destination); src.start(t0); src.stop(t0 + run + 0.02);
    for (let i = 0; i < 11; i++) { // the ratchet, speeding up as the carriage flies back
      const ti = t0 + run * Math.pow(i / 11, 0.75);
      if (strikes) strike(i % KEYS, ti, 0.06 + i * 0.006, 1.9 + Math.random() * 0.3);
      else tap(2600, 0.03, 0.012);
    }
    const tc = t0 + run + 0.02; // the clank
    if (strikes) { strike(HEAVY[0], tc, 0.85, 0.72); strike(HEAVY[2], tc + 0.012, 0.5, 0.9); }
    const o = ctx.createOscillator(), og = ctx.createGain(); // and the thud of it in the desk
    o.frequency.setValueAtTime(140, tc); o.frequency.exponentialRampToValueAtTime(60, tc + 0.12);
    og.gain.setValueAtTime(0.0001, tc); og.gain.exponentialRampToValueAtTime(0.22, tc + 0.005); og.gain.exponentialRampToValueAtTime(0.0001, tc + 0.16);
    o.connect(og).connect(ctx.destination); o.start(tc); o.stop(tc + 0.2);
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
    wake() { if (on && ensure()) loadStrikes(); if (ctx?.state === 'suspended') ctx.resume(); },
    key(ch) {
      if (!live()) return;
      loadStrikes();
      if (!strikes) { if (ch === ' ') tap(700, 0.05, 0.025); else tap(1900 + Math.random() * 1400, 0.07 + Math.random() * 0.04); return; }
      const t = ctx.currentTime;
      if (ch === ' ') { strike(HEAVY[1 + Math.floor(Math.random() * 3)], t, 0.22, 1.15 + Math.random() * 0.1); return; } // the space bar: a duller thump
      let k; do k = Math.floor(Math.random() * KEYS); while (k === lastKey); lastKey = k; // never the same strike twice running
      strike(k, t, (/[A-Z.,!?]/.test(ch) ? 0.5 : 0.38) + Math.random() * 0.1, 0.94 + Math.random() * 0.12);
    },
    /** a new line: the carriage goes back */
    newLine() { carriageReturn(); },
    end() { carriageReturn(); },
    toLetter() { if (!live()) return; const t = ctx.currentTime; wind(t, 4.2, 0.09, 260, 900); pad(t + 0.2, [110, 164.8, 220], 5, 0.02); },
    toMenu() {
      if (!live()) return; const t = ctx.currentTime;
      wind(t, 3.6, 0.07, 300, 1100); pad(t + 0.6, [130.8, 196, 261.6, 329.6], 5.5, 0.016);
      [659.3, 523.3, 392].forEach((fr, i) => bell(t + 1.0 + i * 0.42, fr, 0.05));
    },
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

/**
 * The same starry sky behind a full-screen page (the goodbye screen): the still at once, the
 * moving sky once it plays, and the 3D lounge stops drawing underneath. Returns a function that
 * takes it away again.
 */
export function skyBackdrop(section) {
  const sky = section.querySelector('.op-sky');
  section.style.backgroundImage = `url("${assetUrl('/sky/starry-night-still.jpg')}")`;
  document.body.classList.add('opening-on');
  if (sky && !reduceMotion()) {
    if (!sky.getAttribute('src')) {
      sky.crossOrigin = 'anonymous';
      sky.src = assetUrl(sky.canPlayType('video/webm; codecs="vp9"') ? '/sky/starry-night-loop.webm' : '/sky/starry-night-loop.mp4');
      sky.addEventListener('playing', () => section.classList.add('sky-on'), { once: true });
    }
    sky.play().catch(() => {});
  }
  section.classList.remove('sky-in'); void section.offsetWidth; section.classList.add('sky-in');
  return () => { sky?.pause(); document.body.classList.remove('opening-on'); };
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
    sky.crossOrigin = 'anonymous'; // same request as the lounge sky's copy, so it can come from cache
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
    const soundLabel = () => { soundBtn.textContent = snd.on ? 'sound: on' : 'sound: off'; soundBtn.setAttribute('aria-pressed', String(snd.on)); };
    soundLabel();

    let stage = 'start', timer = 0, para = 0, char = 0, cur = null, hurry = false, lineTop = null;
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
      char = 0; hurry = false; lineTop = null;
      follow();
      timer = setTimeout(type, para === 0 ? 500 : 620); // after a paragraph, wait for the carriage to come back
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
        // the text just wrapped onto a new line: the carriage goes back, and typing waits for it
        const top = caret.offsetTop;
        if (lineTop !== null && top > lineTop + 4 && !hurry) { snd.newLine(); wait += 560; }
        lineTop = top;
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
      if (stage === 'start') begin(true);
      clearTimeout(timer);
      letter.replaceChildren(...paras.map((p) => el('p', 'op-p done' + (p.cls ? ' ' + p.cls : ''), p.text)));
      finish(true); // skipped: straight to the end
    }
    // A change of scene: fade to black, swap what is behind it, stay black a moment (1.5 s),
    // then lift the black; `lifted` runs as the next scene starts to show.
    const BLACK_HOLD = 1500;
    function throughBlack(swap, lifted = () => {}) {
      const black = el('div', 'op-black'); black.setAttribute('aria-hidden', 'true');
      document.body.append(black);
      const still = reduceMotion();
      requestAnimationFrame(() => requestAnimationFrame(() => black.classList.add('on')));
      setTimeout(() => {
        swap();
        setTimeout(() => {
          black.classList.remove('on');
          lifted();
          setTimeout(() => black.remove(), 1600);
        }, still ? 0 : BLACK_HOLD);
      }, still ? 0 : 1100);
    }
    function begin(instant = false) {
      if (stage !== 'start') return;
      stage = 'letter';
      snd.wake();
      snd.toLetter();
      const toLetter = () => { root.classList.add('reading'); start.setAttribute('aria-hidden', 'true'); };
      if (instant) { toLetter(); return; } // "skip" from the start screen: straight to the whole letter
      // through black to the letter; the typing starts once the black has lifted
      throughBlack(toLetter, () => { if (stage === 'letter' && !cur) timer = setTimeout(nextParagraph, 1400); });
    }
    function comeIn() {
      if (stage === 'gone') return;
      stage = 'gone';
      clearTimeout(timer);
      off();
      snd.toMenu();
      // Fade to black; behind it the letter goes and the arrival menu takes its place, then
      // the black lifts on the starry sky and the menu fades in. The sky stays on as the
      // backdrop of the menu (and the character editor) until closeOpening().
      throughBlack(() => {
        root.classList.add('menu');
        document.body.classList.add('sky-menu');
        root.querySelectorAll('button').forEach((b) => { b.tabIndex = -1; });
        resolve();
      }, () => {
        // the menu fades in as the black lifts
        document.body.classList.add('menu-in');
        setTimeout(() => document.body.classList.remove('menu-in'), 2600);
      });
      setTimeout(() => snd.close(), 9000); // let the bells ring out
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
