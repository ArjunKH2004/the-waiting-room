// Artwork for the preset characters (shared/presets.js), in the same blocky pixel style as
// everyone else: a 16x16 face, torso front/back, 8x16 limb strips, and a few extra 3D pieces
// (Batman's ears and cape, Walt's respirator, Luffy's straw hat and sash, a kurta hem).
// Each preset returns:
//   skin   - bare-arm colour, hands - hand/glove colour
//   head   - { side, top, back } hex or canvas (a cowl or mask), or null for skin + hair
//   face(seed, expr) - the 16x16 face canvas; expr is one of EXPRESSIONS (pixelArt.js)
//   outfit() - { front, back, side, sleeve, trousers, shoes } (canvases / hex)
//   build(ctx) - extra pieces
import { N, pix, shade, TEAR } from './pixelArt.js';

const limb = (seed, paint) => { const P = pix(8, N, seed); paint(P); return P.c; };
const sq = (seed, paint) => { const P = pix(N, N, seed); paint(P); return P.c; };

// --------------------------------------------------------------------- Dark Knight
const COWL = '#2e3b52', BAT_GREY = '#7d8995', BELT = '#e0b23c';
const darkknight = {
  skin: '#e8bfa0', hands: COWL,
  head: { side: COWL, top: COWL, back: COWL },
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(COWL, 0.05);
    P.fill('#e8bfa0', 0.04, 2, 9, 12, 7);                 // lower face showing under the cowl
    P.fill(COWL, 0.05, 0, 9, 2, 4); P.fill(COWL, 0.05, 14, 9, 2, 4);
    for (const x of [3, 10]) { P.rect(x, 7, 3, 1, '#f4f6f7'); }   // white eye slits
    P.rect(2, 6, 2, 1, '#1b2233'); P.rect(12, 6, 2, 1, '#1b2233'); // frown of the mask
    P.rect(6, 12, 4, 1, '#6b4434');                       // stern mouth
    P.rect(5, 15, 6, 1, '#d7a988');                       // chin
    MOOD.darkknight(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(BAT_GREY, 0.06);
      P.rect(4, 4, 8, 1, '#15181f'); P.rect(5, 3, 2, 1, '#15181f'); P.rect(9, 3, 2, 1, '#15181f');
      P.rect(6, 5, 4, 1, '#15181f'); P.px(7, 2, '#15181f'); P.px(8, 2, '#15181f'); P.px(3, 5, '#15181f'); P.px(12, 5, '#15181f');
      P.fill(BELT, 0.06, 0, 12, 16, 2); for (const x of [2, 6, 9, 13]) P.rect(x, 12, 1, 2, '#a67e22');
      P.fill(COWL, 0.05, 0, 14, 16, 2);
    }),
    back: sq(s + 1, (P) => { P.fill(BAT_GREY, 0.06); P.fill(BELT, 0.06, 0, 12, 16, 2); P.fill(COWL, 0.05, 0, 14, 16, 2); }),
    side: BAT_GREY,
    sleeve: limb(s + 2, (P) => { P.fill(BAT_GREY, 0.06); P.fill(COWL, 0.05, 0, 10, 8, 6); P.px(1, 10, '#1b2233'); P.px(6, 10, '#1b2233'); }),
    trousers: limb(s + 3, (P) => { P.fill(BAT_GREY, 0.06); P.fill(COWL, 0.05, 0, 9, 8, 7); }),
    shoes: COWL,
  }),
  build({ box, solid, head, chest, hh, hw, tw, th, td, lh }) {
    const cowl = solid(COWL, 61, 0.05);
    for (const s of [-1, 1]) box([0.08, 0.17, 0.08], cowl, head, [s * hw * 0.32, hh + 0.08, 0.02]); // ears
    // cape: from the shoulders down past the knees, behind the back
    const capeH = th + lh * 0.95;
    box([tw * 1.45, capeH, 0.03], solid('#25304a', 62, 0.05), chest, [0, th - capeH / 2 + 0.02, -td / 2 - 0.035]);
    box([tw * 1.25, 0.05, td * 1.05], cowl, chest, [0, th - 0.01, 0]); // collar where the cape hangs
  },
};

// --------------------------------------------------------------------- Heisenberg
const HAZ = '#f2cf2b', HAZ_D = '#c9a515', NITRILE = '#4f86d6', WALT = '#ebc5a8';
const heisenberg = {
  skin: HAZ, hands: NITRILE,
  head: { side: WALT, top: WALT, back: WALT },
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(WALT, 0.05);
    P.rect(1, 6, 1, 4, '#8f8a84'); P.rect(14, 6, 1, 4, '#8f8a84');       // a little grey above the ears
    for (const x of [2, 9]) { P.rect(x, 6, 5, 1, '#1d1d1f'); P.rect(x, 9, 5, 1, '#3a3a3c'); P.rect(x, 6, 1, 4, '#1d1d1f'); P.rect(x + 4, 6, 1, 4, '#1d1d1f'); P.fill('#c9cdd0', 0.05, x + 1, 7, 3, 2); }
    P.rect(7, 7, 2, 1, '#1d1d1f');                                       // bridge
    P.px(4, 8, '#2a211c'); P.px(11, 8, '#2a211c');                       // eyes behind the lenses
    P.rect(4, 4, 3, 1, '#6e655c'); P.rect(9, 4, 3, 1, '#6e655c');        // brows
    P.fill('#6a5a4a', 0.08, 5, 11, 6, 1);                                // moustache
    P.fill('#6a5a4a', 0.08, 5, 12, 1, 3); P.fill('#6a5a4a', 0.08, 10, 12, 1, 3); P.fill('#6a5a4a', 0.08, 5, 14, 6, 2); // goatee
    P.rect(6, 12, 4, 1, '#8a4b42');
    MOOD.heisenberg(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => { P.fill(HAZ, 0.06); P.fill(HAZ_D, 0.04, 0, 0, 16, 1); P.rect(8, 0, 1, 16, HAZ_D); P.rect(3, 9, 3, 1, HAZ_D); }),
    back: sq(s + 1, (P) => { P.fill(HAZ, 0.06); P.fill(HAZ_D, 0.04, 0, 0, 16, 2); }),
    side: HAZ,
    sleeve: limb(s + 2, (P) => { P.fill(HAZ, 0.06); P.fill(NITRILE, 0.05, 0, 14, 8, 2); }),
    trousers: limb(s + 3, (P) => { P.fill(HAZ, 0.06); P.fill(HAZ_D, 0.04, 0, 15, 8, 1); }),
    shoes: '#6b4a33',
  }),
  build({ box, solid, chest, th, td }) {
    // the respirator, hanging round his neck
    const grey = solid('#5c6066', 63, 0.05), pink = solid('#e07aa3', 64, 0.06);
    box([0.13, 0.09, 0.07], grey, chest, [0, th - 0.06, td / 2 + 0.05]);
    for (const s of [-1, 1]) box([0.08, 0.09, 0.08], pink, chest, [s * 0.11, th - 0.07, td / 2 + 0.05]);
    box([0.34, 0.02, td + 0.04], grey, chest, [0, th - 0.015, 0]); // strap
  },
};

// --------------------------------------------------------------------- Harwood Butcher (Tommy)
const TEAL = '#39b8ae', TEAL_D = '#1d8079', TOMMY = '#c9936b';
const palms = (P, cols) => {
  for (const [x, y] of cols) { P.px(x, y, TEAL_D); P.px(x - 1, y - 1, TEAL_D); P.px(x + 1, y - 1, TEAL_D); P.px(x, y + 1, '#7a5a3a'); }
};
const harwood = {
  skin: TOMMY, hands: TOMMY,
  head: null,
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(TOMMY, 0.05);
    P.rect(3, 5, 3, 1, '#2b1d14'); P.rect(10, 5, 3, 1, '#2b1d14');      // heavy brows
    P.rect(4, 7, 2, 2, '#2a1c14'); P.rect(10, 7, 2, 2, '#2a1c14');
    P.px(4, 7, '#f3eee6'); P.px(11, 7, '#f3eee6');
    P.rect(7, 9, 2, 2, '#ad7a56');                                       // nose shadow
    P.rect(6, 12, 4, 1, '#7a4636');
    P.fill('#a8795a', 0.05, 4, 13, 8, 2);                                 // a bit of jaw stubble
    MOOD.harwood(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(TEAL, 0.05); palms(P, [[3, 4], [12, 6], [5, 10], [11, 12], [2, 13]]);
      for (let y = 0; y < 4; y++) P.rect(6 + Math.floor(y / 2), y, 4 - 2 * Math.floor(y / 2), 1, TOMMY); // open collar
      P.rect(5, 0, 1, 2, TEAL_D); P.rect(10, 0, 1, 2, TEAL_D);
      for (const y of [6, 9, 12]) P.px(8, y, '#f4f1ea');
    }),
    back: sq(s + 1, (P) => { P.fill(TEAL, 0.05); palms(P, [[4, 5], [11, 4], [7, 9], [3, 12], [12, 12]]); P.fill(TEAL_D, 0.03, 4, 0, 8, 1); }),
    side: TEAL,
    sleeve: limb(s + 2, (P) => { P.fill(TOMMY, 0.05); P.fill(TEAL, 0.05, 0, 0, 8, 6); P.px(2, 2, TEAL_D); P.px(5, 4, TEAL_D); P.fill(TEAL_D, 0.03, 0, 5, 8, 1); }),
    trousers: limb(s + 3, (P) => { P.fill('#4b6fa0', 0.09); P.fill('#6488b8', 0.06, 2, 3, 3, 6); }),
    shoes: '#eeeeea',
  }),
};

// --------------------------------------------------------------------- Spidey
const SR = '#d0312d', SB = '#1f3f8f', WEB = '#4a0f0f';
const web = (P, x0 = 0, y0 = 0, w = 16, h = 16) => {
  for (let y = y0; y < y0 + h; y++) P.px(x0 + Math.floor(w / 2), y, WEB);
  for (const yy of [3, 7, 11, 15]) if (yy >= y0 && yy < y0 + h) for (let x = x0; x < x0 + w; x += 2) P.px(x, yy - ((x - x0) % 4 === 0 ? 0 : 1), WEB);
  for (let i = 0; i < Math.min(w, h); i++) { P.px(x0 + i, y0 + i, WEB); P.px(x0 + w - 1 - i, y0 + i, WEB); }
};
const spideyMask = (seed) => sq(seed, (P) => { P.fill(SR, 0.05); web(P); });
const spidey = {
  skin: SR, hands: SR,
  head: { side: spideyMask(71), top: spideyMask(72), back: spideyMask(73) },
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(SR, 0.05); web(P);
    // big white lenses with black rims, tilted in towards the nose
    P.fill('#111', 0, 1, 5, 6, 5); P.fill('#111', 0, 9, 5, 6, 5);
    P.rect(2, 6, 4, 3, '#f7f7f5'); P.rect(3, 9, 2, 0, '#f7f7f5'); P.px(5, 6, '#111'); P.px(10, 6, '#111');
    P.rect(10, 6, 4, 3, '#f7f7f5');
    P.px(1, 5, SR); P.px(14, 5, SR); P.px(6, 9, SR); P.px(9, 9, SR);
    MOOD.spidey(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(SR, 0.05); web(P);
      P.fill(SB, 0.05, 0, 9, 3, 7); P.fill(SB, 0.05, 13, 9, 3, 7);       // blue sides
      P.rect(7, 4, 2, 4, '#111'); for (const [x, y] of [[5, 3], [10, 3], [5, 8], [10, 8], [6, 5], [9, 5]]) P.px(x, y, '#111'); // spider
    }),
    back: sq(s + 1, (P) => { P.fill(SR, 0.05); web(P); P.fill(SB, 0.05, 0, 8, 4, 8); P.fill(SB, 0.05, 12, 8, 4, 8); P.rect(7, 4, 2, 5, '#7a1210'); }),
    side: SB,
    sleeve: limb(s + 2, (P) => { P.fill(SR, 0.05); P.fill(SB, 0.05, 0, 4, 8, 6); web(P, 0, 10, 8, 6); }),
    trousers: limb(s + 3, (P) => { P.fill(SB, 0.05); P.fill(SR, 0.05, 0, 10, 8, 6); web(P, 0, 10, 8, 6); }),
    shoes: SR,
  }),
};

// --------------------------------------------------------------------- Steve
const STEVE = '#b98563', STEVE_HAIR = '#3f2a1c', CYAN = '#2bb2b2';
const steve = {
  skin: STEVE, hands: STEVE,
  head: null,
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(STEVE, 0.04);
    P.fill(STEVE_HAIR, 0.06, 0, 0, 16, 3); P.px(0, 3, STEVE_HAIR); P.px(15, 3, STEVE_HAIR);
    P.rect(3, 7, 1, 1, '#f4f4f4'); P.rect(4, 7, 1, 1, '#5146c8');        // eyes: white + purple-blue
    P.rect(11, 7, 1, 1, '#5146c8'); P.rect(12, 7, 1, 1, '#f4f4f4');
    P.rect(7, 8, 2, 2, '#8a5838');                                        // nose
    P.rect(5, 10, 6, 1, '#5a3a28'); P.rect(5, 11, 1, 1, '#5a3a28'); P.rect(10, 11, 1, 1, '#5a3a28');
    P.rect(6, 11, 4, 1, '#7a4a35');                                       // mouth / beard
    MOOD.steve(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => { P.fill(CYAN, 0.06); P.rect(6, 0, 4, 1, STEVE); }),
    back: sq(s + 1, (P) => P.fill(CYAN, 0.06)),
    side: CYAN,
    sleeve: limb(s + 2, (P) => { P.fill(STEVE, 0.04); P.fill(CYAN, 0.06, 0, 0, 8, 5); }),
    trousers: limb(s + 3, (P) => P.fill('#3d3ca8', 0.06)),
    shoes: '#5d5d5d',
  }),
};

// --------------------------------------------------------------------- MJ (Thriller)
const MJ_SKIN = '#b98466', JR = '#c8202a', JB = '#141414';
const chevrons = (P) => { for (let i = 0; i < 5; i++) { P.px(1 + i, 2 + i, JB); P.px(14 - i, 2 + i, JB); P.px(1 + i, 4 + i, JB); P.px(14 - i, 4 + i, JB); } };
const mj = {
  skin: MJ_SKIN, hands: MJ_SKIN,
  head: null,
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(MJ_SKIN, 0.04);
    P.rect(3, 5, 3, 1, '#1d130e'); P.rect(10, 5, 3, 1, '#1d130e');
    for (const x of [3, 10]) { P.rect(x, 7, 3, 2, '#fbfaf5'); P.rect(x + (x === 3 ? 1 : 0), 7, 2, 2, '#1c1410'); P.rect(x, 6, 3, 1, '#1d130e'); }
    P.rect(7, 9, 2, 2, '#9a6a50');
    P.rect(6, 12, 4, 1, '#8a3e3e');
    MOOD.mj(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(JR, 0.06); chevrons(P);
      P.fill(JB, 0.03, 6, 0, 4, 2);                                       // collar
      for (let y = 1; y < 16; y++) P.px(10 - Math.floor(y / 4), y, '#c9c9c9'); // the diagonal zip
      P.fill(JB, 0.03, 0, 14, 16, 2);                                     // black waistband
    }),
    back: sq(s + 1, (P) => { P.fill(JR, 0.06); chevrons(P); P.fill(JB, 0.03, 0, 14, 16, 2); }),
    side: JR,
    sleeve: limb(s + 2, (P) => { P.fill(JR, 0.06); P.fill(JB, 0.03, 0, 12, 8, 2); P.fill(MJ_SKIN, 0.04, 0, 14, 8, 2); }),
    trousers: limb(s + 3, (P) => { P.fill(JR, 0.06); P.rect(0, 0, 1, 14, JB); P.fill('#f2efe6', 0.03, 0, 14, 8, 2); }),
    shoes: '#141414',
  }),
  build({ box, solid, mat, tex, head, arms, hand, hh, hw, hd }) {
    // the single sparkly crystal glove, on his left hand
    const P = pix(N, N, 77); P.fill('#f4f4f2', 0.04);
    for (let i = 0; i < 46; i++) { const x = (i * 7 + (i >> 2) * 3) % 16, y = (i * 5 + (i >> 1)) % 16; P.px(x, y, i % 3 === 0 ? '#bcd8f2' : i % 3 === 1 ? '#ffffff' : '#c9ccd2'); }
    const crystal = mat({ map: tex(P.c), roughness: 0.15, metalness: 0.55, emissive: 0xffffff, emissiveMap: tex(P.c), emissiveIntensity: 0.22 });
    const left = arms.find((a) => a.side === -1);
    box([hand * 1.08, hand * 1.08, hand * 1.08], crystal, left.sh, left.hand.position.toArray());
    box([hand * 1.0, 0.05, hand * 1.0], crystal, left.sh, [left.hand.position.x, left.hand.position.y + hand * 0.55, left.hand.position.z]); // cuff
    // jheri curls falling either side of the face
    const curls = solid('#141010', 75, 0.14);
    for (const s of [-1, 1]) { box([0.07, hh * 0.42, hd * 0.75], curls, head, [s * (hw / 2 + 0.05), hh * 0.38, -0.02]); box([0.07, 0.07, 0.07], curls, head, [s * (hw / 2 + 0.05), hh * 0.12, 0.08]); }
  },
};

// --------------------------------------------------------------------- Pirate King (Luffy)
const LSKIN = '#f0c8a4', VEST = '#c9302c', STRAW = '#e2c46a', SASH = '#e8c34a';
const pirateking = {
  skin: LSKIN, hands: LSKIN,
  head: null,
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(LSKIN, 0.04);
    for (const x of [3, 10]) { P.rect(x, 6, 3, 3, '#141414'); P.px(x + 1, 6, '#fbfaf5'); }
    P.px(11, 10, '#8a3b3b'); P.px(12, 10, '#8a3b3b'); P.px(11, 11, '#a85454'); P.px(12, 9, '#a85454'); // scar under the left eye
    P.rect(3, 11, 10, 1, '#1a1a1a'); P.rect(3, 13, 10, 1, '#1a1a1a'); P.rect(3, 12, 10, 1, '#fbfaf5'); // the big grin
    for (const x of [5, 7, 9, 11]) P.px(x, 12, '#c9c9c9');
    P.px(2, 11, '#1a1a1a'); P.px(13, 11, '#1a1a1a');
    MOOD.pirateking(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(LSKIN, 0.04);
      P.fill(VEST, 0.06, 0, 0, 4, 12); P.fill(VEST, 0.06, 12, 0, 4, 12);   // open red vest
      for (let i = 0; i < 6; i++) { P.px(5 + i, 2 + i, '#b5644e'); P.px(10 - i, 2 + i, '#b5644e'); } // X scar
      P.rect(7, 9, 2, 1, '#d9a989');
      P.fill(SASH, 0.06, 0, 12, 16, 3); P.fill('#3f63a8', 0.06, 0, 15, 16, 1);
    }),
    back: sq(s + 1, (P) => { P.fill(VEST, 0.06); P.fill(SASH, 0.06, 0, 12, 16, 3); P.fill('#3f63a8', 0.06, 0, 15, 16, 1); }),
    side: VEST,
    sleeve: limb(s + 2, (P) => { P.fill(LSKIN, 0.04); P.fill(VEST, 0.06, 0, 0, 8, 8); P.fill('#a82622', 0.04, 0, 7, 8, 1); }),
    trousers: limb(s + 3, (P) => { P.fill(LSKIN, 0.04); P.fill('#4d78b8', 0.08, 0, 0, 8, 9); P.fill('#f2efe6', 0.05, 0, 9, 8, 1); }),
    shoes: '#b07a45',
  }),
  build({ box, solid, head, hips, hh, hw, hd, lw }) {
    // the straw hat, with its red band
    const straw = solid(STRAW, 81, 0.12);
    box([hw * 1.65, 0.035, hd * 1.65], straw, head, [0, hh + 0.015, 0]);
    box([hw * 0.98, 0.17, hd * 0.98], straw, head, [0, hh + 0.11, 0]);
    box([hw * 1.0, 0.05, hd * 1.0], solid('#b8322b', 82, 0.05), head, [0, hh + 0.055, 0]);
    // the sash knot hanging at his side
    box([0.08, 0.2, 0.1], solid(SASH, 83, 0.06), hips, [-(lw + 0.1), -0.03, 0.04]);
  },
};

// --------------------------------------------------------------------- NaMo
const NSKIN = '#dcae88', SAFFRON = '#f39b2f', KURTA = '#efe5cb', BEARD = '#ecebe6';
const namo = {
  skin: KURTA, hands: NSKIN,
  head: null,
  face: (s, ex = 'neutral') => sq(s, (P) => {
    P.fill(NSKIN, 0.04);
    P.rect(3, 5, 3, 1, BEARD); P.rect(10, 5, 3, 1, BEARD);                // white brows
    // glasses: thin dark-gold frames round both lenses, a bridge, and a faint lens tint
    for (const x of [2, 9]) {
      P.fill('#e9dccb', 0.03, x + 1, 7, 3, 2);
      P.rect(x, 6, 5, 1, '#6b5a3a'); P.rect(x, 9, 5, 1, '#6b5a3a'); P.rect(x, 6, 1, 4, '#6b5a3a'); P.rect(x + 4, 6, 1, 4, '#6b5a3a');
    }
    P.rect(7, 7, 2, 1, '#6b5a3a'); P.px(1, 7, '#6b5a3a'); P.px(14, 7, '#6b5a3a');
    P.px(4, 8, '#2a1c14'); P.px(11, 8, '#2a1c14');
    P.rect(7, 10, 2, 1, '#c08a66');
    P.fill(BEARD, 0.05, 1, 9, 2, 7); P.fill(BEARD, 0.05, 13, 9, 2, 7);   // beard: sides,
    P.fill(BEARD, 0.05, 4, 11, 8, 1);                                     // moustache,
    P.fill(BEARD, 0.05, 3, 13, 10, 3);                                    // and chin
    P.rect(6, 12, 4, 1, '#7d4a38');
    MOOD.namo(P, ex);
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(SAFFRON, 0.05);                                              // sleeveless Nehru-style vest
      P.fill('#d98420', 0.04, 5, 0, 6, 1);                                // standing collar
      for (const y of [3, 6, 9, 12]) P.px(8, y, '#7a4a1e');
      P.fill('#d98420', 0.04, 10, 4, 3, 1); P.rect(11, 3, 2, 1, '#2f6f3a'); // pocket with a little square
      P.fill(KURTA, 0.03, 0, 0, 1, 16); P.fill(KURTA, 0.03, 15, 0, 1, 16);
    }),
    back: sq(s + 1, (P) => P.fill(SAFFRON, 0.05)),
    side: KURTA,
    sleeve: limb(s + 2, (P) => P.fill(KURTA, 0.04)),
    trousers: limb(s + 3, (P) => { P.fill('#f4f1ea', 0.03); for (const y of [11, 13, 15]) P.rect(0, y, 8, 1, '#e3dfd5'); }),
    shoes: '#5a3524',
  }),
  build({ box, solid, hips, tw, td }) {
    // the kurta hanging below the vest
    box([tw * 1.06, 0.15, td * 1.1], solid(KURTA, 91, 0.04), hips, [0, -0.06, 0]);
  },
};


// --------------------------------------------------------------------- Santa (not a visitor preset:
// he only flies past the windows in December - scene/santa.js)
const SANTA_SKIN = '#f1c6a6', SANTA_RED = '#c62a2e', SANTA_RED_D = '#9e1e24', FUR = '#f4f1ea', SANTA_BOOT = '#1d1a1a', BUCKLE = '#e2b33c';
export const santaArt = {
  skin: SANTA_RED, hands: FUR,
  get head() { return this._head ||= { // canvases, so made only when Santa is built
    side: sq(61, (P) => { P.fill(FUR, 0.05); P.fill(SANTA_SKIN, 0.04, 0, 4, 5, 5); }),  // white hair; column 0 is the front
    top: SANTA_RED,
    back: sq(62, (P) => P.fill(FUR, 0.05)),
  }; },
  face: (s) => sq(s, (P) => {
    P.fill(SANTA_SKIN, 0.04);
    P.fill(FUR, 0.03, 3, 4, 4, 1); P.fill(FUR, 0.03, 9, 4, 4, 1);         // bushy white brows
    for (const x of [4, 10]) { P.rect(x, 6, 2, 2, '#2a1c14'); P.px(x, 6, '#ffffff'); } // twinkling eyes
    P.rect(2, 8, 2, 2, '#ec9a90'); P.rect(12, 8, 2, 2, '#ec9a90');      // rosy cheeks
    P.rect(7, 8, 2, 2, '#e8a08c');                                        // nose
    P.fill(FUR, 0.04, 0, 6, 2, 10); P.fill(FUR, 0.04, 14, 6, 2, 10);      // beard: sides,
    P.fill(FUR, 0.05, 0, 11, 16, 5);                                      // the full beard,
    P.fill(FUR, 0.03, 3, 10, 10, 1); P.px(2, 11, FUR); P.px(13, 11, FUR); // moustache
    P.rect(7, 11, 2, 1, '#9a4a3c');                                        // a smile under it
  }),
  outfit: (s) => ({
    front: sq(s, (P) => {
      P.fill(SANTA_RED, 0.05);
      P.fill(FUR, 0.04, 7, 0, 2, 16);                                     // fur down the front
      P.fill(FUR, 0.04, 4, 0, 8, 1);                                      // collar
      P.fill(FUR, 0.04, 0, 14, 16, 2);                                    // fur hem
    }),
    back: sq(s + 1, (P) => { P.fill(SANTA_RED, 0.05); P.fill(FUR, 0.04, 0, 14, 16, 2); }),
    side: SANTA_RED,
    sleeve: limb(s + 2, (P) => { P.fill(SANTA_RED, 0.05); P.fill(FUR, 0.04, 0, 12, 8, 4); }),
    trousers: limb(s + 3, (P) => { P.fill(SANTA_RED, 0.05); P.fill(SANTA_BOOT, 0.04, 0, 11, 8, 5); P.fill(FUR, 0.03, 0, 10, 8, 1); }),
    shoes: SANTA_BOOT,
  }),
  build({ box, solid, mat, tex, head, chest, hips, hh, hw, hd, tw, th, td }) {
    const red = solid(SANTA_RED, 63, 0.06), fur = solid(FUR, 64, 0.05);
    // the belly: a round tummy over the belt, with the fur trim and a gold buckle
    const bellyFront = mat({ map: tex(sq(65, (P) => {
      P.fill(SANTA_RED, 0.05); P.fill(FUR, 0.04, 7, 0, 2, 16);
      P.fill(SANTA_BOOT, 0.03, 0, 7, 16, 3);                                // belt
      P.rect(5, 6, 6, 5, BUCKLE); P.rect(6, 7, 4, 3, SANTA_BOOT); P.rect(7, 8, 1, 1, BUCKLE); // buckle
    })) });
    const redSide = solid(SANTA_RED, 66, 0.05);
    box([tw * 0.98, th * 0.62, 0.12], [redSide, redSide, redSide, redSide, bellyFront, redSide], chest, [0, th * 0.33, td / 2 + 0.05]);
    box([tw * 0.9, th * 0.4, 0.06], redSide, chest, [0, th * 0.36, td / 2 + 0.13]);   // and a bit more round
    box([tw * 1.1, 0.11, td * 1.16], fur, hips, [0, -0.02, 0]);                        // the coat's fur hem
    // the hat: red cap, fur band, a floppy tip with a pompom
    const T = hh;
    box([hw * 1.04, hh * 0.3, hd * 1.04], red, head, [0, T + hh * 0.1, 0]);
    box([hw * 1.14, hh * 0.17, hd * 1.14], fur, head, [0, T - hh * 0.04, 0]);
    box([hw * 0.62, hh * 0.24, hd * 0.6], red, head, [0, T + hh * 0.33, -hd * 0.12]);
    const tip = box([hw * 0.34, hh * 0.22, hd * 0.34], solid(SANTA_RED_D, 67, 0.06), head, [0, T + hh * 0.42, -hd * 0.46]);
    tip.rotation.x = -0.5;
    box([0.15, 0.15, 0.15], fur, head, [0, T + hh * 0.3, -hd * 0.68]);
  },
};

// --------------------------------------------------------------------- expressions
// Each preset redraws its own eyes, brows and mouth for a mood (happy, sad, tired,
// sleeping), in its own style. 'neutral' leaves the face as drawn above.
const W = '#fbfaf5';
const BROW_MV = { happy: [0, -1, 0], sad: [0, 0, -1], tired: [1, 0, 0] }; // [outer, middle, inner]; asleep they rest as they are
/** Brows three pixels wide at columns xs (left edge of each), on a row, moved for the mood. */
function brows(P, xs, row, col, ex, maxRow = 15) {
  const mv = BROW_MV[ex] || [0, 0, 0];
  for (const [i, x] of xs.entries()) for (let part = 0; part < 3; part++) P.px(i === 0 ? x + part : x + 2 - part, Math.min(maxRow, row + mv[part]), col);
}
const cap3 = (P, x, y, col) => { P.px(x, y + 1, col); P.px(x + 1, y, col); P.px(x + 2, y + 1, col); };            // ∩
const cap4 = (P, x, y, col) => { P.px(x, y + 1, col); P.rect(x + 1, y, 2, 1, col); P.px(x + 3, y + 1, col); };  // wider ∩
const tear = (P, x, y) => { P.px(x, y, TEAR); P.px(x, y + 1, shade(TEAR, 0.9)); };
/** Eyes behind a pair of glasses (lens insides at x+1..x+3, rows 7-8; the eye at x+2, row 8). */
function lensEyes(P, ex, { xs = [2, 9], lens, eye, lid }) {
  for (const x of xs) {
    P.fill(lens, 0.05, x + 1, 7, 3, 2);
    if (ex === 'happy') cap3(P, x + 1, 7, eye);
    else if (ex === 'sad') { P.px(x + 2, 8, eye); P.px(x + 1, 7, lid); P.px(x + 3, 7, lid); tear(P, x + 2, 10); }
    else if (ex === 'tired') { P.rect(x + 1, 7, 3, 1, lid); P.rect(x + 2, 8, 1, 1, eye); }
    else if (ex === 'sleeping') { P.rect(x + 1, 7, 3, 1, lid); P.rect(x + 1, 8, 3, 1, eye); }
  }
}
/** Spidey's big lenses: a list of [col, row, 'w' white | 'k' rim] for the left one, mirrored. */
function lenses(P, cells) {
  for (const [x, y, k] of cells) for (const cx of [x, 15 - x]) P.px(cx, y, k === 'w' ? '#f7f7f5' : '#111');
}
const rimBox = (x0, y0, w, h) => { const c = []; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) c.push([x, y, 'k']); return c; };
const whiteBox = (x0, y0, w, h) => rimBox(x0, y0, w, h).map(([x, y]) => [x, y, 'w']);

const MOOD = {
  darkknight(P, ex) {
    if (ex === 'neutral') return;
    const slit = '#f4f6f7', M = '#6b4434';
    for (const x of [3, 10]) P.fill(COWL, 0.05, x, 7, 3, 2);
    P.fill('#e8bfa0', 0.04, 5, 11, 6, 3);
    if (ex === 'happy') { for (const x of [3, 10]) cap3(P, x, 7, slit); P.px(5, 11, M); P.rect(6, 12, 4, 1, M); P.px(10, 11, M); }
    if (ex === 'sad') { P.px(3, 8, slit); P.rect(4, 7, 2, 1, slit); P.rect(10, 7, 2, 1, slit); P.px(12, 8, slit); P.rect(7, 12, 2, 1, M); P.px(6, 13, M); P.px(9, 13, M); }
    if (ex === 'tired') { for (const x of [3, 10]) P.rect(x, 8, 3, 1, '#aab3bb'); P.rect(7, 12, 3, 1, M); }
    if (ex === 'sleeping') { for (const x of [3, 10]) P.rect(x, 8, 3, 1, '#56637c'); P.rect(7, 12, 2, 1, '#4a2a20'); }
  },
  heisenberg(P, ex) {
    if (ex === 'neutral') return;
    const M = '#8a4b42';
    lensEyes(P, ex, { lens: '#c9cdd0', eye: '#2a211c', lid: '#cdb4a0' });
    P.fill(WALT, 0.05, 4, 3, 3, 2); P.fill(WALT, 0.05, 9, 3, 3, 2);
    brows(P, [4, 9], 4, '#6e655c', ex);
    P.fill(WALT, 0.05, 6, 12, 4, 2);
    if (ex === 'happy') { P.rect(6, 12, 4, 1, W); P.rect(6, 13, 4, 1, M); }                 // the smug grin
    if (ex === 'sad') { P.rect(7, 12, 2, 1, M); P.px(6, 13, M); P.px(9, 13, M); }
    if (ex === 'tired') P.rect(6, 13, 4, 1, M);
    if (ex === 'sleeping') P.rect(7, 12, 2, 2, '#5a2420');
  },
  harwood(P, ex) {
    if (ex === 'neutral') return;
    const E = '#2a1c14', M = '#7a4636', lid = shade(TOMMY, 0.8);
    P.fill(TOMMY, 0.05, 3, 4, 4, 5); P.fill(TOMMY, 0.05, 9, 4, 4, 5);
    brows(P, [3, 10], 5, '#2b1d14', ex);
    P.fill(TOMMY, 0.05, 5, 11, 6, 2);
    for (const [i, c] of [[0, 4], [1, 10]]) {
      if (ex === 'happy') cap4(P, c - 1, 7, E);
      if (ex === 'sad') { P.rect(c, 8, 2, 1, E); P.px(c + (i === 0 ? 0 : 1), 8, '#f3eee6'); tear(P, i === 0 ? c : c + 1, 9); }
      if (ex === 'tired') { P.rect(c, 7, 2, 1, lid); P.rect(c, 8, 2, 1, E); }
      if (ex === 'sleeping') P.rect(i === 0 ? c - 1 : c, 8, 3, 1, E);
    }
    if (ex === 'happy') { P.px(5, 11, M); P.rect(6, 12, 4, 1, M); P.px(10, 11, M); }
    if (ex === 'sad') { P.rect(7, 11, 2, 1, M); P.px(6, 12, M); P.px(9, 12, M); }
    if (ex === 'tired') P.rect(7, 12, 3, 1, M);
    if (ex === 'sleeping') P.rect(7, 12, 2, 1, '#5a2a20');
  },
  spidey(P, ex) {
    if (ex === 'neutral') return;
    P.fill(SR, 0.05, 0, 4, 16, 7); web(P, 0, 4, 16, 7);
    if (ex === 'happy') lenses(P, [...rimBox(1, 5, 6, 4), ...whiteBox(2, 6, 4, 2), [3, 7, 'k'], [4, 7, 'k']]);   // squinting up from below
    if (ex === 'sad') lenses(P, [...rimBox(1, 5, 6, 5), ...whiteBox(4, 6, 2, 3), ...whiteBox(3, 7, 1, 2), ...whiteBox(2, 8, 1, 1)]); // sloping down outwards
    if (ex === 'tired') lenses(P, [...rimBox(1, 6, 6, 4), ...whiteBox(2, 8, 4, 1)]);       // heavy lids
    if (ex === 'sleeping') lenses(P, [...rimBox(1, 8, 6, 1)]);                              // shut
  },
  steve(P, ex) {
    if (ex === 'neutral') return;
    const blue = '#5146c8', ink = '#3a2a1e', M = '#7a4a35', B = '#5a3a28';
    P.fill(STEVE, 0.04, 2, 5, 4, 4); P.fill(STEVE, 0.04, 10, 5, 4, 4);
    P.rect(6, 11, 4, 1, B);
    if (ex === 'happy') { cap4(P, 2, 7, ink); cap4(P, 10, 7, ink); P.rect(6, 11, 4, 1, '#f4efe6'); P.rect(6, 12, 4, 1, B); }
    if (ex === 'sad') {
      P.px(3, 6, STEVE_HAIR); P.px(4, 5, STEVE_HAIR); P.px(11, 5, STEVE_HAIR); P.px(12, 6, STEVE_HAIR);   // brows up in the middle
      P.px(3, 7, '#f4f4f4'); P.px(4, 7, blue); P.px(11, 7, blue); P.px(12, 7, '#f4f4f4');
      tear(P, 3, 8); tear(P, 12, 8);
      P.rect(7, 11, 2, 1, '#3a1a12'); P.px(6, 12, M); P.px(9, 12, M);
    }
    if (ex === 'tired') { const lid = shade(STEVE, 0.8); P.px(3, 7, lid); P.px(4, 7, blue); P.px(11, 7, blue); P.px(12, 7, lid); P.rect(3, 8, 2, 1, shade(STEVE, 0.88)); P.rect(11, 8, 2, 1, shade(STEVE, 0.88)); P.rect(7, 11, 2, 2, '#3a1a12'); }
    if (ex === 'sleeping') { P.rect(3, 7, 2, 1, '#6b4630'); P.rect(11, 7, 2, 1, '#6b4630'); P.rect(7, 11, 2, 1, '#3a1a12'); }
  },
  mj(P, ex) {
    if (ex === 'neutral') return;
    const L = '#1d130e', M = '#8a3e3e', P2 = '#1c1410';
    for (const x of [3, 10]) P.fill(MJ_SKIN, 0.04, x, 4, 3, 5);
    P.fill(MJ_SKIN, 0.04, 5, 11, 6, 3);
    brows(P, [3, 10], 5, L, ex);
    for (const [i, x] of [[0, 3], [1, 10]]) {
      const out = i === 0 ? x : x + 2, pc = i === 0 ? x + 1 : x;
      if (ex === 'happy') { cap3(P, x, 7, L); P.px(i === 0 ? x - 1 : x + 3, 7, L); }
      if (ex === 'sad') { P.rect(x, 7, 3, 2, W); P.rect(pc, 8, 2, 1, P2); P.rect(x, 6, 3, 1, L); P.px(out, 7, L); tear(P, out, 9); }
      if (ex === 'tired') { P.rect(x, 6, 3, 1, shade(MJ_SKIN, 0.85)); P.rect(x, 7, 3, 1, L); P.rect(x, 8, 3, 1, W); P.rect(pc, 8, 2, 1, P2); }
      if (ex === 'sleeping') { P.rect(x, 8, 3, 1, L); P.px(out, 9, L); }
    }
    if (ex === 'happy') { P.px(5, 11, M); P.px(10, 11, M); P.rect(6, 12, 4, 1, W); P.rect(6, 13, 4, 1, M); }
    if (ex === 'sad') { P.rect(7, 12, 2, 1, M); P.px(6, 13, M); P.px(9, 13, M); }
    if (ex === 'tired') P.rect(6, 12, 3, 1, M);
    if (ex === 'sleeping') P.rect(7, 12, 2, 1, '#5a2020');
  },
  pirateking(P, ex) {
    if (ex === 'neutral') return;
    const D = '#141414', K = '#1a1a1a';
    for (const x of [3, 10]) P.fill(LSKIN, 0.04, x, 5, 3, 4);
    P.fill(LSKIN, 0.04, 2, 11, 12, 3);
    for (const x of [3, 10]) {
      if (ex === 'happy') { P.rect(x, 7, 1, 2, D); P.px(x + 1, 6, D); P.rect(x + 2, 7, 1, 2, D); }            // laughing ∩
      if (ex === 'sad') { P.rect(x, 6, 3, 3, D); P.px(x + 1, 6, W); P.px(x + 2, 7, W); P.rect(x, 9, 1, 3, TEAR); }  // streaming tears
      if (ex === 'tired') { P.rect(x, 6, 3, 1, shade(LSKIN, 0.82)); P.rect(x, 7, 3, 2, D); }
      if (ex === 'sleeping') P.rect(x, 8, 3, 1, D);
    }
    if (ex === 'happy') { P.rect(3, 11, 10, 3, K); P.rect(4, 11, 8, 1, W); P.rect(6, 13, 4, 1, '#d0656b'); P.px(2, 10, K); P.px(13, 10, K); } // shishishi
    if (ex === 'sad') { P.rect(6, 11, 4, 1, K); P.px(5, 12, K); P.px(10, 12, K); P.px(4, 13, K); P.px(11, 13, K); }
    if (ex === 'tired') P.rect(4, 12, 8, 1, K);
    if (ex === 'sleeping') {
      P.rect(6, 12, 4, 2, K);
      P.rect(7, 9, 3, 3, '#cdeeff'); for (const [x, y] of [[7, 9], [9, 9], [7, 11], [9, 11]]) P.px(x, y, '#a8d8f0'); P.px(8, 9, '#ffffff'); // snot bubble
    }
    P.px(11, 10, '#8a3b3b'); P.px(12, 10, '#8a3b3b'); P.px(11, 11, '#a85454'); P.px(12, 9, '#a85454'); // the scar stays
  },
  namo(P, ex) {
    if (ex === 'neutral') return;
    const M = '#7d4a38';
    lensEyes(P, ex, { lens: '#e9dccb', eye: '#2a1c14', lid: shade(NSKIN, 0.85) });
    P.fill(NSKIN, 0.04, 3, 4, 3, 2); P.fill(NSKIN, 0.04, 10, 4, 3, 2);
    brows(P, [3, 10], 5, BEARD, ex, 5);
    P.fill(NSKIN, 0.04, 4, 12, 8, 1);
    if (ex === 'happy') { P.rect(6, 12, 4, 1, W); P.px(5, 12, M); P.px(10, 12, M); }
    if (ex === 'sad') { P.rect(7, 12, 2, 1, M); P.px(6, 13, M); P.px(9, 13, M); }
    if (ex === 'tired') P.rect(6, 12, 3, 1, M);
    if (ex === 'sleeping') P.rect(7, 12, 2, 1, '#4a2418');
  },
};

const ART = { darkknight, heisenberg, harwood, spidey, steve, mj, pirateking, namo };
export const presetArt = (id) => ART[id] || null;
