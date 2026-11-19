import { PRESET_IDS, presetById } from './presets.js';

// Avatar customisation options, shared by client (editor, rendering) and server
// (validation). A "look" only ever contains ids from these lists.

export const SKIN_TONES = [
  { id: 'porcelain', color: '#f3d9c7' }, { id: 'light', color: '#e8bfa0' }, { id: 'warm', color: '#d7a27c' },
  { id: 'tan', color: '#bd875f' }, { id: 'olive', color: '#a07650' }, { id: 'brown', color: '#7f5536' },
  { id: 'deep', color: '#5d3b25' }, { id: 'ebony', color: '#3d2718' }, { id: 'ink', color: '#1d1e21' },
];
export const EYES = ['ovals', 'dots', 'round', 'sleepy', 'happy', 'wide', 'lashes', 'tired'];
export const BROWS = ['none', 'soft', 'straight', 'raised', 'thick', 'worried'];
export const MOUTHS = ['none', 'smile', 'soft', 'flat', 'open', 'o', 'smirk', 'grin'];
export const HAIR = ['none', 'short', 'crop', 'swept', 'fringe', 'bob', 'long', 'curly', 'afro', 'bun', 'buns',
  'ponytail', 'pigtails', 'braids', 'spiky', 'mohawk'];
export const HAIR_COLORS = [
  { id: 'black', color: '#1b1714' }, { id: 'espresso', color: '#3a2618' }, { id: 'brown', color: '#6b4329' },
  { id: 'auburn', color: '#8e3b1f' }, { id: 'copper', color: '#b4612d' }, { id: 'blonde', color: '#d8b26a' },
  { id: 'ash', color: '#a8a295' }, { id: 'white', color: '#e9e6df' }, { id: 'teal', color: '#3f8f8a' },
  { id: 'rose', color: '#c9688a' }, { id: 'violet', color: '#6c55a8' }, { id: 'blue', color: '#3f63a8' },
];
// color: the outfit's own main colour (used when "outfit colour" is "original").
export const OUTFITS = [
  { id: 'tee', color: '#d65a4a' }, { id: 'hoodie', color: '#3f7fbf' }, { id: 'jacket', color: '#5b6b3a' },
  { id: 'sweater', color: '#c98a3a' }, { id: 'overalls', color: '#3c5f9e' }, { id: 'suit', color: '#34373d' },
  { id: 'raincoat', color: '#e2b53a' }, { id: 'wrap', color: '#8e3b5e' }, { id: 'tracksuit', color: '#2f7f6f' },
  { id: 'cardigan', color: '#b3726a' },
];
export const OUTFIT_COLORS = [
  { id: 'original', color: null }, { id: 'charcoal', color: '#2e3136' }, { id: 'navy', color: '#24365c' },
  { id: 'teal', color: '#2f5f63' }, { id: 'forest', color: '#355a3c' }, { id: 'mustard', color: '#c39a3a' },
  { id: 'rust', color: '#a4502f' }, { id: 'plum', color: '#5e2f55' }, { id: 'rose', color: '#c97a86' },
  { id: 'sky', color: '#7fa8c9' }, { id: 'cream', color: '#e8e0cc' },
];
export const HATS = ['none', 'beanie', 'cap', 'bucket', 'tophat', 'hood', 'frog', 'headband', 'flower'];
export const GLASSES = ['none', 'round', 'square', 'sunglasses'];
export const EXTRAS = ['moustache', 'scarf', 'backpack', 'headphones', 'earrings', 'blush', 'freckles'];
// Each accessory can have its own colour. 'auto' = its usual colour (most follow the outfit).
export const ACCESSORY_COLORS = [
  { id: 'auto', color: null }, { id: 'black', color: '#1d1e21' }, { id: 'white', color: '#ece8df' },
  { id: 'grey', color: '#8a8d93' }, { id: 'red', color: '#c8463d' }, { id: 'orange', color: '#d9792e' },
  { id: 'yellow', color: '#e2b53a' }, { id: 'green', color: '#3f8f4a' }, { id: 'teal', color: '#2f7f7a' },
  { id: 'blue', color: '#3a64b0' }, { id: 'purple', color: '#6c4fa3' }, { id: 'pink', color: '#d9809c' },
  { id: 'brown', color: '#6b4a33' }, { id: 'gold', color: '#c9a24a' },
];
/** Which accessories have a colour of their own (glasses: the frames). */
export const COLOURABLE = ['hat', 'glasses', 'headphones', 'scarf', 'backpack', 'earrings'];
export const accessoryHex = (look, key) => ACCESSORY_COLORS.find((c) => c.id === look.accColors?.[key])?.color || null;

export const DEFAULT_LOOK = {
  skin: 'warm', eyes: 'ovals', brows: 'soft', mouth: 'soft', hair: 'short', hairColor: 'espresso',
  outfit: 'hoodie', outfitColor: 'original', hat: 'none', glasses: 'none', extras: [], accColors: {},
};

const ids = (list) => list.map((x) => (typeof x === 'string' ? x : x.id));
const FIELDS = {
  skin: ids(SKIN_TONES), eyes: EYES, brows: BROWS, mouth: MOUTHS, hair: HAIR, hairColor: ids(HAIR_COLORS),
  outfit: ids(OUTFITS), outfitColor: ids(OUTFIT_COLORS), hat: HATS, glasses: GLASSES,
};
export const LOOK_FIELDS = FIELDS;

/** Returns a clean look: unknown fields dropped, invalid values replaced by defaults. */
export function validateLook(input) {
  const look = { ...DEFAULT_LOOK, extras: [], accColors: {} };
  if (!input || typeof input !== 'object') return look;
  // A preset character: a fixed, complete look (nothing else from the input is kept).
  if (PRESET_IDS.includes(input.preset)) return { ...look, ...presetById(input.preset).base, preset: input.preset };
  if (input.accColors && typeof input.accColors === 'object') {
    const okColour = ACCESSORY_COLORS.map((c) => c.id);
    for (const k of COLOURABLE) if (okColour.includes(input.accColors[k]) && input.accColors[k] !== 'auto') look.accColors[k] = input.accColors[k];
  }
  for (const [k, allowed] of Object.entries(FIELDS)) if (allowed.includes(input[k])) look[k] = input[k];
  if (Array.isArray(input.extras)) look.extras = [...new Set(input.extras.filter((e) => EXTRAS.includes(e)))].slice(0, EXTRAS.length);
  return look;
}

export function randomLook(rnd = Math.random) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  return validateLook({
    skin: pick(FIELDS.skin), eyes: pick(EYES), brows: pick(BROWS.slice(1)), mouth: pick(MOUTHS.slice(1)),
    hair: pick(HAIR), hairColor: pick(FIELDS.hairColor), outfit: pick(FIELDS.outfit),
    outfitColor: rnd() < 0.4 ? 'original' : pick(FIELDS.outfitColor), hat: rnd() < 0.7 ? 'none' : pick(HATS.slice(1)),
    glasses: rnd() < 0.7 ? 'none' : pick(GLASSES.slice(1)), extras: EXTRAS.filter(() => rnd() < 0.15),
  });
}
