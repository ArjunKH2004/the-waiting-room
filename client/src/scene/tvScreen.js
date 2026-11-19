// The lounge TV: a YouTube player (privacy-enhanced embed) laid exactly over the 3D
// screen with CSS3DRenderer, so it moves with the camera. Everyone in the lounge sees the
// same video at the same point; its volume follows how close you are.
import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import { TV, TV_DEFAULT } from '../../../shared/config.js';

const PX = 1280; // the player is laid out at 1280 x 720 css px, then scaled to the screen

export function createTvScreen({ camera, mesh, getVolume, listener = () => camera.position, falloff = () => 1, onEnded = () => {} }) {
  const renderer = new CSS3DRenderer();
  const el = renderer.domElement;
  el.id = 'tv-layer';
  document.body.insertBefore(el, document.getElementById('hud'));
  const scene = new THREE.Scene();

  const box = document.createElement('div');
  box.className = 'tv-box';
  box.style.width = `${PX}px`; box.style.height = `${(PX * TV.h) / TV.w}px`;
  const obj = new CSS3DObject(box);
  obj.position.set(TV.x + 0.064, TV.y, TV.z);
  obj.rotation.y = Math.PI / 2;
  obj.scale.setScalar(TV.w / PX);
  scene.add(obj);

  let iframe = null, current = null, lastVol = -1, volT = 0;
  // A see-through window in the 3D scene, exactly where the screen is: the player sits *behind*
  // the canvas and shows through it, so people walking in front of the TV hide it properly.
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(TV.w, TV.h), new THREE.MeshBasicMaterial({
    color: 0x000000, fog: false, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
  }));
  hole.position.z = 0.064; hole.visible = false; hole.raycast = () => {};
  mesh.add(hole);
  const screenMat = mesh.userData.screenMat, led = mesh.userData.led;

  function command(func, args = []) {
    try { iframe?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*'); } catch {}
  }

  let muted = false, shownTv = null;
  // Listen to the player (YouTube's iframe API speaks postMessage): when someone's video
  // finishes, say so, and the TV goes back to its usual picture for everyone.
  window.addEventListener('message', (e) => {
    if (!iframe || e.source !== iframe.contentWindow || !/youtube(-nocookie)?\.com$/.test(new URL(e.origin).hostname)) return;
    let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    const state = d?.info?.playerState ?? (d?.event === 'onStateChange' ? d.info : undefined);
    if (state === 0 && shownTv) { const ended = shownTv; shownTv = null; onEnded(ended); }
  });
  /** tv: what someone put on (or null = the default muted loop); off: the set is switched off. */
  function set(tv, nowMs, off = false) {
    const key = off ? 'off' : tv ? `${tv.id}:${tv.startedAt}` : 'default';
    if (key === current) return;
    current = key;
    box.replaceChildren(); iframe = null; lastVol = -1; hole.visible = false;
    screenMat.color.setHex(off ? 0x050607 : 0x101418);
    led.material.color.setHex(off ? 0xff3b30 : 0x38d26a);
    if (off) return;
    muted = !tv; shownTv = tv || null;
    const id = tv ? tv.id : TV_DEFAULT;
    const at = tv ? Math.max(0, Math.floor(tv.start + (nowMs - tv.startedAt) / 1000)) : 0;
    const extra = tv ? `&start=${at}` : `&mute=1&loop=1&playlist=${id}`; // the default picture loops, silently
    iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1${extra}&controls=0&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&iv_load_policy=3&disablekb=1`;
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.title = 'Lounge TV';
    iframe.addEventListener('load', () => {
      lastVol = -1;
      try { iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'tv' }), '*'); } catch {}
    });
    box.append(iframe); hole.visible = true;
  }

  const toTv = new THREE.Vector3(), look = new THREE.Vector3();
  function update(dt, { visible, locked }) {
    // only draw it when it can be seen: in the lounge, in front of the camera, from the room side
    toTv.set(TV.x, TV.y, TV.z).sub(camera.position);
    camera.getWorldDirection(look);
    // drawn whenever it could be on screen (only skipped when the TV is behind the camera)
    const show = visible && !!iframe && toTv.dot(look) > -0.5 * toTv.length();
    el.style.display = show ? '' : 'none';
    void locked;
    if (show) renderer.render(scene, camera);
    // volume by distance (and the master / mute settings), sent a few times a second
    volT -= dt;
    if (iframe && volT <= 0) {
      volT = 0.4;
      // full (10%) anywhere around the sofa and armchair, fading to silence across the room
      const me = listener(), d = Math.hypot(me.x - TV.x, me.z - TV.z);
      const v = muted ? 0 : Math.round(falloff(d) * getVolume() * 10); // TV volume: at most 10%
      if (Math.abs(v - lastVol) >= 2 || lastVol < 0) { command('setVolume', [v]); if (v === 0) command('mute'); else command('unMute'); lastVol = v; }
    }
  }
  function resize(w, h) { renderer.setSize(w, h); }
  resize(window.innerWidth, window.innerHeight);
  return { set, update, resize, get on() { return !!iframe; } };
}
