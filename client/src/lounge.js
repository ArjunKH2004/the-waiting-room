// The lounge, loaded by main.js while the opening letter plays: shared config, the arrival
// screen, the character editor, then into the 3D lounge.
import * as THREE from 'three';
import { api } from './api.js';
import { Net } from './net.js';
import { AudioEngine } from './audio.js';
import { App } from './app.js';
import { loadUiFonts } from './fonts.js';
import { createHud } from './ui/hud.js';
import { openAvatarEditor, mountAvatarEditor, savedLook, saveLook, validName } from './ui/avatarEditor.js';
import { showPane, onPane, closeOptions } from './ui/options.js';
import { parseYouTube } from '../../shared/youtube.js';
import { watchForUpdates } from './updater.js';
import { setupKiosk, setupArchive, setupPeople, setupSound, setupLeanBean, openDialog } from './ui/panels.js';
import { MUSIC, formatStamp } from '../../shared/music.js';
import { DEFAULT_CLOCK } from '../../shared/timeline.js';
import { closeOpening, skyBackdrop, fadeOutMenuMusic, startMenuMusic } from './ui/opening.js';
import { fillIntroNotes } from './ui/introNotes.js';

const $ = (id) => document.getElementById(id);
const PROFILE_KEY = 'wr.profile';
const loadProfile = () => { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)) || null; } catch { return null; } };
const saveProfile = (p) => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch {} };

async function boot() {
  const status = $('intro-status');
  let config;
  for (let attempt = 0; ; attempt++) {
    try {
      config = await api.config();
      if (!Number.isFinite(config.serverTime) || !config.clock) throw Object.assign(new Error('bad config'), { noServer: true });
      break;
    } catch (err) {
      status.textContent = err.noServer
        ? 'Only the game files are hosted here - the lounge server (multiplayer, messages) is not. On Cloudflare, deploy with "npm run cf:deploy" (it publishes both), or point this site at your server with VITE_SERVER_URL. See docs/DEPLOY.md.'
        : attempt < 2
        ? 'The lounge is not answering yet. Trying again…'
        : 'Still waiting for the lounge server. If you are running it yourself, check the terminal where you ran "npm run dev" for an error (it needs Node.js 22.13+). Trying again…';
      await new Promise((r) => setTimeout(r, Math.min(10000, 1500 * (attempt + 1))));
    }
  }
  status.textContent = '';
  // "update #N" on the opening screen. A server that has just woken up may not have the count
  // yet: then ask again a few times.
  const showUpdates = (n) => {
    const tag = document.querySelector('.op-version');
    if (!tag || !(Number.isFinite(n) && n > 0)) return false;
    tag.textContent = `update #${n}`; tag.hidden = false; return true;
  };
  if (!showUpdates(config.updates)) {
    (async () => {
      for (let k = 0; k < 4; k++) {
        await new Promise((r) => setTimeout(r, 3000 * (k + 1)));
        try { if (showUpdates((await api.config()).updates)) return; } catch {}
      }
    })();
  }
  const clock = { ...DEFAULT_CLOCK, ...config.clock };
  const net = new Net();
  net.syncFrom(config.serverTime, 300);
  const audio = new AudioEngine();
  audio.voiceAvailable = !!config.voice;

  await loadUiFonts(); // canvas signs and nametags are drawn once, so have Mona Sans ready
  const hud = createHud({ onChat: (t) => app.say(t) });
  const app = new App({ canvas: $('scene'), net, audio, clock, hud, timeZone: config.timeZone });
  app.bindNet();
  window.__waitingRoom = app; // handy for debugging in the console

  api.boardMessages().then((d) => { app.board.setMessages(d.messages); app.lists.set(d); fillIntroNotes(d); }).catch(() => app.board.setMessages([]));

  let profile = loadProfile();
  const kiosk = setupKiosk({ getName: () => profile?.name || '' });
  const archive = setupArchive();
  const people = setupPeople({ getHistory: () => app.visits || [], getPeople: () => app.peopleList(), isMuted: (id) => app.muted.has(id), toggleMute: (id) => (app.muted.has(id) ? app.muted.delete(id) : app.muted.add(id)) });
  const sound = setupSound(audio, { quality: app.quality, setQuality: (on) => app.setQuality(on), getQuality: () => app.quality });
  $('s-weather').value = app.weatherPref;
  $('s-weather').onchange = () => app.setWeatherPref($('s-weather').value);
  const leanbean = setupLeanBean({ MUSIC, formatStamp, getMusicTrack: () => app.musicTrack(), getCup: () => !!app.self?.cup, onCoffee: () => app.coffee(), onTrack: (i) => app.requestTrack(i), isPaused: () => app.musicPaused(), onTogglePause: () => app.toggleMusicPause(), isLightsOff: () => app.lightsOff, onToggleLights: () => app.net.send({ t: 'lights', off: !app.lightsOff }) });
  Object.assign(hud.handlers, {
    leanbean: () => leanbean.open(),
    kiosk: () => kiosk.open(), archive: (opts) => archive.open(opts), helpfulLive: (serial, count) => archive.helpfulLive(serial, count), people: () => people.open(), help: () => showPane('help'),
    options: (pane) => showPane(pane),
    tv: () => {
      $('tv-error').textContent = ''; $('tv-url').value = '';
      tvStatus();
      openDialog($('tvdlg')); $('tv-url').focus();
    },
    tvChanged: () => { if ($('tvdlg').open) tvStatus(); },
    peopleChanged: () => people.refresh(), archiveLive: (m) => archive.live(m),
  });
  for (const b of document.querySelectorAll('[data-emote]')) b.onclick = () => { if (b.dataset.emote === 'sip') app.sip(); else if (b.dataset.emote === 'throw') app.throwSnow(); else if (b.dataset.emote === 'angel') app.snowAngel(); else app.emote(b.dataset.emote); b.blur(); };

  // ---- Options: Identity & Appearance (changes apply live, a moment after the last click)
  let editor = null, applyTimer = 0;
  const applyProfile = () => {
    clearTimeout(applyTimer); applyTimer = 0;
    if (!editor) return;
    const name = $('o-name').value.replace(/\s+/g, ' ').trim();
    const look = editor.getLook();
    profile = { name: validName(name) ? name : profile.name, look };
    saveProfile(profile); saveLook(look);
    app.self?.avatar.setLook(look);
    app.selfName = profile.name; app.self?.avatar.setName(profile.name);
    net.send({ t: 'profile', name: profile.name, look });
  };
  const scheduleApply = () => { clearTimeout(applyTimer); applyTimer = setTimeout(applyProfile, 500); };
  onPane('identity', {
    show() {
      $('o-name').value = profile?.name || ''; $('o-name-error').textContent = '';
      editor = mountAvatarEditor({ canvas: $('o-preview'), root: $('o-ae-options'), initialLook: profile?.look, onChange: scheduleApply });
    },
    hide() { if (applyTimer) applyProfile(); editor?.dispose(); editor = null; },
  });
  $('o-name').oninput = () => {
    const ok = validName($('o-name').value);
    $('o-name-error').textContent = ok ? '' : 'Please enter a name - it is shown above you in the lounge.';
    if (ok) scheduleApply();
  };
  $('o-name').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); $('o-name').blur(); } };

  async function customise({ allowCancel = false } = {}) {
    $('intro').hidden = true;
    const result = await openAvatarEditor({ initialName: profile?.name || '', initialLook: profile?.look, allowCancel });
    if (!result) return false;
    profile = { name: result.name, look: result.look };
    saveProfile(profile);
    return true;
  }

  // Going in: fade to black, hold it a moment, then fade up on the lounge.
  const FADE_MS = 600, HOLD_MS = 1750;
  const fader = $('enter-fade');
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  async function enter() {
    audio.start(); // (while the click still counts as a user gesture)
    audio.backToLounge();
    fadeOutMenuMusic(); // the menu theme fades with the picture
    fader.classList.add('on'); await pause(FADE_MS);
    try { await enterNow(); } finally { await pause(HOLD_MS); fader.classList.remove('on'); }
  }
  async function enterNow() {
    closeOpening(); // the starry sky gives way to the lounge
    app.enter({ name: profile?.name || '', look: profile.look });
    if (net.status === 'connected') net.send({ t: 'profile', name: profile.name || '', look: profile.look });
    else net.connect({ name: profile.name || '', look: profile.look });
    $('intro').hidden = true; $('farewell').hidden = true;
    $('scene').focus();
    if (!sessionStorage.getItem('wr.hinted')) {
      hud.notice('Click to look around with the mouse. Walk with W A S D. Press E near a seat to sit, C to say something.');
      try { sessionStorage.setItem('wr.hinted', '1'); } catch {}
    }
    // First visit: a clear tip about chatting (gone after ~10 s, or as soon as they press C).
    let seenTip = false; try { seenTip = !!localStorage.getItem('wr.chatTip'); } catch {}
    if (!seenTip) {
      setTimeout(() => hud.tip(), 1500);
      try { localStorage.setItem('wr.chatTip', '1'); } catch {}
    }
  }

  $('intro-enter').disabled = false;
  if (profile && !profile.look) profile.look = savedLook();
  // "Come in as before" needs a saved name too (older versions allowed none).
  if (profile?.look && profile?.name) { $('intro-return').hidden = false; $('intro-enter').textContent = 'Change how you look'; }
  $('intro-enter').onclick = async () => { if (await customise()) enter(); else $('intro').hidden = false; };
  $('intro-return').onclick = () => enter();
  for (const b of document.querySelectorAll('[data-open]')) b.onclick = () => { document.exitPointerLock?.(); openDialog($(b.dataset.open)); };
  $('cr-close').onclick = () => $('credits').close();
  $('tv-close').onclick = () => $('tvdlg').close();
  function tvStatus() {
    $('tv-now').textContent = app.tvOff ? 'The TV is switched off (use the remote on the teapoy, or put something on).'
      : app.tv ? `Now showing a video put on by ${app.tv.by}.` : 'Showing the usual picture, with the sound off.';
    $('tv-off').textContent = 'Stop the video'; $('tv-off').disabled = !app.tv;
  }
  $('tv-url').addEventListener('keydown', (e) => e.stopPropagation());
  $('tv-form').onsubmit = (e) => {
    e.preventDefault();
    const url = $('tv-url').value.trim();
    if (!parseYouTube(url)) { $('tv-error').textContent = "That doesn't look like a YouTube link."; return; }
    net.send({ t: 'tv', url }); $('tvdlg').close();
  };
  $('tv-off').onclick = () => { net.send({ t: 'tv', off: true }); $('tvdlg').close(); };
  // The goodbye screen's Credits window shows the same text as the Credits tab in Options.
  $('cr-body').replaceChildren(...[...document.querySelector('.o-credits').children].map((n) => n.cloneNode(true)));
  // Leaving: fade the lounge out, show a few lines one after another, then the goodbye screen.
  let leaving = false, dropSky = null;
  $('o-leave').onclick = () => {
    if (leaving) return; leaving = true;
    closeOptions(); hud.hide();
    const seq = $('exit-seq'); seq.hidden = false; seq.classList.remove('done');
    requestAnimationFrame(() => seq.classList.add('on'));
    app.leave();                       // you leave the lounge for everyone straight away
    audio.leaveLounge();               // the lounge's music and sounds fade out...
    startMenuMusic();                  // ...and the menu theme fades back in
    setTimeout(() => {
      $('farewell').hidden = false;
      dropSky = skyBackdrop($('farewell')); // the starry night again, not the empty lounge
      seq.classList.remove('on'); seq.classList.add('done');
      setTimeout(() => { seq.hidden = true; seq.classList.remove('done'); leaving = false; }, 900);
    }, 6200);
  };
  // Closing the tab or window while in the lounge: the browser asks "Leave site?" first.
  // (Browsers show their own fixed wording and close the tab straight away if you confirm -
  // a page can't change the message or play anything after that.)
  window.addEventListener('beforeunload', (e) => {
    if (app.mode !== 'lounge' || leaving || window.__reloadingForUpdate) return;
    e.preventDefault(); e.returnValue = 'Do you want to stop waiting?';
    return e.returnValue;
  });
  $('farewell-back').onclick = () => { $('farewell').hidden = true; dropSky?.(); dropSky = null; enter(); };
  window.addEventListener('pagehide', () => net.leave());
  // A new deploy reloads open pages (at a calm moment: not mid-game, mid-message or in a menu).
  watchForUpdates({ isBusy: () => app.atGame?.() || app.atPiano?.() || document.body.classList.contains('options-open') || app.hud.bubbleOpen, notice: (t) => hud.notice(t), net });

  // A tab left in the background still counts as "in the lounge" (it keeps pinging), so
  // after 3 minutes hidden we step out properly, and quietly come back when it's shown again.
  const AWAY_MS = 3 * 60_000;
  let hiddenTimer = 0, steppedOut = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(hiddenTimer);
      hiddenTimer = setTimeout(() => {
        if (app.mode !== 'lounge' || net.status !== 'connected') return;
        steppedOut = true; net.leave();
      }, AWAY_MS);
    } else {
      clearTimeout(hiddenTimer);
      if (steppedOut && app.mode === 'lounge') {
        steppedOut = false;
        net.connect({ name: profile?.name || '', look: profile?.look });
        hud.notice('Welcome back - you stepped out while the tab was in the background.');
      }
    }
  });
}

/** Phones get a "desktop only for now" screen instead of the 3D lounge (tablets and
 *  touch laptops are let through). Add ?desktop to the URL to skip the check. */
function isPhone() {
  if (/[?&]desktop\b/.test(location.search)) return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPod|Android.+Mobile|Windows Phone|Mobile.+Firefox|Opera Mini|IEMobile/i.test(ua)) return true;
  const small = Math.min(screen.width, screen.height) < 600;
  return small && matchMedia('(pointer: coarse)').matches;
}

if (isPhone()) {
  $('intro').hidden = true;
  $('phone-gate').hidden = false;
  $('phone-copy').onclick = async () => {
    const url = location.origin + location.pathname;
    try { await navigator.clipboard.writeText(url); $('phone-copied').textContent = 'Link copied - open it on your computer.'; }
    catch { $('phone-copied').textContent = url; }
  };
  if (navigator.share) {
    $('phone-copy').textContent = 'Share the link';
    $('phone-copy').onclick = () => navigator.share({ title: 'The Waiting Room', url: location.origin + location.pathname }).catch(() => {});
  }
} else boot().catch((err) => {
  // Never leave the visitor on a silent loading screen.
  console.error(err);
  const webgl = /webgl|context|renderer/i.test(String(err && (err.message || err)));
  const status = document.getElementById('intro-status');
  if (status) {
    status.textContent = webgl
      ? 'Your browser could not start 3D graphics (WebGL). Try enabling hardware acceleration in your browser settings, or a recent Chrome, Edge, Firefox or Safari.'
      : `Something went wrong while opening the lounge: ${err && err.message ? err.message : err}. Try reloading the page.`;
    status.classList.add('error');
  }
});
