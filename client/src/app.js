// The lounge: renderer, world, local visitor, other visitors and interactions.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildLounge } from './scene/lounge.js';
import { createGamePanel } from './ui/gamePanel.js';
import { createTvScreen } from './scene/tvScreen.js';
import { buildExterior } from './scene/exterior.js';
import { buildDayCycle } from './scene/daycycle.js';
import { buildAircraft } from './scene/aircraft.js';
import { buildPeopleBoards, buildMessageBoard, buildMessageLists, buildVisitorBoard, BOARD_DISPLAYS } from './scene/boards.js';
import { SplitFlap } from './scene/splitflap.js';
import { Avatar, GROUND_SHADOW, blobMat } from './avatar.js';
import { buildCountdown } from './scene/countdown.js';
import { buildSanta } from './scene/santa.js';
import { buildFireworks } from './scene/fireworks.js';
import { buildChristmasTree, buildSnow, buildPillarLights } from './scene/festive.js';
import { buildSnowPlay } from './snowPlay.js';
import { BALCONY, SNOW, onBalcony } from '../../shared/snow.js';
import { createLeanBean } from './npc.js';
import { createCleaner } from './cleaner.js';
import { buildGroundCrew } from './scene/groundCrew.js';
import { MUSIC, musicPosition, trackAt } from '../../shared/music.js';
import { api } from './api.js';
import { ROOM, SEATS, POINTS, PIANO, GAME_TABLES, TV, COOP, COOP_RANGE, DOZE_AFTER, DROWSY_AFTER, dozeState, clampWalk, inCorridor, noteSeat, dozeSeat, seatNeighbours } from '../../shared/config.js';
import { createCoopUi } from './ui/coop.js';
import { createNotesUi } from './ui/notes.js';
import { buildWeather } from './scene/weather.js';
import { buildSeatNotes, buildTeaTables } from './scene/seatExtras.js';
import { SIPS } from './scene/coffeeCup.js';
import { WEATHER_KINDS, weatherWords } from '../../shared/weather.js';

// Piano keys (physical key positions, so it works on any keyboard layout), one continuous
// keyboard from C3 to A#5: white keys Q W E R T Y U I O P Z X C V B N M , . /
// black keys 2 3 5 6 7 9 0 S D F H J L ; '   (I = middle C).
const PIANO_ORDER = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU',
  'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP', 'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyF', 'KeyV',
  'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'Comma', 'KeyL', 'Period', 'Semicolon', 'Slash', 'Quote'];
export const PIANO_CODES = Object.fromEntries(PIANO_ORDER.map((c, i) => [c, PIANO.low + i]));
const PIANO_SEAT = SEATS.find((s) => s.piano);
// Which hand plays a note: Q to P (C3-E4) the left hand (+1), Z to / (F4 up) the right (-1);
// and how far along the keyboard it is (0 lowest, 1 highest), so the hand leans over to it.
const pianoHand = (n) => [n <= 64 ? 1 : -1, (n - PIANO.low) / (PIANO.high - PIANO.low)];
import { dayPhase, formatWorldTime, announcementForSlot, currentAnnouncementSlot } from '../../shared/timeline.js';

const WALK_SPEED = 2.4;
const TURN_SPEED = 2.6; // radians per second, A/D in the behind-the-character camera
// Camera tilt: down to almost straight overhead, up to looking well above you.
const PITCH_MIN = -1.15, PITCH_MAX = 1.45;
const SPRINT_SPEED = 4.4;  // hold Shift
const INTERACT_RANGE = 6;   // m: how near you must be to use something (sit, read, play, talk...)
const ZOOM_FOV = 20, NORMAL_FOV = 60; // hold the middle mouse button
const CLICK_SLOP = 6;     // px a press may move and still count as a click
const RADIUS = 0.3;
const COFFEE_SPOT = { x: 15, z: -8.4 };
// High-quality lighting is on by default. (v2: earlier saved 'low' choices are reset,
// so everyone starts with it on; unticking it is remembered again from now on.)
const QUALITY_KEY = 'wr.quality.v2';

/** How high a seat's cushion is (stools are tall; armchairs a little higher than benches). */
/** Volume by distance: full within `near` metres, fading smoothly to silence at `far`. */
export const nearFar = (d, near, far) => { if (d <= near) return 1; if (d >= far) return 0; const k = (d - near) / (far - near); return (1 - k) * (1 - k) * (1 + 2 * k); };
const seatHeight = (seat) => (!seat ? 0.45 : seat.h ?? (seat.stool ? 0.75 : Math.abs(seat.yaw % Math.PI) > 0.01 ? 0.5 : 0.45));
const seatLabel = (seat) => (seat.sofa ? 'Sit on the sofa' : seat.recline ? 'Lie back' : seat.piano ? 'Play the piano' : seat.game ? `Sit down to play ${seat.game}` : seat.stool ? 'Sit at the counter' : seat.outdoor ? 'Sit on the bench' : 'Sit down');

export class App {
  constructor({ canvas, net, audio, clock, hud, timeZone = 'Asia/Kolkata' }) {
    Object.assign(this, { canvas, net, audio, clock, hud });
    this.timeZone = timeZone;
    this.timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    this.quality = (() => { try { return localStorage.getItem(QUALITY_KEY) !== 'low'; } catch { return true; } })();
    this.mode = 'intro';
    this.players = new Map();     // id -> remote visitor
    this.seatsTaken = new Map();  // seatId -> playerId
    this.muted = new Set();
    this.selfId = null;
    // Two-person actions (handshake, high five, fist bump, hug)
    this.coopUi = createCoopUi({ onPick: (k) => this.offerCoop(k), onAnswer: (from, ok) => this.net.send({ t: 'coopReply', from, ok }) });
    // Notes left behind, tucked into seats: seat id -> note
    this.seatNotes = new Map();
    this.hiddenNotes = new Set(); // notes this visitor reported: no longer shown to them
    this.notesUi = createNotesUi({
      onSend: (text, anon) => this.net.send({ t: 'leaveNote', text, anon }),
      onReport: (n) => { this.hiddenNotes.add(n.id); this.refreshNotes(); this.net.send({ t: 'reportNote', id: n.id }); },
      onTakeBack: (n) => this.net.send({ t: 'takeNote', id: n.id }),
    });
    this.teaGreeted = new Set();
    this.lastActive = performance.now();
    this.weatherPref = (() => { try { const w = localStorage.getItem('wr.weather'); return w === 'local' || WEATHER_KINDS.includes(w) ? w : 'local'; } catch { return 'local'; } })();
    this.self = null;
    this.input = { keys: new Set(), dragging: false, lastX: 0, lastY: 0 };
    this.camMode = (() => { try { const m = localStorage.getItem('wr.camMode'); return ['free', 'follow', 'first'].includes(m) ? m : 'free'; } catch { return 'free'; } })();
    this.pianoDown = new Map(); // piano keys held: KeyboardEvent.code -> MIDI note
    this.cam = { yaw: Math.PI, pitch: 0.22, dist: 4.4, intro: 0, lookedAt: 0 };
    this.lastSent = { x: 0, z: 0, ry: 0, a: '', t: 0 };
    this.playedAnnouncements = new Set();
    this.initRenderer();
    this.initWorld();
    this.bindInput();
    this.clockObj = new THREE.Timer();
    this.renderer.setAnimationLoop(() => this.frame());
    // Dozing off: checked once a second (also while the tab is in the background).
    setInterval(() => this.checkDoze(), 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.lastActive = performance.now(); this.checkDoze(); } });
    this.applyWeather();
  }

  // ------------------------------------------------------------ setup
  initRenderer() {
    // alpha: the TV screen is a see-through window onto the YouTube player behind the canvas
    // Depth across 10 cm to 30 km without flicker: a reversed float depth buffer where the browser
    // can (EXT_clip_control), else a logarithmic one. The logarithmic one writes depth per pixel,
    // which stops the GPU skipping hidden pixels, so every covered surface was lit in full.
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance', reversedDepthBuffer: true, logarithmicDepthBuffer: true });
    const reversed = r.capabilities.reversedDepthBuffer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; // keeps painted colours (sky video, signage) true
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 30000);
    // Multisampled target: without it, the bloom chain loses anti-aliasing and every edge crawls.
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4,
      ...(reversed && { depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) }) }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.5, 1.0);
    // The glow adds light but must not fill in the TV's see-through window: keep the alpha as it is.
    const bm = this.bloom.blendMaterial;
    if (bm) Object.assign(bm, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.applyQuality();
    const resize = () => {
      const w = window.innerWidth, h = window.innerHeight;
      r.setSize(w, h, false); this.composer.setSize(w, h); this.tvScreen?.resize(w, h);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize); resize();
  }

  applyQuality() {
    const r = this.renderer;
    // Render at 1 CSS pixel per pixel at most (lower if the frame rate drops: see keepPace()).
    // The post-processing chain already ran at that size; drawing more is cost without gain.
    this.setRes(this.res ?? 1);
    r.shadowMap.enabled = this.quality;
    this.bloom.enabled = this.quality;
    // Lighter on slower machines: split-flaps change instantly, and the decorative extra lights
    // (pillar glows, corridor) are left out - every light costs on every lit pixel.
    SplitFlap.instant = !this.quality;
    this.pillarLights?.setQuality(this.quality);
    if (this.lounge?.group.userData.corridorLight) this.lounge.group.userData.corridorLight.visible = this.quality;
    this.scene.traverse((o) => { if (o.material) { const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach((x) => { x.needsUpdate = true; }); } });
    if (this.composer) this.composer.setSize(window.innerWidth, window.innerHeight);
  }
  setRes(pr) {
    this.res = pr;
    this.renderer.setPixelRatio(pr);
    this.composer?.setPixelRatio(pr);
  }
  // Keeping up on slower machines: every 2 s, if frames averaged slower than ~38 per second,
  // draw fewer pixels (down to 60%), and past that drop the glow and multisampling pass.
  // When frames are quick again for a while, resolution comes back up.
  keepPace(rawDt) {
    if (rawDt > 0.5) return; // a stall or a return to the tab, not the steady pace
    const p = this.pace ||= { t: 0, n: 0, good: 0, warm: 0 };
    if (p.warm < 5) { p.warm += rawDt; return; } // the first seconds compile shaders and load textures
    p.t += rawDt; p.n++;
    if (p.t < 2) return;
    const avg = p.t / p.n; p.t = 0; p.n = 0;
    if (avg > 1 / 38) {
      p.good = 0;
      if (this.res > 0.65) this.setRes(Math.max(0.6, Math.round((this.res - 0.15) * 100) / 100));
      else if (!this.lite) this.lite = true;
    } else if (avg < 1 / 55 && ++p.good >= 3) {
      p.good = 0;
      if (this.res < 1) this.setRes(Math.min(1, Math.round((this.res + 0.1) * 100) / 100));
    }
  }
  setQuality(on) { this.quality = on; this.lite = false; this.pace = null; try { localStorage.setItem(QUALITY_KEY, on ? 'high' : 'low'); } catch {} this.applyQuality(); }

  initWorld() {
    this.lounge = buildLounge();
    this.scene.add(this.lounge.group);
    this.exterior = buildExterior();
    this.scene.add(this.exterior.group);
    this.day = buildDayCycle(this.scene, this.renderer);
    this.aircraft = buildAircraft(this.scene);
    this.people = buildPeopleBoards(this.lounge.group, this.lounge.boards);
    this.visitorBoard = buildVisitorBoard(this.lounge.group);
    this.board = buildMessageBoard(this.lounge.group, this.lounge.boards.message);
    this.lists = buildMessageLists(this.lounge.group, this.lounge.boards);
    this.colliders = this.lounge.colliders;
    this.games = this.lounge.games;
    this.seatList = SEATS; // for debugging from the console
    this.tvScreen = createTvScreen({ camera: this.camera, mesh: this.lounge.tv, getVolume: () => (this.audio.settings.muted ? 0 : this.audio.settings.master),
      listener: () => (this.self && this.mode === 'lounge' ? this.self : this.camera.position), falloff: (d) => nearFar(d, 6.5, 12),
      onEnded: (tv) => this.net.send({ t: 'tv', ended: tv.startedAt }) });
    this.tvScreen.resize(window.innerWidth, window.innerHeight);
    this.tvScreen.set(null, Date.now(), false);
    this.gamePanel = createGamePanel({
      send: (m) => this.net.send({ t: 'game', ...m }),
      onLeave: () => this.net.send({ t: 'stand' }),
      names: (g) => this.gameNames(g),
    });
    this.tree = buildChristmasTree(this.lounge.group, this.colliders);
    this.countdown = buildCountdown(this.lounge.group, this.colliders, { timeZone: this.timeZone });
    this.santa = buildSanta(this.scene, { timeZone: this.timeZone, audio: this.audio, clock: this.clock });
    // New Year fireworks: heard from where the camera is, only once you're in the lounge
    this.fireworks = buildFireworks(this.scene, { timeZone: this.timeZone, audio: this.audio, clock: this.clock,
      listener: () => (this.mode === 'lounge' ? this.camera.position : null) });
    this.snow = buildSnow(this.scene);
    this.pillarLights = buildPillarLights(this.lounge.group);
    this.weather = buildWeather(this.scene, { group: this.lounge.group, day: this.day, sky: this.day.sky, snow: this.snow,
      onThunder: (k) => { if (this.mode === 'lounge') this.audio.thunder(k); } });
    this.notePapers = buildSeatNotes(this.lounge.group, SEATS, seatHeight);
    // the snowy balcony: snowballs, snowmen and snowball fights
    this.snowPlay = buildSnowPlay(this.scene, {
      net: { send: (m) => this.net.send(m) }, audio: this.audio, colliders: this.colliders,
      heard: (x, z) => (this.mode === 'lounge' ? this.heard(x, z) : { gain: 0, pan: 0 }),
      onHitSelf: () => this.hitBySnow(),
      doorLeaves: () => this.lounge.balcony?.leaves || [],
    });
    this.tea = buildTeaTables(this.lounge.group);
    this.applyQuality();
    this.audio.musicResync = () => { this.musicT = 0; if (document.hidden) this.syncMusicNow(); };
    // A hidden tab doesn't draw frames, but the music should still move on to the next song
    // (otherwise it stops at the end of one, and the next cuts in mid-way when you come back).
    setInterval(() => { if (document.hidden) this.syncMusicNow(); }, 1000);
    this.leanBean = createLeanBean(this.scene, {
      onSpeak: (text, at) => {
        if (this.mode !== 'lounge' || !this.self) return;
        const d = Math.hypot(this.self.x - at.x, this.self.z - at.z);
        if (d < 12) this.audio.babble(text, { pitch: 1.15, volume: Math.max(0, 1 - d / 12) });
      },
    });
    this.groundCrew = buildGroundCrew(this.scene);
    // Ray, the night cleaner (22:00-07:00 in-game): a lower, slower voice
    this.cleaner = createCleaner(this.scene, {
      onSpeak: (text, at) => {
        if (this.mode !== 'lounge' || !this.self) return;
        const d = Math.hypot(this.self.x - at.x, this.self.z - at.z);
        if (d < 12) this.audio.babble(text, { pitch: 0.72, volume: Math.max(0, 1 - d / 12) });
      },
    });
    this.envCaptured = false;
  }

  captureReflections() {
    // Bake the lit interior into a cube map once; the window glass reflects it
    // more strongly as it gets darker outside.
    const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const cube = new THREE.CubeCamera(0.5, 60, rt);
    cube.position.set(0, 2.4, 2);
    const hidden = [this.exterior.group];
    this.scene.children.forEach((c) => { if (c.type === 'Mesh' && c.material?.type === 'ShaderMaterial') hidden.push(c); }); // sky
    hidden.forEach((h) => { h.userData.wasVisible = h.visible; h.visible = false; });
    const bg = this.scene.background; this.scene.background = new THREE.Color(0x000000);
    cube.update(this.renderer, this.scene);
    hidden.forEach((h) => { h.visible = h.userData.wasVisible; });
    this.scene.background = bg;
    this.lounge.glass.reflectMat.envMap = rt.texture;
    this.lounge.glass.reflectMat.needsUpdate = true;
  }

  // ------------------------------------------------------------ input
  bindInput() {
    const c = this.canvas;
    const canLock = 'requestPointerLock' in c;
    const locked = () => document.pointerLockElement === c;
    const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') || document.querySelector('dialog[open]') || this.mode !== 'lounge'; };
    const awake = () => { this.lastActive = performance.now(); if (this.self?.doze) this.checkDoze(); };
    for (const ev of ['keydown', 'pointerdown', 'mousemove', 'wheel', 'touchstart']) window.addEventListener(ev, awake, { passive: true, capture: true });
    window.addEventListener('keydown', (e) => {
      // Ctrl+\ (Cmd+\ on a Mac): hide / show the on-screen interface, e.g. for screenshots.
      if ((e.ctrlKey || e.metaKey) && (e.code === 'Backslash' || e.code === 'IntlBackslash' || e.key === '\\')) {
        e.preventDefault(); document.body.classList.toggle('ui-hidden'); return;
      }
      // Writing a note: keys belong to the note, never the game (e.g. S would stand you up).
      if (this.notesUi.mode === 'write' && !typing()) { this.notesUi.focus(); if (e.key.length === 1) return; }
      if (typing()) return;
      const k = e.key.toLowerCase();
      // Esc releases the mouse (the browser insists); any other key press takes it back.
      if (k !== 'escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !locked() && canLock && matchMedia('(pointer: fine)').matches) {
        try { c.requestPointerLock()?.catch?.(() => {}); } catch {}
      }
      if (this.atPiano()) { this.pianoKeyDown(e); return; }
      if (this.coopUi.open && !e.repeat && this.coopUi.key(k)) { e.preventDefault(); return; }
      if (this.notesUi.open && !e.repeat && this.notesUi.key(k)) { e.preventDefault(); return; }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        this.input.keys.add(k); if (k.startsWith('arrow')) e.preventDefault();
      }
      if (e.repeat) return;
      if (k === 'e') this.interact();
      else if (k === 'enter') { e.preventDefault(); document.body.classList.remove('ui-hidden'); document.exitPointerLock?.(); this.hud.focusChat(); }
      else if (['1', '2', '3', '4', '5'].includes(k)) this.emote(['wave', 'nod', 'shrug', 'sigh', 'dance'][Number(k) - 1]);
      else if (k === '6') this.sip();
      else if (k === 'p') this.hud.openPeople();
      else if (k === 'm') { this.audio.set('muted', !this.audio.settings.muted); this.hud.notice(this.audio.settings.muted ? 'Sound off' : 'Sound on'); }
      else if (k === 'h' || k === '?') this.hud.openHelp();
      else if (k === 'escape') { e.preventDefault(); setTimeout(() => this.hud.openOptions(), 0); } // after this key press, or its default would close it again
      else if (k === ' ') { e.preventDefault(); this.jump(); }
      else if (k === 'r') this.hud.openArchive();
      else if (k === 'c') { e.preventDefault(); this.input.keys.clear(); this.hud.openBubble((t, done) => this.sendDraft(t, done)); }
      else if (k === 'l') this.hud.openOptions('identity');
      else if (k === 'v') this.cycleCamera();
      else if (k === 'f') this.throwSnow();
      else if (k === 'g') this.snowAngel();
      else if (k === 'n') { e.preventDefault(); this.noteKey(); }
    });
    window.addEventListener('keyup', (e) => {
      this.input.keys.delete(e.key.toLowerCase());
      if (this.atPiano()) {
        const n = PIANO_CODES[e.code];
        if (n != null && this.pianoDown.has(e.code)) { this.pianoDown.delete(e.code); this.playNote(n, false); }
        if (e.code === 'Space') this.pedal(false);
      }
    });
    window.addEventListener('blur', () => { this.input.keys.clear(); this.blurAt = performance.now(); this.releasePiano(); });
    // At the piano, Esc (which also frees the mouse) means "stop playing".
    // Esc frees the mouse (the browser does that itself, and the key press usually never
    // reaches the page). So the mouse being let go *by the visitor* means Esc: open the
    // options - or at the piano, get up. Our own releases (chat, dialogs) are excluded by typing().
    document.addEventListener('pointerlockchange', () => {
      if (locked() || typing() || document.hidden || performance.now() - (this.blurAt || 0) < 500) return;
      if (this.atGame()) return; // at a game table the mouse is free for the board
      if (this.atPiano()) this.net.send({ t: 'stand' });
      else this.hud.openOptions();
    });
    const I = this.input;
    this.isLocked = locked;
    // Mouse: click once to capture it, then moving the mouse turns the camera (like most
    // third-person games). Esc frees it. Touch / no pointer lock: drag to look, tap to act.
    c.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll
    c.addEventListener('pointerdown', (e) => {
      document.activeElement?.blur?.();
      if (this.mode !== 'lounge') return;
      if (e.button === 1) { e.preventDefault(); this.zoomHeld = true; c.setPointerCapture?.(e.pointerId); return; }
      if (e.pointerType === 'mouse' && canLock) {
        if (!locked()) { const r = c.requestPointerLock({ unadjustedMovement: true }); r?.catch?.(() => c.requestPointerLock()); return; }
        if (e.button === 0) {
          const s = this.self;
          if (s && s.seat == null && onBalcony(s.x, s.z)) { const t = this.targetAt(window.innerWidth / 2, window.innerHeight / 2); if (!t || t.kind === 'none') { this.throwSnow(); return; } }
          this.clickAt(window.innerWidth / 2, window.innerHeight / 2);
        }
        return;
      }
      I.down = { x: e.clientX, y: e.clientY }; I.lastX = e.clientX; I.lastY = e.clientY; I.dragging = false;
      c.setPointerCapture(e.pointerId);
    });
    document.addEventListener('mousemove', (e) => {
      // Captured: every movement turns the camera. Not captured (after Esc): the camera
      // still follows the mouse while it is over the scene (not over buttons or panels).
      if (!locked()) {
        if (this.mode !== 'lounge' || e.target !== c || e.buttons || this.input.down || document.querySelector('dialog[open]') || this.hud.bubbleOpen) return;
      }
      const sens = this.zoomHeld ? 0.35 : 1; // finer aim while zoomed
      this.cam.yaw -= e.movementX * 0.0024 * sens;
      this.cam.pitch = THREE.MathUtils.clamp(this.cam.pitch + e.movementY * 0.0018 * sens, PITCH_MIN, PITCH_MAX);
    });
    const endZoom = (e) => { if (e.button === 1) this.zoomHeld = false; };
    window.addEventListener('pointerup', endZoom);
    window.addEventListener('mouseup', endZoom);
    window.addEventListener('blur', () => { this.zoomHeld = false; });
    c.addEventListener('pointermove', (e) => {
      if (!I.down) return;
      if (!I.dragging && Math.hypot(e.clientX - I.down.x, e.clientY - I.down.y) > CLICK_SLOP) I.dragging = true;
      if (!I.dragging) return;
      const dx = e.clientX - I.lastX, dy = e.clientY - I.lastY;
      I.lastX = e.clientX; I.lastY = e.clientY;
      this.cam.yaw -= dx * 0.005; this.cam.pitch = THREE.MathUtils.clamp(this.cam.pitch + dy * 0.004, PITCH_MIN, PITCH_MAX);
    });
    const up = (e) => {
      if (!I.down) return;
      const wasDrag = I.dragging; I.down = null; I.dragging = false;
      if (!wasDrag && e.type === 'pointerup') this.clickAt(e.clientX, e.clientY, true);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    document.addEventListener('pointerlockchange', () => this.hud.pointerLock?.(locked()));
    c.addEventListener('wheel', (e) => { this.cam.dist = THREE.MathUtils.clamp(this.cam.dist + e.deltaY * 0.004, 1.6, 9); }, { passive: true });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** What is at a screen point (the crosshair when the mouse is captured)?
   *  Returns { kind, label, seat?, point } or null. */
  /** What's under the pointer / crosshair, if you're close enough to use it: everything (seats,
   *  LeanBean, the kiosk, the boards, the TV, the piano, the game tables, other people) is only
   *  in reach from the same side of the window and within INTERACT_RANGE. Anything further
   *  away is just somewhere to walk to. */
  targetAt(clientX, clientY) {
    const t = this.rawTargetAt(clientX, clientY);
    if (!t || t.kind === 'none' || t.kind === 'stand' || !t.point) return t;
    const s = this.self, at = t.kind === 'coop' ? this.players.get(t.id) || t.point : t.point;
    const outside = (z) => z > ROOM.windowZ;
    if (outside(at.z) !== outside(s.z) || Math.hypot(at.x - s.x, at.z - s.z) > INTERACT_RANGE) return { kind: 'none', point: t.point, hit: t.hit || this._lastHit };
    return t;
  }
  rawTargetAt(clientX, clientY) {
    if (this.mode !== 'lounge' || !this.self) return null;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera); ray.far = 40;
    const roots = [this.lounge.group, this.leanBean.avatar.root, this.leanBean.stool, this.cleaner.avatar.root, this.cleaner.bucket];
    for (const pl of this.players.values()) roots.push(pl.avatar.root);
    const hits = ray.intersectObjects(roots, true).filter((h) => h.object.visible && h.object.material?.blending !== THREE.AdditiveBlending && !h.object.isSprite);
    // look through the window glass (to the balcony beyond); the glass itself only if nothing's behind it
    const hit = hits.find((h) => h.object !== this.lounge.glassMesh) || hits[0];
    if (!hit) return null;
    const p = hit.point, s = this.self;
    this._lastHit = hit;
    let o = hit.object; while (o && !o.userData.interact && !o.userData.playerId) o = o.parent;
    if (o?.userData.playerId) { const pl = this.players.get(o.userData.playerId); if (pl) return this.coopTarget(pl, p); }
    if (o?.userData.interact === 'cleaner') return { kind: 'cleaner', label: 'Say hello to Ray (he keeps working)', point: p };
    if (o?.userData.interact === 'talk') return { kind: 'talk', label: 'Talk to LeanBean (coffee, music, lights)', point: p };
    if (o?.userData.interact?.startsWith('game:')) {
      const game = o.userData.interact.slice(5);
      const mine = s.seat != null && SEATS[s.seat]?.game === game;
      if (mine) return { kind: 'stand', label: 'Leave the table' };
      const free = SEATS.filter((x) => x.game === game && !(this.seatsTaken.has(x.id) && this.seatsTaken.get(x.id) !== this.selfId))
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (!free) return { kind: 'sit', seat: SEATS.find((x) => x.game === game), taken: true, label: 'The table is full', point: p };
      return { kind: 'sit', seat: free, taken: false, label: seatLabel(free), point: p };
    }
    if (o?.userData.interact === 'remote') return { kind: 'remote', label: this.tvOff ? 'Switch the TV on (remote)' : 'Switch the TV off (remote)', point: p };
    if (o?.userData.interact === 'tv') return { kind: 'tv', label: this.tv ? 'Change what is on the TV' : 'Put something on the TV', point: p };
    if (o?.userData.interact === 'piano') {
      if (s.seat === PIANO_SEAT.id) return { kind: 'stand', label: 'Stop playing' };
      const taken = this.seatsTaken.has(PIANO_SEAT.id) && this.seatsTaken.get(PIANO_SEAT.id) !== this.selfId;
      return { kind: 'sit', seat: PIANO_SEAT, taken, label: taken ? 'Someone is playing the piano' : 'Play the piano', point: p };
    }
    if (o?.userData.interact === 'coffee') return { kind: 'coffee', label: s.cup ? 'Hand your cup back to LeanBean' : 'Ask LeanBean for a coffee', point: p };
    const xz = (q) => Math.hypot(q.x - p.x, q.z - p.z);
    let seat = null, bd = 0.5;
    if (p.y > 0.05 && p.y < 1.25) for (const st of SEATS) { const d = xz(st); if (d < bd && (st.stool || p.y > 0.25)) { bd = d; seat = st; } }
    if (seat) {
      if (s.seat === seat.id) return { kind: 'stand', label: 'Stand up' };
      const taken = this.seatsTaken.has(seat.id) && this.seatsTaken.get(seat.id) !== this.selfId;
      return { kind: 'sit', seat, taken, label: taken ? 'Someone is sitting there' : seatLabel(seat), point: p };
    }
    if (xz(POINTS.kiosk) < 0.9 && p.y < 1.9) return { kind: 'kiosk', label: 'Leave a message', point: p };
    if (p.z < ROOM.backZ + 0.4 && p.y > 2 && Math.abs(p.x) < 6) return { kind: 'archive', label: 'Read every message', point: p };
    if (p.z < ROOM.backZ + 0.4 && p.y > 0.5 && p.x < -9) return { kind: 'lists', tab: p.y > 3.3 ? 'latest' : 'helpful', label: p.y > 3.3 ? 'Read the latest messages' : 'Read the most upvoted messages', point: p };
    if (p.x > ROOM.halfWidth - 0.5 && p.y > 3) return { kind: 'boards', label: "See who's here and who has passed through", point: p };
    return { kind: 'none', point: p, hit };
  }

  /** Carry out an interaction target, walking over first where needed. */
  perform(t) {
    const s = this.self; if (!s || !t) return false;
    switch (t.kind) {
      case 'stand': this.net.send({ t: 'stand' }); return true;
      case 'sit': {
        if (t.taken) { this.hud.notice(t.seat.piano ? 'Someone is playing the piano.' : t.seat.game ? 'The table is full right now.' : 'Someone is already sitting there.'); return true; }
        if (s.seat != null) this.net.send({ t: 'stand' });
        const seat = t.seat, front = seat.out || { x: seat.x + Math.sin(seat.yaw) * 0.75, z: seat.z + Math.cos(seat.yaw) * 0.75 };
        if (Math.hypot(front.x - s.x, front.z - s.z) < 1.0) this.net.send({ t: 'sit', seat: seat.id });
        else this.walkTo(front, () => this.net.send({ t: 'sit', seat: seat.id }), 0.9);
        return true;
      }
      case 'coffee':
        if (Math.hypot(COFFEE_SPOT.x - s.x, COFFEE_SPOT.z - s.z) < 2.4) this.coffee();
        else { if (s.seat != null) this.net.send({ t: 'stand' }); this.walkTo(COFFEE_SPOT, () => this.coffee(), 0.7); }
        return true;
      case 'talk':
        if (Math.hypot(COFFEE_SPOT.x - s.x, COFFEE_SPOT.z - s.z) < 2.6) this.hud.openLeanBean();
        else { if (s.seat != null) this.net.send({ t: 'stand' }); this.walkTo(COFFEE_SPOT, () => this.hud.openLeanBean(), 0.7); }
        return true;
      case 'kiosk':
        if (Math.hypot(POINTS.kiosk.x - s.x, POINTS.kiosk.z + 0.8 - s.z) < 1.6) this.hud.openKiosk();
        else this.walkTo({ x: POINTS.kiosk.x, z: POINTS.kiosk.z + 1.0 }, () => this.hud.openKiosk(), 0.6);
        return true;
      case 'tv': this.hud.openTv?.(); return true;
      case 'cleaner': this.cleaner.react('tap', s); return true;
      case 'coop': {
        const pl = this.players.get(t.id); if (!pl) return true;
        if (pl.seat != null) { this.hud.notice(`${pl.name} is sitting down right now.`); return true; }
        if (s.seat != null) { this.hud.notice('Stand up first (press E).'); return true; }
        this.coopWith = t.id; this.coopUi.choose(pl.name); return true;
      }
      case 'remote': this.net.send({ t: 'tv', power: !!this.tvOff }); return true;
      case 'archive': this.hud.openArchive(); return true;
      case 'lists': this.hud.openArchive({ tab: t.tab || 'latest' }); return true;
      case 'boards': this.hud.readBoards({ here: this.people.hereRows, history: this.people.historyRows }); return true;
      default: return false;
    }
  }

  /** Click / tap at a screen point. A tap on the floor walks there. */
  clickAt(clientX, clientY, allowWalk = false) {
    const t = this.targetAt(clientX, clientY);
    if (!t || this.perform(t) || !allowWalk || t.kind !== 'none') return;
    const s = this.self, p = t.point, hit = t.hit;
    let goal = null;
    if (hit.face && hit.face.normal && Math.abs(p.y) < 0.06) goal = { x: p.x, z: p.z };
    else if (p.z > ROOM.windowZ - 0.3) goal = { x: p.x, z: ROOM.maxZ - 0.2 };
    else if (p.y < 0.6) goal = { x: p.x, z: p.z };
    if (!goal) return;
    ({ x: goal.x, z: goal.z } = clampWalk(goal.x, goal.z));
    if (s.seat != null) this.net.send({ t: 'stand' });
    // between the lounge and the balcony: by way of the glass door
    const out = (z) => z > ROOM.windowZ, D = BALCONY.door;
    if (out(goal.z) !== out(s.z)) {
      const near = { x: D.x, z: out(s.z) ? ROOM.windowZ + 0.9 : ROOM.windowZ - 1 }, far = { x: D.x, z: out(s.z) ? ROOM.windowZ - 1 : ROOM.windowZ + 0.9 };
      this.walkTo(near, () => this.walkTo(far, () => this.walkTo(goal, null, 0.2), 0.3), 0.3);
      this.marker.position.set(goal.x, 0.02, goal.z); // show where you're really going
      return;
    }
    this.walkTo(goal, null, 0.2);
  }

  coffee() {
    const s = this.self; if (!s) return;
    if (s.cup) { s.cup = false; s.avatar.setCup(false); this.net.send({ t: 'cup', on: false }); this.leanBean.takeBack(); return; }
    if (this.coffeeBrewing) return;
    // LeanBean turns to the machine, brews, then hands it over
    this.coffeeBrewing = true; this.leanBean.serve(); this.audio.coffee();
    setTimeout(() => { this.coffeeBrewing = false; if (!this.self) return; this.self.cup = true; this.self.avatar.setCup(true); this.net.send({ t: 'cup', on: true }); }, 1500);
  }

  walkTo(goal, onArrive, radius = 0.25) {
    this.goal = { ...goal, onArrive, radius, best: Infinity, stuckT: 0 };
    if (!this.marker) {
      this.marker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 32), new THREE.MeshBasicMaterial({ color: 0xf4c430, transparent: true, depthWrite: false }));
      this.marker.rotation.x = -Math.PI / 2; this.marker.renderOrder = 5; this.scene.add(this.marker);
    }
    this.marker.position.set(goal.x, 0.02, goal.z); this.marker.visible = true; this.marker.material.opacity = 1;
  }

  // ------------------------------------------------------------ lounge lifecycle
  enter({ name, look }) {
    this.mode = 'lounge';
    this.selfName = name;
    if (!this.self) {
      this.self = { avatar: new Avatar({ isSelf: true, look }), x: ROOM.spawn.x, z: ROOM.spawn.z, ry: Math.PI / 2, seat: null, cup: false, speed: 0 };
      this.scene.add(this.self.avatar.root);
    }
    this.self.avatar.setLook(look);
    this.self.avatar.setName(name);
    this.cam.yaw = this.self.ry + Math.PI; // behind
    this.hud.show();
  }
  leave() {
    this.mode = 'intro';
    document.exitPointerLock?.();
    this.net.leave();
    for (const id of [...this.players.keys()]) this.removePlayer(id);
    if (this.self) { this.self.avatar.dispose(); this.self = null; }
    this.seatsTaken.clear();
  }

  bindNet() {
    // When (re)connecting from inside the lounge, tell the server where we are.
    this.net.where = () => (this.self && this.hadWelcome && this.mode === 'lounge' ? { x: +this.self.x.toFixed(2), z: +this.self.z.toFixed(2), ry: +this.self.ry.toFixed(2) } : null);
    const n = this.net;
    const on = (t, f) => n.addEventListener(t, (e) => f(e.detail));
    on('welcome', (m) => {
      this.selfId = m.id;
      this.snowPlay.setSelf(m.id); this.snowPlay.setState(m.snow);
      this.lightsOff = !!m.lightsOff;
      this.tv = m.tv || null; this.tvOff = !!m.tvOff; this.tvScreen.set(this.tv, this.net.now(), this.tvOff);
      if (m.games) for (const [g, st] of Object.entries(m.games)) { this.games.setState(g, st); this.gamePanel.update(g, st); }
      const keep = new Set(m.players.map((p) => p.id));
      for (const id of [...this.players.keys()]) if (!keep.has(id)) this.removePlayer(id);
      this.seatsTaken.clear();
      for (const p of m.players) this.upsertPlayer(p);
      if (this.self) {
        const s = m.self;
        if (s.seat != null) { this.seatsTaken.set(s.seat, m.id); this.self.seat = s.seat; }
        // On reconnect the server remembers where we were; on first join use its spawn.
        if (!this.hadWelcome) { this.self.x = s.x; this.self.z = s.z; this.self.ry = s.ry; }
        else if (Math.hypot(s.x - this.self.x, s.z - this.self.z) > 1.5) { this.self.x = s.x; this.self.z = s.z; } // the server's place wins if it differs a lot
        n.send({ t: 'cup', on: this.self.cup });
      }
      this.hadWelcome = true;
      if (Array.isArray(m.notes)) { this.seatNotes = new Map(m.notes.map((n) => [n.seat, n])); this.refreshNotes(); }
      if (this.self) { this.self.doze = dozeState(m.self.doze); this.self.avatar.setDoze(this.self.doze); }
      this.music = m.music ? { base: m.music.base, startedAt: m.music.startedAt, paused: m.music.paused } : null;
      this.selfSince = m.self.since;
      if (m.visits) { this.visits = m.visits; this.people.setHistory(m.visits); }
      if (m.stats) this.visitStats = m.stats;
      this.hud.setCounts(m.counts.lounges.find((l) => l.id === m.lounge)?.visitors ?? 1, m.counts.total, m.lounge);
      this.hud.peopleChanged();
    });
    on('visits', (m) => { this.visits = m.visits; if (m.stats) this.visitStats = m.stats; this.people.setHistory(m.visits); this.hud.peopleChanged(); });
    on('music', (m) => {
      // Never anchor the music in our future: with a clock a little behind the server's, a
      // requested song would otherwise begin in the last moment of the one before it.
      this.music = { base: m.base, startedAt: Math.min(m.startedAt, this.net.now()), paused: m.paused };
      this.audio.lastSeekAt = 0;
      if (m.action === 'pause') { this.leanBean.paused(); this.hud.notice(`${m.by} asked LeanBean to pause the music.`); }
      else if (m.action === 'resume') { this.leanBean.resumed(); this.hud.notice(`${m.by} asked LeanBean to put the music back on.`); }
      else { const title = MUSIC.tracks[m.track]?.title; if (title) { this.leanBean.playing(title); this.hud.notice(`${m.by} asked LeanBean for ${title}.`); } }
      this.musicT = 0;
    });
    on('join', (m) => {
      const isNew = !this.players.has(m.player.id) && m.player.id !== this.selfId;
      this.upsertPlayer(m.player); this.hud.peopleChanged();
      if (isNew) this.audio.joinChime();
    });
    on('leave', (m) => { this.removePlayer(m.id); this.hud.peopleChanged(); });
    // Every 15 s the server lists who is really here: drop anyone we missed the 'leave' for.
    on('roster', (m) => {
      const here = new Set(m.ids);
      let changed = false;
      for (const id of [...this.players.keys()]) if (!here.has(id)) { this.removePlayer(id); changed = true; }
      for (const [sid, pid] of [...this.seatsTaken]) if (pid !== this.selfId && !here.has(pid)) this.seatsTaken.delete(sid);
      if (changed) this.hud.peopleChanged();
    });
    on('away', (m) => { const p = this.players.get(m.id); if (p) p.away = m.away; });
    on('count', (m) => this.hud.setCounts(m.lounge, m.total));
    on('states', (m) => {
      for (const [id, x, z, ry, a, y] of m.s) {
        if (id === this.selfId) continue;
        const p = this.players.get(id); if (!p) continue;
        p.tx = x; p.tz = z; p.tr = ry; p.anim = a; p.away = false; p.ty = y || 0;
      }
    });
    on('seat', (m) => {
      for (const [sid, pid] of this.seatsTaken) if (pid === m.id) this.seatsTaken.delete(sid);
      if (m.seat != null) this.seatsTaken.set(m.seat, m.id);
      if (m.id === this.selfId && this.self) {
        const was = this.atPiano();
        this.self.doze = false; this.self.avatar.setDoze(false); this.lastActive = performance.now();
        if (m.seat !== this.self.seat) { this.notesUi.close(); this.foundNote(m.seat); }
        if ((m.seat != null) !== (this.self.seat != null)) this.audio.sfx(m.seat != null ? 'sit' : 'stand');
        this.self.seat = m.seat;
        const now = this.atPiano();
        if (now && !was) {
          this.input.keys.clear(); this.hud.pianoPanel(true);
          // Look over your shoulder at the keys.
          this.cam.yaw = SEATS[m.seat].yaw + Math.PI; this.cam.pitch = 0.6; this.cam.dist = Math.min(this.cam.dist, 2.8);
        }
        if (was && !now) { this.releasePiano(); this.hud.pianoPanel(false); }
        const gs = m.seat != null ? SEATS[m.seat] : null;
        if (gs?.game) {
          this.input.keys.clear();
          document.exitPointerLock?.(); // free the mouse to play on the board
          this.cam.yaw = gs.yaw + Math.PI; this.cam.pitch = 0.75; this.cam.dist = Math.min(this.cam.dist, 2.6);
          this.gamePanel.show(gs.game, gs.side, this.games.state(gs.game));
        } else if (this.gamePanel.open) this.gamePanel.hide();
        if (m.seat == null && m.x != null) { this.self.x = m.x; this.self.z = m.z; }
        return;
      }
      const p = this.players.get(m.id); if (!p) return;
      p.doze = false; p.avatar.setDoze(false);
      if (p.seat != null && SEATS[p.seat]?.piano && m.seat !== p.seat) { this.audio.pianoAllOff(m.id); this.lounge.piano.releaseAll(); }
      if (this.gamePanel.open) setTimeout(() => this.gamePanel.refresh(), 0);
      if ((m.seat != null) !== (p.seat != null)) { const at = m.seat != null ? SEATS[m.seat] : p; this.audio.sfx(m.seat != null ? 'sit' : 'stand', this.heard(at.x, at.z)); }
      p.seat = m.seat;
      if (m.seat != null) { const s = SEATS[m.seat]; p.tx = p.x = s.x; p.tz = p.z = s.z; p.tr = s.yaw; }
      else if (m.x != null) { p.tx = m.x; p.tz = m.z; }
    });
    on('tv', (m) => {
      this.tv = m.tv || null; this.tvOff = !!m.tvOff; this.tvScreen.set(this.tv, this.net.now(), this.tvOff);
      this.hud.notice(m.power ? `${m.by} switched the TV ${this.tvOff ? 'off' : 'on'} with the remote.` : m.tv ? `${m.by} put a video on the TV.` : m.ended ? 'The video on the TV finished.' : `${m.by} stopped the video on the TV.`);
      if (m.power) this.audio.sfx('switch', this.heard(TV.x, TV.z));
      this.hud.tvChanged?.();
      if (m.tv && !m.power) this.cleaner.react('tv');
    });
    on('lights', (m) => {
      this.lightsOff = !!m.off;
      this.hud.notice(`${m.by} asked LeanBean to turn the lights ${m.off ? 'off' : 'back on'}.`);
      this.audio.sfx('switch', this.heard(15.4, -9.6));
      this.leanBean.lights?.(m.off);
      this.cleaner.react(m.off ? 'lightsOff' : 'lightsOn');
    });
    on('game', (m) => {
      const before = this.games.state(m.g);
      this.games.setState(m.g, m.s);
      this.gamePanel.update(m.g, m.s);
      const t = GAME_TABLES[m.g], at = this.heard(t.x, t.z);
      const moved = m.g === 'chess' ? JSON.stringify(m.s.last) !== JSON.stringify(before.last) : JSON.stringify(m.s.tokens) !== JSON.stringify(before.tokens);
      if (m.g === 'ludo' && m.s.rollNo !== before.rollNo) this.audio.sfx('dice', at);
      else if (moved && m.s.last) this.audio.sfx('piece', at);
    });
    on('seat-taken', (m) => this.hud.notice(SEATS[m.seat]?.piano ? 'Someone is playing the piano.' : 'Someone is already sitting there.'));
    on('note', (m) => {
      const p = this.players.get(m.id); if (!p || m.id === this.selfId) return;
      this.lounge.piano.press(m.n, !!m.on);
      this.hud.pianoKey(m.n, !!m.on);
      if (!m.on) return this.audio.pianoOff(m.id, m.n);
      // Heard across the lounge, quieter with distance; panned to where the piano is.
      // Heard properly around the piano (the bench and the carpet next to it), fading to
      // nothing across the room. Measured from your character, not the camera.
      const cam = this.camera.position, me = this.self || cam, d = Math.hypot(me.x - PIANO.x, me.z - PIANO.z);
      const gain = nearFar(d, 4, 10);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const pan = ((PIANO.x - cam.x) * right.x + (PIANO.z - cam.z) * right.z) / Math.max(1, d);
      this.audio.pianoOn(m.id, m.n, { gain, pan });
      p.avatar.tapKey(...pianoHand(m.n));
      this.cleaner.react('piano', PIANO);
    });
    on('coopAsk', (m) => {
      const pl = this.players.get(m.from);
      if (!pl || this.muted.has(m.from) || !COOP[m.k]) return;
      if (this.self?.seat != null || this.coopUi.open) return this.net.send({ t: 'coopReply', from: m.from, ok: false });
      this.coopUi.ask(pl.name, m.k, { from: m.from });
      this.audio.sfx('wave');
    });
    on('coopNo', (m) => {
      clearTimeout(this.coopWait);
      const name = this.players.get(m.id)?.name || 'They';
      this.hud.notice(m.far ? `You and ${name} are too far apart now.` : `${name} isn't up for a ${COOP[m.k]?.label.toLowerCase() || 'that'} right now.`);
    });
    on('coop', (m) => this.startCoop(m));
    on('doze', (m) => {
      if (m.id === this.selfId) { if (this.self) { this.self.doze = dozeState(m.on); this.self.avatar.setDoze(this.self.doze); } return; }
      const p = this.players.get(m.id); if (!p) return;
      p.doze = dozeState(m.on); p.avatar.setDoze(p.doze);
    });
    on('seatNote', (m) => {
      if (m.note) this.seatNotes.set(m.seat, m.note); else this.seatNotes.delete(m.seat);
      this.refreshNotes();
      // the note in your hand was taken back or reported away
      if (!m.note && this.notesUi.mode === 'read' && this.self?.seat === m.seat) this.notesUi.close();
    });
    on('noteResult', (m) => {
      if (!m.ok) { if (this.notesUi.mode === 'write') this.notesUi.failed(m.text); else this.hud.notice(m.text); return; }
      this.notesUi.close();
      this.audio.sfx('paper');
      this.hud.notice('Your note is tucked into the seat. Whoever sits here next will find it.');
    });
    on('snow', (m) => this.snowPlay.onMsg(m, this.net.now(), this.snowPeople()));
    on('emote', (m) => {
      if (m.id === this.selfId) return;
      const p = this.players.get(m.id); if (!p) return;
      p.avatar.playEmote(m.e);
      this.audio.sfx(m.e, this.heard(p.x, p.z));
      this.cleaner.react(m.e, p);
    });
    on('chat', (m) => {
      if (this.muted.has(m.id)) return;
      const who = m.id === this.selfId ? null : this.players.get(m.id);
      if (m.id === this.selfId) this.self?.avatar.say(m.text); else who?.avatar.say(m.text);
      this.hud.chatLine(m.id === this.selfId ? 'You' : (who?.name || 'Someone'), m.text);
    });
    on('typing', (m) => {
      if (this.muted.has(m.id)) return;
      this.players.get(m.id)?.avatar.setDraft(m.text, m.done);
    });
    on('cup', (m) => { const p = this.players.get(m.id); if (p) p.avatar.setCup(m.on); });
    on('profile', (m) => {
      const p = this.players.get(m.id); if (!p) return;
      if (p.name !== m.name) { p.name = m.name; p.avatar.setName(m.name); }
      if (m.look) p.avatar.setLook(m.look);
      this.hud.peopleChanged();
    });
    on('correct', (m) => { if (this.self) { this.self.x = m.x; this.self.z = m.z; } });
    on('message', (m) => {
      this.board.upsert(m.message, { isNew: !!m.fresh });
      if (this.lists.upsert(m.message)) this.refreshLists();
      this.hud.archiveLive(m.message);
    });
    on('helpful', (m) => {
      if (this.lists.helpfulChanged(m.serial, m.count)) this.refreshLists();
      this.hud.helpfulLive?.(m.serial, m.count);
    });
    on('notice', (m) => this.hud.notice(m.text));
    on('status', (s) => this.hud.connection(s));
  }

  /** Rebuild the "in the lounge now" board about once a second. */
  updatePeopleBoard(dt) {
    this.peopleT = (this.peopleT || 0) - dt;
    if (this.peopleT > 0) return;
    this.peopleT = 1;
    const fmt = (ms) => (ms ? this.timeFmt.format(new Date(ms)) : '');
    const status = (p, seated, cup, moving, away) => (away ? 'AWAY' : p?.doze === true && seated ? 'DOZING' : seated ? 'SEATED' : cup ? 'WITH COFFEE' : moving ? 'WALKING' : 'WAITING');
    const list = [];
    if (this.self && this.mode === 'lounge') list.push({ name: this.selfName, arrived: fmt(this.selfSince), self: true, status: status(this.self, this.self.seat != null, this.self.cup, this.self.speed > 0.3, false), since: this.selfSince || 0 });
    for (const p of this.players.values()) list.push({ name: p.name, arrived: fmt(p.since), status: status(p, p.seat != null, p.avatar.cup.visible, p.speed > 0.5, p.away), since: p.since || 0 });
    list.sort((a, b) => (b.self ? 1 : 0) - (a.self ? 1 : 0) || a.since - b.since);
    this.people.setHere(list);
  }

  refreshLists() {
    clearTimeout(this.listTimer);
    this.listTimer = setTimeout(() => api.boardMessages().then((d) => this.lists.set(d)).catch(() => {}), 800);
  }

  upsertPlayer(p) {
    let r = this.players.get(p.id);
    if (!r) {
      r = { id: p.id, avatar: new Avatar({ name: p.name, look: p.look }), x: p.x, z: p.z, ry: p.ry, tx: p.x, tz: p.z, tr: p.ry, name: p.name, seat: null, anim: p.a, speed: 0 };
      r.avatar.root.userData.playerId = p.id; // so the crosshair can pick them
      this.scene.add(r.avatar.root);
      this.players.set(p.id, r);
    }
    r.tx = p.x; r.tz = p.z; r.tr = p.ry; r.anim = p.a; r.away = p.away; r.since = p.since;
    if (r.name !== p.name) { r.name = p.name; r.avatar.setName(p.name); }
    r.seat = p.seat;
    if (p.seat != null) this.seatsTaken.set(p.seat, p.id);
    r.avatar.setCup(p.cup);
    if (p.look) r.avatar.setLook(p.look);
    r.doze = dozeState(p.doze); r.avatar.setDoze(r.doze);
  }
  removePlayer(id) {
    const r = this.players.get(id); if (!r) return;
    r.avatar.dispose(); this.players.delete(id); this.coopUi.dropFrom(id);
    for (const [sid, pid] of this.seatsTaken) if (pid === id) this.seatsTaken.delete(sid);
  }
  musicTrack() { return trackAt(musicPosition(this.music, this.net.now())); }
  syncMusicNow() { if (this.mode === 'lounge') this.audio.syncMusic(this.music, this.net.now()); }
  requestTrack(i) { this.net.send({ t: 'music', track: i }); }
  musicPaused() { return !!this.music?.paused; }
  toggleMusicPause() { this.net.send({ t: 'music', action: this.music?.paused ? 'resume' : 'pause' }); }

  peopleList() { return [...this.players.values()].map((p) => ({ id: p.id, name: p.name })); }

  // ------------------------------------------------------------ actions
  // ------------------------------------------------------------ two-person actions
  coopTarget(pl, point) {
    return { kind: 'coop', id: pl.id, label: pl.seat != null ? `${pl.name} is sitting down` : `Shake hands, high five... with ${pl.name}`, point };
  }
  offerCoop(k) {
    const s = this.self, pl = this.players.get(this.coopWith);
    if (!s || !pl) return;
    if (Math.hypot(pl.x - s.x, pl.z - s.z) > COOP_RANGE) { this.hud.notice(`Get a little closer to ${pl.name} first.`); return; }
    this.net.send({ t: 'coop', to: pl.id, k });
    this.hud.notice(`You offered ${pl.name} a ${COOP[k].label.toLowerCase()} - waiting for them to accept.`);
    clearTimeout(this.coopWait);
    this.coopWait = setTimeout(() => this.hud.notice(`${pl.name} didn't answer.`), 16_000);
  }
  /** Both people step to their places facing each other and play it together. */
  startCoop(m) {
    const c = COOP[m.k]; if (!c) return;
    const ux = Math.sin(m.dir), uz = Math.cos(m.dir), h = c.gap / 2;
    // a faces along dir, b faces back; 'side' moves each one to their own left (a's left is (uz, -ux)).
    const sd = c.side || 0, lx = uz * sd, lz = -ux * sd;
    const spots = { [m.a]: { x: m.x - ux * h + lx, z: m.z - uz * h + lz, ry: m.dir }, [m.b]: { x: m.x + ux * h - lx, z: m.z + uz * h - lz, ry: m.dir + Math.PI } };
    for (const id of [m.a, m.b]) {
      const to = spots[id];
      if (id === this.selfId) {
        const s = this.self; if (!s || s.seat != null) continue;
        this.goal = null; this.input.keys.clear();
        this.coopMove = { from: { x: s.x, z: s.z, ry: s.ry }, to, t: 0, len: c.len };
        s.avatar.playCoop(m.k, c.len);
      } else {
        const pl = this.players.get(id); if (!pl) continue;
        pl.tx = to.x; pl.tz = to.z; pl.tr = to.ry; pl.coopUntil = performance.now() + c.len * 1000;
        pl.avatar.playCoop(m.k, c.len);
      }
    }
    const mine = m.a === this.selfId || m.b === this.selfId;
    this.audio.sfx('co:' + m.k, mine ? {} : this.heard(m.x, m.z));
    if (mine) {
      clearTimeout(this.coopWait);
      const other = this.players.get(m.a === this.selfId ? m.b : m.a);
      if (other) this.hud.notice(`${COOP[m.k].label} with ${other.name}!`);
    }
  }

  jump() {
    const s = this.self; if (!s || s.seat != null || s.avatar.body.jumping || s.avatar.body.emote === 'angel') return;
    s.avatar.playEmote('jump'); this.net.send({ t: 'emote', e: 'jump' });
    this.audio.sfx('jump');
    this.cleaner.react('jump', s);
  }
  /** A sip of the coffee in your hand (key 6, or the Sip button). */
  sip() {
    const s = this.self; if (!s) return;
    if (!s.cup) { this.hud.notice('No coffee in hand. LeanBean at the coffee corner will make you one.'); return; }
    if (s.avatar.cupEmpty) { this.hud.notice('Your cup is empty. Hand it back to LeanBean for another.'); return; }
    if (s.avatar.body.emote) return; // one thing at a time
    this.emote('sip');
    if (s.avatar.mug.fill <= 1 / SIPS + 0.001) setTimeout(() => this.hud.notice('That was the last of it. LeanBean will happily pour another.'), 2200);
  }
  // ------------------------------------------------------------ snow
  /** Everyone, for the snowballs and snowmen: { id, x, z, y, top, avatar, self }. */
  snowPeople() {
    const out = [];
    const s = this.self;
    if (s && this.mode === 'lounge' && s.seat == null) out.push({ id: this.selfId, x: s.x, z: s.z, y: (s.y || 0) + (s.avatar.body.jumpY || 0), top: s.avatar.body.topY || 1.85, avatar: s.avatar, self: true });
    for (const p of this.players.values()) {
      if (p.seat != null || p.away) continue;
      const r = p.avatar.root.position;
      out.push({ id: p.id, x: r.x, z: r.z, y: r.y + (p.avatar.body.jumpY || 0), top: p.avatar.body.topY || 1.85, avatar: p.avatar, self: false });
    }
    return out;
  }
  /** F (or the Throw button, or a click out on the balcony): throw a snowball where you're looking. */
  throwSnow() {
    const s = this.self; if (!s || this.mode !== 'lounge') return;
    if (!onBalcony(s.x, s.z) || s.seat != null) { if (s.seat == null) this.hud.notice('Snowball fights happen out on the balcony - through the glass door.'); return; }
    const now = performance.now();
    if (now - (this.lastThrow || 0) < SNOW.throwGap) return;
    this.lastThrow = now;
    // aim: where the middle of the screen points - at someone, or the ground, or far away
    const cam = this.camera, fwd = new THREE.Vector3(); cam.getWorldDirection(fwd);
    let aim = null, best = 0.7;
    for (const q of this.snowPeople()) {
      if (q.self) continue;
      const c = new THREE.Vector3(q.x, q.y + 1.2, q.z), rel = c.clone().sub(cam.position), along = rel.dot(fwd);
      if (along < 1 || along > 30) continue;
      const miss = rel.addScaledVector(fwd, -along).length();
      if (miss < best) { best = miss; aim = c; }
    }
    if (!aim) {
      const t = fwd.y < -0.02 ? (0 - cam.position.y) / fwd.y : Infinity;
      aim = cam.position.clone().addScaledVector(fwd, Math.min(t, 24));
    }
    const hand = new THREE.Vector3(s.x, (s.y || 0) + 1.55, s.z);
    let dx = aim.x - hand.x, dz = aim.z - hand.z, flat = Math.hypot(dx, dz);
    if (flat < 1.5) { // aiming at your own feet: lob it ahead instead
      const yaw = this.camMode === 'free' ? s.ry : this.cam.yaw + Math.PI;
      dx = Math.sin(yaw); dz = Math.cos(yaw); flat = 1; aim.set(hand.x + dx * 8, 0.6, hand.z + dz * 8); dx *= 8; dz *= 8; flat = 8;
    }
    const v = SNOW.throwSpeed, g = SNOW.gravity, dy = aim.y - hand.y;
    const disc = v ** 4 - g * (g * flat * flat + 2 * dy * v * v);
    const ang = disc >= 0 ? Math.atan((v * v - Math.sqrt(disc)) / (g * flat)) : Math.PI / 4; // the flatter arc that gets there
    const vel = new THREE.Vector3((dx / flat) * Math.cos(ang) * v, Math.sin(ang) * v, (dz / flat) * Math.cos(ang) * v);
    s.ry = Math.atan2(dx, dz); // turn to throw
    if (this.camMode !== 'free') this.cam.yaw = s.ry + Math.PI;
    const from = hand.clone().addScaledVector(new THREE.Vector3(dx / flat, 0, dz / flat), 0.35);
    s.avatar.playEmote('throw');
    this.snowPlay.throwBall(from.x, from.y, from.z, vel);
  }
  /** G (or the Snow angel button): lie back in the snow and make an angel. Out on the balcony only. */
  snowAngel() {
    const s = this.self; if (!s || this.mode !== 'lounge' || s.seat != null) return;
    if (!onBalcony(s.x, s.z) || s.z < ROOM.windowZ + 0.3) { this.hud.notice('Snow angels need snow - out on the balcony, through the glass door.'); return; }
    if (s.avatar.body.emote === 'angel' || s.avatar.body.jumping) return;
    this.emote('angel');
  }
  /** A snowball got you: a splash of snow over the screen. */
  hitBySnow() {
    const el = document.getElementById('snow-splat'); if (!el) return;
    el.style.setProperty('--sx', `${20 + Math.random() * 60}%`); el.style.setProperty('--sy', `${25 + Math.random() * 50}%`);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }

  emote(e) { if (!this.self) return; this.self.avatar.playEmote(e); this.net.send({ t: 'emote', e }); this.audio.sfx(e); this.cleaner.react(e, this.self); }

  /** How loud, and from which side, a sound at (x, z) is for us: quieter with distance. */
  heard(x, z) {
    const cam = this.camera.position, d = Math.hypot(cam.x - x, cam.z - z);
    const right = (this._right ||= new THREE.Vector3()).set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    return { gain: Math.min(1, 1.15 / (1 + (d / 7) ** 2)), pan: ((x - cam.x) * right.x + (z - cam.z) * right.z) / Math.max(1, d) };
  }
  /** Live typing: send what is in the speech bubble, at most ~8 times a second
   *  (the latest text always goes out). Empty text clears it for everyone. */
  sendDraft(text, done = false) {
    this.draftText = String(text).slice(0, 52);
    const now = performance.now();
    const flush = (fin = false) => { this.draftTimer = null; this.lastDraftAt = performance.now(); this.net.send({ t: 'typing', text: this.draftText, done: fin }); };
    if (done || !this.draftText) {
      // Finished or erased: send right away. Your own head shows what was left.
      clearTimeout(this.draftTimer); this.draftTimer = null;
      if (this.draftText) this.self?.avatar.say(this.draftText); else this.self?.avatar.clearBubble();
      return flush(done);
    }
    if (this.draftTimer) return;
    const wait = 120 - (now - (this.lastDraftAt || 0));
    if (wait <= 0) flush(); else this.draftTimer = setTimeout(flush, wait);
  }

  say(text) {
    clearTimeout(this.draftTimer); this.draftTimer = null; this.net.send({ t: 'chat', text }); }

  interactionTarget() {
    const s = this.self; if (!s) return null;
    if (s.seat != null) {
      const here = SEATS[s.seat];
      if (here?.piano || here?.game) return { kind: 'stand', label: here.piano ? 'Stop playing' : 'Leave the table' };
      const note = this.noteIn(s.seat);
      return { kind: 'stand', label: note ? 'Stand up  ·  N: read the note in this seat' : noteSeat(here) ? 'Stand up  ·  N: leave a note in this seat' : 'Stand up' };
    }
    const d = (p) => Math.hypot(p.x - s.x, p.z - s.z);
    if (d({ x: POINTS.kiosk.x, z: POINTS.kiosk.z + 0.8 }) < 1.6) return { kind: 'kiosk', label: 'Leave a message' };
    if (d(COFFEE_SPOT) < 2.4) return { kind: 'talk', label: 'Talk to LeanBean (coffee, music, lights)' };
    let best = null, bd = 1.5;
    for (const seat of SEATS) {
      if (this.seatsTaken.has(seat.id)) continue;
      const dist = d(seat);
      if (dist < bd) { bd = dist; best = seat; }
    }
    if (best) return { kind: 'sit', seat: best, label: seatLabel(best) + (this.noteIn(best.id) ? ' - there is a note tucked into this seat' : '') };
    let near = null, nd = 1.6;
    for (const pl of this.players.values()) { const dd = d(pl); if (pl.seat == null && dd < nd && (pl.z > ROOM.windowZ) === (s.z > ROOM.windowZ)) { nd = dd; near = pl; } }
    if (near) return this.coopTarget(near);
    if (s.z < -6.5 && Math.abs(s.x) < 6) return { kind: 'archive', label: 'Read every message' };
    if (s.z < -6.5 && s.x < -8) return { kind: 'lists', label: 'Read the latest and most upvoted messages' };
    if (s.x > 15.5 && s.z > -7.5 && s.z < 7.5) return { kind: 'boards', label: "See who's here and who has passed through" };
    return null;
  }

  // ------------------------------------------------------------ notes left behind
  /** The note in a seat, unless this visitor reported it. */
  noteIn(seatId) { const n = this.seatNotes.get(seatId); return n && !this.hiddenNotes.has(n.id) ? n : null; }
  refreshNotes() { this.notePapers.set([...this.seatNotes.values()].filter((n) => !this.hiddenNotes.has(n.id)).map((n) => n.seat)); }
  /** Sat down: if a note is tucked in here, take it out and read it. */
  foundNote(seatId) {
    const n = seatId != null ? this.noteIn(seatId) : null;
    if (!n) return;
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => {
      if (this.self?.seat !== seatId || this.notesUi.open || this.coopUi.open) return;
      this.audio.sfx('paper');
      this.notesUi.read(n);
    }, 650);
  }
  /** N: read the note in your seat, or write one to leave there. */
  noteKey() {
    const s = this.self; if (!s) return;
    if (s.seat == null) return this.hud.notice('Sit down first - notes are tucked into seats for the next person who sits there.');
    if (!noteSeat(SEATS[s.seat])) return;
    if (this.notesUi.open) return this.notesUi.close();
    const n = this.noteIn(s.seat);
    if (n) { this.audio.sfx('paper'); this.notesUi.read(n); return; }
    if (this.seatNotes.has(s.seat)) return this.hud.notice('There is already a note in this seat. Try another one.');
    this.input.keys.clear();
    this.notesUi.write({ name: this.selfName });
  }

  // ------------------------------------------------------------ dozing off
  /** Seated and nothing pressed or moved for a while (or the tab in the background): doze off. */
  checkDoze() {
    const s = this.self;
    if (!s || this.mode !== 'lounge' || this.net.status !== 'connected') return;
    const seat = s.seat != null ? SEATS[s.seat] : null;
    const idle = (performance.now() - this.lastActive) / 1000;
    const can = !!(seat && dozeSeat(seat) && !this.notesUi.open);
    const want = !can ? false : document.hidden || idle > DOZE_AFTER ? true : idle > DROWSY_AFTER ? 'drowsy' : false;
    if (want === (s.doze || false)) return;
    s.doze = want; s.avatar.setDoze(want);
    this.net.send({ t: 'doze', on: want });
  }

  // ------------------------------------------------------------ tea for two
  /** Pairs of people sitting side by side share a pot of tea (and you're told who you're with). */
  updateTea(dt) {
    this.teaT = (this.teaT || 0) - dt;
    if (this.teaT <= 0) {
      this.teaT = 0.5;
      const taken = [...this.seatsTaken].map(([sid, pid]) => ({ seat: SEATS[sid], pid })).filter((o) => o.seat);
      const pairs = [];
      for (let i = 0; i < taken.length; i++) for (let j = i + 1; j < taken.length; j++) {
        const a = taken[i], b = taken[j];
        if (a.pid === b.pid || !seatNeighbours(a.seat, b.seat)) continue;
        pairs.push([a.seat, b.seat]);
        const mine = a.pid === this.selfId ? b : b.pid === this.selfId ? a : null;
        if (mine && this.mode === 'lounge') {
          const key = `${mine.pid}:${Math.min(a.seat.id, b.seat.id)}-${Math.max(a.seat.id, b.seat.id)}`;
          if (!this.teaGreeted.has(key)) {
            this.teaGreeted.add(key);
            const who = this.players.get(mine.pid)?.name || 'someone';
            this.hud.notice(`You're sitting with ${who}. LeanBean sends over a pot of tea for two.`);
            this.audio.sfx('tea');
          }
        }
      }
      // forget greetings for pairs that have split up, so sitting together again says hello again
      const live = new Set(pairs.map(([a, b]) => `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`));
      for (const k of [...this.teaGreeted]) if (!live.has(k.split(':')[1])) this.teaGreeted.delete(k);
      this.tea.sync(pairs);
    }
    this.tea.update(dt);
    this.notePapers.update(dt, this.seatsTaken);
  }

  // ------------------------------------------------------------ weather
  /** 'local' (the weather where you are) or a kind from shared/weather.js. */
  setWeatherPref(v) {
    this.weatherPref = v === 'local' || WEATHER_KINDS.includes(v) ? v : 'local';
    try { localStorage.setItem('wr.weather', this.weatherPref); } catch {}
    this.applyWeather();
  }
  async applyWeather() {
    clearTimeout(this.weatherTimer);
    const pref = this.weatherPref;
    if (pref !== 'local') { this.weather.set(pref, 1); this.hud.weather?.(weatherWords(pref, 1)); return; }
    this.weatherTimer = setTimeout(() => this.applyWeather(), 20 * 60_000); // check again now and then
    let w = null;
    try { w = await api.weather(); } catch {}
    if (this.weatherPref !== 'local') return;
    const kind = w?.kind && WEATHER_KINDS.includes(w.kind) ? w.kind : 'clear';
    const first = !this.weatherSet; this.weatherSet = true;
    this.weather.set(kind, w?.intensity ?? 1, { now: first });
    this.hud.weather?.(w?.kind ? `${weatherWords(kind, w.intensity)}${w.temp != null ? `, ${w.temp}°C` : ''}` : '');
  }

  // ------------------------------------------------------------ piano
  atGame() { const s = this.self; return !!(s && s.seat != null && SEATS[s.seat]?.game); }
  /** side -> name of who sits at that game's chairs. */
  gameNames(game) {
    const out = {};
    for (const [sid, pid] of this.seatsTaken) { const st = SEATS[sid]; if (st?.game !== game) continue; out[st.side] = pid === this.selfId ? `${this.selfName || 'You'} (you)` : this.players.get(pid)?.name || 'Someone'; }
    return out;
  }
  atPiano() { const s = this.self; return !!(s && s.seat != null && SEATS[s.seat]?.piano); }

  /** Keys while seated at the piano: notes, Space = sustain pedal, Esc/Backspace = get up. */
  pianoKeyDown(e) {
    this.pianoDown ||= new Map();
    const n = PIANO_CODES[e.code];
    if (n != null && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!e.repeat && !this.pianoDown.has(e.code)) { this.pianoDown.set(e.code, n); this.playNote(n, true); }
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.pedal(true); return; }
    if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); this.net.send({ t: 'stand' }); return; }
    if (e.key === 'Enter') { e.preventDefault(); document.body.classList.remove('ui-hidden'); document.exitPointerLock?.(); this.hud.focusChat(); }
  }

  playNote(n, on) {
    this.audio.start();
    if (on) this.audio.pianoOn(this.selfId, n); else this.audio.pianoOff(this.selfId, n);
    this.lounge.piano.press(n, on);
    this.hud.pianoKey(n, on);
    if (on) { this.self?.avatar.tapKey(...pianoHand(n)); this.cleaner.react('piano', PIANO); }
    this.net.send({ t: 'note', n, on: on ? 1 : 0 });
  }

  pedal(down) { this.audio.pianoPedal(this.selfId, down); this.hud.pianoPedal(down); }

  /** Lift every key we are holding (got up, or the window lost focus). */
  releasePiano() {
    if (!this.pianoDown?.size && !this.audio.piano) return;
    for (const n of this.pianoDown?.values() || []) { this.lounge.piano.press(n, false); this.hud.pianoKey(n, false); this.net.send({ t: 'note', n, on: 0 }); }
    this.pianoDown?.clear();
    this.audio.pianoAllOff(this.selfId);
    this.hud.pianoPedal(false);
  }

  interact() {
    // What the crosshair is on takes priority; otherwise whatever is nearby.
    if (this.aim && this.aim.kind !== 'none' && this.perform(this.aim)) return;
    const t = this.interactionTarget(); if (!t) return;
    if (t.kind === 'sit') return this.perform({ kind: 'sit', seat: t.seat });
    this.perform(t);
  }

  // ------------------------------------------------------------ simulation
  moveSelf(dt) {
    const s = this.self;
    if (s.seat != null) {
      if (!this.standSent && this.input.keys.size) { this.standSent = true; this.net.send({ t: 'stand' }); setTimeout(() => { this.standSent = false; }, 800); }
      const seat = SEATS[s.seat];
      s.x = seat.x; s.z = seat.z; s.ry = seat.yaw; s.speed = 0; s.y = 0;
      return;
    }
    if (this.coopMove) {
      // A handshake / high five / hug in progress: step into place, then hold still.
      const c = this.coopMove; c.t += dt;
      const u = Math.min(1, c.t / 0.35), e = u * u * (3 - 2 * u);
      s.x = c.from.x + (c.to.x - c.from.x) * e; s.z = c.from.z + (c.to.z - c.from.z) * e;
      const dr = ((c.to.ry - c.from.ry + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      s.ry = c.from.ry + dr * e;
      s.speed = u < 1 ? 1.2 : 0;
      if (this.camMode !== 'free') this.cam.yaw = s.ry + Math.PI;
      if (c.t > c.len) this.coopMove = null;
      return;
    }
    const k = this.input.keys;
    const fz = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    let fx = (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0);
    // Behind-the-character camera: A/D turn you (and the camera with you) instead of stepping sideways.
    if (this.camMode === 'follow' && fx) { this.goal = null; this.cam.yaw += fx * TURN_SPEED * dt; s.ry += fx * TURN_SPEED * dt; fx = 0; }
    s.speed = 0;
    if (fx || fz) {
      this.goal = null; // keys take over from tap-to-walk
      const len = Math.hypot(fx, fz);
      const yaw = this.cam.yaw + Math.PI; // direction the camera looks
      const dx = (fz * Math.sin(yaw) + fx * Math.cos(yaw)) / len, dz = (fz * Math.cos(yaw) - fx * Math.sin(yaw)) / len;
      const v = k.has('shift') ? SPRINT_SPEED : WALK_SPEED;
      s.x += dx * v * dt; s.z += dz * v * dt;
      if (this.camMode === 'free') { // free look: turn to face where you walk
        const target = Math.atan2(dx, dz);
        const diff = ((target - s.ry + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        s.ry += diff * Math.min(1, dt * 10);
      }
      s.speed = v;
    } else if (this.goal) {
      const g = this.goal;
      const dx = g.x - s.x, dz = g.z - s.z, d = Math.hypot(dx, dz);
      if (d < g.radius) { this.goal = null; g.onArrive?.(); }
      else {
        const target = Math.atan2(dx, dz);
        const diff = ((target - s.ry + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        s.ry += diff * Math.min(1, dt * 8);
        const step = Math.min(d, WALK_SPEED * dt * (Math.abs(diff) > 1.2 ? 0.4 : 1));
        s.x += (dx / d) * step; s.z += (dz / d) * step;
        s.speed = WALK_SPEED;
        if (d < g.best - 0.05) { g.best = d; g.stuckT = 0; } else if ((g.stuckT += dt) > 1.2) this.goal = null;
      }
    }
    // Behind-the-character and first-person cameras: you face where the camera looks
    // (the mouse turns you; in first person A/D strafe, behind the character they turn you).
    if (this.camMode !== 'free' && !this.goal) {
      const diff = ((this.cam.yaw + Math.PI - s.ry + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      s.ry += diff * Math.min(1, dt * 14);
    }
    if (this.marker?.visible) {
      if (!this.goal) { this.marker.material.opacity -= dt * 3; if (this.marker.material.opacity <= 0) this.marker.visible = false; }
    }
    this.collide(s);
  }
  collide(s) {
    const feet = (s.y || 0) + (s.avatar.body.jumpY || 0);   // how high your feet are right now
    for (let iter = 0; iter < 2; iter++) {
      for (const [x0, z0, x1, z1, h] of this.colliders) {
        if (h != null && feet >= h - 0.06) continue;            // high enough: over (or onto) it
        const cx = Math.max(x0, Math.min(s.x, x1)), cz = Math.max(z0, Math.min(s.z, z1));
        const dx = s.x - cx, dz = s.z - cz; const d = Math.hypot(dx, dz);
        if (d < RADIUS) {
          if (d > 1e-5) { s.x = cx + (dx / d) * RADIUS; s.z = cz + (dz / d) * RADIUS; }
          else { // inside: push out along the shallowest axis
            const opts = [[s.x - x0, -1, 0], [x1 - s.x, 1, 0], [s.z - z0, 0, -1], [z1 - s.z, 0, 1]].sort((a, b) => a[0] - b[0]);
            s.x += opts[0][1] * (opts[0][0] + RADIUS); s.z += opts[0][2] * (opts[0][0] + RADIUS);
          }
        }
      }
      ({ x: s.x, z: s.z } = clampWalk(s.x, s.z)); // the lounge, the doorway and the arrivals corridor
    }
    // Standing on low furniture: land on top of it when coming down, drop off when walking off.
    let support = 0;
    for (const [x0, z0, x1, z1, h] of this.colliders) if (h != null && feet >= h - 0.06 && s.x > x0 && s.x < x1 && s.z > z0 && s.z < z1) support = Math.max(support, h);
    const body = s.avatar.body, base = s.y || 0;
    if (support !== base) {
      const total = base + body.jumpY;
      if (support > base) { if (total >= support - 0.06) { s.y = support; body.jumpY = Math.max(0, total - support); } }
      else { s.y = support; body.jumpY = total - support; if (body.jumpV > 0 && body.jumpY === 0) body.jumpV = 0; } // walked off the edge: fall
    }
  }
  sendState(now) {
    const s = this.self; if (!s || s.seat != null) return;
    const a = s.speed > 0 ? 'walk' : 'idle';
    const L = this.lastSent;
    const changed = Math.abs(L.x - s.x) > 0.01 || Math.abs(L.z - s.z) > 0.01 || Math.abs(L.ry - s.ry) > 0.02 || L.a !== a || Math.abs((L.y || 0) - (s.y || 0)) > 0.02;
    if ((changed && now - L.t > 100) || now - L.t > 3000) {
      this.net.send({ t: 'state', x: +s.x.toFixed(3), z: +s.z.toFixed(3), ry: +s.ry.toFixed(3), a, y: +(s.y || 0).toFixed(2) });
      Object.assign(L, { x: s.x, z: s.z, ry: s.ry, a, t: now, y: s.y || 0 });
    }
  }

  updateCamera(dt) {
    const cam = this.camera;
    if (this.mode !== 'lounge' || !this.self) {
      // A slow drift through the lounge behind the title screens.
      this.cam.intro += dt * 0.025;
      const t = this.cam.intro;
      cam.position.set(Math.sin(t) * 9, 2.4 + Math.sin(t * 0.7) * 0.4, -4 + Math.cos(t * 0.8) * 2);
      cam.lookAt(Math.sin(t + 0.6) * 12, 2.2, 40);
      return;
    }
    const s = this.self;
    const target = new THREE.Vector3(s.x, (s.seat != null ? 1.35 : 1.6) + (s.y || 0), s.z);
    // Locked cameras follow your facing when something else turns you (walking to a spot, sitting down).
    if (this.camMode !== 'free' && (this.goal || s.seat != null)) {
      const d = ((s.ry + Math.PI - this.cam.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.cam.yaw += d * Math.min(1, dt * 4);
    }
    const { yaw, pitch, dist } = this.cam;
    // Zoom (hold middle mouse): look from the character's eyes with a narrow lens.
    this.zoomT = (this.zoomT || 0) + ((this.zoomHeld ? 1 : 0) - (this.zoomT || 0)) * Math.min(1, dt * 12);
    const fov = NORMAL_FOV + (ZOOM_FOV - NORMAL_FOV) * this.zoomT;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (this.camMode === 'first') {
      // First person: from your eyes, looking where the mouse points; your own body is hidden.
      const fwd = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      const eye = target.clone().add(new THREE.Vector3(0, 0.08, 0)).addScaledVector(new THREE.Vector3(fwd.x, 0, fwd.z).normalize(), 0.22);
      cam.position.copy(eye);
      cam.lookAt(eye.clone().add(fwd));
      s.avatar.root.visible = false;
      return;
    }
    if (this.zoomT > 0.02) {
      const fwd = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      const eye = target.clone().add(new THREE.Vector3(0, 0.05, 0));
      const third = target.clone().add(fwd.clone().multiplyScalar(-dist));
      this.clampCamera(third, s);
      cam.position.copy(third.lerp(eye, this.zoomT));
      cam.lookAt(cam.position.clone().add(fwd));
      s.avatar.root.visible = this.zoomT < 0.5;
      return;
    }
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // Slide the camera in along its line of sight rather than through the floor, the ceiling, a
    // wall or the window, so it stays behind you (just closer) at the edges of the room and balcony.
    let d = Math.min(dist, this.cameraReach(target, dir, s));
    d = Math.max(0.6, d);
    const want = target.clone().addScaledVector(dir, d);
    // pulled in close by a wall or the glass: rise up a little and look down at you, rather than
    // sit on your shoulder
    if (d < dist - 0.2) {
      const room = (s.z > ROOM.windowZ && want.z > 16.6 ? 9 : ROOM.ceilingY - 0.35) - want.y;
      want.y += Math.max(0, Math.min((dist - d) * 0.15, 0.6, room));
    }
    this.clampCamera(want, s);
    cam.position.lerp(want, Math.min(1, dt * 10));
    cam.lookAt(target);
    // Hide your own head when the camera is right on top of it.
    // Hide your own character (for you only) when the camera is on top of it or looking steeply up from under it.
    s.avatar.root.visible = cam.position.distanceTo(target) > 0.7 && pitch > -0.55;
  }

  /** Character ground shadows follow the sun: longer when it's low, gone soft and round at night. */
  updateGroundShadows() {
    const st = this.day.state, sun = this.day.sun;
    const d = this._sunTmp ||= new THREE.Vector3();
    d.copy(sun.position).sub(sun.target.position).normalize();
    const horiz = Math.hypot(d.x, d.z);
    if (st.sunElev > 0.02 && horiz > 1e-3) {
      GROUND_SHADOW.dx = -d.x / horiz; GROUND_SHADOW.dz = -d.z / horiz; // away from the sun
      GROUND_SHADOW.stretch = Math.min(1.4, (0.55 * horiz) / Math.max(d.y, 0.2)) * st.daylight;
      blobMat.opacity = 0.14 + 0.16 * st.daylight;
    } else {
      GROUND_SHADOW.stretch = 0;
      blobMat.opacity = 0.18;
    }
  }

  /** V: free look -> behind the character -> first person. */
  cycleCamera() {
    const modes = ['free', 'follow', 'first'], names = { free: 'Camera: free look', follow: 'Camera: behind your character - A/D turn', first: 'Camera: first person' };
    this.camMode = modes[(modes.indexOf(this.camMode) + 1) % modes.length];
    try { localStorage.setItem('wr.camMode', this.camMode); } catch {}
    if (this.camMode !== 'free' && this.self) this.cam.yaw = this.self.ry + Math.PI; // start looking where you face
    if (this.camMode !== 'first' && this.self) this.self.avatar.root.visible = true;
    this.hud.notice(names[this.camMode] + ' (V to change)');
  }

  /** How far the camera can back away from `t` along `dir` and stay in the space you're in:
   *  the lounge (up to the walls and the window), or the balcony (outside the glass - except
   *  back in through the open door - and under the canopy, up to past the end railings). */
  cameraReach(t, dir, s) {
    const M = 0.3, eps = 1e-4;
    const box = (x0, x1, y0, y1, z0, z1) => {
      let d = Infinity;
      if (dir.x > eps) d = Math.min(d, (x1 - t.x) / dir.x); else if (dir.x < -eps) d = Math.min(d, (x0 - t.x) / dir.x);
      if (dir.y > eps) d = Math.min(d, (y1 - t.y) / dir.y); else if (dir.y < -eps) d = Math.min(d, (y0 - t.y) / dir.y);
      if (dir.z > eps) d = Math.min(d, (z1 - t.z) / dir.z); else if (dir.z < -eps) d = Math.min(d, (z0 - t.z) / dir.z);
      return Math.max(0, d);
    };
    const W = ROOM.windowZ, ceil = ROOM.ceilingY - M, EAVE = 16.6;
    // pillars, the kiosk, plants... (and low things, if it would pass below their top)
    const things = (d) => {
      for (const [x0, z0, x1, z1, h] of this.colliders) {
        const m = 0.15, a0 = x0 - m, a1 = x1 + m, b0 = z0 - m, b1 = z1 + m;
        if (t.x > a0 && t.x < a1 && t.z > b0 && t.z < b1) continue; // standing in/at it
        let lo = 0, hi = d;
        for (const [o, v, mn, mx] of [[t.x, dir.x, a0, a1], [t.z, dir.z, b0, b1]]) {
          if (Math.abs(v) < eps) { if (o < mn || o > mx) { lo = hi + 1; break; } continue; }
          let e0 = (mn - o) / v, e1 = (mx - o) / v; if (e0 > e1) [e0, e1] = [e1, e0];
          lo = Math.max(lo, e0); hi = Math.min(hi, e1);
        }
        if (lo <= hi && lo < d && (h == null || t.y + dir.y * lo < h + 0.15)) d = Math.max(0, lo - 0.05);
      }
      return d;
    };
    if (s.z > W) {
      let d = box(-ROOM.halfWidth - 1.5, ROOM.halfWidth + 1.5, 0.4, 9, W + 0.35, 26);
      // the railings (ends and front): only out past them while well above the top rail
      // the railings: never out past the end ones (the rail would cut across the view); out
      // past the front one only while well above it
      for (const [o, v, lim, top] of [[t.x, dir.x, BALCONY.maxX - 0.2, Infinity], [t.x, dir.x, BALCONY.minX + 0.2, Infinity], [t.z, dir.z, BALCONY.maxZ - 0.2, BALCONY.railH + 0.9]]) {
        const dr = (lim - o) / v;
        if (v !== 0 && dr > 0 && dr < d && t.y + dir.y * dr < top) d = dr;
      }
      // the canopy over the balcony: no higher than its underside until past the eave
      if (dir.y > eps) { const dc = (ceil - t.y) / dir.y; if (t.z + dir.z * dc < EAVE) d = Math.min(d, dc); }
      // the window: only back in through the open door
      if (dir.z < -eps) {
        const dw = (W + 0.35 - t.z) / dir.z, D = BALCONY.door;
        const px = t.x + dir.x * dw, py = t.y + dir.y * dw;
        const door = Math.abs(px - D.x) < D.w / 2 - 0.25 && py < D.h - 0.2 && (this.lounge.balcony?.doorOpen ?? 0) > 0.6;
        if (dw < d) d = door ? Math.min(d, box(-ROOM.halfWidth + M, ROOM.halfWidth - M, 0.4, D.h - 0.2, W - 3, 26)) : dw;
      }
      return things(d);
    }
    if (inCorridor(s.x) || s.x < -18.5) return box(-1e9, 1e9, 0.4, ceil, -1e9, 1e9); // corridor / west doorway: floor and ceiling here, clampCamera does the rest
    return things(box(-ROOM.halfWidth + M, ROOM.halfWidth - M, 0.4, ceil, ROOM.backZ + M, W - M));
  }

  /** Keep the camera inside the space the character is in (the lounge, or the corridor). */
  clampCamera(v, s) {
    if (s.z > ROOM.windowZ) { // out on the balcony: the camera stays outside, except looking back in through the door
      const D = BALCONY.door;
      const throughDoor = Math.abs(v.x - D.x) < D.w / 2 - 0.25 && v.y < D.h - 0.2;
      v.x = THREE.MathUtils.clamp(v.x, -ROOM.halfWidth - 1.5, ROOM.halfWidth + 1.5);
      v.z = THREE.MathUtils.clamp(v.z, throughDoor ? ROOM.windowZ - 3 : ROOM.windowZ + 0.4, 26);
      v.y = THREE.MathUtils.clamp(v.y, 0.4, v.z < 16.6 ? ROOM.ceilingY - 0.3 : 9);
      return;
    }
    if (inCorridor(s.x)) {
      v.x = THREE.MathUtils.clamp(v.x, -28.9, s.x > -21.5 ? -17.5 : -20.45);
      v.z = THREE.MathUtils.clamp(v.z, -8.4, -3.1);
      v.y = THREE.MathUtils.clamp(v.y, 0.4, v.x < -20.3 ? 2.9 : ROOM.ceilingY - 0.3);
    } else {
      v.x = THREE.MathUtils.clamp(v.x, s.x < -18.5 && s.z > -7.6 && s.z < -3.9 ? -23 : -ROOM.halfWidth + 0.3, ROOM.halfWidth - 0.3);
      if (v.x < -ROOM.halfWidth + 0.3) { v.z = THREE.MathUtils.clamp(v.z, -7.5, -4.0); v.y = Math.min(v.y, 2.9); } // looking back through the doorway
      v.z = THREE.MathUtils.clamp(v.z, ROOM.backZ + 0.3, ROOM.windowZ - 0.3);
      v.y = THREE.MathUtils.clamp(v.y, 0.4, ROOM.ceilingY - 0.3);
    }
  }

  frame() {
    this.clockObj.update();
    if (document.body.classList.contains('opening-on')) return; // the opening letter covers everything
    const rawDt = this.clockObj.getDelta();
    const dt = Math.min(0.05, rawDt);
    const flapDt = Math.min(0.25, rawDt); // boards keep mechanical time even on slow frames
    const time = this.clockObj.getElapsed();
    const now = this.net.now();
    const phase = this.debugPhase ?? dayPhase(now, this.clock); // debugPhase: console-only override for testing
    const env = this.day.update(phase, time);
    this.updateGroundShadows();
    // the Sip button shows while you have a coffee in hand
    const sipOk = !!this.self?.cup && this.mode === 'lounge';
    if (sipOk !== this.sipShown) { this.sipShown = sipOk; const btn = document.querySelector('[data-emote="sip"]'); if (btn) btn.hidden = !sipOk; }
    this.exterior.update(dt, env);
    this.tree.update(dt, env);
    this.countdown.update(now);
    this.santa.update(dt, now, this.mode === 'lounge' ? this.camera : null);
    this.fireworks.update(dt, now, env, this.renderer, this.camera);
    this.pillarLights.update(dt, env);
    this.weather.update(dt, env);
    this.snow.update(dt, env);
    this.audio.setRain(this.mode === 'lounge' ? Math.min(1, this.weather.cur.rain * 1.1) : 0);
    // LeanBean reacts to everyone in the lounge (you and the other visitors).
    const crowd = [];
    if (this.self && this.mode === 'lounge') crowd.push({ id: this.selfId || 'me', x: this.self.x, z: this.self.z, name: this.selfName, self: true });
    if (this.mode === 'lounge') for (const p of this.players.values()) crowd.push({ id: p.id, x: p.x, z: p.z, name: p.name, self: false });
    this.leanBean.update(dt, crowd);
    this.cleaner.update(dt, phase * 1440, crowd);
    const doorMove = this.lounge.updateDoors(dt, this.cleaner.pos ? [...crowd, this.cleaner.pos] : crowd);
    const bal = this.lounge.balcony;
    bal.update(dt, env);
    const balMove = bal.updateDoor(dt, crowd);
    if (balMove && this.mode === 'lounge') this.audio.door(balMove === 'open', this.heard(bal.door.x, bal.door.z));
    this.snowPlay.update(dt, this.net.now(), this.mode === 'lounge' ? this.snowPeople() : [], { doorOpen: bal.doorOpen });
    if (this.self && this.mode === 'lounge') { // the Throw button shows out on the balcony
      const out = onBalcony(this.self.x, this.self.z) && this.self.seat == null;
      if (out !== this.throwShown) { this.throwShown = out; for (const b of document.querySelectorAll('[data-emote="throw"], [data-emote="angel"]')) b.hidden = !out; }
    }
    if (doorMove && this.mode === 'lounge') this.audio.door(doorMove === 'open', this.heard(this.lounge.door.x, this.lounge.door.z));
    // In the arrivals corridor the lounge music comes through the glass doors: muffled while
    // they are shut, opening up as they slide apart.
    {
      const me = this.mode === 'lounge' && this.self;
      const behind = me ? THREE.MathUtils.clamp((this.lounge.door.x - this.self.x) / 0.6, 0, 1) : 0;
      const outside = me ? THREE.MathUtils.clamp((this.self.z - ROOM.windowZ - 0.1) / 0.6, 0, 1) : 0; // out on the balcony
      this.audio.musicThroughGlass(Math.max(behind * (1 - 0.9 * this.lounge.doorOpen), outside * (1 - 0.6 * this.lounge.balcony.doorOpen)));
    }
    this.aircraft.update(now, this.clock, env, time);
    this.groundCrew.update(dt, now, this.clock, this.mode !== 'lounge' || !inCorridor(this.self?.x ?? 0));

    // Interior lighting: follows the daylight, fully on from 18:30 to 05:00 (in-game), and
    // LeanBean can turn it off for the whole lounge (the coffee corner stays lit).
    const L = this.lounge.lights;
    const wm = phase * 1440, ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
    const evening = Math.max(ramp(18 * 60, 18 * 60 + 30, wm), 1 - ramp(5 * 60, 5 * 60 + 30, wm)); // 18:00->18:30 up, 05:00->05:30 down
    const night = Math.max(env.lightsOn, evening, this.weather.state.gloom * 0.5); // a dark, rainy day: lights up a little
    this.lightLevel = (this.lightLevel ?? 1) + ((this.lightsOff ? 0 : 1) - (this.lightLevel ?? 1)) * Math.min(1, dt * 2.5);
    const on = this.lightLevel;
    for (const p of L.points) p.intensity = (2.3 + night * 3.3) * (0.08 + 0.92 * on);
    L.strips.emissiveIntensity = (0.75 + night * 0.65) * (0.06 + 0.94 * on);
    L.downlights.emissiveIntensity = (0.5 + night * 1.9) * (0.05 + 0.95 * on);
    L.ceiling.emissiveIntensity = (0.18 + night * 0.22) * (0.25 + 0.75 * on);
    L.fill.intensity = (0.35 + night * 0.45) * on; // soft even light so corners aren't dim
    L.lamps.emissiveIntensity = 0.3 + night * 0.6;
    L.coffee.intensity = 1.2 + night * 2.5;
    this.lounge.glass.reflectMat.envMapIntensity = 0.04 + env.lightsOn * 0.75;
    this.lounge.glass.glassMat.opacity = 0.05 + env.lightsOn * 0.12;
    // Bloom is for lights at night; by day the whole sky is above the threshold and turns to haze.
    this.bloom.strength = 0.02 + env.lightsOn * 0.45;
    const mins = phase * 1440;
    this.lounge.clock.minHand.rotation.z = -((mins % 60) / 60) * Math.PI * 2;
    this.lounge.clock.hourHand.rotation.z = -((mins / 60) % 12 / 12) * Math.PI * 2;

    // boards
    this.updatePeopleBoard(dt);
    this.updateTea(dt);
    this.musicT = (this.musicT || 0) - dt;
    if (this.musicT <= 0 && this.mode === 'lounge') { this.musicT = 1; this.audio.syncMusic(this.music, now); }
    // Only boards in view are drawn; the rest keep turning (for the sound) without drawing.
    this.camera.updateMatrixWorld();
    (this._vp ||= new THREE.Matrix4()).multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    (this._frustum ||= new THREE.Frustum()).setFromProjectionMatrix(this._vp);
    for (const d of BOARD_DISPLAYS) d.visible = d.mesh.visible && this._frustum.intersectsObject(d.mesh);
    if (this.visitStats) this.visitorBoard.set(this.visitStats);
    const flaps = this.people.update(flapDt) + this.board.update(flapDt) + this.lists.update(flapDt) + this.visitorBoard.update(flapDt);
    if (flaps && this.mode === 'lounge') {
      const s = this.self; const dist = s ? Math.hypot(s.x, s.z - ROOM.backZ) : 10;
      this.audio.flaps(flaps, dist);
    }

    // visitors
    if (this.self && this.mode === 'lounge') {
      const px = this.self.x, pz = this.self.z;
      this.moveSelf(dt);
      const s = this.self;
      if (s.seat == null) { this.snowPlay.afterMove(s, px, pz, this.net.now()); ({ x: s.x, z: s.z } = clampWalk(s.x, s.z)); }
      const seat = s.seat != null ? SEATS[s.seat] : null;
      s.avatar.root.position.set(s.x, s.y || 0, s.z);
      s.avatar.root.rotation.y = s.ry;
      const sAir = s.avatar.body.jumping;
      s.avatar.update(dt, { speed: s.speed, sitting: !!seat, piano: !!seat?.piano, recline: !!seat?.recline, wiggle: !!seat && !seat.piano && !seat.recline, seatHeight: seatHeight(seat) });
      if (sAir && !s.avatar.body.jumping) this.audio.sfx('land');
      this.sendState(performance.now());
      // While the mouse is captured, the crosshair picks the target (a few times a second).
      this.aimT = (this.aimT || 0) - dt;
      if (this.aimT <= 0) {
        this.aimT = 0.1;
        this.aim = this.isLocked?.() ? this.targetAt(window.innerWidth / 2, window.innerHeight / 2) : null;
      }
      const aimed = this.aim && this.aim.kind !== 'none' ? this.aim : null;
      const t = aimed || this.interactionTarget();
      this.hud.prompt(t && !seat?.piano ? t.label : null); // at the piano, its own panel explains the keys
    }
    for (const p of this.players.values()) {
      const k = Math.min(1, dt * 8);
      const px = p.x, pz = p.z;
      p.x += (p.tx - p.x) * k; p.z += (p.tz - p.z) * k;
      let diff = ((p.tr - p.ry + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      p.ry += diff * k;
      const v = Math.hypot(p.x - px, p.z - pz) / Math.max(dt, 1e-3);
      p.speed += ((p.anim === 'walk' ? Math.max(v, 1.5) : v > 0.3 ? v : 0) - p.speed) * Math.min(1, dt * 6);
      const seat = p.seat != null ? SEATS[p.seat] : null;
      p.y = (p.y || 0) + ((p.ty || 0) - (p.y || 0)) * Math.min(1, dt * 10);
      p.avatar.root.position.set(p.x, p.y, p.z);
      p.avatar.root.rotation.y = p.ry;
      const pAir = p.avatar.body.jumping;
      p.avatar.update(dt, { speed: seat ? 0 : p.speed, sitting: !!seat, piano: !!seat?.piano, recline: !!seat?.recline, wiggle: !!seat && !seat.piano && !seat.recline, seatHeight: seatHeight(seat) });
      if (pAir && !p.avatar.body.jumping) this.audio.sfx('land', this.heard(p.x, p.z));
    }

    // shared announcements: everyone hears the same one at the same moment
    const slot = currentAnnouncementSlot(now, this.clock);
    const ann = announcementForSlot(slot, this.clock);
    // Fetch the voiced clip a minute ahead so everyone hears it on time.
    if (this.mode === 'lounge' && ann && ann.atMs - now < 60_000 && ann.atMs - now > -2000) this.audio.prefetch(slot, ann.text);
    if (ann && now >= ann.atMs && now - ann.atMs < 4000 && !this.playedAnnouncements.has(slot)) {
      this.playedAnnouncements.add(slot);
      if (this.mode === 'lounge') { this.audio.announce(ann.text, slot); this.hud.caption(ann.text); }
    }
    this.audio.update(this.aircraft.audioStates, env);
    this.hud.time(formatWorldTime(mins));

    this.updateCamera(dt);
    if (this.self && this.hud.bubbleOpen) {
      // keep the speech-bubble input just above your character's head
      const p = this.self.avatar.root.position.clone(); p.y += this.self.avatar.body.topY + 0.25;
      p.project(this.camera);
      this.hud.placeBubble((p.x + 1) / 2 * window.innerWidth, (1 - p.y) / 2 * window.innerHeight);
    }
    if (!this.envCaptured) { this.captureReflections(); this.envCaptured = true; }
    // The sun's shadow map is redrawn every other frame: half the cost, and a shadow a frame
    // behind its owner isn't something anyone sees.
    const sm = this.renderer.shadowMap; sm.autoUpdate = false;
    if ((this.shadowTick = (this.shadowTick || 0) + 1) % 2) sm.needsUpdate = true;
    if (this.quality && !this.lite) this.composer.render(dt); else this.renderer.render(this.scene, this.camera);
    this.keepPace(rawDt);
    this.tvScreen.update(dt, { visible: this.mode === 'lounge', locked: !!this.isLocked?.() });
  }
}
