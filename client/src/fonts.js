// UI typeface for text drawn on canvases (nametags, speech bubbles, signs).
// "expanded" = 125%, the widest width Mona Sans has. See style.css for the @font-face.
export const UI_FONT = '"Mona Sans", "Helvetica Neue", Arial, sans-serif';
export const uiFont = (weight, px) => `expanded ${weight} ${px}px ${UI_FONT}`;

/** Wait (briefly) for Mona Sans so canvas text isn't drawn with the fallback font. */
export function loadUiFonts() {
  if (!document.fonts?.load) return Promise.resolve();
  const wait = Promise.all(['500', '600', '700'].map((w) => document.fonts.load(uiFont(w, 32)))).catch(() => {});
  return Promise.race([wait, new Promise((r) => setTimeout(r, 3000))]);
}
