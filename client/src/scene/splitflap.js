// A split-flap (Solari-style) display rendered into a canvas texture.
// Characters flip mechanically through the drum towards their target.
import * as THREE from 'three';
import { uiFont } from '../fonts.js';

const DRUM = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;!?\'"-/()#&+*%=@';
const FLIP_S = 0.085;      // one flap
const MAX_FLIPS = 9;       // never spin through the whole drum
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class SplitFlap {
  constructor({ cols, rows, cellW = 40, cellH = 64, gap = 4, pad = 18, header = null, headerH = 0, font = 'bold', fg = '#efe9da' }) {
    Object.assign(this, { cols, rows, cellW, cellH, gap, pad, header, headerH, fg });
    this.canvas = document.createElement('canvas');
    this.canvas.width = pad * 2 + cols * (cellW + gap) - gap;
    this.canvas.height = pad * 2 + headerH + rows * (cellH + gap) - gap;
    this.g = this.canvas.getContext('2d');
    this.font = `${font} ${Math.round(cellH * 0.62)}px "DejaVu Sans Mono", "Menlo", "Consolas", monospace`;
    this.cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      this.cells.push({ r, c, cur: ' ', target: ' ', next: ' ', t: 0, delay: 0, flips: 0, color: fg, dirty: true });
    }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.drawBackground();
    this.busy = true;
  }

  drawBackground() {
    const g = this.g;
    g.fillStyle = '#0c0d0e'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.header) {
      g.fillStyle = '#a9a294';
      g.font = uiFont(600, Math.round(this.headerH * 0.5));
      g.textBaseline = 'middle';
      for (const [text, col] of this.header) g.fillText(text, this.pad + col * (this.cellW + this.gap), this.pad + this.headerH * 0.45);
    }
  }

  /** lines: array of strings; colors: optional array of css colours per row. */
  setLines(lines, colors = []) {
    let stagger = 0;
    for (let r = 0; r < this.rows; r++) {
      const chars = Array.from(String(lines[r] ?? '').toUpperCase());
      for (let c = 0; c < this.cols; c++) {
        const cell = this.cells[r * this.cols + c];
        const ch = chars[c] ?? ' ';
        const color = colors[r] || this.fg;
        if (cell.color !== color) { cell.color = color; cell.dirty = true; }
        if (cell.target === ch) continue;
        cell.target = ch;
        if (reducedMotion) { cell.cur = ch; cell.t = 0; cell.dirty = true; continue; }
        cell.delay = c * 0.018 + r * 0.05 + Math.random() * 0.04;
        stagger++;
        // Skip ahead on the drum so a change never takes more than MAX_FLIPS.
        const a = DRUM.indexOf(cell.cur), b = DRUM.indexOf(ch);
        if (a >= 0 && b >= 0) {
          const dist = (b - a + DRUM.length) % DRUM.length;
          if (dist > MAX_FLIPS) cell.cur = DRUM[(b - MAX_FLIPS + DRUM.length) % DRUM.length];
        } else cell.flips = 0;
      }
    }
    this.busy = this.busy || stagger > 0;
  }

  nextChar(cell) {
    const a = DRUM.indexOf(cell.cur), b = DRUM.indexOf(cell.target);
    if (b < 0) { // characters not on the drum (other scripts, emoji): a few flaps, then land
      cell.flips++;
      return cell.flips > 4 ? cell.target : DRUM[1 + Math.floor(Math.random() * 26)];
    }
    if (a < 0) return DRUM[(b - 3 + DRUM.length) % DRUM.length];
    return DRUM[(a + 1) % DRUM.length];
  }

  /** Advance animation; returns how many flaps landed this frame (for sound). */
  // visible: is the board on screen? Off screen the flaps still turn (so the clatter keeps
  // playing and the text is right when you look), but nothing is drawn or uploaded.
  update(dt) {
    const draw = this.visible !== false;
    if (draw && this.stale) { // came back into view: catch up on what changed meanwhile
      for (const cell of this.cells) if (cell.dirty) { this.drawCell(cell); cell.dirty = false; }
      this.stale = false; this.texture.needsUpdate = true;
    }
    if (!this.busy) return 0;
    if (SplitFlap.instant) { // low graphics: no flipping, the new text just appears
      let landed = 0;
      for (const cell of this.cells) {
        if (cell.cur !== cell.target || cell.t > 0) { cell.cur = cell.target; cell.t = 0; cell.flips = 0; cell.delay = 0; cell.dirty = true; landed++; }
        if (cell.dirty && draw) { this.drawCell(cell); cell.dirty = false; }
      }
      if (draw) this.texture.needsUpdate = true; else this.stale = true;
      this.busy = false;
      return Math.min(landed, 12); // one short clatter instead of a long one
    }
    let landed = 0, active = false;
    for (const cell of this.cells) {
      if (cell.cur !== cell.target || cell.t > 0) {
        active = true;
        if (cell.delay > 0) { cell.delay -= dt; continue; }
        if (cell.t === 0) { cell.next = this.nextChar(cell); }
        cell.t += dt / FLIP_S;
        if (cell.t >= 1) { cell.cur = cell.next; cell.t = 0; landed++; if (cell.cur === cell.target) cell.flips = 0; }
        cell.dirty = true;
      }
      if (cell.dirty && draw) { this.drawCell(cell); cell.dirty = false; }
    }
    if (draw) this.texture.needsUpdate = true; else this.stale = true;
    this.busy = active;
    return landed;
  }

  drawCell(cell) {
    const g = this.g;
    const x = this.pad + cell.c * (this.cellW + this.gap);
    const y = this.pad + this.headerH + cell.r * (this.cellH + this.gap);
    const w = this.cellW, h = this.cellH, mid = y + h / 2;
    const half = (ch, top, scale = 1, shade = 0) => {
      g.save();
      g.beginPath(); g.rect(x, top ? y : mid, w, h / 2); g.clip();
      if (scale !== 1) { g.translate(0, mid); g.scale(1, scale); g.translate(0, -mid); }
      g.fillStyle = top ? '#232427' : '#1c1d20'; g.fillRect(x, y, w, h);
      g.fillStyle = cell.color; g.font = this.font; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(ch, x + w / 2, mid + h * 0.04);
      if (shade) { g.fillStyle = `rgba(0,0,0,${shade})`; g.fillRect(x, y, w, h); }
      g.restore();
    };
    g.fillStyle = '#0c0d0e'; g.fillRect(x - 1, y - 1, w + 2, h + 2);
    if (cell.t <= 0) { half(cell.cur, true); half(cell.cur, false); }
    else if (cell.t < 0.5) {
      half(cell.next, true); half(cell.cur, false);
      half(cell.cur, true, 1 - cell.t * 2, cell.t * 0.8);          // falling top flap
    } else {
      half(cell.next, true); half(cell.cur, false);
      half(cell.next, false, (cell.t - 0.5) * 2, (1 - cell.t) * 0.8); // flap landing
    }
    g.fillStyle = '#000'; g.fillRect(x, mid - 1, w, 2);           // split line
  }
}

export function wrapText(text, width, maxLines) {
  const words = String(text).toUpperCase().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (let w of words) {
    while (Array.from(w).length > width) { // very long words
      if (line) { lines.push(line); line = ''; }
      lines.push(Array.from(w).slice(0, width).join('')); w = Array.from(w).slice(width).join('');
    }
    if (!line) line = w;
    else if (Array.from(line).length + 1 + Array.from(w).length <= width) line += ' ' + w;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = Array.from(cut[maxLines - 1]).slice(0, width - 1).join('') + '…';
    return cut;
  }
  return lines;
}
