// Pixel-art painting for the blocky characters: faces, hair shells and clothes are
// painted on tiny canvases (16x16) and shown with nearest-neighbour filtering.
import * as THREE from 'three';
import { SKIN_TONES, HAIR_COLORS, OUTFITS, OUTFIT_COLORS, accessoryHex } from '../../shared/avatar.js';

export const N = 16;

// ------------------------------------------------------------------ helpers
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
export function hexToRgb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
/** Lighten/darken a #rrggbb colour; always returns #rrggbb so results can be shaded again. */
export function shade(hex, f) {
  const [r, g, b] = hexToRgb(hex);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export const lum = (hex) => { const [r, g, b] = hexToRgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

/** A small canvas with pixel helpers. Fills are slightly noisy for a hand-made voxel feel. */
export function pix(w = N, h = N, seed = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const r = rng(seed);
  const api = {
    c, g, w, h,
    px(x, y, col) { if (x < 0 || y < 0 || x >= w || y >= h) return; g.fillStyle = col; g.fillRect(x, y, 1, 1); },
    rect(x, y, rw, rh, col) { g.fillStyle = col; g.fillRect(x, y, rw, rh); },
    /** noisy fill with a base hex colour */
    fill(hex, amount = 0.07, x0 = 0, y0 = 0, rw = w, rh = h) {
      for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) api.px(x, y, shade(hex, 1 - amount + r() * amount * 2));
    },
    /** noisy fill where mask(x,y) is true */
    mask(hex, fn, amount = 0.09) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fn(x, y)) api.px(x, y, shade(hex, 1 - amount + r() * amount * 2));
    },
  };
  return api;
}

export function pixelTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const skinHex = (look) => (SKIN_TONES.find((t) => t.id === look.skin) || SKIN_TONES[2]).color;
export const hairHex = (look) => (HAIR_COLORS.find((c) => c.id === look.hairColor) || HAIR_COLORS[1]).color;
export function outfitColors(look) {
  const o = OUTFITS.find((x) => x.id === look.outfit) || OUTFITS[0];
  const custom = OUTFIT_COLORS.find((c) => c.id === look.outfitColor)?.color;
  const main = custom || o.color;
  return { main, dark: shade(main, 0.72), light: shade(main, 1.25) };
}

// ------------------------------------------------------------------ face (16 x 16)
// Layout: brows on row 5, eyes rows 6-9 (cols 3-5 and 10-12), mouth rows 11-13.
export const FACE_ROWS = { brows: 5, eyes: 7, mouth: 12 };

/** The expressions a face can wear. 'neutral' is the face as picked in the editor. */
export const EXPRESSIONS = ['neutral', 'happy', 'sad', 'tired', 'sleeping'];
export const TEAR = '#9fd3f0';

// Eyes. x is the left column of the eye (3 or 10); i is 0 for the eye on the left of the
// texture, 1 for the other; c holds the colours. Each style has its own take on each mood.
function drawEyes(P, style, expr, x, i, c) {
  const { ink, white, pupil, lid, bag, skin } = c;
  const inn = i === 0 ? x + 2 : x, out = i === 0 ? x : x + 2;   // nearest / furthest from the nose
  const pc = i === 0 ? x + 1 : x;                              // pupil column (looks in a little)
  // ∩ over four columns (x..x+3), centred on a dot eye's pixels (x+1..x+2)
  const capOver = (y, col = ink) => { P.px(x, y + 1, col); P.rect(x + 1, y, 2, 1, col); P.px(x + 3, y + 1, col); };
  const tear = () => { P.px(out, 10, TEAR); P.px(out, 11, shade(TEAR, 0.92)); };
  // Inside glasses frames a happy eye is a small ^ that fits the lens (a bigger shape fills it in).
  if (c.glasses && expr === 'happy' && style) { P.px(x, 8, ink); P.px(x + 1, 7, ink); P.px(x + 2, 8, ink); return; }
  switch (expr) {
    case 'happy':
      switch (style) {
        case 'ovals': P.px(x + 1, 6, ink); P.px(x, 7, ink); P.px(x + 2, 7, ink); P.px(x, 8, ink); P.px(x + 2, 8, ink); break; // a tall ∩
        case 'dots': capOver(7); break;
        case 'round': P.rect(x, 7, 3, 1, ink); P.px(x, 8, ink); P.px(x + 2, 8, ink); break;              // a smiling ∩
        case 'sleepy': P.px(x, 8, ink); P.px(x + 1, 7, ink); P.px(x + 2, 8, ink); P.rect(x, 9, 3, 1, lid); break;
        case 'happy': P.px(x, 9, ink); P.px(x, 8, ink); P.px(x + 1, 7, ink); P.px(x + 2, 8, ink); P.px(x + 2, 9, ink); break; // the ^ gets bigger
        case 'wide': P.rect(x, 6, 3, 1, ink); P.rect(x, 7, 1, 2, ink); P.rect(x + 2, 7, 1, 2, ink); break; // a big smiling ∩
        case 'lashes': capOver(7); P.px(i === 0 ? x - 1 : x + 4, 7, ink); break;
        case 'tired': capOver(7); P.rect(x, 9, 3, 1, bag); break;
      }
      break;
    case 'sad':
      switch (style) {
        case 'ovals': P.rect(x + 1, 7, 1, 3, ink); P.rect(x, 8, 3, 2, ink); if (!c.dark) P.px(pc, 8, '#ffffff'); P.px(out, 7, lid); tear(); break;
        case 'dots': P.rect(x + 1, 8, 2, 2, ink); if (!c.dark) P.px(x + 1, 8, '#ffffff'); tear(); break; // lowered and glistening
        case 'round': P.rect(x, 7, 3, 2, white); P.rect(pc, 8, 2, 1, pupil); P.rect(x, 6, 3, 1, lid); P.px(out, 7, lid); tear(); break;
        case 'sleepy': P.px(inn, 8, ink); P.px(x + 1, 8, ink); P.px(out, 9, ink); P.px(inn, 9, lid); P.px(x + 1, 9, lid); tear(); break;
        case 'happy': P.px(x, 7, ink); P.px(x + 1, 8, ink); P.px(x + 2, 7, ink); tear(); break; // a crying ∪
        case 'wide': P.rect(x, 6, 3, 4, white); P.rect(pc, 8, 2, 2, pupil); P.px(pc, 8, '#ffffff'); P.px(out, 6, skin); P.rect(x, 9, 3, 1, TEAR); tear(); break; // welling up
        case 'lashes': P.rect(x + 1, 8, 2, 2, ink); P.px(i === 0 ? x : x + 3, 9, ink); tear(); break;
        case 'tired': P.rect(x + 1, 8, 2, 1, ink); P.rect(x, 9, 3, 1, bag); tear(); break;
      }
      break;
    case 'tired':
      switch (style) {
        case 'ovals': P.rect(x, 7, 3, 1, lid); P.rect(x, 8, 3, 1, ink); P.px(x + 1, 9, ink); break;   // half-closed
        case 'dots': P.rect(x, 7, 3, 1, lid); P.rect(x + 1, 8, 2, 1, ink); P.rect(x, 9, 3, 1, bag); break;
        case 'round': P.rect(x, 7, 3, 1, ink); P.rect(x, 8, 3, 1, white); P.rect(pc, 8, 2, 1, pupil); P.rect(x, 9, 3, 1, bag); break;
        case 'sleepy': P.rect(x, 8, 3, 1, ink); P.rect(x, 9, 3, 1, lid); P.rect(x, 10, 3, 1, bag); P.px(out, 9, ink); break;
        case 'happy': P.rect(x, 8, 3, 1, ink); P.rect(x, 9, 3, 1, bag); break;
        case 'wide': P.rect(x, 6, 3, 1, lid); P.rect(x, 7, 3, 1, ink); P.rect(x, 8, 3, 2, white); P.rect(pc, 8, 2, 2, pupil); P.rect(x, 10, 3, 1, bag); break;
        case 'lashes': P.rect(x, 7, 3, 1, ink); P.rect(x + 1, 8, 2, 1, ink); P.px(i === 0 ? x - 1 : x + 3, 7, ink); break;
        case 'tired': P.rect(x, 7, 3, 1, lid); P.rect(x + 1, 8, 2, 1, ink); P.rect(x, 9, 3, 1, bag); P.rect(x, 10, 3, 1, shade(bag, 1.04)); break;
      }
      break;
    case 'sleeping':
      switch (style) {
        case 'ovals': P.rect(x, 8, 3, 1, ink); P.px(x + 1, 9, ink); break;                           // closed ‿
        case 'dots': P.rect(x + 1, 8, 2, 1, ink); break;
        case 'round': if (!c.glasses) P.rect(x, 6, 3, 2, lid); P.rect(x, 8, 3, 1, ink); break;      // the lid down over a big eye
        case 'sleepy': P.rect(x, 9, 3, 1, ink); P.rect(x, 8, 3, 1, lid); break;
        case 'happy': P.px(x, 8, ink); P.px(x + 1, 9, ink); P.px(x + 2, 8, ink); break;
        case 'wide': if (c.glasses) P.rect(x, 8, 3, 1, ink); else { P.rect(x, 6, 3, 3, lid); P.rect(x, 9, 3, 1, ink); } break;
        case 'lashes': P.rect(x, 8, 3, 1, ink); P.px(x, 9, ink); P.px(x + 2, 9, ink); break;      // lashes resting down
        case 'tired': P.rect(x, 8, 3, 1, ink); P.rect(x, 9, 3, 1, bag); break;
      }
      break;
    default:
      switch (style) {
        case 'ovals': P.rect(x + 1, 6, 1, 4, ink); P.rect(x, 7, 3, 2, ink); break;
        case 'dots': P.rect(x + 1, 7, 2, 2, ink); break;
        case 'round': P.rect(x, 6, 3, 3, white); P.rect(inn === x ? x : x + 1, 7, 2, 2, pupil); break;
        case 'sleepy': P.rect(x, 8, 3, 1, ink); P.rect(x, 9, 3, 1, lid); break;
        case 'happy': P.px(x, 8, ink); P.px(x + 1, 7, ink); P.px(x + 2, 8, ink); break;
        case 'wide': P.rect(x, 6, 3, 4, white); P.rect(x + (i === 0 ? 1 : 0), 7, 2, 3, pupil); P.px(x + (i === 0 ? 1 : 0), 7, '#ffffff'); break;
        case 'lashes': P.rect(x + 1, 7, 2, 2, ink); P.px(i === 0 ? x : x + 3, 6, ink); P.px(i === 0 ? x + 1 : x + 2, 6, ink); break;
        case 'tired': P.rect(x + 1, 7, 2, 2, ink); P.rect(x, 9, 3, 1, lid); break;
      }
  }
}

// Brows: each style is a list of pixels [part, row, kind] where part is 0 outer, 1 middle,
// 2 inner; a mood moves each part up or down (and a few styles have a mood of their own).
const BROW_SHAPES = {
  soft: [[0, 5, 'fade'], [1, 5], [2, 5]],
  straight: [[0, 5], [1, 5], [2, 5]],
  raised: [[0, 4], [1, 4], [2, 4]],
  thick: [[0, 4], [1, 4], [2, 4], [0, 5], [1, 5], [2, 5]],
  worried: [[0, 5], [1, 4], [2, 4], [2, 3]],
};
const BROW_MOVE = {            // row offsets for [outer, middle, inner]
  neutral: [0, 0, 0],
  happy: [0, -1, 0],           // arched up
  sad: [0, 0, -1],             // inner ends lifted
  tired: [1, 0, 0],            // outer ends droop
  sleeping: [1, 1, 1],         // relaxed and low
};
const BROW_OWN = {             // styles whose mood needs its own shape
  worried: { happy: [[0, 5], [1, 4], [2, 5]], sad: [[0, 5], [1, 4], [2, 3], [2, 2]], tired: [[0, 6], [1, 5], [2, 4]], sleeping: [[0, 6], [1, 6], [2, 5]] },
  raised: { tired: [[0, 5], [1, 4], [2, 4]], sleeping: [[0, 5], [1, 5], [2, 5]] },
  thick: { sleeping: [[0, 5], [1, 5], [2, 5]] },
};
function drawBrows(P, style, expr, x, i, c) {
  if (c.glasses) expr = 'neutral'; // under glasses frames the brows stay put (they'd poke out or sink into the lenses)
  const own = BROW_OWN[style]?.[expr];
  const shape = own || BROW_SHAPES[style];
  if (!shape) return;
  const mv = own ? [0, 0, 0] : BROW_MOVE[expr] || BROW_MOVE.neutral;
  const col = (part) => (i === 0 ? x + part : x + 2 - part);
  for (const [part, row, kind] of shape) P.px(col(part), Math.max(2, row + mv[part]), kind === 'fade' ? c.fade : c.ink);
}

// Mouths, centred on columns 6-9.
function drawMouth(P, style, expr, c) {
  const { ink, white, dark } = c, tongue = '#d0656b';
  const E = {
    neutral: {
      smile: () => { P.px(6, 11, ink); P.rect(7, 12, 2, 1, ink); P.px(9, 11, ink); },
      soft: () => P.rect(7, 12, 2, 1, ink),
      flat: () => P.rect(6, 12, 4, 1, ink),
      open: () => { P.rect(6, 11, 4, 2, dark); P.rect(7, 12, 2, 1, tongue); },
      o: () => P.rect(7, 11, 2, 2, dark),
      smirk: () => { P.rect(7, 12, 2, 1, ink); P.px(9, 11, ink); },
      grin: () => { P.rect(6, 11, 4, 2, white); P.rect(6, 13, 4, 1, ink); P.px(5, 11, ink); P.px(10, 11, ink); },
    },
    happy: {
      smile: () => { P.px(5, 11, ink); P.rect(6, 11, 4, 1, dark); P.px(10, 11, ink); P.rect(6, 12, 4, 1, ink); },  // a wide D
      soft: () => { P.px(6, 11, ink); P.rect(7, 12, 2, 1, ink); P.px(9, 11, ink); },
      flat: () => { P.rect(6, 12, 4, 1, ink); P.px(5, 11, ink); P.px(10, 11, ink); },
      open: () => { P.rect(5, 11, 6, 1, dark); P.rect(6, 11, 4, 1, white); P.rect(5, 12, 6, 1, dark); P.rect(7, 12, 2, 1, tongue); P.rect(6, 13, 4, 1, dark); }, // laughing
      o: () => { P.rect(6, 11, 4, 1, dark); P.rect(7, 12, 2, 1, dark); },
      smirk: () => { P.rect(6, 12, 3, 1, ink); P.px(9, 11, ink); P.px(10, 10, ink); },
      grin: () => { P.rect(5, 11, 6, 2, white); P.px(7, 12, shade(white, 0.85)); P.px(8, 12, shade(white, 0.85)); P.rect(5, 13, 6, 1, ink); P.px(4, 11, ink); P.px(11, 11, ink); P.px(4, 10, ink); P.px(11, 10, ink); },
    },
    sad: {
      smile: () => { P.px(6, 12, ink); P.rect(7, 11, 2, 1, ink); P.px(9, 12, ink); },     // turned upside down
      soft: () => { P.rect(7, 12, 2, 1, ink); P.px(6, 13, ink); P.px(9, 13, ink); },
      flat: () => { for (let k = 0; k < 6; k++) P.px(5 + k, k % 2 ? 12 : 13, ink); },     // a wobbly line
      open: () => { P.rect(7, 11, 2, 1, dark); P.rect(6, 12, 4, 1, dark); P.rect(5, 13, 6, 1, dark); P.rect(7, 13, 2, 1, tongue); }, // a wail
      o: () => { P.rect(7, 12, 2, 2, dark); P.px(6, 13, ink); P.px(9, 13, ink); },
      smirk: () => { P.rect(6, 12, 3, 1, ink); P.px(9, 13, ink); },
      grin: () => { P.rect(6, 11, 4, 2, white); P.px(7, 11, ink); P.px(8, 12, ink); P.rect(6, 13, 4, 1, ink); P.px(5, 13, ink); P.px(10, 13, ink); }, // a grimace
    },
    tired: {
      smile: () => P.rect(7, 12, 3, 1, ink),
      soft: () => P.rect(7, 13, 2, 1, ink),
      flat: () => { P.rect(6, 12, 3, 1, ink); P.px(9, 13, ink); },
      open: () => { P.rect(7, 11, 2, 3, dark); P.px(6, 12, dark); P.px(9, 12, dark); P.px(7, 13, tongue); }, // a yawn
      o: () => P.rect(7, 11, 2, 3, dark),
      smirk: () => { P.rect(7, 12, 2, 1, ink); P.px(9, 12, ink); },
      grin: () => { P.rect(6, 12, 4, 1, white); P.rect(6, 13, 4, 1, ink); P.px(5, 12, ink); P.px(10, 12, ink); },
    },
    sleeping: {
      smile: () => { P.px(6, 12, ink); P.px(7, 13, ink); P.px(8, 13, ink); P.px(9, 12, ink); },  // a small content smile
      soft: () => P.rect(7, 12, 2, 1, dark),
      flat: () => P.rect(7, 12, 3, 1, ink),
      open: () => { P.rect(6, 11, 3, 2, dark); P.px(8, 13, TEAR); P.px(8, 14, shade(TEAR, 0.9)); }, // mouth open, a little drool
      o: () => P.rect(7, 12, 2, 2, dark),
      smirk: () => { P.rect(7, 12, 2, 1, ink); P.px(9, 12, ink); },
      grin: () => { P.rect(6, 12, 4, 1, ink); P.px(5, 11, ink); P.px(10, 11, ink); },
    },
  };
  (E[expr] || E.neutral)[style]?.();
}

export function drawPixelFace(look, seed = 7, expr = 'neutral') {
  const P = pix(N, N, seed);
  const skin = skinHex(look);
  P.fill(skin, 0.05);
  const dark = lum(skin) < 0.33;
  const ink = dark ? '#f3efe6' : '#2a211c';
  const white = '#fbfaf5', pupil = '#1c1714';
  const c = {
    skin, dark, ink, white, pupil,
    lid: shade(skin, dark ? 1.3 : 0.8), bag: shade(skin, dark ? 1.2 : 0.86),
    fade: shade(skin, dark ? 1.4 : 0.7), glasses: look.glasses === 'round' || look.glasses === 'square',
  };
  const mouthDark = dark ? '#2a1715' : '#5a2420';
  const eyes = [3, 10]; // left column of each eye
  const ex = look.extras || [];
  const blush = dark ? '#c4646e' : '#e88a90';

  if (ex.includes('blush') || expr === 'happy') { for (const x of [2, 12]) P.rect(x, 10, 2, 1, blush); }
  if (ex.includes('freckles')) { const fc = dark ? '#d9b08c' : '#a5694a'; for (const [x, y] of [[3, 10], [5, 11], [4, 10], [11, 10], [12, 11], [10, 11]]) P.px(x, y, fc); }

  for (const [i, x] of eyes.entries()) drawEyes(P, look.eyes, expr, x, i, c);
  for (const [i, x] of eyes.entries()) drawBrows(P, look.brows, expr, x, i, c);
  drawMouth(P, look.mouth, expr, { ink, white, dark: mouthDark });
  if (ex.includes('moustache')) { const hc = hairHex(look); P.rect(5, 10, 6, 1, hc); P.px(4, 11, hc); P.px(11, 11, hc); }
  // glasses
  const fr = accessoryHex(look, 'glasses') || (look.glasses === 'sunglasses' ? '#15171a' : '#2a2420');
  if (look.glasses === 'round' || look.glasses === 'square') {
    for (const x of eyes) {
      if (look.glasses === 'square') { P.rect(x - 1, 5, 5, 1, fr); P.rect(x - 1, 9, 5, 1, fr); P.rect(x - 1, 5, 1, 5, fr); P.rect(x + 3, 5, 1, 5, fr); }
      else { P.rect(x, 5, 3, 1, fr); P.rect(x, 9, 3, 1, fr); P.rect(x - 1, 6, 1, 3, fr); P.rect(x + 3, 6, 1, 3, fr); }
    }
    P.rect(6, 6, 4, 1, fr);
  } else if (look.glasses === 'sunglasses') {
    for (const x of eyes) P.rect(x - 1, 6, 5, 3, fr);
    P.rect(6, 6, 4, 1, fr); P.px(4, 6, '#5d6470'); P.px(11, 6, '#5d6470');
  }
  return P.c;
}

// ------------------------------------------------------------------ hair shell masks
// For each face of the shell around the head: which pixels are hair. Side masks use
// column 0 = front. Rows go top (0) to bottom (15).
const any = () => true, none = () => false;
export function hairMasks(style) {
  const mid = (x) => x === 7 || x === 8;
  switch (style) {
    case 'none': return null;
    case 'short': return { front: (x, y) => y <= 1 || (y === 2 && x % 3 !== 1), side: (x, y) => y <= 4 || (x <= 2 && y <= 8), back: (x, y) => y <= 10 };
    case 'crop': return { front: (x, y) => y === 0, side: (x, y) => y <= 2, back: (x, y) => y <= 6 };
    case 'swept': return { front: (x, y) => y <= 4 - Math.floor(x / 4), side: (x, y) => y <= 5 || (x <= 1 && y <= 8), back: (x, y) => y <= 11 };
    case 'fringe': return { front: (x, y) => y <= 3 || (y === 4 && x % 2 === 0), side: (x, y) => y <= 7 || (x <= 1 && y <= 10), back: (x, y) => y <= 12 };
    case 'bob': return { front: (x, y) => y <= 2 || ((x <= 1 || x >= 14) && y <= 11), side: (x, y) => y <= 11, back: (x, y) => y <= 13 };
    case 'long': return { front: (x, y) => y <= 1 || x <= 1 || x >= 14, side: any, back: any };
    case 'curly': return { front: (x, y) => y <= 2 || (y === 3 && x % 2 === 0), side: (x, y) => y <= 8 || (y === 9 && x % 2), back: (x, y) => y <= 12 || (y === 13 && x % 2) };
    case 'afro': return { front: (x, y) => y <= 3 || ((x <= 1 || x >= 14) && y <= 10), side: (x, y) => y <= 12, back: any };
    case 'bun': return { front: (x, y) => y <= 1, side: (x, y) => y <= 4, back: (x, y) => y <= 11 };
    case 'buns': return { front: (x, y) => y <= 2 && !mid(x), side: (x, y) => y <= 5, back: (x, y) => y <= 11 };
    case 'ponytail': return { front: (x, y) => y <= 1, side: (x, y) => y <= 4, back: (x, y) => y <= 9 };
    case 'pigtails': return { front: (x, y) => y <= 2 && !mid(x), side: (x, y) => y <= 6, back: (x, y) => y <= 10 };
    case 'braids': return { front: (x, y) => y <= 2 && !mid(x), side: (x, y) => y <= 6, back: (x, y) => y <= 12 };
    case 'spiky': return { front: (x, y) => y <= 1 || (y === 2 && x % 4 < 2), side: (x, y) => y <= 4, back: (x, y) => y <= 10 };
    case 'mohawk': return { front: (x, y) => y <= 1 && x >= 6 && x <= 9, side: none, back: (x, y) => x >= 6 && x <= 9 && y <= 12, top: (x) => x >= 6 && x <= 9 };
    default: return { front: (x, y) => y <= 1, side: (x, y) => y <= 4, back: (x, y) => y <= 10 };
  }
}

export function hairFaceCanvas(look, fn, seed) {
  const P = pix(N, N, seed);
  const hc = hairHex(look);
  // two-tone strands: darker every other column for texture
  P.mask(hc, fn, 0.12);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (fn(x, y) && (x + y * 3) % 5 === 0) P.px(x, y, shade(hc, 0.82));
  return P.c;
}

// ------------------------------------------------------------------ clothes
/** Torso front/back canvases and colours for sleeves, trousers and shoes. */
export function paintOutfit(look, seed = 3) {
  const { main, dark, light } = outfitColors(look);
  const skin = skinHex(look);
  const front = pix(N, N, seed), back = pix(N, N, seed + 1);
  const out = { front: front.c, back: back.c, side: main, sleeve: main, sleeveRows: 16, cuff: null, trousers: '#3f4652', shoes: '#2b2d31', stripe: null };
  front.fill(main); back.fill(main);
  const id = look.outfit;
  if (id === 'tee') {
    front.rect(6, 0, 4, 1, skin); out.sleeveRows = 6; out.trousers = '#3f5a85'; out.shoes = '#efece4';
  } else if (id === 'hoodie') {
    front.fill(dark, 0.05, 4, 10, 8, 4); front.rect(6, 0, 1, 5, '#f2efe6'); front.rect(9, 0, 1, 5, '#f2efe6');
    back.fill(dark, 0.05, 2, 0, 12, 4); out.trousers = '#5d6066'; out.cuff = dark;
  } else if (id === 'jacket') {
    front.fill('#ece8de', 0.04, 6, 0, 4, 3); front.rect(7, 0, 2, 16, '#a7aab0'); front.rect(3, 9, 3, 1, dark); front.rect(10, 9, 3, 1, dark);
    out.trousers = '#2b2d31'; out.shoes = '#6b4a33'; out.cuff = dark;
  } else if (id === 'sweater') {
    for (const P of [front, back]) { P.fill(light, 0.06, 0, 5, 16, 3); for (let x = 1; x < 16; x += 3) P.px(x, 6, dark); }
    out.trousers = '#c4b08a'; out.shoes = '#4a3a2e'; out.cuff = light;
  } else if (id === 'overalls') {
    const shirt = '#e8e0cc';
    front.fill(shirt); back.fill(shirt);
    front.fill(main, 0.06, 3, 6, 10, 10); front.fill(main, 0.06, 3, 0, 2, 6); front.fill(main, 0.06, 11, 0, 2, 6);
    front.px(4, 6, '#d8b26a'); front.px(11, 6, '#d8b26a'); front.fill(dark, 0.04, 6, 9, 4, 3);
    back.fill(main, 0.06, 2, 8, 12, 8); back.fill(main, 0.06, 3, 0, 2, 8); back.fill(main, 0.06, 11, 0, 2, 8);
    out.side = shirt; out.sleeve = shirt; out.trousers = main; out.shoes = '#6b4a33';
  } else if (id === 'suit') {
    for (let y = 0; y < 8; y++) front.rect(6 + Math.floor(y / 3), y, 4 - 2 * Math.floor(y / 3), 1, '#f2efe6');
    front.rect(7, 1, 2, 8, '#a83b3b'); front.px(7, 11, '#15171a'); front.px(7, 14, '#15171a');
    out.trousers = main; out.shoes = '#15171a'; out.cuff = '#f2efe6';
  } else if (id === 'raincoat') {
    for (const y of [3, 7, 11]) front.px(7, y, dark);
    front.rect(2, 10, 4, 1, dark); front.rect(10, 10, 4, 1, dark); back.fill(dark, 0.05, 1, 0, 14, 2);
    out.trousers = '#3a4048'; out.shoes = main;
  } else if (id === 'wrap') {
    for (let y = 0; y < 10; y++) front.px(3 + y, y, dark), front.px(4 + y, y, dark);
    front.fill(light, 0.05, 0, 10, 16, 2); back.fill(light, 0.05, 0, 10, 16, 2);
    out.trousers = dark; out.shoes = '#2b2d31';
  } else if (id === 'tracksuit') {
    front.rect(7, 0, 2, 16, '#e9e6df'); front.rect(6, 0, 4, 1, '#e9e6df');
    out.trousers = main; out.shoes = '#efece4'; out.stripe = '#e9e6df';
  } else if (id === 'cardigan') {
    const shirt = '#ece5d3';
    front.fill(shirt, 0.04, 5, 0, 6, 16); for (const y of [3, 7, 11]) front.px(4, y, '#d8b26a');
    out.trousers = '#3a4048'; out.shoes = '#6b4a33'; out.cuff = dark;
  }
  return out;
}

/** Vertical strip for a limb: `top` colour for the first `rows` rows, `bottom` below; optional stripe/cuff. */
export function limbCanvas({ top, bottom, rows = 16, stripe = null, cuff = null, seed = 5 }) {
  const P = pix(8, N, seed);
  P.fill(bottom || top);
  P.fill(top, 0.07, 0, 0, 8, rows);
  if (cuff && rows < 16) P.fill(cuff, 0.04, 0, rows - 1, 8, 1);
  if (cuff && rows >= 16) P.fill(cuff, 0.04, 0, 14, 8, 2);
  if (stripe) P.rect(0, 0, 1, N, stripe);
  return P.c;
}
