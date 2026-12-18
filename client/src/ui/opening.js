// The opening: before the arrival screen, a short letter types itself out over a moving
// Starry Night. Press any key (or tap) to begin; "skip" or Esc shows it all at once;
// "come on in" fades the letter away; the sky stays behind the arrival menu (#intro) until closeOpening().
import { assetUrl } from '../api.js';

const LETTER = [
  'hey.',
  'can i tell you something?',
  "i think i've spent a lot of my life waiting.",
  "waiting for things to work out, for answers, for certain things to fall into place. some things never did. some are still unresolved. and honestly, i don't always know what to do with all of that.",
  'i guess i wanted to build something around that feeling.',
  "a little place where you can spend some time without having to think about what's next. You can walk around, meet people, have a coffee, leave a message, read what someone else has written, or just sit and do nothing.",
  "there's no particular reason to be here. you don't have to achieve anything or get anywhere.",
  "and hey, don't come alone. call your friends in too. it's probably a little nicer when you have someone to sit with.",
  { text: "if you've got a few minutes to spare, come on in.", cls: 'op-last' },
  { text: '- savyasachi', cls: 'op-sign' },
];
const SOUND_KEY = 'wr.letterSound';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ sound
// All synthesised (no audio files): a short filtered noise tap per letter, a softer thump for
// spaces, a low knock when a paragraph ends, and two ambient swells for the changes of scene:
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
    toLetter() { if (!live()) return; const t = ctx.currentTime; wind(t, 4.2, 0.09, 260, 900); pad(t + 0.2, [110, 164.8, 220], 5, 0.02); },
    toMenu() {
      if (!live()) return; const t = ctx.currentTime;
      wind(t, 3.6, 0.07, 300, 1100); pad(t + 0.6, [130.8, 196, 261.6, 329.6], 5.5, 0.016);
      [659.3, 523.3, 392].forEach((fr, i) => bell(t + 1.0 + i * 0.42, fr, 0.05));
    },
    close() { ctx?.close?.(); },
  };
}

// ------------------------------------------------------------------ menu theme
// Music for the opening, from the first screen until you go into the lounge: it starts on its
// own and fades in (or, where the browser won't play sound before you've touched the page, on
// the first key or tap), and fades out on the way in. The reverb of a big shopping mall is
// baked into the file. It follows the opening's "sound: on/off" switch.
const MENU_VOL = 0.55, MENU_IN = 4, MENU_OUT = 1.6;
let menu = null, menuOn = () => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } };
/** The menu theme again (after leaving the lounge): fades in, unless it's already playing. */
export function startMenuMusic() { if (!menu) menu = menuMusic(menuOn); }
function menuMusic(isOn) {
  const el = new Audio(assetUrl('/sounds/menu-theme.mp3'));
  el.loop = true; el.preload = 'auto'; el.crossOrigin = 'anonymous';
  let ctx = null, gain = null, gone = false, playing = false;
  try { const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); gain = ctx.createGain(); gain.gain.value = 0; ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination); }
  catch { ctx = null; gain = null; el.volume = 0; }
  // ramp the volume to v over sec seconds (with Web Audio; without it, by hand)
  let fadeTimer = 0;
  const ramp = (v, sec) => {
    if (gain) { const t = ctx.currentTime, g = gain.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + sec); return; }
    clearInterval(fadeTimer); const from = el.volume, t0 = performance.now();
    fadeTimer = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / (sec * 1000)); el.volume = from + (v - from) * k; if (k >= 1) clearInterval(fadeTimer); }, 50);
  };
  const tryPlay = () => {
    if (gone || !isOn() || playing) return;
    ctx?.resume?.().catch(() => {});
    el.play().then(() => {
      if (gone || (ctx && ctx.state !== 'running')) return; // still locked: wait for a key or tap
      playing = true; ramp(MENU_VOL, MENU_IN); unhook();
    }).catch(() => {});
  };
  const onGesture = () => tryPlay();
  const unhook = () => { for (const ev of ['pointerdown', 'keydown', 'touchend']) removeEventListener(ev, onGesture, true); };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, onGesture, true);
  ctx?.addEventListener?.('statechange', () => { if (ctx.state === 'running' && !playing && !el.paused) { playing = true; ramp(MENU_VOL, MENU_IN); unhook(); } });
  tryPlay();
  return {
    /** The sound switch changed. */
    sync() { if (gone) return; if (isOn()) { if (playing) ramp(MENU_VOL, 0.8); else tryPlay(); } else if (playing) ramp(0, 0.5); },
    /** Going in: fade out, then let it go. */
    fadeOut(sec = MENU_OUT) {
      if (gone) return; gone = true; unhook();
      if (!playing) { el.pause(); ctx?.close?.(); return; }
      ramp(0, sec);
      setTimeout(() => { el.pause(); el.removeAttribute('src'); el.load(); ctx?.close?.(); }, sec * 1000 + 200);
    },
  };
}
/** Fade the menu theme out (on the way into the lounge). */
export function fadeOutMenuMusic(sec) { menu?.fadeOut(sec); menu = null; }

/** Into the lounge: the starry sky fades out and the 3D view starts drawing again. */
export function closeOpening() {
  fadeOutMenuMusic();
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
    menuOn = () => snd.on;
    menu = menuMusic(menuOn);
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
    // Product Hunt's live badge (its upvote count updates); if their server can't be reached, leave no broken image
    const phImg = root.querySelector('.op-ph img');
    if (phImg) {
      const hidePh = () => { phImg.closest('.op-ph').hidden = true; };
      if (phImg.complete && !phImg.naturalWidth) hidePh(); else phImg.addEventListener('error', hidePh, { once: true });
    }
    root.querySelector('.op-press').textContent = touch ? 'tap anywhere to begin' : 'press any key to begin';
    const soundLabel = () => { soundBtn.textContent = snd.on ? 'sound: on' : 'sound: off'; soundBtn.setAttribute('aria-pressed', String(snd.on)); };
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
      if (e.key === 'Tab') return; // moving focus (to the Product Hunt badge, say) isn't a key to begin
      if (e.target.closest?.('.op-ph') && e.key === 'Enter') return; // let the badge link open
      if (stage === 'start') { e.preventDefault(); begin(); return; }
      if (stage === 'letter') {
        if (e.key === 'Escape') { e.preventDefault(); skip(); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hurry = true; }
        return;
      }
      if (stage === 'done' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); comeIn(); }
    };
    const onPointer = (e) => {
      if (e.target.closest('button, a')) return; // buttons and the Product Hunt badge do their own thing
      if (stage === 'start') begin();
      else if (stage === 'letter') hurry = true; // tap to finish the paragraph being typed
    };
    const off = () => { removeEventListener('keydown', onKey, true); root.removeEventListener('pointerdown', onPointer); };
    addEventListener('keydown', onKey, true);
    root.addEventListener('pointerdown', onPointer);
    skipBtn.onclick = (e) => { e.stopPropagation(); skip(); };
    enterBtn.onclick = (e) => { e.stopPropagation(); comeIn(); };
    soundBtn.onclick = (e) => { e.stopPropagation(); snd.toggle(); if (snd.on) snd.wake(); soundLabel(); menu?.sync(); };
  });
}
