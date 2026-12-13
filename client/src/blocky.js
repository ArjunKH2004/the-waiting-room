// Blocky (voxel) characters: a big cube head with a pixel-art face, a small boxy
// body, mitten hands and chunky shoes. Everything is built and animated in code.
import * as THREE from 'three';
import { validateLook, accessoryHex } from '../../shared/avatar.js';
import {
  N, pix, pixelTexture, shade, skinHex, hairHex, outfitColors, drawPixelFace, hairMasks, hairFaceCanvas,
  paintOutfit, limbCanvas,
} from './pixelArt.js';
import { presetArt } from './presetArt.js';

// Proportions (metres, before the overall SCALE).
const D0 = {
  head: [0.56, 0.52, 0.5], torso: [0.38, 0.4, 0.24], arm: [0.13, 0.36, 0.13], hand: 0.16,
  leg: [0.15, 0.34, 0.17], shoe: [0.18, 0.1, 0.24],
};
const SCALE0 = 1.15;
export const ANGEL_LEN = 5.2; // seconds: lie back, sweep, get up
const BOX_ORDER = ['px', 'nx', 'py', 'ny', 'pz', 'nz']; // BoxGeometry material order

export class BlockyBody {
  /**
   * opts (for characters that aren't visitors, like Santa): art - preset-style artwork
   * (see presetArt.js), dims - proportions to override, scale - overall size.
   */
  constructor(lookIn, opts = {}) {
    const look = this.look = validateLook(lookIn);
    const D = this.D = { ...D0, ...(opts.dims || {}) };
    const SCALE = this.SCALE = opts.scale || SCALE0;
    this.disposables = [];
    this.group = new THREE.Group();
    const inner = this.inner = new THREE.Group(); inner.scale.setScalar(SCALE); this.group.add(inner);
    const PA = opts.art || (look.preset ? presetArt(look.preset) : null);   // a preset character's own artwork
    const skin = PA ? PA.skin : skinHex(look);
    const seedBase = [...JSON.stringify(look)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

    // ---------- materials
    const tex = (canvas) => { const t = pixelTexture(canvas); this.disposables.push(t); return t; };
    const mat = (opts) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.85, ...opts }); this.disposables.push(m); return m; };
    const solid = (hex, seed = 1, amount = 0.08) => { const P = pix(N, N, seed); P.fill(hex, amount); return mat({ map: tex(P.c) }); };
    const box = (size, materials, parent, pos = [0, 0, 0]) => {
      const g = new THREE.BoxGeometry(...size); this.disposables.push(g);
      const m = new THREE.Mesh(g, materials); m.position.set(...pos); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };

    // ---------- rig
    const [lw, lh] = D.leg, [tw, th, td] = D.torso, [hw, hh, hd] = D.head, [aw, ah] = D.arm;
    this.hips = new THREE.Group(); this.hips.position.y = lh; inner.add(this.hips);
    this.chest = new THREE.Group(); this.hips.add(this.chest);
    this.neck = new THREE.Group(); this.neck.position.y = th; this.chest.add(this.neck);
    this.head = new THREE.Group(); this.neck.add(this.head);

    // ---------- clothes
    const o = PA ? PA.outfit(seedBase) : paintOutfit(look, seedBase);
    const sideMat = solid(o.side, seedBase + 2);
    const torsoMats = [sideMat, sideMat, sideMat, sideMat, mat({ map: tex(o.front) }), mat({ map: tex(o.back) })];
    box(D.torso, torsoMats, this.chest, [0, th / 2, 0]);
    const sleeve = mat({ map: tex(PA ? o.sleeve : limbCanvas({ top: o.sleeve, bottom: skin, rows: o.sleeveRows, cuff: o.cuff, stripe: o.stripe, seed: seedBase + 3 })) });
    const sleeveTop = solid(PA ? o.side : o.sleeve, seedBase + 4);
    const skinMat = solid(PA ? PA.hands : skin, seedBase + 5, 0.05);
    this.arms = [];
    for (const side of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(side * (tw / 2 + aw / 2), th - 0.05, 0); this.chest.add(sh);
      box(D.arm, [sleeve, sleeve, sleeveTop, skinMat, sleeve, sleeve], sh, [0, -ah / 2 + 0.03, 0]);
      const hand = box([D.hand, D.hand, D.hand], skinMat, sh, [0, -ah + 0.0, 0.0]);
      this.arms.push({ sh, hand, side });
    }
    const trouser = mat({ map: tex(PA ? o.trousers : limbCanvas({ top: o.trousers, rows: 16, stripe: o.stripe, seed: seedBase + 6 })) });
    const shoeMat = solid(o.shoes, seedBase + 7, 0.06);
    const shoeSole = solid(shade(o.shoes, 0.6), seedBase + 8, 0.03);
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(side * (lw / 2 + 0.01), 0, 0); this.hips.add(hip);
      box(D.leg, trouser, hip, [0, -lh / 2, 0]);
      box(D.shoe, [shoeMat, shoeMat, shoeMat, shoeSole, shoeMat, shoeMat], hip, [0, -lh + D.shoe[1] / 2 - 0.02, 0.03]);
      this.legs.push({ hip, side });
    }

    // ---------- head
    // The face is painted again for each expression the first time it's needed (setExpression).
    const paintFace = (ex) => (PA ? PA.face(seedBase + 9, ex) : drawPixelFace(look, seedBase + 9, ex));
    const faceMat = mat({ map: tex(paintFace('neutral')) });
    this.faceMat = faceMat; this.expression = 'neutral';
    this.faceTex = { neutral: faceMat.map };
    this.paintFace = (ex) => (this.faceTex[ex] ||= tex(paintFace(ex)));
    // a cowl or mask covers the whole head; otherwise it's skin (under the hair)
    const headPart = (v, seed) => (typeof v === 'string' ? solid(v, seed, 0.05) : mat({ map: tex(v) }));
    const headSkin = PA?.head ? null : solid(PA ? PA.hands : skin, seedBase + 10, 0.05); // presets: same skin as their hands
    const hs = PA?.head ? headPart(PA.head.side, seedBase + 10) : headSkin;
    const ht = PA?.head ? headPart(PA.head.top, seedBase + 17) : headSkin;
    const hb = PA?.head ? headPart(PA.head.back, seedBase + 18) : headSkin;
    box(D.head, [hs, hs, ht, hs, faceMat, hb], this.head, [0, hh / 2, 0]);
    this.faceMarker = new THREE.Object3D(); this.faceMarker.position.set(0, hh * 0.5, hd / 2); this.head.add(this.faceMarker);
    // The mouth (pixel rows 11-13 of 16 on the face): where a sigh's breath comes out.
    this.mouthMarker = new THREE.Object3D(); this.mouthMarker.position.set(0, hh * 0.28, hd / 2 + 0.02); this.head.add(this.mouthMarker);

    // ---------- hair: a slightly larger shell with transparent pixels + extra blocks
    const masks = hairMasks(look.hair);
    const hairHexC = hairHex(look);
    const hairSolid = solid(hairHexC, seedBase + 11, 0.12);
    if (masks) {
      const big = look.hair === 'afro' ? 1.24 : 1.07;
      const shellMat = (fn, seed) => mat({ map: tex(hairFaceCanvas(look, fn, seed)), transparent: false, alphaTest: 0.5 });
      const top = masks.top ? shellMat((x) => masks.top(x), seedBase + 12) : shellMat(() => true, seedBase + 12);
      const empty = mat({ visible: false });
      const mats = [
        shellMat((x, y) => masks.side(x, y), seedBase + 13),            // +x: column 0 is the front
        shellMat((x, y) => masks.side(15 - x, y), seedBase + 14),       // -x: mirrored
        top, empty,
        shellMat(masks.front, seedBase + 15),
        shellMat(masks.back, seedBase + 16),
      ];
      const shell = box([hw * big, hh * (big + 0.02), hd * big], mats, this.head, [0, hh / 2 + hh * 0.012, 0]);
      shell.castShadow = true;
      const B = (size, pos) => box(size.map((v) => v), hairSolid, this.head, pos);
      const H = hh, W = hw;
      switch (look.hair) {
        case 'long': B([W * 1.06, H * 0.55, 0.1], [0, -H * 0.2, -hd / 2 - 0.02]); break;
        case 'bob': for (const s of [-1, 1]) B([0.06, H * 0.2, hd * 0.9], [s * (W / 2 + 0.04), H * 0.06, 0]); break;
        case 'curly': for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) B([0.16, 0.12, 0.16], [x * W * 0.42, H * 1.02, z * hd * 0.36]); break;
        case 'bun': B([0.2, 0.18, 0.2], [0, H * 1.1, -hd * 0.2]); break;
        case 'buns': for (const s of [-1, 1]) B([0.17, 0.17, 0.17], [s * W * 0.38, H * 1.06, -hd * 0.05]); break;
        case 'ponytail': B([0.12, 0.34, 0.12], [0, H * 0.45, -hd / 2 - 0.08]); B([0.16, 0.08, 0.1], [0, H * 0.72, -hd / 2 - 0.05]); break;
        case 'pigtails': for (const s of [-1, 1]) { B([0.12, 0.32, 0.12], [s * (W / 2 + 0.09), H * 0.35, -hd * 0.15]); B([0.08, 0.06, 0.08], [s * (W / 2 + 0.05), H * 0.62, -hd * 0.15]); } break;
        case 'braids': for (const s of [-1, 1]) B([0.09, 0.5, 0.09], [s * (W / 2 + 0.03), H * 0.05, hd * 0.12]); break;
        case 'spiky': for (const [x, z, h] of [[-0.18, 0.12, 0.12], [0, 0.16, 0.16], [0.18, 0.1, 0.12], [-0.1, -0.12, 0.14], [0.12, -0.12, 0.13]]) B([0.12, h, 0.12], [x, H * 1.05 + h / 2 - 0.02, z]); break;
        case 'mohawk': B([0.1, 0.16, hd * 1.02], [0, H * 1.1, 0]); break;
      }
    }

    // ---------- headphones: fitted to the head + hair (built before hats, so a hat sits over the band)
    if (look.extras.includes('headphones')) {
      this.group.updateMatrixWorld(true);
      const hb = new THREE.Box3().setFromObject(this.head);
      const origin = this.head.getWorldPosition(new THREE.Vector3());
      const k = 1 / SCALE; // world -> head-local units
      const top = (hb.max.y - origin.y) * k, side = Math.max(hw / 2, Math.max(hb.max.x - origin.x, origin.x - hb.min.x) * k);
      const o2 = outfitColors(look);
      const hpC = accessoryHex(look, 'headphones');
      const hm = solid(hpC ? shade(hpC, 0.45) : '#26282c', seedBase + 40, 0.06), cupM = solid(hpC || (look.outfitColor === 'original' ? '#d65a4a' : o2.main), seedBase + 41, 0.08);
      const bandY = top + 0.025, cupY = hh * 0.5, sx = side + 0.04;
      box([sx * 2 + 0.06, 0.05, 0.09], hm, this.head, [0, bandY, 0]);
      for (const s of [-1, 1]) {
        box([0.05, bandY - cupY, 0.09], hm, this.head, [s * (sx + 0.005), (bandY + cupY) / 2, 0]); // strap down to the cup
        box([0.08, 0.17, 0.17], cupM, this.head, [s * (sx + 0.02), cupY, 0]);                      // ear cup
        box([0.03, 0.12, 0.12], solid('#15171a', seedBase + 42, 0.04), this.head, [s * (sx + 0.065), cupY, 0]);
      }
    }

    // ---------- hats
    const { main, dark } = outfitColors(look);
    const hatPick = accessoryHex(look, 'hat');
    const hatC = hatPick || (look.outfitColor === 'original' ? '#c9a24a' : main);
    const hatMat = (hex, seed) => solid(hex, seedBase + seed, 0.08);
    const T = hh * 1.0;
    switch (look.hat) {
      case 'beanie': {
        box([hw * 1.12, hh * 0.42, hd * 1.12], hatMat(hatC, 20), this.head, [0, T - hh * 0.06, 0]);
        box([hw * 1.16, hh * 0.12, hd * 1.16], hatMat(shade(hatC, 0.8), 21), this.head, [0, T - hh * 0.26, 0]);
        box([0.12, 0.12, 0.12], hatMat('#f2efe6', 22), this.head, [0, T + hh * 0.2, 0]);
        break;
      }
      case 'cap': {
        box([hw * 1.1, hh * 0.28, hd * 1.1], hatMat(hatC, 23), this.head, [0, T + hh * 0.02, 0]);
        box([hw * 0.9, 0.04, hd * 0.45], hatMat(shade(hatC, 0.8), 24), this.head, [0, T - hh * 0.1, hd * 0.7]);
        break;
      }
      case 'bucket': {
        box([hw * 1.12, hh * 0.34, hd * 1.12], hatMat(hatC, 25), this.head, [0, T + hh * 0.02, 0]);
        box([hw * 1.5, 0.04, hd * 1.5], hatMat(shade(hatC, 0.85), 26), this.head, [0, T - hh * 0.14, 0]);
        break;
      }
      case 'tophat': {
        box([hw * 1.25, 0.04, hd * 1.25], hatMat(hatPick ? shade(hatPick, 0.8) : '#1d1e21', 27), this.head, [0, T + 0.02, 0]);
        box([hw * 0.72, hh * 0.7, hd * 0.72], hatMat(hatPick || '#24262a', 28), this.head, [0, T + hh * 0.37, 0]);
        box([hw * 0.74, hh * 0.1, hd * 0.74], hatMat('#a83b3b', 29), this.head, [0, T + hh * 0.1, 0]);
        break;
      }
      case 'hood': case 'frog': {
        const c = look.hat === 'frog' ? hatPick || '#3fae4a' : hatC;
        const m = hatMat(c, 30);
        const t = 0.06;
        box([hw + 2 * t + 0.02, t, hd + t + 0.02], m, this.head, [0, T + t / 2 + 0.01, -t / 2]);           // top
        box([hw + 2 * t + 0.02, hh * 0.9, t], m, this.head, [0, hh * 0.55, -hd / 2 - t / 2 - 0.01]);    // back
        for (const s of [-1, 1]) box([t, hh * 0.9, hd + t], m, this.head, [s * (hw / 2 + t / 2 + 0.01), hh * 0.55, -t / 2]);
        box([hw + 2 * t + 0.02, t * 1.2, t * 1.3], hatMat(shade(c, 0.8), 31), this.head, [0, T - 0.01, hd / 2 + t * 0.2]); // brim edge
        if (look.hat === 'frog') {
          const eye = pix(N, N, 5); eye.fill(c, 0.06); eye.rect(3, 4, 10, 9, '#fbfaf5'); eye.rect(6, 6, 5, 6, '#15171a'); eye.rect(6, 6, 2, 2, '#ffffff');
          const eyeMat = mat({ map: tex(eye.c) });
          for (const s of [-1, 1]) box([0.2, 0.18, 0.18], [m, m, m, m, eyeMat, m], this.head, [s * hw * 0.3, T + 0.13, hd * 0.12]);
        } else {
          for (const s of [-1, 1]) box([0.12, 0.13, 0.08], m, this.head, [s * hw * 0.32, T + 0.11, 0]);
        }
        break;
      }
      case 'headband': box([hw * 1.08, hh * 0.1, hd * 1.08], hatMat(hatC, 32), this.head, [0, hh * 0.78, 0]); break;
      case 'flower': {
        const petal = hatMat(hatPick || '#e88aa6', 33);
        box([0.12, 0.12, 0.06], petal, this.head, [hw * 0.36, T - hh * 0.08, hd / 2 + 0.03]);
        box([0.05, 0.05, 0.03], hatMat('#f2c94c', 34), this.head, [hw * 0.36, T - hh * 0.08, hd / 2 + 0.07]);
        box([0.08, 0.05, 0.04], hatMat('#4f8f3f', 35), this.head, [hw * 0.36 - 0.08, T - hh * 0.14, hd / 2 + 0.03]);
        break;
      }
    }

    // ---------- extras
    const ex = look.extras;
    if (ex.includes('earrings')) for (const s of [-1, 1]) box([0.04, 0.06, 0.04], hatMat(accessoryHex(look, 'earrings') || '#d8b26a', 42), this.head, [s * (hw / 2 + 0.02), hh * 0.32, 0.02]);
    if (ex.includes('scarf')) {
      const sc = hatMat(accessoryHex(look, 'scarf') || (look.outfitColor === 'original' ? '#c9a24a' : shade(main, 1.3)), 43);
      box([tw + 0.06, 0.09, td + 0.06], sc, this.chest, [0, th - 0.02, 0]);
      box([0.09, 0.2, 0.05], sc, this.chest, [-tw * 0.22, th - 0.14, td / 2 + 0.04]);
    }
    if (ex.includes('backpack')) {
      const bp = hatMat(accessoryHex(look, 'backpack') || (look.outfitColor === 'original' ? '#6b4a33' : dark), 44);
      box([tw * 0.8, th * 0.85, 0.14], bp, this.chest, [0, th * 0.5, -td / 2 - 0.07]);
      box([tw * 0.6, th * 0.3, 0.05], hatMat('#2b2d31', 45), this.chest, [0, th * 0.3, -td / 2 - 0.16]);
      for (const s of [-1, 1]) box([0.04, th * 0.9, 0.02], bp, this.chest, [s * tw * 0.28, th * 0.5, td / 2 + 0.01]);
    }

    // ---------- a preset's extra pieces (ears and cape, straw hat, respirator...)
    if (PA?.build) PA.build({ box, solid, mat, tex, head: this.head, chest: this.chest, hips: this.hips, arms: this.arms, hand: D.hand, hh, hw, hd, tw, th, td, lh, lw });

    // ---------- cup anchor (right hand)
    this.cupAnchor = new THREE.Object3D(); this.cupAnchor.position.set(0, 0.02, 0.1); this.arms[1].hand.add(this.cupAnchor);
    this.topY = (lh + th + hh) * SCALE + (look.hat === 'tophat' ? hh * 0.75 : look.hat !== 'none' ? 0.15 : 0);

    this.walkT = Math.random() * 6; this.emote = null; this.emoteT = 0; this.sit = 0;
    this.jumpY = 0; this.jumpV = 0;
    this.group.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
  }

  /** Height of the top of the head (plus hat) above the character's feet, right now.
   *  Nametags and speech bubbles use this so they stay above the head when seated,
   *  jumping or dancing. */
  headTop() {
    if (this.headExtent === undefined) {
      // Measured once from the real geometry: head + hair + hat + headphones etc.
      this.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(this.head);
      const base = this.head.getWorldPosition(new THREE.Vector3());
      this.headExtent = box.max.y - base.y;
    }
    const v = new THREE.Vector3();
    this.head.getWorldPosition(v);
    this.group.worldToLocal(v);
    return v.y + this.headExtent;
  }

  /** Wear an expression: 'neutral', 'happy', 'sad', 'tired' or 'sleeping'. */
  setExpression(ex) {
    if (ex === this.expression) return;
    this.expression = ex;
    this.faceMat.map = this.paintFace(ex);
  }

  playEmote(e) {
    if (e === 'jump') { if (!this.jumpY && this.sit < 0.1) this.jumpV = 4.9; return; } // about 1 m high
    this.emote = e; this.emoteT = 0; this.emoteLen = e === 'throw' ? 0.7 : e === 'angel' ? ANGEL_LEN : null;
    this.angelCut = false; this.angelStamped = false;
  }
  /** A two-person action (handshake, highfive, fistbump, hug), played in step with a partner. */
  playCoop(kind, len) { this.emote = 'co:' + kind; this.emoteT = 0; this.emoteLen = len; }
  get jumping() { return this.jumpY > 0 || this.jumpV > 0; }

  /**
   * A note was played at the piano: one hand taps. side: +1 is the character's left hand (it
   * faces +z, so its left is +x), -1 the right. along: where the note is on the keyboard, from
   * 0 (lowest, on the player's left) to 1 (highest); the hand leans over towards it.
   */
  tapKey(side, along = 0.5) {
    this.tap = this.tap || { [-1]: 0, [1]: 0 };
    this.reach = this.reach || { [-1]: 0, [1]: 0 };
    this.tap[side] = 1;
    this.reachTo = this.reachTo || { [-1]: 0, [1]: 0 };
    this.reachTo[side] = (0.5 - along) * 0.7; // + swings the hand towards +x (the player's left)
  }

  update(dt, { speed = 0, sitting = false, seatHeight = 0.45, piano = false, recline = false, wiggle = false, doze = false } = {}) {
    this.sit += ((sitting ? 1 : 0) - this.sit) * Math.min(1, dt * 7);
    this.lie = (this.lie || 0) + ((recline ? 1 : 0) - (this.lie || 0)) * Math.min(1, dt * 4);
    const s = this.sit;
    const walk = Math.min(1, speed / 2.2) * (1 - s);
    this.walkT += dt * (2 + speed * 3.4);
    const sw = Math.sin(this.walkT);
    const breathe = Math.sin(performance.now() / 1000 * 1.4) * 0.008;

    // Legs swing as single blocks; when seated they point forward (doll-like sit).
    for (const L of this.legs) L.hip.rotation.x = (L.side > 0 ? sw : -sw) * 0.65 * walk + (-Math.PI / 2) * s;
    // Sitting on a chair, sofa or stool: now and then the legs swing to and fro, out of step,
    // like a kid on a big chair; then they rest a while.
    this.wigT = (this.wigT ?? Math.random() * 20) + dt;
    this.wigAmt = (this.wigAmt || 0) + (((wiggle && s > 0.9 && Math.sin(this.wigT * 0.42) > -0.15) ? 1 : 0) - (this.wigAmt || 0)) * Math.min(1, dt * 2.5);
    if (this.wigAmt > 0.01) for (const L of this.legs) L.hip.rotation.x += Math.sin(this.wigT * 5.2 + (L.side > 0 ? 0 : Math.PI * 0.9)) * 0.32 * this.wigAmt;
    const D = this.D, SCALE = this.SCALE;
    const standY = D.leg[1];
    const seatY = (seatHeight + 0.05) / SCALE;
    this.hips.position.y = standY * (1 - s) + seatY * s + Math.abs(Math.cos(this.walkT)) * 0.03 * walk;
    this.hips.position.z = -0.05 * s;
    this.chest.rotation.x = 0.05 * walk;
    this.chest.position.y = breathe;
    this.head.rotation.set(Math.sin(this.walkT * 2) * 0.02 * walk, 0, 0);
    for (const A of this.arms) {
      A.sh.rotation.x = (A.side > 0 ? -sw : sw) * 0.55 * walk + (-0.55 * s);
      A.sh.rotation.z = A.side * (0.06 + breathe);
      A.sh.position.y = D.torso[1] - 0.05;
      if (A.side > 0 && this.holdingCup) A.sh.rotation.x = -0.9 + (A.side > 0 ? -sw : sw) * 0.08 * walk;
      if (piano) {
        // Hands forward on the keys; a played note dips that hand.
        const tap = this.tap ? this.tap[A.side] || 0 : 0;
        A.sh.rotation.x = -1.2 + tap * 0.3;
        A.sh.rotation.z = -A.side * 0.12 + (this.reach ? this.reach[A.side] : 0);
      }
    }
    if (this.tap) for (const k of [-1, 1]) {
      this.tap[k] = Math.max(0, this.tap[k] - dt * 7);
      this.reach[k] += ((piano ? this.reachTo[k] : 0) - this.reach[k]) * Math.min(1, dt * 14);
    }

    // Lying back on a recliner: the body tips back with the chair (1 rad), legs up on the
    // footrest, head tilted forward a little to look out, arms resting on the armrests.
    const lie = this.lie;
    if (lie > 0.001) {
      this.hips.rotation.x = -1.0 * lie;
      for (const L of this.legs) L.hip.rotation.x = -Math.PI / 2 * s + (1.0 - 0.22) * lie;
      this.head.rotation.x += 0.45 * lie;
      for (const A of this.arms) { A.sh.rotation.x = -0.15 * lie + A.sh.rotation.x * (1 - lie); A.sh.rotation.z = A.side * 0.18 * lie + A.sh.rotation.z * (1 - lie); }
    } else this.hips.rotation.x = 0;

    // Dozing off in a seat: the head nods forward (or rolls to one side, lying back), the
    // breathing slows and deepens, the hands slide into the lap.
    this.dozeAmt = (this.dozeAmt || 0) + ((doze && s > 0.5 ? 1 : 0) - (this.dozeAmt || 0)) * Math.min(1, dt * 1.1);
    const dz = this.dozeAmt;
    if (dz > 0.001) {
      const slow = Math.sin(performance.now() / 1000 * 0.95), up = 1 - lie;
      this.chest.position.y += slow * 0.016 * dz;
      this.chest.rotation.x += 0.1 * up * dz;
      this.head.rotation.x += (0.46 * up + 0.04 * lie) * dz + slow * 0.03 * dz;
      this.head.rotation.z += (0.1 + 0.28 * lie) * dz;
      for (const A of this.arms) A.sh.rotation.x += 0.28 * up * dz;
    }

    // jump: simple ballistic hop of the whole body; arms up, legs tucked
    if (this.jumpV > 0 || this.jumpY > 0) {
      this.jumpV -= 12 * dt; this.jumpY = Math.max(0, this.jumpY + this.jumpV * dt);
      if (this.jumpY === 0 && this.jumpV < 0) this.jumpV = 0;
      const air = Math.min(1, this.jumpY * 4);
      for (const A of this.arms) A.sh.rotation.z += A.side * 0.5 * air;
      for (const L of this.legs) L.hip.rotation.x += (L.side > 0 ? -0.35 : 0.25) * air;
    }
    this.inner.position.y = this.jumpY;

    // Idle: standing still for a while, characters fidget - look around, shift their weight,
    // stretch, check the time, tap a foot. Each one a little differently.
    const still = speed < 0.05 && s < 0.05 && !this.emote && !this.jumping && !piano;
    this.idleFor = still ? (this.idleFor || 0) + dt : 0;
    if (this.idleFor > 5) {
      if (!this.idleKind || this.idleU > this.idleDur + 2.5) {
        const kinds = ['look', 'sway', 'stretch', 'watch', 'tap', 'look', 'sway'];
        this.idleKind = kinds[Math.floor(Math.random() * kinds.length)];
        this.idleU = 0; this.idleDur = this.idleKind === 'stretch' ? 2.6 : this.idleKind === 'watch' ? 2.4 : 4;
      }
      this.idleU += dt;
      const u = this.idleU, D2 = this.idleDur;
      const e = Math.min(1, u * 2.5) * Math.min(1, Math.max(0, (D2 - u) * 2.5)); // ease in and out
      const [Lf, R] = [this.arms[0], this.arms[1]];
      switch (this.idleKind) {
        case 'look': this.head.rotation.y = Math.sin(u * 1.4) * 0.65 * e; this.head.rotation.x += Math.sin(u * 0.7) * 0.06 * e; break;
        case 'sway': this.hips.rotation.z = Math.sin(u * 1.6) * 0.06 * e; this.chest.rotation.z = -Math.sin(u * 1.6) * 0.04 * e; break;
        case 'stretch':
          for (const A of [Lf, R]) { A.sh.rotation.z = A.side * (0.06 + 2.75 * e); A.sh.rotation.x = A.sh.rotation.x * (1 - e); }
          this.chest.rotation.x -= 0.12 * e; this.head.rotation.x -= 0.25 * e; break;
        case 'watch': // left wrist up in front, head tips down to look at it
          Lf.sh.rotation.x = -1.35 * e + Lf.sh.rotation.x * (1 - e); Lf.sh.rotation.z = -0.45 * e + Lf.sh.rotation.z * (1 - e);
          this.head.rotation.x += 0.35 * e; this.head.rotation.y = 0.25 * e; break;
        case 'tap': { const L = this.legs[1]; L.hip.rotation.x = -Math.max(0, Math.sin(u * 9)) * 0.22 * e; break; }
      }
    } else if (this.idleKind) {
      this.idleKind = null; this.head.rotation.y = 0; this.hips.rotation.z = 0; this.chest.rotation.z = 0;
    }
    if (this.emote) {
      this.emoteT += dt;
      const t = this.emoteT;
      const len = this.emoteLen || (this.emote === 'dance' ? 4.2 : 2.4);
      const env = Math.min(1, t * 4) * Math.min(1, Math.max(0, (len - t) * 3));
      const R = this.arms[1], Lf = this.arms[0];
      switch (this.emote) {
        case 'wave':
          R.sh.rotation.z = THREE.MathUtils.lerp(R.sh.rotation.z, 2.7 + Math.sin(t * 11) * 0.35, env);
          R.sh.rotation.x = THREE.MathUtils.lerp(R.sh.rotation.x, 0, env); break;
        case 'nod': this.head.rotation.x = Math.sin(t * 7) * 0.25 * env; break;
        case 'throw': { // a snowball: arm right up and back, then over and forward
          const up = Math.min(1, t / 0.2), over = Math.min(1, Math.max(0, (t - 0.2) / 0.14));
          R.sh.rotation.x = THREE.MathUtils.lerp(R.sh.rotation.x, -2.9 * up + 2.1 * over, env);
          R.sh.rotation.z = THREE.MathUtils.lerp(R.sh.rotation.z, -R.side * 0.18, env);
          this.chest.rotation.x += (0.1 * over - 0.06 * up * (1 - over)) * env; break;
        }
        case 'shrug':
          for (const A of [R, Lf]) { A.sh.rotation.z += A.side * 0.55 * env; A.sh.rotation.x -= 0.5 * env; A.sh.position.y += 0.05 * env; }
          this.head.rotation.z = 0.16 * env; break;
        case 'dance': {
          // a victory jig: head bops side to side, arms pump in turn, knees bounce to the beat
          const beat = t * Math.PI * 2 * 2.2;
          this.head.rotation.z = Math.sin(beat / 2) * 0.32 * env;
          this.head.rotation.x = Math.abs(Math.sin(beat)) * -0.08 * env;
          this.chest.rotation.z = Math.sin(beat / 2) * 0.08 * env;
          for (const A of [R, Lf]) {
            const up = Math.max(0, Math.sin(beat / 2 + (A.side > 0 ? 0 : Math.PI)));
            A.sh.rotation.x = THREE.MathUtils.lerp(A.sh.rotation.x, -1.2 - up * 1.4, env);
            A.sh.rotation.z = THREE.MathUtils.lerp(A.sh.rotation.z, A.side * (0.25 + up * 0.35), env);
          }
          this.inner.position.y += Math.abs(Math.sin(beat)) * 0.07 * env;
          for (const L of this.legs) L.hip.rotation.x += Math.sin(beat + (L.side > 0 ? 0 : Math.PI)) * 0.18 * env;
          break;
        }
        // ---- two-person actions (the partner plays the same one, facing us). The right arm
        // (arms[1]) reaches forward and in towards the middle, where the partner's hand is.
        case 'co:handshake': {
          const pump = t > 0.55 && t < 2.0 ? Math.sin((t - 0.55) * 13) * 0.14 : 0;
          R.sh.rotation.x = THREE.MathUtils.lerp(R.sh.rotation.x, -1.12 + pump, env);
          R.sh.rotation.z = THREE.MathUtils.lerp(R.sh.rotation.z, -R.side * 0.5, env);
          this.head.rotation.x = Math.sin(t * 4) * 0.06 * env;
          this.chest.rotation.x += 0.06 * env; break;
        }
        case 'co:highfive': {
          // raise the hand, swing in for the slap at 0.55 s, a little bounce, then down
          const slap = Math.max(0, 1 - Math.abs(t - 0.55) / 0.12);
          R.sh.rotation.x = THREE.MathUtils.lerp(R.sh.rotation.x, -2.4 + slap * 0.35, env);
          R.sh.rotation.z = THREE.MathUtils.lerp(R.sh.rotation.z, -R.side * 0.42, env);
          this.chest.rotation.x += slap * 0.08;
          this.inner.position.y += Math.max(0, Math.sin(Math.min(1, Math.max(0, (t - 0.55) / 0.35)) * Math.PI)) * 0.08;
          this.head.rotation.x -= 0.12 * env; break;
        }
        case 'co:fistbump': {
          // fists meet at 0.6 s, then both hands "explode" open upwards
          const reach = Math.min(1, t / 0.6), boom = Math.min(1, Math.max(0, (t - 0.85) / 0.3));
          R.sh.rotation.x = THREE.MathUtils.lerp(R.sh.rotation.x, THREE.MathUtils.lerp(-1.1 - reach * 0.38, -2.5, boom), env);
          R.sh.rotation.z = THREE.MathUtils.lerp(R.sh.rotation.z, -R.side * 0.42 * (1 - boom) + R.side * 0.5 * boom, env);
          this.chest.rotation.x += (reach * (1 - boom)) * 0.08;
          this.head.rotation.x -= 0.15 * boom * env; break;
        }
        case 'co:hug': {
          // Heads go past each other: each rests their cheek on the other's shoulder (looking
          // away, to their own left), arms round the back - right arm low, left arm over the shoulder.
          const sway = Math.sin(Math.max(0, t - 0.4) * 2.6) * 0.06;
          R.sh.rotation.x = THREE.MathUtils.lerp(R.sh.rotation.x, -1.25, env);
          R.sh.rotation.z = THREE.MathUtils.lerp(R.sh.rotation.z, -R.side * 1.0, env);
          Lf.sh.rotation.x = THREE.MathUtils.lerp(Lf.sh.rotation.x, -1.6, env);
          Lf.sh.rotation.z = THREE.MathUtils.lerp(Lf.sh.rotation.z, -Lf.side * 0.55, env);
          this.chest.rotation.z = sway * env; this.chest.rotation.x += 0.12 * env;
          this.head.rotation.y = 0.85 * env; this.head.rotation.z = 0.18 * env; this.head.rotation.x = 0.1 * env; break;
        }
        case 'sip': {
          // lift the mug to the lips (0-0.7 s), tip it and drink with the head back a little,
          // then lower it again (1.6-2.3 s)
          const ease = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
          const C = this.arms[1]; // the hand with the cup
          const up = ease(0, 0.7, t) * (1 - ease(1.6, 2.3, t));
          const drink = ease(0.65, 0.95, t) * (1 - ease(1.45, 1.75, t));
          C.sh.rotation.x = THREE.MathUtils.lerp(C.sh.rotation.x, -1.72, up);
          C.sh.rotation.z = THREE.MathUtils.lerp(C.sh.rotation.z, -C.side * 0.42, up);
          this.sipTilt = drink;
          this.head.rotation.x -= 0.22 * drink;
          this.chest.rotation.x -= 0.04 * drink; break;
        }
        case 'sigh': {
          const k = Math.sin(Math.min(1, t / 2.4) * Math.PI);
          this.chest.position.y += k * 0.03;
          this.chest.rotation.x += (t > 1.2 ? 0.12 : -0.05) * k;
          this.head.rotation.x = (t > 1.2 ? 0.22 : 0) * env; break;
        }
      }
      if (t > len + 0.2) this.emote = null;
    }
    // A snow angel: lie back flat in the snow, then sweep the arms up and down and the legs in
    // and out, grinning. Walking off cuts it short (straight back up).
    if (this.emote === 'angel') {
      const len = ANGEL_LEN;
      if (speed > 0.5 && this.emoteT < len - 0.8) { this.emoteT = len - 0.8; this.angelCut = true; }
      const t = this.emoteT, ease = (u) => u * u * (3 - 2 * u);
      const k = ease(Math.min(1, t / 0.7) * Math.min(1, Math.max(0, (len - t) / 0.8)));
      const sweepOn = Math.min(1, Math.max(0, (t - 0.7) / 0.3)) * Math.min(1, Math.max(0, (len - 1 - t) / 0.3));
      const sw = (0.5 - 0.5 * Math.cos((t - 0.7) * 3.6)) * sweepOn; // 0 (arms down, legs together) .. 1 (arms up, legs wide)
      const lerp = THREE.MathUtils.lerp, lowY = this.D.torso[2] / 2 + 0.02;
      this.hips.rotation.x = lerp(this.hips.rotation.x, -Math.PI / 2, k);
      this.hips.position.y = lerp(this.hips.position.y, lowY, k);
      this.hips.position.z = lerp(this.hips.position.z, -0.1, k);
      this.chest.rotation.x = lerp(this.chest.rotation.x, 0, k);
      this.head.rotation.x = lerp(this.head.rotation.x, -0.12 - 0.08 * sw, k);
      for (const L of this.legs) { L.hip.rotation.x = lerp(L.hip.rotation.x, 0, k); L.hip.rotation.z = L.side * (0.05 + 0.5 * sw) * k; }
      for (const A of this.arms) { A.sh.rotation.x = lerp(A.sh.rotation.x, 0, k); A.sh.rotation.z = lerp(A.sh.rotation.z, A.side * (0.35 + 2.3 * sw), k); }
    } else if (this.angelPose) for (const L of this.legs) L.hip.rotation.z = 0;
    this.angelPose = this.emote === 'angel';
    // The cup stays upright whatever the arm is doing (it hangs off the hand), and tips
    // towards the lips while sipping.
    if (this.holdingCup) {
      const C = this.arms[1];
      if (this.emote !== 'sip') this.sipTilt = 0;
      this.cupAnchor.rotation.set(-C.sh.rotation.x - (this.sipTilt || 0) * 0.95, 0, -C.sh.rotation.z);
    }
  }

  dispose() { for (const d of this.disposables) d.dispose?.(); }
}
