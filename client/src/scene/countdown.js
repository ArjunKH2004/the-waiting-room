import * as THREE from 'three';

// A New Year countdown on a little wooden stand in front of the message wall:
// orange LED digits, DD:HH:MM:SS IST to midnight on 1 January in the lounge's time zone.
// On New Year's Day it flashes HAPPY NEW YEAR; after that the stand is put away.

const W = 1.9, H = 0.72;              // display face (m)
const Y = 1.22, D = 0.32, B = 0.17;   // centre height, case depth, frame border (m)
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
  face.position.set(0, Y, D / 2 + 0.004);
  g.add(face);

  // ---- a chunky wooden case on two stout legs and a heavy base
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5530, roughness: 0.75 });
  const lip = new THREE.MeshStandardMaterial({ color: 0xa4693c, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4e2e1a, roughness: 0.8 });
  const part = (w, h, d, mat, px, py, pz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const CWd = W + 2 * B, CHt = H + 2 * B;
  part(CWd, CHt, D, wood, 0, Y, 0);                                     // the case
  // a raised lip round the display, like a picture frame
  const lw = 0.07, lz = D / 2 + 0.03;
  part(CWd, lw, 0.06, lip, 0, Y + H / 2 + lw / 2, lz); part(CWd, lw, 0.06, lip, 0, Y - H / 2 - lw / 2, lz);
  part(lw, H, 0.06, lip, -W / 2 - lw / 2, Y, lz); part(lw, H, 0.06, lip, W / 2 + lw / 2, Y, lz);
  part(CWd + 0.16, 0.12, D + 0.14, dark, 0, Y + CHt / 2 + 0.06, 0);    // heavy cap on top
  part(CWd + 0.06, 0.08, D + 0.06, dark, 0, Y - CHt / 2 - 0.04, 0);    // and a sill below
  const legX = W / 2 - 0.2, legTop = Y - CHt / 2 - 0.08;
  for (const s of [-1, 1]) {
    part(0.22, legTop - 0.14, 0.22, dark, s * legX, 0.14 + (legTop - 0.14) / 2, 0);   // leg
    part(0.42, 0.14, 0.8, dark, s * legX, 0.07, 0);                                  // foot
  }
  part(2 * legX, 0.1, 0.12, dark, 0, 0.42, 0);                         // cross bar between the legs
  // the name plate standing on the cap
  const tc = document.createElement('canvas'); tc.width = 768; tc.height = 128;
  const tx = tc.getContext('2d');
  tx.fillStyle = '#f3e6c8'; tx.fillRect(0, 0, 768, 128);
  tx.strokeStyle = '#8a5530'; tx.lineWidth = 8; tx.strokeRect(8, 8, 752, 112);
  tx.fillStyle = '#5a2c14'; tx.font = '800 58px system-ui, sans-serif'; tx.textAlign = 'center'; tx.textBaseline = 'middle';
  tx.fillText(`COUNTDOWN TO ${year}`, 384, 68);
  const tt = new THREE.CanvasTexture(tc); tt.colorSpace = THREE.SRGBColorSpace; tt.anisotropy = 4;
  const capTop = Y + CHt / 2 + 0.12;
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.24, 0.1), [dark, dark, dark, dark, new THREE.MeshStandardMaterial({ map: tt, roughness: 0.8 }), dark]);
  plaque.position.set(0, capTop + 0.12, 0); plaque.castShadow = true; g.add(plaque);

  // ---- a fat garland over the top and down the sides, with big coloured bulbs
  const garland = new THREE.CurvePath();
  const L = -CWd / 2 - 0.02, R = CWd / 2 + 0.02, top = capTop - 0.02, low = Y - H / 2, gz = D / 2 + 0.1;
  garland.add(new THREE.CatmullRomCurve3([
    new THREE.Vector3(L, low, gz), new THREE.Vector3(L - 0.04, (low + top) / 2, gz), new THREE.Vector3(L, top, gz),
    new THREE.Vector3(-CWd / 4, top - 0.09, gz + 0.02), new THREE.Vector3(0, top - 0.02, gz + 0.02), new THREE.Vector3(CWd / 4, top - 0.09, gz + 0.02),
    new THREE.Vector3(R, top, gz), new THREE.Vector3(R + 0.04, (low + top) / 2, gz), new THREE.Vector3(R, low, gz),
  ]));
  const leaves = new THREE.Mesh(new THREE.TubeGeometry(garland.curves[0], 90, 0.095, 7), new THREE.MeshStandardMaterial({ color: 0x2f5a2c, roughness: 0.9, flatShading: true }));
  leaves.castShadow = true; g.add(leaves);
  const N = 20;
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.048, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }), N);
  const palette = [0xff4d4d, 0xffd34d, 0x4dd2ff, 0x6dff7a, 0xff8ad8].map((c) => new THREE.Color(c));
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    const p = garland.curves[0].getPointAt((i + 0.5) / N);
    m4.setPosition(p.x, p.y - 0.05, p.z + 0.07); bulbs.setMatrixAt(i, m4);
    bulbs.setColorAt(i, palette[i % palette.length]);
  }
  g.add(bulbs);

  colliders.push([x - W / 2 - B - 0.15, z - 0.45, x + W / 2 + B + 0.15, z + 0.45]);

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
