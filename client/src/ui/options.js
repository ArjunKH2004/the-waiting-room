// Options (Esc): one modal panel with tabs - Identity & Appearance, Experience &
// Settings, People, Message Archive, Control & Help. The game blurs behind it.
const $ = (id) => document.getElementById(id);
const dlg = $('options');
const hooks = {};   // pane -> { show(), hide() }
let current = null;
let last = 'settings';

/** Register what a pane does when it is shown / hidden. */
export function onPane(name, h) { hooks[name] = h; }

/** Open the options at a pane (or the last one used). */
export function showPane(name = last) {
  const same = dlg.open && current === name;
  if (!same && current && dlg.open) hooks[current]?.hide?.();
  current = last = name;
  for (const t of dlg.querySelectorAll('[role="tab"]')) t.setAttribute('aria-selected', String(t.dataset.pane === name));
  for (const p of dlg.querySelectorAll('.o-pane')) p.hidden = p.dataset.pane !== name;
  document.exitPointerLock?.();
  if (!dlg.open) { dlg.showModal(); document.body.classList.add('options-open'); }
  if (!same) hooks[name]?.show?.();
}

export const isOptionsOpen = () => dlg.open;
export const isPaneOpen = (name) => dlg.open && current === name;
export function closeOptions() { if (dlg.open) dlg.close(); }

for (const t of dlg.querySelectorAll('[role="tab"]')) t.onclick = () => showPane(t.dataset.pane);
$('o-close').onclick = closeOptions;
dlg.addEventListener('click', (e) => { if (e.target === dlg) closeOptions(); }); // click outside the card
dlg.addEventListener('close', () => {
  if (current) hooks[current]?.hide?.();
  current = null;
  document.body.classList.remove('options-open');
});
