// A visitor in the lounge: the blocky character plus a name label, speech bubble
// and an optional paper cup.
import * as THREE from 'three';
import { uiFont } from './fonts.js';
import { BlockyBody } from './blocky.js';
import { DEFAULT_LOOK, validateLook } from '../../shared/avatar.js';

const cupMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6 });
const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.8 });
const cupGeo = new THREE.BoxGeometry(0.08, 0.11, 0.08);
const sleeveGeo = new THREE.BoxGeometry(0.085, 0.04, 0.085);

function textSprite(text, { size = 34, bg = 'rgba(20,22,25,0.72)', fg = '#f1ece2', maxW = 420, scale = 0.0042 } = {}) {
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

export class Avatar {
  constructor({ name = '', isSelf = false, look = DEFAULT_LOOK, role = '' } = {}) {
    this.role = role;
    this.root = new THREE.Group();
    this.isSelf = isSelf;
    this.look = validateLook(look);
    this.cup = new THREE.Mesh(cupGeo, cupMat); this.cup.castShadow = true; this.cup.visible = false;
    const sl = new THREE.Mesh(sleeveGeo, sleeveMat); this.cup.add(sl);
    this.label = null; this.bubble = null; this.bubbleT = 0;
    this.build();
    this.setName(name);
  }

  build() {
    if (this.body) { this.root.remove(this.body.group); this.cup.parent?.remove(this.cup); this.body.dispose(); }
    this.body = new BlockyBody(this.look);
    this.root.add(this.body.group);
    this.body.cupAnchor.add(this.cup);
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

  setCup(on) { this.cup.visible = !!on; this.body.holdingCup = !!on; }
  playEmote(e) { this.body.playEmote(e); }
  tapKey(side) { this.body.tapKey(side); }
  setAway(away) { this.away = away; }

  update(dt, state = {}) {
    this.body.update(dt, state);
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

  dispose() {
    this.root.parent?.remove(this.root);
    this.body.dispose();
    this.label?.material.map.dispose();
    this.bubble?.material.map.dispose();
  }
}
