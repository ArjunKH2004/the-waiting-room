# Implementation decisions

Decisions made where the brief left room, and why.

## Hosting on Cloudflare
- **The same core runs everywhere.** `server/core.js` holds the API and connection handling and is shared by the
  Node server and the Cloudflare Worker (`worker/index.js`), so rules can't drift apart.
- **One Durable Object holds every lounge.** That's the same model as the single Node process: in-memory presence
  and rate limits, with no cross-object coordination. Room timers run only while someone is connected, so the
  object can sleep. Workers can't send WebSocket pings, so a connection that is silent for 60 s is dropped
  (clients ping every 15 s).
- **Storage is D1,** with the same SQL as the Node SQLite store (`worker/migrations/0001_init.sql`). D1 also caches
  voiced announcements and, if `HASH_SECRET` isn't set, keeps a generated secret.
- **Static assets** are served by Workers Static Assets. The Worker adds byte-range responses for audio and video
  when needed, and `client/public/_headers` sets the CSP.

## Stack
- **Three.js + Vite** on the client, **Node.js + `ws`** on the server. Colyseus was considered; the room logic is
  small (presence, seats, chat), so a plain WebSocket server avoids a framework and its schema layer.
- **PostgreSQL in production, SQLite for local development**, behind one storage interface (`server/db.js`).
  SQLite uses Node's built-in `node:sqlite`, so there is no native module to compile.
- No separate frontend host is required. The Node server serves the built client, but the client can be hosted
  elsewhere with `VITE_SERVER_URL` + `ALLOWED_ORIGINS`.

## Shared world
- **Deterministic timeline.** The day-night cycle, aircraft, boards and announcements are computed from the server
  clock (`shared/timeline.js`). This keeps every visitor in sync with no world-state traffic and keeps time moving
  when the lounge is empty. Clients estimate their clock offset from WebSocket ping/pong.
- **Day length: 40 real minutes** (`DAY_LENGTH_MINUTES`). Long enough to feel slow, short enough that a visitor
  staying a while sees the light change. All instances share one clock.
- **Aircraft** follow a 15-minute schedule: two gate aircraft (land, taxi, park, push back, take off) and two
  through-flights. One aircraft at a remote stand never leaves.
- **Announcements** are chosen per ~3.5-minute slot, with some slots silent, so everyone hears the same one at
  the same time. They are atmospheric and occasionally ambiguous, never explanatory. They are spoken with the
  browser's speech synthesis (can be turned off) and always captioned.

## Visitors
- **Capacity: 24 per lounge instance.** A further instance opens automatically. This is a conservative start for
  rendering 24 skinned characters on mid-range laptops; raise `LIMITS.roomCapacity` after testing.
- **Visiting history** is stored permanently (`visits`: name, arrival and departure time; no IP). A reconnect within
  the 12-second grace period does not count as a new visit. Visits left open by a server restart are closed at
  startup.
- **Names:** a display name is required to enter the lounge (owner's decision) and is shown above the
  character. Leaving a message can still be anonymous. The server falls back to "Visitor" if a client sends none.
- **Identity** is a random token in the browser's localStorage; the server stores only an HMAC of it
  (`HASH_SECRET`), used for rate limits, duplicate checks and reconnects. There are no accounts.
- **Client-authoritative movement with server checks.** The server clamps positions to the room and corrects
  impossible jumps. That is enough for a social space with no competition.
- **Reconnects** within 12 seconds keep the same visitor, position and seat. Opening a second tab takes over
  the first.
- **Chat is not stored.** Lines are length- and rate-limited, and words on the blocklist are masked. Visitors can
  mute others locally.
- **Coffee corner.** Visitors can take a paper cup, which others see. It is the one "object" interaction, kept
  because it is small and social.

## Characters
- **Customisable characters replace face drawing** (owner's request after the first version). The first
  customisable version used Quaternius' character pack; at the owner's request it was then restyled into
  **blocky voxel characters** (big cube head, pixel-art face, small boxy body), built entirely in code.
- **Options:**
  - skin tone (9, including "ink");
  - eyes (8), brows (6) and mouth (8), drawn as pixel art on the head's front face;
  - hair (15 styles and none) and hair colour;
  - outfit (10) and outfit colour;
  - hat (8);
  - glasses (3), drawn into the face;
  - extras: moustache, scarf, backpack, headphones, earrings, blush, freckles.

  There is no body-type or gender selection; option names are neutral and any combination is allowed.
- **Hair** is a shell around the head whose faces are 16x16 pixel masks (transparent where there is no hair), plus
  extra blocks for buns, ponytails, pigtails, braids, an afro, spikes and a mohawk.
- **Animation** is procedural: single-block legs swing when walking and point forward when seated (a doll-like
  sit), plus the gestures, breathing and the coffee cup in the right hand.
- **Looks are not stored on the server.** They live in the visitor's browser and are sent on joining. Without
  user-drawn images there is nothing to moderate, so face upload and reporting were removed.

## LeanBean (an exception to "real visitors only")
- The owner asked for a barista character at the coffee corner, so the brief's "no NPCs" rule has this one
  exception. To keep visitor counts honest:
  - LeanBean is local to each browser and never sent over the network.
  - LeanBean is never counted in the presence line or listed on the "In the lounge now" board.
  - LeanBean is clearly staff (sits inside the counter, named, says only short barista lines), not a pretend
    visitor.
- **Seat:** LeanBean sits on a stool inside the counter and swivels rather than walks.
- **Voice:** an Animalese-style babble synthesised in WebAudio. Each letter is a 55-75 ms square-wave blip
  through a band-pass formant, pitched by the letter (vowels higher and longer); punctuation adds pauses. It is
  audible within 12 m and fades with distance.
- **Nametags:** everyone has one; yours is amber, LeanBean's is green with "barista".
- **Waving:** each time any visitor comes within 6 m, LeanBean turns to them and waves (per visitor at most every
  12 s; others get "Hello, <name>."), as seen by everyone in the lounge, since each browser runs her from the
  same shared positions. Originally: each time you come within 6 m, LeanBean turns to you and waves (at most every 12 s; a short
  greeting at most once a minute) and watches you while you stay in range.
- **Behaviour:** turns to face you within 7 m, waves and greets you once when you come close (then rests for
  90 s), nods or sighs now and then, turns to the machine to brew (1.5 s) and hands over the cup.

## Music
- **Source:** six separate songs (owner-supplied), replacing an earlier 17-minute mix with timestamps. Each is
  processed offline (`scripts/process-music.sh`): slowed 10%, high-pass 200 Hz, low-pass 4 kHz, +2.5 dB at 1.5 kHz,
  a convolution hall reverb (generated impulse response: 60 ms pre-delay, ~5 s decay, damped highs, independent
  left/right; wet 0 dB, dry -12 dB), levelled to -20 LUFS, 64 kbps MP3 (1.1-2.3 MB each, 9.3 MB in all). Baking the
  effects in costs nothing at run time. Optional echo and mono were left out: the reverb already fills the space.
- **Sync fixes:** a song request is anchored at the client's own clock if the server's timestamp is
  ahead of it (otherwise a slightly slow clock lands on the last moment of the previous song and
  loads it first); a new song's file is loaded with a `#t=` media fragment so it starts at the shared
  position instead of at 0:00 and then jumping; a file that fails to load is retried after 5 s.
  Music actions are limited to 3 per visitor per 10 s (1 was too strict: pause then pick a song failed).
- **Songs changing mid-song (fixed):** the main lounge's music state (a requested song, a pause) lived only in
  the server's memory, so after a restart (every deploy, and whenever Cloudflare moves the Durable Object) everyone
  reconnected to the default playlist clock and the song changed under them. It is now saved in the `settings` table
  (key `music`: base, startedAt, paused; no names) and restored at start. Also: a hidden tab now keeps the playlist
  moving (a 1 s timer, as frames stop), and small drift (under 3 s, e.g. a song slow to load) is no longer corrected
  with an audible jump.
- **One timeline:** the playlist is treated as one long loop (each song's `start` is the sum of the durations before
  it), so the shared position and song requests work as they did with the mix. The client plays one song at a time,
  switching files at song boundaries and seeking within the current one; only that song is downloaded. It plays through the ambience bus at 50% by default, with its own Music slider; 0 stops it.
- **Shared per lounge:** the state is `{ base, startedAt, paused }` (position `base` seconds at `startedAt`). With
  no request it follows the global clock. Song requests, pause and resume go through the server (one change per
  10 s per visitor) and are broadcast with who asked. Clients re-sync whenever they drift by more than 1.5 s.
- **Ducking:** announcements fade the music to 10% (0.35 s time constant), and it returns about 0.8 s after the
  voice ends (0.9 s fade). The browser-speech fallback restores it on the utterance's end event.

## Aircraft
- The planes are "Jet airplane" by weirdybeardyman (OpenGameArt, CC0), converted from .blend to glTF with Blender's
  Python module: gear-down and gear-up versions (181 KB and 69 KB), using the plain texture rather than the
  parody airline liveries.
- The model is scaled to 39 m and grounded on its wheels; the gear is up whenever the plane is more than 12 m
  above the ground.
- Navigation lights are placed on the model's measured wingtips, tail and nose. Windows glow at night through an
  emissive map made from the texture's window pixels. Engine colours vary slightly per aircraft.
- The procedural planes remain as a fallback while the models load or if they fail.

## Camera and controls
- **Third-person mouse look** (like most third-person games): click once to capture the mouse with the Pointer Lock
  API, then moving the mouse turns the camera. Esc frees it. W/A/S/D move relative to the camera, and the
  character turns to face where it walks.
- With the mouse captured, clicking acts on whatever is under the crosshair (seat, kiosk, boards, coffee); E acts
  on whatever is nearby.
- **Esc** releases pointer lock (the browser enforces this). The camera keeps following the mouse while it is over
  the scene, and any key or click re-captures it, so Esc never stops looking around.
- **Crosshair targeting:** while the mouse is captured, whatever the crosshair points at is the interaction
  target (checked ten times a second). LeanBean and the coffee machine ask for a coffee; a stool or seat offers to
  sit; the kiosk and boards open. E and click act on it, walking over first if needed; with nothing under the
  crosshair, E falls back to whatever is nearby.
- **Dance:** key 5 or the button, a ~4 s victory jig inspired by a well-known game dance (original animation).
- **Jump:** Space, a 0.7 m hop, seen by everyone (sent as a gesture); not while seated.
- **Run:** hold Shift (4.4 m/s; the server's speed check allows up to 6).
- **Zoom:** hold the middle mouse button. The view moves to the character's eyes and narrows to a 20° field of view
  (OptiFine-style), with finer mouse sensitivity while zoomed.
- **C opens a speech-bubble input** above your own character (52 characters); Esc closes it without sending (the
  mouse is released while typing so the browser delivers Esc to the input). Enter sends it as chat, which shows
  as a bubble over your head for everyone and in the chat log.
- Every HUD button shows its key (1-4 gestures, R archive, P people, L look, M mute, H help). Gesture buttons can
  also be clicked once the mouse is freed with Esc.
- Touch screens (no pointer lock): drag to look, tap the floor to walk there, tap a seat or the kiosk to use it.

## Sky
- A painted sky in the spirit of Van Gogh's *The Starry Night* (owner's request) replaces the physical sky model:
  - **Brushwork:** flowing brushstroke currents with spiral swirls (domain-warped noise in a shader).
  - **Stars and moon:** large stars and a crescent moon wrapped in concentric rings of light.
  - **Colours across the day:** pale blue with stroke-clouds by day, ochre and orange at dusk, ultramarine and
    gold at night.
- **Video sky (current):** the owner supplied a 60-second, seamlessly looping, AI-generated painted-sky video. It is:
  - re-encoded to 540p as VP9 WebM (3.9 MB) and H.264 MP4 (4.5 MB), two-pass at a fixed bitrate; the original
    was 27 MB at 1080p and an earlier 720p encode 12.5 MB, with little visible difference behind the veil;
  - downloaded and decoded once at a time: the opening and arrival screen play it full screen, and the lounge's
    copy only starts when the visitor walks in (by then it is usually cached);
  - played muted, looping and inline, as a three.js `VideoTexture`;
  - mapped onto the sky dome with one copy across the half of the sky seen through the windows and a mirror
    image behind, so there is no seam.
- **Day-night:** the painting is shown as-is at night, lifted into a pale painted blue by day and warmed at dusk.
  The procedural painted sky remains as the fallback until the video plays.
- **Tone mapping:** switched from ACES to three.js Neutral, which leaves colours like the painting's almost
  unchanged. The sky also undoes the scene exposure.
- **Streaming:** the server answers HTTP byte-range requests for media, which streaming and looping need (Safari
  requires them).
- It still follows the shared clock, and the sun, moon and lighting directions are unchanged. The moon is kept on
  the window side of the sky so it can be seen from the lounge.

## Rendering fixes
- The post-processing chain uses a multisampled render target, so edges stay anti-aliased with bloom on.
- A logarithmic depth buffer avoids flickering between close surfaces across the 10 cm to 30 km view range.
- Sun shadows are only re-aimed after the sun has moved about 0.3°, so shadow edges don't crawl.
- Ceiling light strips stay below the bloom threshold, so they don't sparkle.
- The roof slab sat at exactly the ceiling's height (z-fighting, visible as a flickering roof); it is now 10 cm
  higher. The ceiling glows faintly so it doesn't read as black.
- Bloom is almost off by day (the whole sky would bloom into haze); sun intensity and exposure are lower.

## Message board
- **Limits:** 180 characters per message, 24 per name. These fit six 40-column rows of the split-flap board.
- **Serials** come from the database (SQLite `AUTOINCREMENT`, PostgreSQL identity), so they are never reused.
  PostgreSQL may skip a number if an insert fails mid-transaction; skipped numbers are never assigned later.
- **Dates/times** are recorded by the server in UTC and displayed in `TIMEZONE` (default `Asia/Kolkata`, shown as
  IST), formatted as `17 NOV 2026  09:33 IST`.
- **Safeguards:**
  - *Rate limits:* 1 message per minute per visitor, 4 per 10 minutes per IP, 12 per day per visitor.
  - *Duplicates:* the same text from the same visitor within 24 hours is rejected.
  - *Bots:* a honeypot field filters simple bots.
  - *Held for review:* links, emails, handles, long digit runs and blocklisted words wait for a moderator. The
    author still gets their serial number.
- **Moderation never deletes or renumbers.** Hidden messages appear in the archive as "Withheld by moderation. The
  number stays."
- **Rotation:** the board shows one message at a time for 26 seconds, cycling through the most recent 30 plus a
  random 30 older ones, so old messages resurface. New messages appear immediately.
- **"Helpful" marks** (added at the owner's request; the original brief excluded likes and popularity counts):
  - One mark per visitor per message, stored server-side (`helpful_votes`), toggleable, and not allowed on your
    own message or on hidden ones.
  - Rate-limited per visitor and per IP address.
  - Visitor identity is a browser token, so someone who clears their storage can vote again. Counts are a gentle
    signal, not a secure tally.
  - Counts are shown in the archive and on the "Most helpful" board, and broadcast live.
- **Board roles** (owner's request): the big board is the live feed, showing each new message for 10 s (queued);
  between arrivals it slowly resurfaces older messages rather than going blank. The upper-left board lists the 8
  latest (newest on top, green), the lower-left the 8 most helpful. The right wall originally held departures and
  arrivals. At the owner's request it now shows **In the lounge now** (this instance, live: name, arrival time,
  status) and **Visiting history** (the 6 most recent visits across all lounges: time in, time out, name,
  waiting/departed). The symbolic flight schedule still exists in `shared/timeline.js` and drives the
  announcements; it is no longer shown on a board.
- **Signage** is drawn as dot-matrix LED panels (round dots, faint unlit dots, soft glow) with an original 5x7
  alphabet in the spirit of Nothing's dot typeface; Nothing's own font file is not used.
- Text is stored verbatim and only ever rendered via `textContent` or canvas text, never as HTML. The CSP blocks
  inline scripts.

## Announcer voice
- **ElevenLabs** (owner's request), server-side only. Clients request `/api/announcements/<slot>.mp3`; the server
  derives the text from the shared timeline and accepts only the previous, current and next slot, so the key can't
  voice arbitrary text and generation is bounded.
- **Finite text set:** flight codes come from a fixed list and the clock-time announcement was replaced, so there
  are ~30 distinct texts. Each is voiced once and cached on disk (keyed by voice, model and text);
  `npm run announcements` pre-generates them all.
- **Playback:** clients fetch the clip a minute early, so everyone hears it in sync. If the clip is unavailable
  (no key, network error), they fall back to the browser's speech synthesis. Captions always show.

## Sound
- The announcement chime is a recording supplied by the owner (`client/public/sounds/pa-chime.mp3`): trimmed of
  leading silence, faded and levelled to about -4 dB peak. The voice starts as the last tone fades (3.3 s); the
  synthesised chime remains as a fallback.
- All sound is synthesised with WebAudio (room tone, ventilation, wind, jet noise muffled by the glass, flap
  clicks, chime), so there are no files to license or load. Volume, ambience, effects, flap clicks and voice can
  be adjusted separately; `M` mutes everything.

## Accessibility
- All panels are native `<dialog>`s (keyboard and Esc support). Announcements are captioned, and the boards can
  be read as text (press E near them). The archive is plain HTML.
- `prefers-reduced-motion` makes the split-flap boards change instantly.
- Lighting quality (shadows, bloom) can be turned down in Sound settings. The lounge also keeps pace on its own:
  it renders at most one pixel per CSS pixel and, if frames run slower than about 38 a second, lowers the
  resolution (down to 60%) and then drops the glow pass (`App.keepPace` in `client/src/app.js`).
- The page loads in two parts: a 10 KB script that starts the opening letter, and the lounge (about 1 MB with
  three.js), which loads behind the letter (`client/src/main.js`, `client/src/lounge.js`).
- Credits are reachable from the arrival screen, Help and the farewell screen.

## Debugging
- `window.__waitingRoom` exposes the app in the browser console. Setting `__waitingRoom.debugPhase = 0.9` previews
  a time of day locally (0 = midnight, 0.5 = noon). It only affects your own view.

## Lighter frames and downloads (December)
- **Static merge:** the lounge's plain, unmoving meshes (walls, strips, frames, downlights...) are joined into one
  mesh per material at build time (`scene/mergeStatic.js`). Anything referenced later, see-through, layered or
  interactive is left alone. Draw calls per frame went from about 1,150 to about 750 together with the next two.
- **Depth:** a reversed float depth buffer where `EXT_clip_control` exists (Chrome, Edge, Firefox), else the
  logarithmic one as before. The logarithmic buffer writes depth in every fragment shader, which turns off the
  GPU's early depth test, so every hidden surface was lit in full. The painted sky's far-plane trick has a
  reversed-depth branch.
- **Shadows:** the sun's shadow map is redrawn every other frame.
- **Downloads:** sky loop 854x480 (about 3 MB, was 4), songs 64 kbps (9.3 MB for six, was 11.6 for five),
  announcements 48 kbps mono (1 MB, was 3), the chalk font without hinting.
