// Entry. The opening letter is small and starts at once; the lounge (three.js, the 3D scene
// and the rest of the interface, about 1 MB of script) loads behind it while it plays.
import { runOpening } from './ui/opening.js';

runOpening();

import('./lounge.js').catch((err) => {
  console.error(err);
  const status = document.getElementById('intro-status');
  if (status) {
    status.textContent = 'The lounge could not be loaded. Check your connection and reload the page.';
    status.classList.add('error');
  }
});
