// A visitor in the lounge: the blocky character plus a name label, speech bubble
// and an optional coffee mug (steaming, with a sip animation).
import * as THREE from 'three';
import { makeCup, makeSteam, SIPS } from './scene/coffeeCup.js';
import { uiFont } from './fonts.js';
import { BlockyBody } from './blocky.js';
import { DEFAULT_LOOK, validateLook } from '../../shared/avatar.js';

// The face each emote wears (see pixelArt.js EXPRESSIONS); two-person emotes are all happy.
const EMOTE_FACE = {
  wave: 'happy', nod: 'happy', dance: 'happy', jump: 'happy',
  shrug: 'tired', sigh: 'sad', sip: 'happy', angel: 'happy',
  handshake: 'happy', highfive: 'happy', fistbump: 'happy', hug: 'happy',
};
// How long (seconds) the face keeps that mood after the emote ends, before easing back to
// neutral: a feeling outlasts the gesture. A plain jump only brightens the face briefly.
const FACE_LINGER = { happy: 6, sad: 8, tired: 6 };
// Coffee: how long it steams at full strength, then cools to a gentler steam (seconds).
const HOT_FOR = 120, COOL_BY = 420;
const JUMP_LINGER = 1.5;

export function textSprite(text, { size = 34, bg = 'rgba(20,22,25,0.72)', fg = '#f1ece2', maxW = 420, scale = 0.0042 } = {}) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = uiFont(500, size);
  const words = text.split(' '); const lines = []; let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  const w = Math.min(maxW, Math.max(...lines.map((l) => g.measureText(l).width))) + 36;
  const h = lines.length * size * 1.25 + 22;
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  g.font = uiFont(500, size);
  g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 18); g.fill();
  g.fillStyle = fg; g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, 18, 11 + i * size * 1.25));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
  s.scale.set(c.width * scale, c.height * scale, 1);
  s.renderOrder = 10;
  return s;
}

// Soft ground shadow under every character: very light, stretched away from the sun and
// following it through the day; a small faint round one at night (under the ceiling lights).
// Much cheaper than real shadow-mapped characters, which cost a full extra draw of every
// body part. The app updates GROUND_SHADOW from the sun each frame.
export const GROUND_SHADOW = { dx: 0, dz: 1, stretch: 0 };
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
export const blobMat = new THREE.MeshBasicMaterial({
  color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  map: (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.55, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })(),
});
// The gradient lives in the alpha: use the texture as an alpha map on a black material.
blobMat.alphaMap = blobMat.map; blobMat.map = null;

// Sigh breath: a few soft, pale puffs that drift out of the mouth, grow and fade.
const puffTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,0.95)'); r.addColorStop(0.45, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const BREATH_AT = 1.55;

// Dozing: little "z"s float up from the head and fade.
const zTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = uiFont(700, 46); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(20,22,25,0.55)'; g.strokeText('z', 32, 34);
  g.fillStyle = '#f4f1ea'; g.fillText('z', 32, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})(); // seconds into the sigh: the end of the breath out

export class Avatar {
  constructor({ name = '', isSelf = false, look = DEFAULT_LOOK, role = '' } = {}) {
    this.role = role;
    this.root = new THREE.Group();
    this.isSelf = isSelf;
    this.look = validateLook(look);
    this.mug = makeCup(); this.cup = this.mug.group; this.cup.visible = false;
    this.steam = makeSteam(this.root);
    this.label = null; this.bubble = null; this.bubbleT = 0;
    this.shadow = new THREE.Mesh(blobGeo, blobMat);
    this.shadow.position.y = 0.022; this.shadow.renderOrder = 1; this.shadow.raycast = () => {};
    this.root.add(this.shadow);
    this.build();
    this.setName(name);
  }

  build() {
    if (this.body) { this.root.remove(this.body.group); this.cup.parent?.remove(this.cup); this.body.dispose(); }
    this.body = new BlockyBody(this.look);
    this.root.add(this.body.group);
    this.body.cupAnchor.add(this.cup);
    // Characters don't cast real-time shadows (see GROUND_SHADOW); they still receive them.
    this.body.group.traverse((o) => { o.castShadow = false; });
    this.cup.castShadow = false;
    this.body.holdingCup = this.cup.visible;
    this.face = this.body.faceMarker;
    if (this.label) this.label.position.y = this.body.topY + 0.22;
    this.root.traverse((o) => { o.userData.avatar = this; });
  }

  setLook(look) {
    const next = validateLook(look);
    if (JSON.stringify(next) === JSON.stringify(this.look)) return;
    this.look = next;
    this.build();
  }

  setName(name) {
    if (this.label) { this.root.remove(this.label); this.label.material.map.dispose(); this.label = null; }
    this.name = name;
    if (!name) return;
    const text = this.role ? `${name} · ${this.role}` : name;
    this.label = textSprite(text, { size: 30, bg: this.role ? 'rgba(47,95,60,0.75)' : this.isSelf ? 'rgba(244,196,48,0.55)' : 'rgba(20,22,25,0.55)', fg: this.isSelf ? '#16181b' : '#f1ece2', scale: 0.0036 });
    this.label.position.y = this.body.topY + 0.22;
    this.root.add(this.label);
  }

  /** Live text while this visitor is typing (C). Empty text removes it. */
  setDraft(text, done = false) {
    if (!text) { if (this.draft) this.clearBubble(); return; }
    if (done) { this.say(text); return; } // finished: stays a few seconds, then fades
    this.clearBubble();
    this.bubble = textSprite(`${text}▍`, { bg: 'rgba(245,241,232,0.78)', fg: '#3a3d42' });
    this.bubble.center.set(0.5, 0);
    this.bubble.position.y = this.body.topY + 0.4;
    this.root.add(this.bubble);
    this.draft = true;
    this.bubbleT = 30; // clears itself if the typist disappears mid-sentence
  }

  clearBubble() {
    if (this.bubble) { this.root.remove(this.bubble); this.bubble.material.map.dispose(); this.bubble = null; }
    this.draft = false;
  }

  say(text) {
    this.clearBubble();
    this.bubble = textSprite(text, { bg: 'rgba(245,241,232,0.92)', fg: '#1d1f22' });
    this.bubble.center.set(0.5, 0);
    this.bubble.position.y = this.body.topY + 0.4;
    this.root.add(this.bubble);
    this.bubbleT = 6 + text.length * 0.05;
  }

  setCup(on) {
    if (on && !this.cup.visible) { this.mug.setFill(1); this.pouredAt = performance.now(); this.sipIn = 0; }
    this.cup.visible = !!on; this.body.holdingCup = !!on;
  }
  get cupEmpty() { return this.cup.visible && this.mug.fill <= 0.001; }
  /** Steam strength: full while fresh, cooling to a gentle wisp, none once the cup is empty. */
  steamStrength() {
    if (!this.cup.visible || this.mug.fill <= 0.001) return 0;
    const age = (performance.now() - (this.pouredAt || 0)) / 1000;
    return age < HOT_FOR ? 1 : Math.max(0.45, 1 - 0.55 * (age - HOT_FOR) / (COOL_BY - HOT_FOR));
  }
  playEmote(e) {
    if (e === 'sip') {
      if (!this.cup.visible || this.mug.fill <= 0.001) return;
      this.sipIn = 1.15; // the coffee goes down as the cup tips at the lips
    }
    this.body.playEmote(e);
  }
  playCoop(k, len) { this.body.playCoop(k, len); }
  tapKey(side, along) { this.body.tapKey(side, along); }
  setAway(away) { this.away = away; }

  /** A small cloud of breath from the mouth (end of a sigh). */
  breathe() {
    this.root.updateMatrixWorld(true);
    const mouth = this.root.worldToLocal(this.body.mouthMarker.getWorldPosition(new THREE.Vector3()));
    this.puffs ||= [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.SpriteMaterial({ map: puffTex, color: 0xe9eef2, transparent: true, opacity: 0, depthWrite: false });
      const s = new THREE.Sprite(m); s.renderOrder = 6; s.raycast = () => {};
      s.position.copy(mouth).add(new THREE.Vector3((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.02, 0.02));
      s.scale.setScalar(0.05);
      this.root.add(s);
      this.puffs.push({ s, age: -i * 0.07, life: 1.2 + Math.random() * 0.3,
        v: new THREE.Vector3((Math.random() - 0.5) * 0.12, 0.05 + Math.random() * 0.06, 0.38 + Math.random() * 0.12) });
    }
  }

  /** Asleep in the seat (true), drowsy ('drowsy': a tired face) or awake. */
  setDoze(on) { this.dozing = on === true; this.drowsy = on === 'drowsy'; if (!this.dozing) this.zT = 0; }

  /**
   * Which face to wear now: asleep while dozing; during an emote (or a two-person one) the
   * face that goes with it, held a moment after it ends; drowsy, a tired face; else neutral.
   */
  updateFace(dt) {
    const b = this.body, kind = b.emote ? b.emote.replace(/^co:/, '') : b.jumping ? 'jump' : null;
    const now = kind && EMOTE_FACE[kind];
    if (now) {
      const t = kind === 'jump' ? JUMP_LINGER : FACE_LINGER[now];
      // a hop right after a wave shouldn't cut the wave's longer smile short
      if (!(this.faceHold?.ex === now && this.faceHold.t > t)) this.faceHold = { ex: now, t };
    }
    else if (this.faceHold && (this.faceHold.t -= dt) <= 0) this.faceHold = null;
    const ex = this.faceOverride || (this.dozing ? 'sleeping' : this.faceHold ? this.faceHold.ex : this.drowsy ? 'tired' : 'neutral');
    b.setExpression?.(ex);
  }

  update(dt, state = {}) {
    if (this.dozing || this.zs?.length) this.updateZs(dt, state.sitting);
    state = this.dozing ? { ...state, doze: true, wiggle: false } : state;
    this.updateFace(dt);
    if (this.sipIn > 0 && (this.sipIn -= dt) <= 0) this.mug.setFill(this.mug.fill - 1 / SIPS);
    this.steam.update(dt, this.mug, this.steamStrength());
    const sighT = this.body.emote === 'sigh' ? this.body.emoteT : -1;
    this.body.update(dt, state);
    if (sighT >= 0 && sighT < BREATH_AT && this.body.emoteT >= BREATH_AT) this.breathe();
    if (this.puffs?.length) {
      for (const p of this.puffs) {
        p.age += dt; if (p.age < 0) continue;
        const k = p.age / p.life;
        p.s.position.addScaledVector(p.v, dt); p.v.multiplyScalar(Math.max(0, 1 - dt * 1.6)); p.v.y += dt * 0.04; // slows, then rises a little
        p.s.scale.setScalar(0.06 + k * 0.36);
        p.s.material.opacity = 0.5 * Math.min(1, p.age * 8) * (1 - k);
      }
      this.puffs = this.puffs.filter((p) => { if (p.age < p.life) return true; this.root.remove(p.s); p.s.material.dispose(); return false; });
    }
    // Ground shadow: centred a little towards where the sun throws it, shrinking in a jump.
    const S = GROUND_SHADOW, ry = this.root.rotation.y, sh = this.shadow;
    const k = 1 / (1 + (this.body.jumpY || 0) * 2.2);
    const off = S.stretch * 0.5 * k, wx = S.dx * off, wz = S.dz * off;
    sh.position.x = wx * Math.cos(ry) - wz * Math.sin(ry);
    sh.position.z = wx * Math.sin(ry) + wz * Math.cos(ry);
    sh.rotation.y = Math.atan2(S.dx, S.dz) - ry;
    sh.scale.set(0.62 * k, 1, (0.62 + S.stretch) * k);
    // Keep the nametag and speech bubble just above the head, wherever the head is.
    const top = this.body.headTop();
    if (this.label) this.label.position.y = top + 0.3;
    if (this.bubble) this.bubble.position.y = top + 0.48;
    if (this.bubble) {
      this.bubbleT -= dt;
      this.bubble.material.opacity = Math.min(1, this.bubbleT);
      if (this.bubbleT <= 0) { this.root.remove(this.bubble); this.bubble.material.map.dispose(); this.bubble = null; }
    }
  }

  updateZs(dt, sitting) {
    this.zs ||= [];
    this.zT = (this.zT || 0) - dt;
    if (this.dozing && sitting && this.zT <= 0 && this.zs.length < 4) {
      this.zT = 1.25;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, transparent: true, depthWrite: false, opacity: 0 }));
      sp.renderOrder = 10;
      const top = this.body.headTop();
      sp.position.set(0.12, top - 0.05, 0.05);
      this.root.add(sp);
      this.zs.push({ sp, age: 0, life: 2.6, k: this.zs.length % 2 ? -1 : 1 });
    }
    for (const z of this.zs) {
      z.age += dt; const u = z.age / z.life;
      z.sp.position.x += dt * 0.07; z.sp.position.y += dt * 0.22; z.sp.position.z += Math.sin(z.age * 3) * 0.002 * z.k;
      z.sp.scale.setScalar(0.1 + u * 0.14);
      z.sp.material.opacity = Math.min(1, z.age * 3) * (1 - u) * 0.95;
    }
    this.zs = this.zs.filter((z) => { if (z.age < z.life) return true; this.root.remove(z.sp); z.sp.material.dispose(); return false; });
  }

  dispose() {
    this.root.parent?.remove(this.root);
    this.body.dispose();
    this.label?.material.map.dispose();
    this.bubble?.material.map.dispose();
  }
}
