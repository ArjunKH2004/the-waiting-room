// Writes the recording script for announcement voiceovers:
//   client/public/announcements/manifest.json  (line text -> file name, read by the game)
//   docs/ANNOUNCEMENTS.md                      (numbered list of every line to record)
// Run again after changing the announcement texts in shared/timeline.js.
import fs from 'node:fs';
import { allAnnouncementTexts } from '../shared/timeline.js';

const texts = allAnnouncementTexts();
const manifest = {};
texts.forEach((t, i) => { manifest[t] = `${String(i + 1).padStart(2, '0')}.mp3`; });
fs.writeFileSync('client/public/announcements/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
const md = [
  '# Announcement voiceovers',
  '',
  `There are ${texts.length} announcement lines. Record each one and save it as the file name shown, in`,
  '`client/public/announcements/`. Any line without a file falls back to ElevenLabs (if `ELEVENLABS_API_KEY` is set)',
  'or the browser\'s built-in voice.',
  '',
  'Tips: MP3, mono is fine, about -3 dB peak, no leading silence (the chime plays first). Rebuild and redeploy after',
  'adding files (`npm run cf:deploy`).',
  '',
  '| File | Line |',
  '| --- | --- |',
  ...texts.map((t, i) => `| \`${manifest[t]}\` | ${t} |`),
  '',
];
fs.writeFileSync('docs/ANNOUNCEMENTS.md', md.join('\n'));
console.log(`${texts.length} lines -> docs/ANNOUNCEMENTS.md and client/public/announcements/manifest.json`);
