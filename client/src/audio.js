
import { apiUrl, assetUrl } from './api.js';
import { MUSIC, musicPosition, trackAt } from '../../shared/music.js';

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
      // 'suspended' (autoplay rules) or 'interrupted' (Safari, e.g. after media stops):
      // wake it up again. Every piano key press and interaction calls this.
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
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

    // The arrivals doors (recorded sounds).
    this.doorBufs = {};
    for (const [k, f] of [['open', 'door-open'], ['close', 'door-close']]) {
      fetch(assetUrl(`/sounds/${f}.mp3`)).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? ctx.decodeAudioData(b) : null))
        .then((buf) => { if (buf) this.doorBufs[k] = buf; }).catch(() => {});
    }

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

    // Rain on the big window (the weather): a bright patter and a soft low wash, silent until
    // setRain() turns them up.
    const patter = this.loop(this.white);
    const pf = ctx.createBiquadFilter(); pf.type = 'bandpass'; pf.frequency.value = 2400; pf.Q.value = 0.35;
    const pf2 = ctx.createBiquadFilter(); pf2.type = 'lowpass'; pf2.frequency.value = 6000;
    this.rainHi = ctx.createGain(); this.rainHi.gain.value = 0;
    patter.connect(pf).connect(pf2).connect(this.rainHi).connect(this.ambBus);
    const wash = this.loop(this.noise);
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 650;
    this.rainLo = ctx.createGain(); this.rainLo.gain.value = 0;
    wash.connect(wf).connect(this.rainLo).connect(this.ambBus);
    if (this.rainLevel) { const r = this.rainLevel; this.rainLevel = -1; this.setRain(r); }

    // Lounge music: one element that moves from song to song (see syncMusic()).
    const el = this.musicEl = new Audio();
    Object.assign(el, { preload: 'auto', crossOrigin: 'anonymous' });
    el.addEventListener('error', () => {
      console.error('[Audio] Music failed to load:', el.currentSrc, el.error);
      // try the song again in a few seconds (a dropped connection shouldn't mean silence until the next song)
      clearTimeout(this.musicRetry);
      this.musicRetry = setTimeout(() => { this.musicTrack = -1; this.musicResync?.(); }, 5000);
    });
    // a song finished a moment before the shared clock says so: move on straight away
    el.addEventListener('ended', () => this.musicResync?.());
    el.addEventListener('loadedmetadata', () => { this.lastSeekAt = 0; this.musicResync?.(); });
    this.musicTrack = -1;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;

    // Behind the glass doors (the arrivals corridor) the lounge music is muffled: quieter,
    // with the highs cut, until the doors slide open. See musicThroughGlass().
    this.musicMuffle = ctx.createBiquadFilter();
    this.musicMuffle.type = 'lowpass'; this.musicMuffle.frequency.value = 20000; this.musicMuffle.Q.value = 0.5;
    this.musicWall = ctx.createGain();

    ctx.createMediaElementSource(el)
      .connect(this.musicGain)
      .connect(this.musicMuffle)
      .connect(this.musicWall)
      .connect(this.master);

    this.apply();

    // Resume only when permitted by the browser.
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  /** How much the music is muffled by the glass doors: 0 = in the lounge (clear),
   *  1 = behind closed doors (faint and dull). */
  musicThroughGlass(m) {
    if (!this.musicMuffle) return;
    m = Math.max(0, Math.min(1, m));
    if (Math.abs(m - (this.glassM ?? 0)) < 0.01) return;
    this.glassM = m;
    const t = this.ctx.currentTime;
    // 20 kHz (open) down to ~380 Hz (shut), on a log scale so it sounds even.
    this.musicMuffle.frequency.setTargetAtTime(20000 * Math.pow(380 / 20000, m), t, 0.08);
    this.musicWall.gain.setTargetAtTime(1 - 0.78 * m, t, 0.08);
  }

  /** Rain on the window: 0 (none) .. 1 (a downpour). */
  setRain(level) {
    level = Math.max(0, Math.min(1, level || 0));
    if (Math.abs(level - (this.rainLevel ?? 0)) < 0.01) return;
    this.rainLevel = level;
    if (!this.rainHi) return;
    const t = this.ctx.currentTime;
    this.rainHi.gain.setTargetAtTime(0.07 * level, t, 1.2);
    this.rainLo.gain.setTargetAtTime(0.22 * level, t, 1.2);
  }

  /** A roll of thunder outside, muffled by the glass. strength 0..1 (closer = louder, sharper). */
  thunder(strength = 1) {
    if (!this.ctx || this.settings.muted || !this.noise) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.02, dur = 3 + strength * 3;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(200 + strength * 500, t0); f.frequency.exponentialRampToValueAtTime(90, t0 + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.9 * strength + 0.15, t0 + 0.08 + (1 - strength) * 0.5);
    // a couple of rumbles as it rolls away
    g.gain.exponentialRampToValueAtTime(0.35 * strength + 0.05, t0 + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.5 * strength + 0.08, t0 + dur * 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.ambBus);
    src.start(t0, Math.random() * 3); src.stop(t0 + dur + 0.05);
  }

  /**
   * A firework, in 8-bit: 'launch' (a rising square-wave whistle), 'bang' (a burst of crunchy
   * NES-style noise over a falling square thump) or 'crackle' (a bang, then a scatter of tiny
   * pops). delay = seconds until it is heard (the sound's travel time), gain 0..1, pan -1..1,
   * muffled = heard from indoors, through the glass. Under the Effects volume.
   */
  firework(kind, { delay = 0, gain = 1, pan = 0, muffled = false, rise = 2, seed = 0 } = {}) {
    if (!this.ctx || this.settings.muted || gain < 0.02) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.02 + delay;
    // a short-period noise: random levels held for 8 samples, as an old sound chip makes it
    if (!this.chipNoise) {
      const len = ctx.sampleRate, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
      let v = 0; for (let i = 0; i < len; i++) { if (i % 8 === 0) v = Math.random() < 0.5 ? -1 : 1; d[i] = v; }
      this.chipNoise = b;
    }
    // everything for this one goes through a filter (the glass) and a panner
    const out = ctx.createGain(); out.gain.value = gain;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = muffled ? 900 : 9000;
    out.connect(lp);
    let tail = lp;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; tail = lp.connect(p); }
    tail.connect(this.fxBus);
    const sq = (f0, f1, at, dur, vol, step = 0) => { // a square wave sliding f0 -> f1, optionally in steps
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square';
      if (step) { const n = Math.max(2, Math.round(dur / step)); for (let i = 0; i <= n; i++) o.frequency.setValueAtTime(f0 + (f1 - f0) * (i / n), at + (i / n) * dur); }
      else { o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur); }
      g.gain.setValueAtTime(vol, at); g.gain.setValueAtTime(vol, at + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(out); o.start(at); o.stop(at + dur + 0.02);
    };
    const hiss = (at, dur, vol, rate = 1, f = 6000) => { // chip noise with a fast decay
      const src = ctx.createBufferSource(), g = ctx.createGain(), bp = ctx.createBiquadFilter();
      src.buffer = this.chipNoise; src.playbackRate.value = rate; src.loop = true;
      bp.type = 'lowpass'; bp.frequency.value = f;
      g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(bp).connect(g).connect(out); src.start(at, Math.random() * 0.5); src.stop(at + dur + 0.02);
    };
    if (kind === 'launch') {
      sq(320, 1500, t0, Math.min(1.6, rise * 0.85), 0.035, 0.03); // the whistle, climbing in little steps
      hiss(t0, 0.18, 0.08, 0.5, 2500);                            // the pop as it leaves the tube
      return;
    }
    // the bang
    hiss(t0, 0.9, 0.42, 0.35, 3800);
    hiss(t0, 0.12, 0.3, 1, 9000);
    sq(170, 38, t0, 0.32, 0.12);
    if (kind === 'crackle') { // a scatter of tiny pops as the sparks flicker
      let s = (seed * 9301 + 49297) % 233280; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      for (let i = 0; i < 16; i++) hiss(t0 + 0.9 + r() * 1.6, 0.035, 0.12 + r() * 0.08, 1.4, 9000);
    }
  }

  /**
   * Santa's sleigh bells (a recording, public/sounds/sleigh-bells.mp3), while he flies past.
   * level 0..1 (how near he is; 0 = gone), at = seconds into the recording that matches
   * where he is in his pass, so everyone hears the same moment. Full level is half volume.
   * rate = Doppler pitch (1 = as recorded, above 1 while he's coming towards you).
   * The file is only fetched the first time he comes.
   */
  sleigh(level, at = 0, rate = 1) {
    if (!this.ctx) return;
    const S = (this.sleighS ||= { buf: null, loading: false, src: null, gain: null });
    const t = this.ctx.currentTime;
    if (!(level > 0)) {
      if (S.src) { const { src, gain } = S; gain.gain.setTargetAtTime(0, t, 0.25); src.stop(t + 1.2); S.src = null; }
      return;
    }
    if (!S.buf) {
      if (!S.loading) {
        S.loading = true;
        fetch(assetUrl('/sounds/sleigh-bells.mp3')).then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((b) => (b ? this.ctx.decodeAudioData(b) : null)).then((buf) => { S.buf = buf; })
          .catch(() => {}).finally(() => { if (!S.buf) S.loading = false; });
      }
      return;
    }
    if (!S.src) {
      if (at < 0 || at > S.buf.duration - 0.5) return;
      const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      src.buffer = S.buf; gain.gain.value = 0;
      src.connect(gain).connect(this.fxBus);
      src.start(t, at);
      src.onended = () => { if (S.src === src) S.src = null; };
      Object.assign(S, { src, gain, rate: 1 });
    }
    S.gain.gain.setTargetAtTime(0.5 * Math.min(1, level), t, 0.3);
    rate = Math.max(0.5, Math.min(2, rate));
    if (Math.abs(rate - (S.rate ?? 1)) > 0.002) { S.src.playbackRate.setTargetAtTime(rate, t, 0.08); S.rate = rate; } // only when it moves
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

  /** Synchronise music with the shared lounge position: the right song, at the right place in it. */
  syncMusic(state, nowMs) {
    const el = this.musicEl;
    if (!el) return;

    const pos = musicPosition(state, nowMs);
    const i = trackAt(pos), song = MUSIC.tracks[i];
    const want = pos - song.start;
    if (i !== this.musicTrack) {
      // next song (or a requested one): only the song that's playing is downloaded
      // and it starts where the shared clock is (a media fragment), not at 0:00 and then a jump.
      this.musicTrack = i;
      this.lastSeekAt = performance.now();
      el.src = `${assetUrl(song.url)}#t=${Math.max(0, want).toFixed(1)}`;
    }

    if (this.settings.music <= 0 || state?.paused) {
      if (!el.paused) el.pause();
      if (state?.paused && el.readyState >= 1 && Math.abs(el.currentTime - want) > 0.5) el.currentTime = want;
      return;
    }

    // Seek when we're well out of step (a stall, a tab that was asleep). Only where the browser
    // can (within what it reports as seekable), and never more than every few seconds, so a
    // failed seek can't keep restarting the song. A second or two behind - a song that took a
    // moment to load - isn't worth an audible jump.
    const drift = Math.abs(el.currentTime - want);
    if (el.readyState >= 1 && drift > 3 && want < (el.duration || Infinity) - 0.5) {
      const now = performance.now();
      const canSeek = [...Array(el.seekable.length).keys()].some((k) => want >= el.seekable.start(k) && want <= el.seekable.end(k));
      if (canSeek && now - (this.lastSeekAt || 0) > 4000) {
        this.lastSeekAt = now;
        el.currentTime = want;
      }
    }

    if (el.paused && !el.ended) {
      el.play().catch((err) => {
        if (err.name !== 'NotAllowedError') console.warn('[Audio] Music playback failed:', err);
      });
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

  /** Leaving the lounge: all its sound (music, ambience, effects) fades out over sec seconds
   *  and the song stops, so the goodbye screen has the menu theme to itself. */
  leaveLounge(sec = 2.5) {
    this.away = true;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, sec / 4);
    clearTimeout(this.awayTimer);
    this.awayTimer = setTimeout(() => { if (this.away && this.musicEl) { this.musicEl.pause(); this.musicTrack = -1; } }, sec * 1000);
  }
  /** Back into the lounge: its sound comes back (the song picks up where the shared clock is). */
  backToLounge() {
    if (!this.away) return;
    this.away = false; clearTimeout(this.awayTimer);
    this.apply();
  }

  apply() {
    if (!this.ctx) return;

    const s = this.settings;
    const t = this.ctx.currentTime;

    this.master.gain.setTargetAtTime(
      s.muted || this.away ? 0 : s.master,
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
  /** Split-flap boards turning: each landed flap is a small "clack" (a wooden body plus a
   *  crisp tick). Audible across the lounge, louder up close. */
  flaps(count, distance = 8) {
    if (!this.ctx || !count || !this.settings.flaps || this.settings.muted || !this.white) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const n = Math.min(6, Math.ceil(Math.sqrt(count)));
    const att = Math.max(0.3, 1 / (1 + distance / 12));
    const burst = (t0, f, q, vol, len) => {
      const src = ctx.createBufferSource(); src.buffer = this.white;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      src.connect(bp).connect(g).connect(this.fxBus);
      src.start(t0, Math.random() * 1.5); src.stop(t0 + len + 0.01);
    };
    for (let i = 0; i < n; i++) {
      const t0 = now + 0.005 + Math.random() * 0.05;
      burst(t0, 900 + Math.random() * 600, 4, 0.55 * att, 0.028);          // the flap hitting its stop
      burst(t0 + 0.002, 3200 + Math.random() * 1800, 2.5, 0.3 * att, 0.012); // crisp edge tick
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

  /** Someone walked into the lounge: a soft two-note bell (rising), not too often. */
  joinChime() {
    if (!this.ctx || this.settings.muted) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastJoinChime || -9) < 1.5) return;
    this.lastJoinChime = now;
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0.11; out.connect(this.fxBus);
    [[783.99, 0], [1174.66, 0.16]].forEach(([f, dt]) => { // G5 then D6
      const t = now + 0.02 + dt;
      for (const [k, a, tau] of [[1, 1, 0.55], [2.76, 0.25, 0.18], [5.4, 0.08, 0.08]]) { // bell-like partials
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * k;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.008);
        g.gain.setTargetAtTime(0.0001, t + 0.01, tau);
        o.connect(g).connect(out); o.start(t); o.stop(t + tau * 8);
      }
    });
  }

  // ---------------------------------------------------------------- piano
  /** Lazily built piano bus: dry + a short room reverb, under the Effects volume. */
  pianoBus() {
    if (this.piano) return this.piano;
    const ctx = this.ctx;
    const bus = ctx.createGain(); bus.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.003; comp.release.value = 0.2;
    bus.connect(comp).connect(this.fxBus);
    // Reverb impulse: 2.2 s of decaying, slightly darkened noise.
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) { lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = lp * Math.pow(1 - i / len, 3.2); }
    }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.28;
    bus.connect(verb).connect(wet).connect(comp);
    this.piano = { bus, voices: new Map(), sustain: new Map() };
    return this.piano;
  }

  /** Start a piano note. who = player id (each player has their own sustain pedal).
   *  gain 0..1 (distance), pan -1..1. */
  pianoOn(who, midi, { gain = 1, pan = 0 } = {}) {
    if (!this.ctx || this.settings.muted || gain <= 0.01) return;
    const ctx = this.ctx, P = this.pianoBus();
    const key = `${who}:${midi}`;
    this.pianoStop(key, 0.03); // re-striking a ringing key
    if (P.voices.size > 28) this.pianoStop(P.voices.keys().next().value, 0.05); // voice limit: oldest goes
    const t = ctx.currentTime + 0.005;
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    // How long it rings: low notes ring for seconds, high notes die faster.
    const tau = Math.min(3.2, Math.max(0.45, 1.5 * Math.sqrt(261.6 / f)));
    const out = ctx.createGain();
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) { panner.pan.value = Math.max(-0.85, Math.min(0.85, pan)); out.connect(panner).connect(P.bus); } else out.connect(P.bus);
    const level = 0.16 * gain * Math.min(1.4, Math.sqrt(440 / f) * 0.9 + 0.3);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(level, t + 0.004);
    out.gain.setTargetAtTime(level * 0.55, t + 0.004, 0.12);  // quick initial drop (the "ping")
    out.gain.setTargetAtTime(0.0001, t + 0.12, tau);          // then the long ring
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass';
    tone.frequency.setValueAtTime(Math.min(16000, f * 9), t);
    tone.frequency.setTargetAtTime(Math.min(9000, f * 3.5), t, 0.4); // gets mellower as it rings
    tone.connect(out);
    const oscs = [];
    const B = 0.00035; // string stiffness: partials a little sharp, as on a real piano
    const amps = [1, 0.55, 0.32, 0.22, 0.12, 0.08, 0.05];
    amps.forEach((a, i) => {
      const k = i + 1, fk = f * k * Math.sqrt(1 + B * k * k);
      if (fk > 15000) return;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = fk;
      o.detune.value = (Math.random() - 0.5) * 3;
      const g = ctx.createGain(); g.gain.setValueAtTime(a, t);
      g.gain.setTargetAtTime(0, t + 0.01, tau / Math.pow(k, 0.8)); // upper partials fade first
      o.connect(g).connect(tone); o.start(t); oscs.push(o);
    });
    // Hammer: a tiny felt "thock" of filtered noise.
    if (this.white) {
      const n = ctx.createBufferSource(); n.buffer = this.white;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(5000, f * 3); bp.Q.value = 1.2;
      const ng = ctx.createGain(); ng.gain.setValueAtTime(0.5, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      n.connect(bp).connect(ng).connect(out); n.start(t, Math.random()); n.stop(t + 0.05);
    }
    const end = t + 0.12 + tau * 7;
    for (const o of oscs) o.stop(end);
    const v = { out, oscs, held: true, who };
    P.voices.set(key, v);
    oscs[0].onended = () => { if (P.voices.get(key) === v) P.voices.delete(key); try { out.disconnect(); } catch {} };
  }

  /** Key released: the damper stops the string, unless that player's pedal is down. */
  pianoOff(who, midi) {
    const P = this.piano; if (!P) return;
    const key = `${who}:${midi}`, v = P.voices.get(key); if (!v) return;
    v.held = false;
    if (!P.sustain.get(who)) this.pianoStop(key, 0.09);
  }

  /** Sustain pedal (Space): while down, released keys keep ringing. */
  pianoPedal(who, down) {
    const P = this.piano; if (!P) return;
    P.sustain.set(who, down);
    if (!down) for (const [key, v] of P.voices) if (v.who === who && !v.held) this.pianoStop(key, 0.12);
  }

  /** Release everything a player is playing (they left the bench). */
  pianoAllOff(who) {
    const P = this.piano; if (!P) return;
    P.sustain.set(who, false);
    for (const [key, v] of P.voices) if (v.who === who) this.pianoStop(key, 0.15);
  }

  pianoStop(key, time) {
    const P = this.piano, v = P?.voices.get(key); if (!v) return;
    P.voices.delete(key);
    const t = this.ctx.currentTime;
    v.out.gain.cancelScheduledValues(t);
    v.out.gain.setValueAtTime(Math.max(0.0001, v.out.gain.value), t);
    v.out.gain.setTargetAtTime(0.0001, t, time);
    for (const o of v.oscs) { try { o.stop(t + time * 8); } catch {} }
  }

  // ---------------------------------------------------------------- little action sounds
  /** Small synthesised sounds for emotes, jumps, landing and sitting (under Effects).
   *  gain 0..1 (distance), pan -1..1. */
  sfx(name, { gain = 1, pan = 0 } = {}) {
    if (!this.ctx || this.settings.muted || gain <= 0.02) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.01;
    const out = ctx.createGain(); out.gain.value = 0.5 * gain;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); out.connect(p).connect(this.fxBus); }
    else out.connect(this.fxBus);
    const tone = (f0, f1, start, dur, { type = 'sine', vol = 0.25, attack = 0.006 } = {}) => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, t0 + start); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + start + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0 + start);
      g.gain.exponentialRampToValueAtTime(vol, t0 + start + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
      o.connect(g).connect(out); o.start(t0 + start); o.stop(t0 + start + dur + 0.02);
    };
    const noise = (start, dur, { type = 'lowpass', f0 = 800, f1 = f0, q = 0.7, vol = 0.3, attack = 0.01 } = {}) => {
      if (!this.white) return;
      const n = ctx.createBufferSource(); n.buffer = this.white;
      const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t0 + start); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t0 + start + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0 + start);
      g.gain.exponentialRampToValueAtTime(vol, t0 + start + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
      n.connect(f).connect(g).connect(out); n.start(t0 + start, Math.random()); n.stop(t0 + start + dur + 0.02);
    };
    switch (name) {
      case 'paper':  // a folded note taken out / tucked in: a soft papery rustle
        noise(0, 0.12, { type: 'bandpass', f0: 3200, f1: 2200, q: 0.8, vol: 0.16, attack: 0.01 });
        noise(0.13, 0.18, { type: 'bandpass', f0: 2600, f1: 1800, q: 0.9, vol: 0.12, attack: 0.02 }); break;
      case 'tea':    // two china cups set down on their saucers
        tone(2637, 2600, 0, 0.18, { vol: 0.07, attack: 0.002 }); tone(3136, 3100, 0.24, 0.16, { vol: 0.06, attack: 0.002 }); break;
      case 'wave':   // a friendly two-note "hi!"
        tone(784, 784, 0, 0.16, { type: 'triangle', vol: 0.22 }); tone(1047, 1047, 0.11, 0.22, { type: 'triangle', vol: 0.2 }); break;
      case 'nod':    // two soft wood-block ticks
        tone(620, 520, 0, 0.07, { vol: 0.28, attack: 0.002 }); tone(560, 470, 0.17, 0.07, { vol: 0.24, attack: 0.002 }); break;
      case 'shrug':  // "huh?" - a little dip and rise
        tone(440, 330, 0, 0.16, { type: 'triangle', vol: 0.18 }); tone(330, 494, 0.16, 0.2, { type: 'triangle', vol: 0.16 }); break;
      case 'sigh':   // a soft breath out
        noise(0, 0.9, { type: 'bandpass', f0: 1400, f1: 420, q: 0.9, vol: 0.22, attack: 0.18 }); break;
      case 'dance':  // a tiny four-note jingle
        [523, 659, 784, 1047].forEach((f, i) => tone(f, f, i * 0.11, 0.18, { type: 'triangle', vol: 0.17 })); break;
      case 'sip':    // the mug lifted, a quiet slurp, a contented little breath
        noise(0.75, 0.32, { type: 'bandpass', f0: 1900, f1: 900, q: 1.6, vol: 0.13, attack: 0.04 });
        noise(1.25, 0.12, { type: 'bandpass', f0: 700, f1: 420, q: 1.2, vol: 0.09, attack: 0.01 });
        noise(1.95, 0.45, { type: 'bandpass', f0: 1200, f1: 500, q: 0.8, vol: 0.08, attack: 0.08 }); break;
      case 'angel':  // flump back into the snow, then the soft swish of each sweep, and a happy little trill
        noise(0.45, 0.3, { type: 'lowpass', f0: 700, f1: 220, vol: 0.3, attack: 0.01 });
        for (const at of [1.15, 2.0, 2.9, 3.75]) noise(at, 0.5, { type: 'bandpass', f0: 2600, f1: 1500, q: 0.7, vol: 0.11, attack: 0.15 });
        [784, 988, 1175].forEach((f, i) => tone(f, f, 1.6 + i * 0.09, 0.14, { type: 'triangle', vol: 0.1 })); break;
      case 'jump':   // springy "boing"
        tone(240, 560, 0, 0.16, { vol: 0.2 }); noise(0, 0.08, { f0: 900, vol: 0.08 }); break;
      // two-person actions: the sound lands when the hands meet
      case 'co:handshake': // a couple of soft palm pats, then a warm little chime
        for (let k = 0; k < 3; k++) noise(0.6 + k * 0.24, 0.06, { type: 'bandpass', f0: 900, q: 1.2, vol: 0.2, attack: 0.004 });
        tone(659, 659, 1.4, 0.2, { type: 'triangle', vol: 0.12 }); tone(880, 880, 1.52, 0.28, { type: 'triangle', vol: 0.11 }); break;
      case 'co:highfive':  // a crisp slap
        noise(0.55, 0.11, { type: 'highpass', f0: 1400, q: 0.8, vol: 0.55, attack: 0.002 }); noise(0.55, 0.05, { f0: 600, vol: 0.3, attack: 0.002 });
        tone(988, 1319, 0.62, 0.16, { type: 'triangle', vol: 0.1 }); break;
      case 'co:fistbump':  // a knuckle knock, then a little "pshh" sparkle as the hands open
        noise(0.6, 0.06, { f0: 420, f1: 200, vol: 0.4, attack: 0.002 }); tone(160, 110, 0.6, 0.08, { vol: 0.18, attack: 0.002 });
        noise(0.88, 0.5, { type: 'bandpass', f0: 3200, f1: 1600, q: 0.9, vol: 0.12, attack: 0.02 });
        [1319, 1568, 2093].forEach((f, i) => tone(f, f, 0.9 + i * 0.07, 0.14, { type: 'triangle', vol: 0.06 })); break;
      case 'co:hug':       // a soft, warm "aww"
        tone(392, 523, 0.35, 0.5, { type: 'sine', vol: 0.12, attack: 0.08 }); tone(523, 659, 0.6, 0.6, { type: 'sine', vol: 0.1, attack: 0.1 });
        noise(0.35, 0.4, { f0: 500, vol: 0.08, attack: 0.1 }); break;
      case 'land':   // soft thump on terrazzo
        noise(0, 0.09, { f0: 380, f1: 160, vol: 0.32, attack: 0.003 }); tone(110, 70, 0, 0.09, { vol: 0.16, attack: 0.003 }); break;
      case 'dice':   // a die rattling and landing on wood
        for (let k = 0; k < 6; k++) noise(k * 0.045 + Math.random() * 0.02, 0.03, { type: 'bandpass', f0: 1800 + Math.random() * 1400, q: 3, vol: 0.32 - k * 0.03, attack: 0.002 });
        tone(320, 260, 0.3, 0.06, { vol: 0.12, attack: 0.002 }); break;
      case 'piece':  // a wooden piece set down on the board
        noise(0, 0.05, { type: 'bandpass', f0: 1100, q: 2.5, vol: 0.35, attack: 0.002 }); tone(520, 440, 0, 0.06, { vol: 0.14, attack: 0.002 }); break;
      case 'sit':    // cushion "fwump"
        noise(0, 0.22, { f0: 500, f1: 180, vol: 0.28, attack: 0.008 }); break;
      case 'switch': // a chunky light switch
        tone(1800, 1200, 0, 0.02, { type: 'square', vol: 0.06, attack: 0.001 }); noise(0, 0.04, { type: 'bandpass', f0: 2400, q: 2, vol: 0.25, attack: 0.001 }); break;
      // the snowy balcony
      case 'snowThrow':   // a quick whoosh
        noise(0, 0.18, { type: 'bandpass', f0: 700, f1: 2400, q: 1.1, vol: 0.18, attack: 0.03 }); break;
      case 'snowHit':     // a soft "fwump" of snow
        noise(0, 0.16, { f0: 1400, f1: 300, vol: 0.42, attack: 0.003 }); noise(0, 0.1, { type: 'highpass', f0: 2500, vol: 0.12, attack: 0.002 }); break;
      case 'snowStack':   // the head set on with a soft crunch, and a little magic
        noise(0, 0.14, { f0: 900, f1: 260, vol: 0.35, attack: 0.004 });
        [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, f, 0.55 + i * 0.09, 0.3, { type: 'triangle', vol: 0.07 })); break;
      case 'snowCrumble': // a snowman falling apart
        for (let k = 0; k < 5; k++) noise(k * 0.06, 0.2, { f0: 1100 - k * 120, f1: 220, vol: 0.32 - k * 0.04, attack: 0.004 }); break;
      case 'stand':  // a lighter shuffle up
        noise(0, 0.14, { f0: 700, f1: 1100, vol: 0.14, attack: 0.02 }); break;
      default: return;
    }
    setTimeout(() => { try { out.disconnect(); } catch {} }, 2500);
  }

  /** The arrivals doors sliding open or shut. gain/pan: how it's heard from here. */
  door(open, { gain = 1, pan = 0 } = {}) {
    const buf = this.doorBufs?.[open ? 'open' : 'close'];
    if (!this.ctx || !buf || this.settings.muted || gain <= 0.02) return;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = 0.5 * gain; // door sounds at 50%
    let node = src.connect(g);
    if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); node = node.connect(p); }
    node.connect(this.fxBus);
    src.start();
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
