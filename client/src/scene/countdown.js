import * as THREE from 'three';

// A New Year countdown on a little wooden stand in front of the message wall:
// orange LED digits, DD:HH:MM:SS IST to midnight on 1 January in the lounge's time zone.
// On New Year's Day it flashes HAPPY NEW YEAR; after that the stand is put away.

const W = 1.7, H = 0.62;              // display face (m)
const CW = 760, CH = 277;             // canvas (px)

/** Midnight, 1 January `year`, in `timeZone`, as epoch ms. */
function newYearAt(year, timeZone) {
  const guess = Date.UTC(year, 0, 1);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(guess).map((p) => [p.type, +p.value || 0]));
  const asLocal = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
  return guess - (asLocal - guess); // shift by the zone's offset at that moment
}

// seven-segment digits: segments a b c d e f g
const SEGS = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function digit(ctx, x, y, w, h, d, on, off) {
  const t = w * 0.2, g = t * 0.18, hh = h / 2;
  const bars = {
    a: [x + t / 2 + g, y, w - t - 2 * g, t, 'h'], d: [x + t / 2 + g, y + h - t, w - t - 2 * g, t, 'h'], g: [x + t / 2 + g, y + hh - t / 2, w - t - 2 * g, t, 'h'],
    f: [x, y + t / 2 + g, t, hh - t / 2 - 2 * g, 'v'], b: [x + w - t, y + t / 2 + g, t, hh - t / 2 - 2 * g, 'v'],
    e: [x, y + hh + g, t, hh - t / 2 - 2 * g, 'v'], c: [x + w - t, y + hh + g, t, hh - t / 2 - 2 * g, 'v'],
  };
  for (const [k, [bx, by, bw, bh, dir]] of Object.entries(bars)) {
    const lit = SEGS[d]?.includes(k);
    ctx.fillStyle = lit ? on : off;
    ctx.shadowBlur = lit ? 14 : 0;
    ctx.beginPath(); // a bar with pointed ends, like a real LED segment
    if (dir === 'h') { const p = bh / 2; ctx.moveTo(bx, by + p); ctx.lineTo(bx + p, by); ctx.lineTo(bx + bw - p, by); ctx.lineTo(bx + bw, by + p); ctx.lineTo(bx + bw - p, by + bh); ctx.lineTo(bx + p, by + bh); }
    else { const p = bw / 2; ctx.moveTo(bx + p, by); ctx.lineTo(bx + bw, by + p); ctx.lineTo(bx + bw, by + bh - p); ctx.lineTo(bx + p, by + bh); ctx.lineTo(bx, by + bh - p); ctx.lineTo(bx, by + p); }
    ctx.fill();
  }
}

export function buildCountdown(parent, colliders, { timeZone = 'Asia/Kolkata', x = 3.1, z = -8.7, year = 2027 } = {}) {
  const target = newYearAt(year, timeZone);
  const zone = timeZone === 'Asia/Kolkata' ? 'IST'
    : new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' }).formatToParts(target).find((q) => q.type === 'timeZoneName')?.value || '';
  const dayAfter = target + 24 * 3600e3;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  parent.add(g);

  // ---- the display
  const canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  face.position.set(0, 1.25, 0.051);
  g.add(face);

  // ---- wooden case, posts and feet
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.8 });
  const part = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  part(new THREE.BoxGeometry(W + 0.16, H + 0.16, 0.1), wood, 0, 1.25, 0);
  for (const s of [-1, 1]) {
    part(new THREE.BoxGeometry(0.08, 0.98, 0.08), dark, s * (W / 2 - 0.12), 0.49, -0.02);
    part(new THREE.BoxGeometry(0.12, 0.05, 0.42), dark, s * (W / 2 - 0.12), 0.025, -0.02);
  }
  // a little sign on top
  const tc = document.createElement('canvas'); tc.width = 512; tc.height = 64;
  const tx = tc.getContext('2d');
  tx.fillStyle = '#f3e6c8'; tx.fillRect(0, 0, 512, 64);
  tx.fillStyle = '#5a2c14'; tx.font = '600 34px system-ui, sans-serif'; tx.textAlign = 'center'; tx.textBaseline = 'middle';
  tx.fillText(`COUNTDOWN TO ${year}`, 256, 34);
  const tt = new THREE.CanvasTexture(tc); tt.colorSpace = THREE.SRGBColorSpace;
  const plaque = part(new THREE.BoxGeometry(0.9, 0.13, 0.04), [dark, dark, dark, dark, new THREE.MeshStandardMaterial({ map: tt, roughness: 0.8 }), dark], 0, 1.25 + H / 2 + 0.16, 0.02);
  plaque.castShadow = false;

  // ---- garland along the top and down the sides, with coloured bulbs
  const garland = new THREE.CurvePath();
  const L = -W / 2 - 0.08, R = W / 2 + 0.08, top = 1.25 + H / 2 + 0.08, low = 1.25 - H / 2 + 0.05;
  garland.add(new THREE.CatmullRomCurve3([
    new THREE.Vector3(L, low, 0.06), new THREE.Vector3(L - 0.03, (low + top) / 2, 0.07), new THREE.Vector3(L, top, 0.07),
    new THREE.Vector3(-W / 4, top - 0.04, 0.08), new THREE.Vector3(0, top + 0.01, 0.08), new THREE.Vector3(W / 4, top - 0.04, 0.08),
    new THREE.Vector3(R, top, 0.07), new THREE.Vector3(R + 0.03, (low + top) / 2, 0.07), new THREE.Vector3(R, low, 0.06),
  ]));
  const leaves = new THREE.Mesh(new THREE.TubeGeometry(garland.curves[0], 80, 0.055, 6), new THREE.MeshStandardMaterial({ color: 0x2f5a2c, roughness: 0.9, flatShading: true }));
  g.add(leaves);
  const N = 18;
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.028, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), N);
  const palette = [0xff4d4d, 0xffd34d, 0x4dd2ff, 0x6dff7a, 0xff8ad8].map((c) => new THREE.Color(c));
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    const p = garland.curves[0].getPointAt((i + 0.5) / N);
    m4.setPosition(p.x, p.y - 0.03, p.z + 0.05); bulbs.setMatrixAt(i, m4);
    bulbs.setColorAt(i, palette[i % palette.length]);
  }
  g.add(bulbs);

  colliders.push([x - W / 2 - 0.2, z - 0.3, x + W / 2 + 0.2, z + 0.25]);

  // ---- drawing
  const ON = '#ff9a1f', OFF = 'rgba(255, 140, 30, 0.07)';
  let shown = '';
  function draw(text, flash) {
    ctx.fillStyle = '#120a05'; ctx.fillRect(0, 0, CW, CH);
    ctx.shadowColor = '#ff7a00';
    if (text === 'HNY') {
      ctx.shadowBlur = flash ? 18 : 6;
      ctx.fillStyle = flash ? ON : 'rgba(255, 154, 31, 0.45)';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 76px system-ui, sans-serif'; ctx.fillText('HAPPY', CW / 2, 88);
      ctx.font = '700 64px system-ui, sans-serif'; ctx.fillText(`NEW YEAR ${year}!`, CW / 2, 186);
    } else {
      const dw = 58, dh = 132, gap = 12, colon = 38, y = 40;
      ctx.font = '700 46px system-ui, sans-serif';
      const zw = zone ? ctx.measureText(zone).width + 22 : 0;
      let px = (CW - (8 * dw + 4 * gap + 3 * colon) - zw) / 2;
      const groups = text.split(':');
      groups.forEach((grp, gi) => {
        const cx = px;
        for (const ch of grp) { digit(ctx, px, y, dw, dh, ch, OFF, OFF); digit(ctx, px, y, dw, dh, ch, ON, 'transparent'); px += dw + gap; }
        ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255, 190, 120, 0.55)'; ctx.font = '600 22px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(['DD', 'HH', 'MM', 'SS'][gi], cx + dw + gap / 2, y + dh + 44);
        px -= gap;
        if (gi < 3) { // blinking-free colon
          ctx.fillStyle = ON; ctx.shadowBlur = 10;
          for (const cy of [y + dh * 0.32, y + dh * 0.68]) { ctx.beginPath(); ctx.arc(px + colon / 2, cy, 7, 0, Math.PI * 2); ctx.fill(); }
          px += colon;
        }
      });
      if (zone) { // the time zone, after the seconds
        ctx.fillStyle = ON; ctx.shadowBlur = 12; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.font = '700 46px system-ui, sans-serif'; ctx.fillText(zone, px + 22, y + dh - 2);
      }
    }
    ctx.shadowBlur = 0;
    tex.needsUpdate = true;
  }

  return {
    group: g,
    /** nowMs: the shared (server) clock */
    update(nowMs) {
      if (nowMs >= dayAfter) { g.visible = false; return; }
      g.visible = true;
      let key, flash = false;
      if (nowMs >= target) { flash = Math.floor(nowMs / 600) % 2 === 0; key = `HNY${flash}`; }
      else {
        const s = Math.ceil((target - nowMs) / 1000);
        const p = (n) => String(n).padStart(2, '0');
        key = `${p(Math.min(99, Math.floor(s / 86400)))}:${p(Math.floor(s / 3600) % 24)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
      }
      if (key === shown) return;
      shown = key;
      draw(key.startsWith('HNY') ? 'HNY' : key, flash);
    },
  };
}
