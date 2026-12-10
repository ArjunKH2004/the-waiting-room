// Character creator: skin tone, eyes, brows, mouth, hair, outfit, hat, glasses
// and extras, with a live 3D preview.
import * as THREE from 'three';
import { Avatar } from '../avatar.js';
import { drawPixelFace, FACE_ROWS } from '../pixelArt.js';
import {
  SKIN_TONES, EYES, BROWS, MOUTHS, HAIR, HAIR_COLORS, OUTFITS, OUTFIT_COLORS, HATS, GLASSES, EXTRAS, ACCESSORY_COLORS, COLOURABLE,
  DEFAULT_LOOK, validateLook, randomLook,
} from '../../../shared/avatar.js';
import { PRESETS } from '../../../shared/presets.js';

const $ = (id) => document.getElementById(id);
const LOOK_KEY = 'wr.look';
export function savedLook() { try { const l = JSON.parse(localStorage.getItem(LOOK_KEY)); return l ? validateLook(l) : null; } catch { return null; } }

const NAMES = {
  hair: { none: 'None', short: 'Short', crop: 'Crop', swept: 'Swept', fringe: 'Fringe', bob: 'Bob', long: 'Long', curly: 'Curly',
    afro: 'Afro', bun: 'Bun', buns: 'Two buns', ponytail: 'Ponytail', pigtails: 'Pigtails', braids: 'Braids', spiky: 'Spiky', mohawk: 'Mohawk' },
  outfit: { tee: 'Tee', hoodie: 'Hoodie', jacket: 'Jacket', sweater: 'Sweater', overalls: 'Overalls', suit: 'Suit',
    raincoat: 'Raincoat', wrap: 'Wrap', tracksuit: 'Tracksuit', cardigan: 'Cardigan' },
  hat: { none: 'None', beanie: 'Beanie', cap: 'Cap', bucket: 'Bucket hat', tophat: 'Top hat', hood: 'Hood', frog: 'Frog hood',
    headband: 'Headband', flower: 'Flower' },
  glasses: { none: 'None', round: 'Round', square: 'Square', sunglasses: 'Sunglasses' },
  extras: { moustache: 'Moustache', scarf: 'Scarf', backpack: 'Backpack', headphones: 'Headphones', earrings: 'Earrings', blush: 'Blush', freckles: 'Freckles' },
};
const label = (field, id) => NAMES[field]?.[id] || id[0].toUpperCase() + id.slice(1);

/** A small, crisp picture of one face feature, cropped from the pixel face. */
function featureIcon(field, id, skin) {
  const look = { ...DEFAULT_LOOK, skin, eyes: 'none', brows: 'none', mouth: 'none', glasses: 'none', extras: [], [field]: id };
  const face = drawPixelFace(look);
  const c = document.createElement('canvas'); c.width = 104; c.height = 52;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const row = FACE_ROWS[field === 'mouth' ? 'mouth' : field === 'brows' ? 'brows' : 'eyes'];
  g.drawImage(face, 1, row - 3, 14, 7, 0, 0, 104, 52);
  return c.toDataURL();
}

/** Mount the editor (live 3D preview + option rows) into any canvas / container.
 *  onChange(look) runs after every change. Returns { getLook, setLook, shuffle, dispose }. */
export function mountAvatarEditor({ canvas, root, initialLook = null, onChange = () => {} }) {
  let look = validateLook(initialLook || savedLook() || randomLook());

  // ---- preview
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x404650, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(1.5, 3, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.2); rim.position.set(-2, 2, -2); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const av = new Avatar({ isSelf: true, look }); scene.add(av.root);
  av.shadow.visible = false;
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  let yaw = 0.35, dragging = false, lastX = 0, autoSpin = true;
  canvas.onpointerdown = (e) => { dragging = true; autoSpin = false; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => { if (dragging) { yaw += (e.clientX - lastX) * 0.012; lastX = e.clientX; } };
  canvas.onpointerup = canvas.onpointercancel = () => { dragging = false; };
  let raf, last = performance.now(), moodT = 0;
  // The preview shows off the expressions now and then: mostly as picked, then each mood briefly.
  const MOODS = [['neutral', 3.5], ['happy', 1.4], ['sad', 1.4], ['tired', 1.4], ['sleeping', 1.4]];
  const moodAt = (t) => { t %= MOODS.reduce((a, [, d]) => a + d, 0); for (const [m, d] of MOODS) { if (t < d) return m; t -= d; } return 'neutral'; };
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    if (autoSpin) yaw += dt * 0.25;
    av.root.rotation.y = yaw;
    moodT += dt; av.faceOverride = moodAt(moodT);
    av.update(dt);
    cam.position.set(0, 1.0, 3.9); cam.lookAt(0, 0.8, 0);
    renderer.render(scene, cam);
  };
  loop();

  // ---- two tabs: Custom Look (the usual options) and Preset Characters (a gallery)
  root.replaceChildren();
  let custom = look.preset ? (savedCustomLook() || validateLook(DEFAULT_LOOK)) : look; // your own look, kept while you try presets
  const tabs = document.createElement('div'); tabs.className = 'ae-tabs'; tabs.setAttribute('role', 'tablist');
  const customBox = document.createElement('div'); customBox.className = 'ae-pane';
  const presetBox = document.createElement('div'); presetBox.className = 'ae-pane ae-presets';
  const tabBtn = (id, text) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.tab = id; b.textContent = text; b.onclick = () => setTab(id); return b; };
  tabs.append(tabBtn('custom', 'Custom Look'), tabBtn('presets', 'Preset Characters'));
  root.append(tabs, customBox, presetBox);
  function setTab(id) {
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
    customBox.hidden = id !== 'custom'; presetBox.hidden = id !== 'presets';
    if (id === 'custom' && look.preset) { look = custom; av.setLook(look); refresh(); onChange(look); } // back to your own look
    if (id === 'presets') renderGallery();
  }
  function renderGallery() {
    const thumbs = presetThumbs();
    presetBox.replaceChildren(...PRESETS.map((p) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ae-preset';
      b.setAttribute('aria-pressed', String(look.preset === p.id));
      const img = new Image(); img.alt = ''; img.src = thumbs[p.id] || ''; const name = document.createElement('span'); name.textContent = p.label;
      b.append(img, name);
      b.onclick = () => { look = validateLook({ preset: p.id }); av.setLook(look); onChange(look); renderGallery(); };
      return b;
    }));
    const note = document.createElement('p'); note.className = 'ae-preset-note';
    note.textContent = 'Presets are complete looks and can\'t be changed. Your name stays your own. Switch back to Custom Look any time - it is kept for you.';
    presetBox.append(note);
  }

  const groups = [];
  const group = (title, build) => {
    const g = document.createElement('div'); g.className = 'ae-group';
    const h = document.createElement('h3'); h.textContent = title;
    const row = document.createElement('div'); row.className = 'ae-row'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', title);
    g.append(h, row); customBox.append(g);
    groups.push(() => build(row));
    build(row);
  };
  const refresh = () => groups.forEach((b) => b());
  const apply = (patch) => { look = validateLook({ ...custom, ...patch }); custom = look; saveCustomLook(custom); av.setLook(look); refresh(); onChange(look); };
  const choice = (field, list) => (row) => {
    row.replaceChildren(...list.map((id) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label(field, id);
      b.setAttribute('aria-pressed', String(look[field] === id)); b.onclick = () => apply({ [field]: id });
      return b;
    }));
  };
  const swatches = (field, list) => (row) => {
    row.replaceChildren(...list.map((c) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'swatch' + (c.color ? '' : ' original');
      if (c.color) b.style.background = c.color;
      b.title = c.id; b.setAttribute('aria-label', `${field} ${c.id}`);
      b.setAttribute('aria-pressed', String(look[field] === c.id)); b.onclick = () => apply({ [field]: c.id });
      return b;
    }));
  };
  const icons = (field, list) => {
    let skinFor = null; let cache = [];
    return (row) => {
      if (skinFor !== look.skin) { skinFor = look.skin; cache = list.map((id) => featureIcon(field, id, look.skin)); }
      row.replaceChildren(...list.map((id, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'icon'; b.title = label(field, id);
        b.setAttribute('aria-label', `${field}: ${label(field, id)}`);
        const img = new Image(); img.alt = ''; img.src = cache[i]; b.append(img);
        b.setAttribute('aria-pressed', String(look[field] === id)); b.onclick = () => apply({ [field]: id });
        return b;
      }));
    };
  };
  group('Skin tone', swatches('skin', SKIN_TONES));
  group('Eyes', icons('eyes', EYES));
  group('Brows', icons('brows', BROWS));
  group('Mouth', icons('mouth', MOUTHS));
  group('Hair', choice('hair', HAIR));
  group('Hair colour', swatches('hairColor', HAIR_COLORS));
  group('Outfit', choice('outfit', OUTFITS.map((o) => o.id)));
  group('Outfit colour', swatches('outfitColor', OUTFIT_COLORS));
  group('Hat', choice('hat', HATS));
  group('Glasses', choice('glasses', GLASSES));
  group('Extras', (row) => {
    row.replaceChildren(...EXTRAS.map((id) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label('extras', id);
      const on = look.extras.includes(id);
      b.setAttribute('aria-pressed', String(on));
      b.onclick = () => apply({ extras: on ? look.extras.filter((x) => x !== id) : [...look.extras, id] });
      return b;
    }));
  });

  // One colour per accessory you're wearing ('auto' = its usual colour).
  const ACC_NAMES = { hat: 'Hat', glasses: 'Glasses frames', headphones: 'Headphones', scarf: 'Scarf', backpack: 'Backpack', earrings: 'Earrings' };
  const wearing = (k) => (k === 'hat' ? look.hat !== 'none' : k === 'glasses' ? look.glasses !== 'none' : look.extras.includes(k));
  group('Accessory colours', (row) => {
    const worn = COLOURABLE.filter(wearing);
    row.parentElement.hidden = !worn.length;
    row.classList.add('ae-acc');
    row.replaceChildren(...worn.map((k) => {
      const line = document.createElement('div'); line.className = 'ae-acc-line';
      const name = document.createElement('span'); name.className = 'ae-acc-name'; name.textContent = ACC_NAMES[k];
      const sw = document.createElement('div'); sw.className = 'ae-row';
      const cur = look.accColors?.[k] || 'auto';
      sw.append(...ACCESSORY_COLORS.map((c) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'swatch' + (c.color ? '' : ' auto');
        if (c.color) b.style.background = c.color; else b.textContent = 'A';
        b.title = c.id === 'auto' ? 'Usual colour' : c.id; b.setAttribute('aria-label', `${ACC_NAMES[k]} colour ${c.id}`);
        b.setAttribute('aria-pressed', String(cur === c.id));
        b.onclick = () => apply({ accColors: { ...look.accColors, [k]: c.id } });
        return b;
      }));
      line.append(name, sw); return line;
    }));
  });

  setTab(look.preset ? 'presets' : 'custom');

  return {
    getLook: () => look,
    shuffle() { look = custom = randomLook(); saveCustomLook(custom); setTab('custom'); av.setLook(look); refresh(); onChange(look); },
    dispose() { cancelAnimationFrame(raf); av.dispose(); renderer.dispose(); canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null; },
  };
}

export function saveLook(look) {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch {}
  if (!look.preset) saveCustomLook(look);
}
/** Your own (custom) look is kept separately, so trying a preset never loses it. */
const CUSTOM_KEY = 'wr.customLook';
function saveCustomLook(look) { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(look)); } catch {} }
function savedCustomLook() { try { const l = JSON.parse(localStorage.getItem(CUSTOM_KEY)); return l && !l.preset ? validateLook(l) : null; } catch { return null; } }

/** Small portraits of every preset for the gallery (drawn once, then kept). */
let thumbCache = null;
function presetThumbs() {
  if (thumbCache) return thumbCache;
  thumbCache = {};
  const c = document.createElement('canvas'); c.width = 168; c.height = 200;
  let r;
  try { r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return thumbCache; }
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x404650, 1.7));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(1.5, 3, 3); scene.add(key);
  const cam = new THREE.PerspectiveCamera(30, 168 / 200, 0.1, 20); cam.position.set(0, 1.0, 3.6); cam.lookAt(0, 0.82, 0);
  for (const p of PRESETS) {
    const av = new Avatar({ look: { preset: p.id } }); av.shadow.visible = false; av.root.rotation.y = 0.35; av.update(0.016);
    scene.add(av.root); r.render(scene, cam); thumbCache[p.id] = c.toDataURL('image/png');
    scene.remove(av.root); av.dispose();
  }
  r.dispose(); r.forceContextLoss?.();
  return thumbCache;
}
export const validName = (name) => /[\p{L}\p{N}]/u.test(name);

/** The full-screen editor used before entering (and its Done / Cancel). */
export function openAvatarEditor({ initialName = '', initialLook = null, allowCancel = false } = {}) {
  return new Promise((resolve) => {
    $('ae-name').value = initialName;
    $('ae-cancel').hidden = !allowCancel;
    $('ae-error').textContent = '';
    $('ae-done').textContent = allowCancel ? 'Done' : 'Enter the lounge';
    const ed = mountAvatarEditor({ canvas: $('ae-preview'), root: $('ae-options'), initialLook });
    $('ae-shuffle').onclick = () => ed.shuffle();

    const close = (result) => {
      ed.dispose();
      $('avatar-editor').hidden = true;
      resolve(result);
    };
    $('ae-cancel').onclick = () => close(null);
    $('ae-name').oninput = () => { $('ae-error').textContent = ''; };
    $('ae-name').onkeydown = (e) => { if (e.key === 'Enter') $('ae-done').click(); };
    $('ae-done').onclick = () => {
      const name = $('ae-name').value.replace(/\s+/g, ' ').trim();
      if (!validName(name)) {
        $('ae-error').textContent = 'Please enter a name - it is shown above you in the lounge.';
        $('ae-name').focus();
        return;
      }
      const look = ed.getLook();
      saveLook(look);
      close({ look, name });
    };
    $('avatar-editor').hidden = false;
  });
}
