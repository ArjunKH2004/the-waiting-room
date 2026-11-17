// Procedural canvas textures. Swap any of these for image files by loading a
// THREE.Texture with the same name in environment.js.
import * as THREE from 'three';

export function canvasTexture(w, h, draw, { repeat, srgb = true, anisotropy = 4 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

export function terrazzo() {
  return canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#d9d2c5'; g.fillRect(0, 0, w, h);
    const r = rand(7);
    const cols = ['#b8ad9c', '#efe9df', '#a39886', '#c9bfae', '#8c8476', '#e3d7c2'];
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      const s = 1 + r() * 4;
      g.beginPath(); g.ellipse(r() * w, r() * h, s, s * (0.5 + r() * 0.6), r() * 3, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(120,110,95,0.35)'; g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
  }, { repeat: [10, 6] });
}

export function carpet(base = '#3d4a57') {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const r = rand(3);
    for (let i = 0; i < 9000; i++) {
      const v = Math.floor(r() * 40) - 20;
      g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 400})`;
      g.fillRect(r() * w, r() * h, 2, 2);
    }
    g.strokeStyle = 'rgba(255,255,255,0.04)'; g.lineWidth = 6;
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  }, { repeat: [6, 3] });
}

export function woodPanels() {
  return canvasTexture(512, 512, (g, w, h) => {
    const r = rand(11);
    for (let i = 0; i < 8; i++) {
      const l = 34 + r() * 8;
      g.fillStyle = `hsl(28, 32%, ${l}%)`;
      g.fillRect(i * 64, 0, 64, h);
      for (let k = 0; k < 40; k++) {
        g.strokeStyle = `rgba(60,35,15,${0.05 + r() * 0.08})`;
        g.beginPath(); const x = i * 64 + r() * 64; g.moveTo(x, 0); g.bezierCurveTo(x + 6, h / 3, x - 6, h * 0.6, x + r() * 4, h); g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(i * 64, 0, 2, h);
    }
  }, { repeat: [4, 1] });
}

export function asphalt(seed = 5, base = '#3a3c3f') {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const r = rand(seed);
    for (let i = 0; i < 5000; i++) {
      const v = r();
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * 0.12})` : `rgba(0,0,0,${v * 0.2})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
  }, { repeat: [40, 1] });
}

export function concrete() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#8f9192'; g.fillRect(0, 0, w, h);
    const r = rand(9);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.06})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.strokeStyle = 'rgba(40,40,40,0.35)'; g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
  }, { repeat: [60, 14] });
}

export function grass() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#5e6b44'; g.fillRect(0, 0, w, h);
    const r = rand(13);
    for (let i = 0; i < 6000; i++) { const l = 25 + r() * 20; g.fillStyle = `hsla(${70 + r() * 25}, 25%, ${l}%, 0.5)`; g.fillRect(r() * w, r() * h, 2, 3); }
  }, { repeat: [300, 300] });
}

/** Runway markings, drawn along the texture's u axis. */
export function runwayMarkings() {
  return canvasTexture(2048, 128, (g, w, h) => {
    g.fillStyle = '#34373a'; g.fillRect(0, 0, w, h);
    const r = rand(21);
    for (let i = 0; i < 20000; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.05})`; g.fillRect(r() * w, r() * h, 2, 2); }
    g.fillStyle = 'rgba(30,30,30,0.5)';
    for (let i = 0; i < 30; i++) g.fillRect(r() * w, h * 0.3 + r() * h * 0.4, 40 + r() * 80, 6 + r() * 6); // tyre marks
    g.fillStyle = '#e8e6df';
    for (let x = 0; x < w; x += 128) g.fillRect(x, h / 2 - 2, 70, 4);       // centre line
    g.fillRect(0, 4, w, 3); g.fillRect(0, h - 7, w, 3);                       // edge lines
  }, { repeat: [8, 1] });
}

export function windowStrip(lit = 0.6, seed = 1) {
  // Cabin / office windows, used as emissive maps at night.
  return canvasTexture(512, 64, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    const r = rand(seed);
    for (let x = 6; x < w; x += 14) {
      if (r() < lit) { g.fillStyle = `hsl(42, 70%, ${55 + r() * 25}%)`; g.fillRect(x, h * 0.35, 7, h * 0.3); }
    }
  });
}

export function buildingWindows(cols = 24, rows = 6, lit = 0.4, seed = 2) {
  return canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    const r = rand(seed);
    const cw = w / cols, rh = h / rows;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (r() < lit) { g.fillStyle = `hsl(${38 + r() * 20}, ${40 + r() * 30}%, ${45 + r() * 30}%)`; g.fillRect(x * cw + 2, y * rh + 3, cw - 4, rh - 6); }
    }
  });
}

export function glowSprite() {
  return canvasTexture(64, 64, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, w);
  });
}
