// Announcement voice via ElevenLabs text-to-speech. Audio is generated once per
// distinct text and cached on disk, so each announcement is paid for only once.
// Clients never send text: they ask for a slot and the server derives the text from
// the shared timeline, so the API key cannot be used to voice arbitrary text.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function createAnnouncer({ env, log = console }) {
  const apiKey = env.ELEVENLABS_API_KEY || '';
  const voiceId = env.ELEVENLABS_VOICE_ID || 'Xb7hH8MSUJpSbSDYk0k2'; // a calm British voice from the default library; replace with your own
  const modelId = env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
  const apiBase = (env.ELEVENLABS_API_URL || 'https://api.elevenlabs.io').replace(/\/$/, '');
  const cacheDir = path.resolve(env.ANNOUNCEMENT_CACHE_DIR || 'data/announcements');
  const inflight = new Map();

  const keyFor = (text) => crypto.createHash('sha256').update(`${voiceId}|${modelId}|${text}`).digest('hex').slice(0, 32);
  const fileFor = (text) => path.join(cacheDir, `${keyFor(text)}.mp3`);

  async function synthesize(text) {
    const res = await fetch(`${apiBase}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text, model_id: modelId,
        // Steady, unhurried, slightly formal: a terminal announcer, not a narrator.
        voice_settings: { stability: 0.6, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true, speed: 0.92 },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) throw new Error('ElevenLabs returned no audio');
    return buf;
  }

  /** Returns the MP3 for this text (cached), or null if voice is unavailable. */
  async function audioFor(text) {
    const file = fileFor(text);
    if (fs.existsSync(file)) return fs.readFileSync(file);
    if (!apiKey) return null;
    const k = keyFor(text);
    if (!inflight.has(k)) {
      inflight.set(k, (async () => {
        try {
          const buf = await synthesize(text);
          fs.mkdirSync(cacheDir, { recursive: true });
          fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file);
          log.info?.(`announcement voiced: "${text.slice(0, 48)}…"`);
          return buf;
        } finally { inflight.delete(k); }
      })());
    }
    return inflight.get(k);
  }

  return { enabled: () => !!apiKey || fs.existsSync(cacheDir), hasKey: !!apiKey, audioFor, fileFor, cacheDir, voiceId, modelId };
}
