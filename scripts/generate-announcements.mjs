// Pre-generates every announcement with ElevenLabs into the cache, so the first
// listener never waits and the total cost is known up front (~30 clips).
// Usage: ELEVENLABS_API_KEY=... node scripts/generate-announcements.mjs
import { allAnnouncementTexts, DEFAULT_CLOCK } from '../shared/timeline.js';
import { createAnnouncer } from '../server/announcer.js';
import fs from 'node:fs';
import path from 'node:path';

const env = process.env;
const clock = { ...DEFAULT_CLOCK, ...(env.DAY_LENGTH_MINUTES ? { dayLengthMs: Number(env.DAY_LENGTH_MINUTES) * 60_000 } : {}) };
const cacheDir = path.resolve(env.ANNOUNCEMENT_CACHE_DIR || 'data/announcements');
const fileFor = (k) => path.join(cacheDir, `${k}.mp3`);
const store = { async get(k) { try { return fs.readFileSync(fileFor(k)); } catch { return null; } }, async put(k, b) { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(fileFor(k), b); }, async any() { return true; } };
const a = createAnnouncer({ env, log: { info() {} }, store });
if (!a.hasKey) { console.error('Set ELEVENLABS_API_KEY first.'); process.exit(1); }
const texts = allAnnouncementTexts(clock);
console.log(`${texts.length} announcements, ${texts.reduce((n, t) => n + t.length, 0)} characters, voice ${a.voiceId}`);
let made = 0;
for (const t of texts) {
  const cached = fs.existsSync(fileFor(a.keyFor(t)));
  await a.audioFor(t);
  if (!cached) made++;
  process.stdout.write(cached ? '.' : '+');
}
console.log(`\ndone: ${made} new, ${texts.length - made} already cached in ${cacheDir}`);
