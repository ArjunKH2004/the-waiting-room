// Dot-matrix signage: text drawn as round LEDs on a black panel, with unlit dots
// faintly visible and a soft glow around the lit ones. The 5x7 alphabet below is
// drawn for this project.
import * as THREE from 'three';

const G = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
  '-': ['000', '000', '000', '111', '000', '000', '000'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  ':': ['0', '0', '1', '0', '1', '0', '0'],
  ',': ['00', '00', '00', '00', '00', '01', '10'],
  "'": ['1', '1', '0', '0', '0', '0', '0'],
  '+': ['000', '000', '010', '111', '010', '000', '000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '→': ['0000000', '0000100', '0000010', '1111111', '0000010', '0000100', '0000000'],
  '←': ['0000000', '0010000', '0100000', '1111111', '0100000', '0010000', '0000000'],
  '❄': ['1001001', '0101010', '0011100', '1111111', '0011100', '0101010', '1001001'],
};
const glyph = (ch) => G[ch] || G[ch.toUpperCase()] || G[ch === '–' ? '-' : ' '];

/**
 * Draw text as a dot matrix. Returns { canvas, cols, rows } where cols/rows count dots.
 * dot: px per dot cell; pad: blank dots around the text.
 */
export function drawDotMatrix(text, { color = '#f4c430', dot = 12, pad = 2, minCols = 0, align = 'left' } = {}) {
  const glyphs = Array.from(text).map(glyph);
  const textCols = glyphs.reduce((n, g, i) => n + g[0].length + (i < glyphs.length - 1 ? 1 : 0), 0);
  const cols = Math.max(minCols, textCols + pad * 2), rows = 7 + pad * 2;
  const c = document.createElement('canvas'); c.width = cols * dot; c.height = rows * dot;
  const g = c.getContext('2d');
  g.fillStyle = '#050506'; g.fillRect(0, 0, c.width, c.height);
  const r = dot * 0.36;
  const lit = new Set();
  let x0 = align === 'center' ? Math.floor((cols - textCols) / 2) : align === 'right' ? cols - pad - textCols : pad;
  for (const gl of glyphs) {
    for (let y = 0; y < 7; y++) for (let x = 0; x < gl[y].length; x++) if (gl[y][x] === '1') lit.add(`${x0 + x},${pad + y}`);
    x0 += gl[0].length + 1;
  }
  // unlit LEDs
  g.fillStyle = 'rgba(255,255,255,0.055)';
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (lit.has(`${x},${y}`)) continue;
    g.beginPath(); g.arc((x + 0.5) * dot, (y + 0.5) * dot, r, 0, Math.PI * 2); g.fill();
  }
  // lit LEDs: a soft halo first, then the dot itself
  g.save(); g.shadowColor = color; g.shadowBlur = dot * 0.9; g.fillStyle = color;
  for (const k of lit) { const [x, y] = k.split(',').map(Number); g.beginPath(); g.arc((x + 0.5) * dot, (y + 0.5) * dot, r, 0, Math.PI * 2); g.fill(); }
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (const k of lit) { const [x, y] = k.split(',').map(Number); g.beginPath(); g.arc((x + 0.45) * dot, (y + 0.42) * dot, r * 0.35, 0, Math.PI * 2); g.fill(); }
  return { canvas: c, cols, rows };
}

/** A sign mesh of the given height (m); width follows the text length. */
export function dotMatrixSign(text, height, opts = {}) {
  const { canvas } = drawDotMatrix(text, opts);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  // emissive above 1 so the bloom adds a small outer glow, mostly at night
  const mat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.25, roughness: 0.5 });
  const w = height * canvas.width / canvas.height;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, height), mat);
  mesh.userData.width = w;
  return mesh;
}
