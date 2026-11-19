// Character creator: skin tone, eyes, brows, mouth, hair, outfit, hat, glasses
// and extras, with a live 3D preview.
import * as THREE from 'three';
import { Avatar } from '../avatar.js';
import { drawPixelFace, FACE_ROWS } from '../pixelArt.js';
import {
  SKIN_TONES, EYES, BROWS, MOUTHS, HAIR, HAIR_COLORS, OUTFITS, OUTFIT_COLORS, HATS, GLASSES, EXTRAS, ACCESSORY_COLORS, COLOURABLE,
  DEFAULT_LOOK, validateLook, randomLook,
} from '../../../shared/avatar.js';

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
  let raf, last = performance.now();
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && canvas.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    if (autoSpin) yaw += dt * 0.25;
    av.root.rotation.y = yaw;
    av.update(dt);
    cam.position.set(0, 1.0, 3.9); cam.lookAt(0, 0.8, 0);
    renderer.render(scene, cam);
  };
  loop();

  // ---- options
  root.replaceChildren();
  const groups = [];
  const group = (title, build) => {
    const g = document.createElement('div'); g.className = 'ae-group';
    const h = document.createElement('h3'); h.textContent = title;
    const row = document.createElement('div'); row.className = 'ae-row'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', title);
    g.append(h, row); root.append(g);
    groups.push(() => build(row));
    build(row);
  };
  const refresh = () => groups.forEach((b) => b());
  const apply = (patch) => { look = validateLook({ ...look, ...patch }); av.setLook(look); refresh(); onChange(look); };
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

  return {
    getLook: () => look,
    shuffle() { look = randomLook(); av.setLook(look); refresh(); onChange(look); },
    dispose() { cancelAnimationFrame(raf); av.dispose(); renderer.dispose(); canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null; },
  };
}

export function saveLook(look) { try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch {} }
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
