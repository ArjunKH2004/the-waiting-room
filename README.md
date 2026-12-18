# The Waiting Room

*Somewhere between where you are and where you want to be.*

<a href="https://www.producthunt.com/products/the-waiting-room?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-the-waiting-room" target="_blank" rel="noopener noreferrer"><img alt="The Waiting Room - A quiet multiplayer space to meet, talk, and spend time. | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1356068&theme=neutral&t=1797081443954"></a>

A browser-based, multiplayer 3D airport waiting lounge. Visitors put together their own character, sit, watch
aircraft through the windows as the day turns to night, talk if they want to, and leave messages on a split-flap
board for strangers who will arrive later. Messages are numbered, dated and kept permanently.

There are no scores, quests, NPCs or fake visitors. Everyone you see in the lounge is a real person.

## Running it

Requires **Node.js 22.13 or newer** (check with `node -v`). The server uses Node's built-in SQLite, and
`npm run dev` / `npm start` stop with a clear message on older versions.

If the page stays on the arrival screen, read the message under the title. It says whether the server can't be
reached (look at the terminal running `npm run dev`) or whether the browser couldn't start 3D graphics (turn on
hardware acceleration, or use a recent Chrome, Edge, Firefox or Safari).

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. This runs the API/WebSocket server (port 8787, SQLite in `data/`) and the Vite dev
server together. Open a second browser window to see multiplayer.

Production build, served by the Node server on one port:

```bash
npm run build
```

```bash
ADMIN_TOKEN=... HASH_SECRET=... DATABASE_URL=postgres://... npm start
```

Tests (unit, HTTP, WebSocket; add `TEST_DATABASE_URL` to also run them against PostgreSQL):

```bash
npm test
```

## Controls

| | |
| --- | --- |
| Click | capture the mouse; then just move it to look around. Esc shows the pointer for buttons; the camera keeps following it and any key or click captures it again |
| W A S D / arrows | walk, relative to where you're looking |
| Hold Shift | run |
| Space | jump |
| Hold middle mouse button | zoom in on what you're looking at |
| C | say something in a speech bubble above your head (52 characters) |
| E, or click with the crosshair on it | sit / stand, use the kiosk, take a coffee, read the boards |
| Scroll | camera closer / further |
| Enter | talk in the chat box |
| 1 – 5 | wave, nod, shrug, sigh, dance |
| 6 (with a coffee) | take a sip |
| N (seated) | leave a note tucked into your seat for the next person, or read the one that's there |
| E / click on what the crosshair points at | sit, take a coffee from LeanBean, use the kiosk, read a board |
| R | message archive |
| P | people in this lounge |
| M | mute |
| L | change how you look |
| H | help |

On touch screens: drag to look, tap the floor to walk there, tap a seat or the kiosk to use it.

## How it fits together

```
shared/            config.js (layout, seats, limits) and timeline.js (the shared clock)
server/            core.js (API + connections, shared by Node and Cloudflare), index.js (Node adapter), room.js (lounges),
                   db.js (PostgreSQL or SQLite), messages.js (validation, safeguards), ratelimit.js
client/src/        app.js (render loop, movement, sync), avatar.js + blocky.js + pixelArt.js (visitors),
                   scene/ (lounge, exterior, day cycle, aircraft, split-flap boards),
                   ui/ (character creator, kiosk, archive, HUD), audio.js (synthesised sound), net.js
client/public/     static assets
worker/            Cloudflare Worker + Durable Object (index.js), D1 storage (d1store.js), migrations/
test/              node:test suites
```

**Shared time.** Everything that changes over time - sky, sun and moon, lighting, aircraft movements, the
departure and arrival boards, announcements - is a pure function of the server clock in `shared/timeline.js`.
Clients synchronise their clock with the server and compute the same world locally, so visitors in the same
instance see the same plane take off at the same moment without the server streaming it. Time keeps moving
whether or not anyone is there.

**Multiplayer.** A plain WebSocket server (`ws`). Each lounge instance holds up to 24 visitors; when one is full
another opens. Clients send their position ~10×/s; the server clamps it to the room, rejects impossible speeds,
assigns seats first-come-first-served and relays chat and gestures. A dropped connection keeps its place for 12
seconds so a reconnect is seamless.

**Characters.** Blocky voxel characters built entirely in code (`client/src/blocky.js`): a big cube head with a
pixel-art face, a small boxy body, mitten hands and chunky shoes. Faces, hair and clothes are painted pixel by pixel
on 16x16 canvases (`client/src/pixelArt.js`) and shown with nearest-neighbour filtering. Visitors enter a name (required; shown above them) and choose:

- **Body:** skin tone.
- **Face:** eyes, brows, mouth and glasses.
- **Hair:** style and colour. Hair is a shell around the head with transparent pixels, plus blocks for buns,
  ponytails, braids and similar.
- **Clothes:** outfit and outfit colour.
- **Hats** and **extras** (scarf, backpack, headphones, earrings, moustache, blush, freckles).

All animation (walking, sitting, gestures, holding a cup) is procedural. A look is a small object of option ids
(`shared/avatar.js`); the server validates it against the same lists.

**The opening.** Before the arrival screen, a short letter (signed savyasachi) types itself out over a moving
Starry Night (the same painted sky video the lounge uses). Press any key or tap to begin (it fades through black to the letter); Enter or a tap finishes
the line being typed, Esc or "skip" shows it all, and the letter scrolls itself as it reaches the bottom.
"come on in" fades to black (held for 1.5 s), then the starry sky returns with the arrival menu fading in; the sky stays on behind the arrival screen and the character editor,
with messages visitors left at the kiosk drifting past in columns beside the menu (`client/src/ui/introNotes.js`,
only messages that passed moderation). The 3D lounge does not draw until the visitor walks in. The typewriter
clicks and two ambient swells (night air and a low chord as the letter begins; air, a warm chord and three soft
bells on the way to the menu) are synthesised in the browser and can be turned off in the corner. Text: `client/src/ui/opening.js`.

**Message boards.** Three split-flap boards on the back wall:

- **Big centre board (live feed):** every new message appears the moment it is received and stays for 10 seconds;
  messages arriving together queue. With nothing new, older messages resurface one at a time.
- **Upper left, "Latest messages":** the 8 newest, newest at the top in green.
- **Lower left, "Most upvoted":** the 8 messages with the most upvotes.

On the right-hand wall, **In the lounge now** lists everyone currently in your lounge (name, arrival time, and
waiting / seated / walking / with coffee / away). **Visiting history** shows recent arrivals and departures,
recorded by the server across all lounges. Visitors upvote messages in the archive (one upvote per
visitor per message, can be undone, not on your own message); counts update live for everyone.

**Notes left behind.** Seated, press N to tuck a short note (140 characters, signed or anonymous) into your
seat. A folded paper shows in the seat; whoever sits there next takes it out and reads it. One note per seat
(not the piano bench or game chairs), one note a minute and six a day per visitor; notes with links, email
addresses, handles, long numbers or blocklisted words are refused. Notes last 30 days. The author can take
theirs back; two reports take a note out of its seat. Stored in `seat_notes` (D1 migration
`worker/migrations/0002_seat_notes.sql`, applied by `npm run cf:deploy`).

**Tea for two.** When two people sit side by side (same row, facing the same way), a small table with a pot of
tea and two cups appears between them, and each is told who they are sitting with. Worked out in each browser
from who is sitting where; nothing extra is sent.

**Dozing off.** Sit still for 45 seconds without pressing a key or moving the mouse (or leave the tab in the
background) and your character dozes: the head nods, breathing slows, little "z"s float up, and the people
boards say DOZING. Any key or mouse movement wakes you. From 30 seconds you look drowsy first (a tired face).

**Expressions.** Every face can look happy, sad, tired or asleep, with its own version for each eye, brow
and mouth style and for each preset character (client/src/pixelArt.js and presetArt.js). Emotes set the
face: wave, nod, dance, jump and all the two-person emotes (handshake, high five, fist bump, hug) are happy;
sigh is sad; shrug is tired. The mood stays on the face after the emote ends (6 s, 8 s for a sigh, 1.5 s
for a plain jump) before going back to neutral. Drowsy is tired and dozing is asleep. The editor preview shows the moods now
and then.

**Weather.** The view from the window follows the weather where each visitor is: rain over the apron and drops
running down the glass (with its sound), drizzle, fog, overcast skies, thunderstorms with lightning and thunder,
and snow. On Cloudflare the Worker takes the rough location of the connection (`request.cf`), the server rounds
it to about 25 km and asks [Open-Meteo](https://open-meteo.com) (no key needed), caching each place for 15
minutes; the location is not stored or logged. On Node, set `WEATHER_LAT` / `WEATHER_LON` for one place for
everyone (otherwise it stays clear). Visitors can pick a fixed weather in Options → Experience & Settings.

**Messages.** Serial numbers and timestamps come from the database and server clock, never from the browser.
Moderation only changes a message's status; nothing is deleted and numbers are never reused or renumbered.
Withheld messages stay in the archive as numbered entries. See [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Seasonal touches

A voxel Christmas tree with twinkling lights and presents stands by the coffee corner, and light snow falls outside
the windows. Both live in `client/src/scene/festive.js`; remove the two `build…` calls in `app.js` to put them
away after the holidays.

**New Year fireworks** (`client/src/scene/fireworks.js`). At midnight on 1 January 2027 in the lounge's time zone,
a ten-minute show goes up over the airfield, with a finale at the end. From then until the end of 5 January (real
days), there are fireworks every in-world night (19:30 to 05:00), in waves. They're 8-bit: square pixel sparks in a
NES-like palette (peonies, rings, willows, crackles, two-colour bursts) and chiptune sounds made in the browser
(a stepped square-wave whistle, a crunchy noise bang, crackles), heard a moment late because sound takes time to
cross the airfield, and muffled through the glass indoors. Each burst throws coloured light over the lounge, the
balcony and the airfield. Every rocket comes from the shared clock, so everyone sees the same show. Add
`?fireworks` to the page address to see them now.

A glass door in the middle of the window wall opens onto a snowy balcony that runs the whole width of the lounge
(`client/src/scene/balcony.js`), with a bench at each end and footprints left in the snow. Walk into
a snowball to roll it and it grows; roll a smaller ball into a bigger one and it stacks into a snowman, which comes
alive and asks "Do you wanna build a snowman?". Walk through one to knock it over (or run into a big ball to smash it), and press F (or click) to throw
snowballs at each other. Press G to lie back and make a snow angel: the angel stays pressed in the snow for a while. The server keeps every lounge's snow in step and checks each push (`shared/snow.js`,
`server/room.js`); the rolling, snowmen and flying snowballs are in `client/src/snowPlay.js`. Outside, the lounge
sits in a two-storey terminal with piers and jet bridges (`client/src/scene/terminal.js`).

In front of the message wall, a little wooden stand with a garland counts down to New Year 2027 in orange LED digits
(DD:HH:MM:SS IST, by the shared server clock, to midnight in the lounge's time zone). On New Year's Day it flashes
HAPPY NEW YEAR 2027!, and from 2 January it's gone by itself (`client/src/scene/countdown.js`).

**Update count.** The opening screen shows "update #N" in the top-right corner: the number of commits on the GitHub
repo's `main` branch (every "Upload files" counts). The server asks GitHub's API at most every 15 minutes and keeps the
last answer in the `settings` table (`commits`) for when GitHub can't be reached; until it has a number, the tag is
hidden. `GITHUB_REPO` (default `ArjunKH2004/the-waiting-room`) picks the repo; a private repo needs `GITHUB_TOKEN`
(read-only; on Cloudflare: `npx wrangler secret put GITHUB_TOKEN`).

**Santa.** From 1 December to 6 January, on about seven in-world nights in ten, Santa's sleigh flies once across the
sky outside the windows at some moment between 21:00 and 04:00: eight reindeer and Rudolph (nose aglow) out in front,
a sack of presents behind, a trail of sparkles, sleigh bells as he goes by, and Santa waving at the lounge. He's a blocky
character like the visitors, a little bigger and bulkier. The night and the moment come from the shared clock, so
everyone sees the same pass (`client/src/scene/santa.js`; add `?santa` to the address to see him straight away).

**Music.** Six Christmas songs play one after another on a loop, as part of the ambience at 50% (Music slider in
Sound settings): Last Christmas, All I Want For Christmas Is You, Let It Snow!, Feliz Navidad and Rockin' Around The
Christmas Tree. Each is processed to sound like it's playing in a big, empty mall: slowed 10%, the lows and highs
cut, a little lift around 1.5 kHz, and a long hall reverb (`scripts/process-music.sh`; the effects are baked into
the files, so the browser only plays them). The playlist is shared per lounge: talk to LeanBean to pick a song or
pause or resume it, and everyone in the lounge hears the change, with a note saying who asked. Without a request it
follows the shared clock. Only the song that's playing is downloaded. During announcements the music fades to 10%
and back. Playlist: `shared/music.js`.

**Menu theme.** From the first screen until you go into the lounge, a slowed Anistar City (Pokémon X and Y) plays
with the same big-mall reverb baked in (`client/public/sounds/menu-theme.mp3`, 64 kbps). It fades in when the page
starts (or on the first key or tap, where the browser won't play sound before that), follows the opening's
"sound: on/off" switch, and fades out as the screen goes black on the way in (`client/src/ui/opening.js`).

**LeanBean** is the barista at the coffee corner. They sit on a stool inside the counter, turn to whoever comes
close, greet them, and brew a coffee when asked. LeanBean is not a visitor: they run locally in each browser and
are never counted or shown on the people boards. They speak in a babbling, Animal Crossing-style voice, synthesised
letter by letter, heard only near the counter. Everyone, LeanBean included, wears a nametag.

**Coffee.** LeanBean pours it into a ceramic mug (a CC0 model, `client/public/models/cup/`) that steams while it's
hot: full wisps for the first two minutes, gentler as it cools. Press 6 (or the Sip button that appears) to lift
it to your lips and drink; everyone nearby sees it, hears a quiet slurp, and your face brightens. Each sip lowers
the coffee in the mug; after six it's empty, the steam stops, and LeanBean will take the cup back and pour another.
The server only shares a sip from someone holding a cup (`client/src/scene/coffeeCup.js`, `blocky.js` "sip").

**Board games.** On the left-hand carpet there is a chess table for two and a ludo table for four. Sit down
(E) to play: a board appears where you click your moves, and the same game is drawn on the table top for anyone
walking past. The server keeps each lounge's games and checks every move (full chess rules, including castling,
en passant, promotion, check and checkmate; classic ludo for 2-4 players: a 6 to come out, captures, safe squares,
exact roll home). An empty chess table resets; a ludo player who leaves drops out of the game. Chess pieces:
"Chess pieces" by Clint Bellanger (CC0).

**The piano** stands on the carpet by the coffee corner. Press E at it to sit and play: white keys Q–P and Z–/,
black keys 2 3 5 6 7 9 0 and S D F H J L ; ' (C3 to A#5, I is middle C), Space for the sustain pedal, Esc to get up.
The notes are synthesised in the browser and relayed live (`note` messages, only from whoever is on the bench, not
stored), so everyone in the lounge hears them, quieter with distance. A soft two-note bell plays when someone
walks into the lounge.

## Announcer voice

Announcements are voiced with [ElevenLabs](https://elevenlabs.io) when `ELEVENLABS_API_KEY` is set, otherwise
with the browser's built-in speech. The key stays on the server.

- **What gets voiced:** clients only ask for the current announcement slot, and the server works out the text, so
  the key can't be used for anything else.
- **Cost:** there are about 30 distinct announcements (~2,400 characters). Each is generated once and cached as an
  MP3 in `data/announcements/`.
- **Generate them all up front** (so no visitor waits for the first one):

```bash
ELEVENLABS_API_KEY=... npm run announcements
```

Choose a voice with `ELEVENLABS_VOICE_ID` (the default is a calm British female voice from ElevenLabs' library;
check it is in your account's voice list). In the browser, the voice plays after the chime through a light PA
treatment: band-limited, with a small room echo.

## Moderation

Set `ADMIN_TOKEN` and open `/admin`. Messages that contain links, email addresses, handles, long numbers (phone
numbers, IDs) or words from `server/blocklist.txt` wait for review; they still get their serial number straight
away. Visitors can report messages; three reports (configurable) send a message back to review. Set
`PREMODERATE=1` to review every message before it appears.

## Deployment

**On Cloudflare (recommended):** everything runs on Workers, a Durable Object and D1, with no server to manage.
The step-by-step guide is in [`docs/DEPLOY.md`](docs/DEPLOY.md). In short: `npx wrangler login`, then
`npx wrangler d1 create waiting-room` (put the id in `wrangler.toml`), then `npm run cf:deploy`.

**With Node.js**, as below:


The simplest deployment is one Node process (`npm run build && npm start`) behind HTTPS with PostgreSQL. Run a
single server process: lounge state and rate limits live in memory.

To host the client separately (for example Cloudflare Pages), build it with the server's URL and allow the
client's origin on the server:

```bash
VITE_SERVER_URL=https://lounge-api.example.org npm run build
```

Then deploy `client/dist/`, and set `ALLOWED_ORIGINS=https://your-pages-domain` on the server. All configuration
is listed in [`.env.example`](.env.example).

## Credits

Made by **K H Arjun**: [kharjun.com](https://kharjun.com) ·
[Instagram](https://www.instagram.com/a.rjunnn._/) · [LinkedIn](https://www.linkedin.com/in/kharjun/)

Also shown in the app (Credits, on the arrival screen and in Help).

- **Characters:** blocky voxel characters with pixel-art faces, made in code for this project.
- **Sky:** an AI-generated animated loop after Vincent van Gogh's *The Starry Night* (1889, public domain), supplied by
  the project team (`client/public/sky/`). It is mapped onto the sky dome by `client/src/scene/paintedSky.js`,
  which also draws a procedural painted sky as a fallback. The same loop (plus a still frame,
  `starry-night-still.jpg`) is the backdrop of the opening letter and the arrival screen.
- **Opening letter:** written by savyasachi.
- **Typefaces:** [Mona Sans](https://github.com/github/mona-sans) by GitHub (SIL Open Font License 1.1) for the
  interface; Bright Chalk by Misti's Fonts, used under licence, for the opening letter and the visitors' messages on
  the arrival screen (`client/src/fonts/`, see `LICENSE.txt` there).
- **Coffee mug:** the coffee cup from [11 Common Household Items](https://opengameart.org/content/11-common-household-items)
  by Drummyfish (OpenGameArt), CC0, converted to glTF with a smaller texture (`client/public/models/cup/`).
- **Aircraft:** [Jet airplane](https://opengameart.org/content/jet-airplane) by weirdybeardyman (OpenGameArt),
  CC0, converted to glTF (`client/public/models/aircraft/`).
- **Music:** "Last Christmas" (Wham!), "All I Want For Christmas Is You" (Mariah Carey), "Jingle Bell Rock" (Bobby Helms), "Let It Snow! Let It Snow!
  Let It Snow!" (Frank Sinatra), "Feliz Navidad" (José Feliciano) and "Rockin' Around The Christmas Tree" (Brenda
  Lee), supplied by the project team and processed for the lounge (`client/public/music/`). These are commercial
  recordings: the rights belong to their owners, and playing them on a public site needs a licence.
- **Announcement chime:** a recorded airport PA chime supplied by the project team (`client/public/sounds/`).
- **3D engine:** [three.js](https://threejs.org), MIT.
- **Built with:** [Vite](https://vite.dev), [ws](https://github.com/websockets/ws) and
  [node-postgres](https://node-postgres.com) (all MIT), on Node.js.
- **Everything else** (lounge, aircraft, runway, boards, sound) is generated in code; see
  [`docs/ASSETS.md`](docs/ASSETS.md) for replacing it.
