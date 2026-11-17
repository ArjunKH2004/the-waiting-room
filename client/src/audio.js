
import { apiUrl, assetUrl } from './api.js';
import { MUSIC, musicPosition } from '../../shared/music.js';

const SETTINGS_KEY = 'wr.audio';

export class AudioEngine {
  constructor() {
    const saved = (() => {
      try {
        return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
      } catch {
        return {};
      }
    })();

    this.settings = {
      master: 0.7,
      ambience: 0.2,
      effects: 0.6,
      music: 0.5,
      flaps: true,
      voice: true,
      muted: false,
      ...saved
    };

    if (saved.ambience === 0.7 && !saved.ambienceSet) {
      this.settings.ambience = 0.2;
    }

    this.ctx = null;
    this.planeVoices = new Map();
    this.clips = new Map();
    this.recordings = null;
    this.voiceAvailable = false;

    // Load the announcement manifest using the deployment-relative path.
    fetch(assetUrl('/announcements/manifest.json'))
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => {
        this.recordings = m;
      })
      .catch((err) => {
        console.warn('[Audio] Announcement manifest unavailable:', err);
      });
  }

  save() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {}
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      console.warn('[Audio] Web Audio API unavailable.');
      return;
    }

    const ctx = this.ctx = new AC();

    this.master = ctx.createGain();
    this.master.connect(ctx.destination);

    this.ambBus = ctx.createGain();
    this.ambBus.connect(this.master);

    this.fxBus = ctx.createGain();
    this.fxBus.connect(this.master);

    // Outside ambience filter.
    this.outside = ctx.createBiquadFilter();
    this.outside.type = 'lowpass';
    this.outside.frequency.value = 700;
    this.outside.connect(this.ambBus);

    this.noise = this.makeNoise(4, 'brown');
    this.white = this.makeNoise(2, 'white');

    // Load recorded PA chime.
    fetch(assetUrl('/sounds/pa-chime.mp3'))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => (b ? ctx.decodeAudioData(b) : null))
      .then((buf) => {
        this.chimeBuf = buf;
      })
      .catch((err) => {
        console.warn('[Audio] PA chime unavailable, using synthesised chime:', err);
      });

    // Room tone and ventilation.
    const room = this.loop(this.noise);

    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 260;

    this.roomGain = ctx.createGain();
    this.roomGain.gain.value = 0.18;

    room.connect(rf).connect(this.roomGain).connect(this.ambBus);

    const hvac = this.loop(this.white);

    const hf = ctx.createBiquadFilter();
    hf.type = 'bandpass';
    hf.frequency.value = 180;
    hf.Q.value = 0.7;

    const hg = ctx.createGain();
    hg.gain.value = 0.025;

    hvac.connect(hf).connect(hg).connect(this.ambBus);

    // Outside wind.
    const wind = this.loop(this.noise);

    const wg = ctx.createGain();
    wg.gain.value = 0.05;

    wind.connect(wg).connect(this.outside);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;

    const lg = ctx.createGain();
    lg.gain.value = 0.03;

    lfo.connect(lg).connect(wg.gain);
    lfo.start();

    // Lounge music.
    const el = this.musicEl = new Audio();

    Object.assign(el, {
      src: assetUrl(MUSIC.url),
      loop: true,
      preload: 'auto',
      crossOrigin: 'anonymous'
    });

    el.addEventListener('error', () => {
      console.error('[Audio] Music failed to load:', el.currentSrc, el.error);
    });

    // Some hosts (e.g. a static site or CDN without byte ranges) serve the file
    // whole, and then the browser cannot jump to a song's timestamp while it is
    // still streaming. Download the mix once in the background and switch to the
    // local copy, so song requests can always seek. Streaming plays meanwhile.
    this.musicLocal = false;
    fetch(assetUrl(MUSIC.url))
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!blob || !blob.size) return;
        const wasPlaying = !el.paused;
        const t = el.currentTime;
        el.src = URL.createObjectURL(blob);
        el.addEventListener('loadedmetadata', () => {
          this.musicLocal = true;
          this.lastSeekAt = 0;
          el.currentTime = t;
          if (wasPlaying) el.play().catch(() => {});
          this.musicResync?.();
        }, { once: true });
      })
      .catch((err) => console.warn('[Audio] Could not cache the music locally:', err));

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;

    ctx.createMediaElementSource(el)
      .connect(this.musicGain)
      .connect(this.master);

    this.apply();

    // Resume only when permitted by the browser.
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  /** Fade music down during announcements. */
  duck(on) {
    if (!this.musicGain) return;

    this.ducked = on;

    this.musicGain.gain.setTargetAtTime(
      this.settings.music * (on ? 0.1 : 1),
      this.ctx.currentTime,
      on ? 0.35 : 0.9
    );
  }

  /** Synchronise music with the shared lounge position. */
  syncMusic(state, nowMs) {
    const el = this.musicEl;
    if (!el) return;

    const want = musicPosition(state, nowMs);

    if (this.settings.music <= 0 || state?.paused) {
      if (!el.paused) el.pause();

      if (
        state?.paused &&
        el.readyState >= 1 &&
        Math.abs(el.currentTime - want) > 0.5
      ) {
        el.currentTime = want;
      }

      return;
    }

    if (el.paused) {
      el.play().catch((err) => {
        if (err.name !== 'NotAllowedError') {
          console.warn('[Audio] Music playback failed:', err);
        }
      });
    }

    const drift = Math.abs(el.currentTime - want);
    if (el.readyState >= 1 && drift > 1.5 && drift < MUSIC.duration - 1.5) {
      // Only seek where the browser can: anywhere once the mix is cached locally,
      // otherwise within what it reports as seekable. Never retry more than every
      // few seconds, so a failed seek can't keep restarting the song.
      const now = performance.now();
      const canSeek = this.musicLocal || [...Array(el.seekable.length).keys()].some((i) => want >= el.seekable.start(i) && want <= el.seekable.end(i));
      if (canSeek && now - (this.lastSeekAt || 0) > 4000) {
        this.lastSeekAt = now;
        el.currentTime = want;
      }
    }
  }

  makeNoise(seconds, kind) {
    const ctx = this.ctx;
    const len = ctx.sampleRate * seconds;

    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);

    let last = 0;

    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;

      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        d[i] = w;
      }
    }

    return buf;
  }

  loop(buf) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start(0, Math.random() * buf.duration);
    return s;
  }

  apply() {
    if (!this.ctx) return;

    const s = this.settings;
    const t = this.ctx.currentTime;

    this.master.gain.setTargetAtTime(
      s.muted ? 0 : s.master,
      t,
      0.1
    );

    this.ambBus.gain.setTargetAtTime(s.ambience, t, 0.1);
    this.fxBus.gain.setTargetAtTime(s.effects, t, 0.1);

    this.musicGain?.gain.setTargetAtTime(
      s.music * (this.ducked ? 0.1 : 1),
      t,
      0.3
    );

    if (s.muted || !s.voice) {
      window.speechSynthesis?.cancel();
    }

    this.save();
  }

  set(key, value) {
    this.settings[key] = value;

    if (key === 'ambience') {
      this.settings.ambienceSet = true;
    }

    this.apply();
  }

  /** Aircraft audio and environmental updates. */
  update(planes, env) {
    if (!this.ctx) return;

    const t = this.ctx.currentTime;

    this.roomGain.gain.setTargetAtTime(
      0.12 + env.daylight * 0.08,
      t,
      2
    );

    const seen = new Set();

    for (const p of planes) {
      seen.add(p.id);

      let v = this.planeVoices.get(p.id);

      if (!v) {
        const src = this.loop(this.noise);

        const f = this.ctx.createBiquadFilter();
        f.type = 'lowpass';

        const g = this.ctx.createGain();
        g.gain.value = 0;

        const whine = this.ctx.createOscillator();
        whine.type = 'sawtooth';
        whine.frequency.value = 420;

        const wf = this.ctx.createBiquadFilter();
        wf.type = 'bandpass';
        wf.frequency.value = 900;
        wf.Q.value = 6;

        const wg = this.ctx.createGain();
        wg.gain.value = 0;

        src.connect(f).connect(g).connect(this.outside);
        whine.connect(wf).connect(wg).connect(this.outside);
        whine.start();

        v = { f, g, wg, whine };
        this.planeVoices.set(p.id, v);
      }

      const near = 1 / (1 + p.dist / 140);
      const loud = Math.min(1.2, p.thrust * 2.2 * near);

      v.g.gain.setTargetAtTime(loud, t, 0.6);

      v.f.frequency.setTargetAtTime(
        200 + p.thrust * 900 * near,
        t,
        0.6
      );

      v.wg.gain.setTargetAtTime(
        p.thrust > 0
          ? 0.015 * near * (p.phase === 'takeoff' ? 2 : 1)
          : 0,
        t,
        0.8
      );

      v.whine.frequency.setTargetAtTime(
        380 + p.thrust * 500,
        t,
        1
      );
    }

    for (const [id, v] of this.planeVoices) {
      if (!seen.has(id)) {
        v.g.gain.setTargetAtTime(0, t, 1);
        v.wg.gain.setTargetAtTime(0, t, 1);
      }
    }
  }

  /** Split-flap clicks. */
  flaps(count, distance = 8) {
    if (!this.ctx || !count || !this.settings.flaps) return;

    const now = this.ctx.currentTime;
    const n = Math.min(4, Math.ceil(Math.sqrt(count)));
    const att = 1 / (1 + distance / 6);

    for (let i = 0; i < n; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.white;

      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 2200 + Math.random() * 2500;
      f.Q.value = 3;

      const g = this.ctx.createGain();
      const t0 = now + Math.random() * 0.03;

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.22 * att, t0 + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.03);

      src.connect(f).connect(g).connect(this.fxBus);

      src.start(t0, Math.random());
      src.stop(t0 + 0.05);
    }
  }

  /** PA chime. */
  chime() {
    if (!this.ctx) return 0;

    if (this.chimeBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.chimeBuf;

      const g = this.ctx.createGain();
      g.gain.value = 0.9;

      src.connect(g).connect(this.fxBus);
      src.start();

      return Math.max(1.5, this.chimeBuf.duration - 0.9);
    }

    const now = this.ctx.currentTime;

    [659.25, 523.25, 392.0].forEach((freq, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;

      const o2 = this.ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = freq * 2.01;

      const g = this.ctx.createGain();
      const g2 = this.ctx.createGain();
      g2.gain.value = 0.15;

      const t0 = now + i * 0.55;

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6);

      o.connect(g);
      o2.connect(g2).connect(g);
      g.connect(this.fxBus);

      o.start(t0);
      o2.start(t0);

      o.stop(t0 + 1.7);
      o2.stop(t0 + 1.7);
    });

    return 1.9;
  }

  /** Load recorded announcements or fall back to server-generated audio. */
  prefetch(slot, text) {
    if (!this.ctx || this.clips.has(slot)) return;

    const file = text && this.recordings?.[text];

    if (!file && !this.voiceAvailable) return;

    const tryFetch = (url) =>
      fetch(url).then((r) => {
        const type = r.headers.get('content-type') || '';

        return r.ok && /audio|octet/i.test(type)
          ? r.arrayBuffer()
          : null;
      });

    const p = (
      file
        ? tryFetch(assetUrl(`/announcements/${file}`)).catch(() => null)
        : Promise.resolve(null)
    )
      .then((buf) =>
        buf || (
          this.voiceAvailable
            ? tryFetch(apiUrl(`/api/announcements/${slot}.mp3`))
            : null
        )
      )
      .then((buf) => (buf ? this.ctx.decodeAudioData(buf) : null))
      .catch((err) => {
        console.warn('[Audio] Announcement unavailable:', err);
        return null;
      });

    this.clips.set(slot, p);

    if (this.clips.size > 6) {
      this.clips.delete(this.clips.keys().next().value);
    }
  }

  /** PA processing chain with a little room reverb. */
  paChain() {
    if (this.pa) return this.pa;

    const ctx = this.ctx;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 160;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;

    const dry = ctx.createGain();
    dry.gain.value = 0.9;

    const wet = ctx.createGain();
    wet.gain.value = 0.22;

    const verb = ctx.createConvolver();

    const len = ctx.sampleRate * 1.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);

    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);

      for (let i = 0; i < len; i++) {
        d[i] =
          (Math.random() * 2 - 1) *
          Math.pow(1 - i / len, 3.2);
      }
    }

    verb.buffer = ir;

    hp.connect(lp);
    lp.connect(dry).connect(this.fxBus);
    lp.connect(verb).connect(wet).connect(this.fxBus);

    this.pa = hp;
    return hp;
  }

  /** Play a PA announcement. */
  async announce(text, slot) {
    if (!this.ctx || this.settings.muted) return;

    this.duck(true);

    clearTimeout(this.unduckTimer);

    const unduckIn = (sec) => {
      clearTimeout(this.unduckTimer);

      this.unduckTimer = setTimeout(
        () => this.duck(false),
        sec * 1000
      );
    };

    const delay = this.chime();

    unduckIn(delay + 1.5);

    if (!this.settings.voice) return;

    if (slot != null && !this.clips.has(slot)) {
      this.prefetch(slot, text);
    }

    const clip =
      slot != null && this.clips.has(slot)
        ? await this.clips.get(slot)
        : null;

    if (clip) {
      const src = this.ctx.createBufferSource();
      src.buffer = clip;

      const g = this.ctx.createGain();
      g.gain.value = 1.1;

      src.connect(g).connect(this.paChain());

      src.start(this.ctx.currentTime + delay);

      unduckIn(delay + clip.duration + 0.8);
      return;
    }

    if (!window.speechSynthesis) return;

    setTimeout(() => {
      const u = new SpeechSynthesisUtterance(text);

      u.rate = 0.88;
      u.pitch = 0.95;
      u.volume = Math.min(
        1,
        this.settings.master * this.settings.effects * 0.9
      );

      const voices = speechSynthesis.getVoices();

      const v =
        voices.find((x) => /en[-_]GB/i.test(x.lang)) ||
        voices.find((x) => /^en/i.test(x.lang));

      if (v) u.voice = v;

      unduckIn(30);

      u.onend = u.onerror = () => unduckIn(0.6);

      speechSynthesis.speak(u);
    }, delay * 1000);
  }

  /** Animal Crossing-style character babble. */
  babble(text, { pitch = 1, volume = 1 } = {}) {
    if (!this.ctx || this.settings.muted || volume <= 0.01) return;

    const ctx = this.ctx;

    let t = ctx.currentTime + 0.05;

    const out = ctx.createGain();
    out.gain.value = 0.22 * volume;
    out.connect(this.fxBus);

    const vowels = 'aeiouy';

    for (const ch of text.toLowerCase()) {
      if (ch === ' ') {
        t += 0.045;
        continue;
      }

      if (/[.,!?;:]/.test(ch)) {
        t += ch === ',' ? 0.12 : 0.22;
        continue;
      }

      if (!/[a-z0-9']/.test(ch)) continue;

      const code = ch.charCodeAt(0) - 97;
      const isVowel = vowels.includes(ch);

      const f =
        (380 + ((code * 37) % 13) * 22 + (isVowel ? 90 : 0)) *
        pitch;

      const dur = isVowel ? 0.075 : 0.055;

      const o = ctx.createOscillator();
      o.type = 'square';

      o.frequency.setValueAtTime(f * 1.08, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.92, t + dur);

      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.Q.value = 3.5;

      formant.frequency.value = isVowel
        ? 900 + (code % 5) * 260
        : 1800 + (code % 7) * 180;

      const g = ctx.createGain();

      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      o.connect(formant).connect(g).connect(out);

      o.start(t);
      o.stop(t + dur + 0.02);

      t += dur + 0.012;
    }

    setTimeout(
      () => out.disconnect(),
      Math.max(0, (t - ctx.currentTime + 0.5) * 1000)
    );
  }

  /** Coffee machine sound. */
  coffee() {
    if (!this.ctx) return;

    const src = this.loop(this.white);

    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2500;

    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.3);
    g.gain.setValueAtTime(0.08, t + 1.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);

    src.connect(f).connect(g).connect(this.fxBus);
    src.stop(t + 2.5);
  }
}
