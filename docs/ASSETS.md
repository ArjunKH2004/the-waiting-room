# Assets

Almost everything is generated in code so the project loads fast and has no licensing questions. Each piece can
be swapped for a real asset.

## Characters
Made in code: `client/src/blocky.js` builds the body, hair blocks, hats and extras; `client/src/pixelArt.js`
paints faces (`drawPixelFace`), hair shells (`hairMasks`) and clothes (`paintOutfit`) on 16x16 canvases. To add
an option, add its id to the list in `shared/avatar.js` (the server validates against it), paint or build it in
those two files, and add a label in `client/src/ui/avatarEditor.js`.

## Environment
- `client/src/scene/lounge.js` - interior. Replace any `box(...)` group with a loaded GLB at the same position;
  keep the collider rectangles in sync.
- `client/src/scene/exterior.js` - apron, runway, buildings, horizon.
- `client/src/scene/aircraft.js` - `makePlane()` returns a group with the nose along +z and origin at the wheels.
  Return a loaded model instead, and keep the `lights` sprites.
- `client/src/scene/textures.js` - canvas textures (terrazzo, carpet, signage, runway markings).
- `client/public/models/cup/coffee_cup.glb` - the coffee mug (CC0, see the LICENSE.txt beside it). To swap it, keep
  it upright and update the model-space numbers at the top of `client/src/scene/coffeeCup.js` (base, rim, body
  centre and radius); the code scales it to the hand, turns the handle towards the hand and fills it with coffee.

## Sky (`client/public/sky/`)
`starry-night-loop.webm` (VP9) and `starry-night-loop.mp4` (H.264), a 60-second seamless loop at 854x480 (about 3 MB each:
the sky sits behind a dark veil and is stretched over the whole dome, so more pixels don't show). To use a different
loop, encode both formats with the same names, two passes each at a fixed bitrate:

```bash
ffmpeg -i loop.mp4 -an -vf scale=854:480 -c:v libvpx-vp9 -b:v 380k -row-mt 1 -g 240 -pass 1 -f null /dev/null
```

```bash
ffmpeg -i loop.mp4 -an -vf scale=854:480 -c:v libvpx-vp9 -b:v 380k -row-mt 1 -g 240 -pass 2 client/public/sky/starry-night-loop.webm
```

```bash
ffmpeg -i loop.mp4 -an -vf scale=854:480 -c:v libx264 -preset slow -b:v 470k -g 240 -pass 1 -f null /dev/null
```

```bash
ffmpeg -i loop.mp4 -an -vf scale=854:480 -c:v libx264 -preset slow -b:v 470k -g 240 -pass 2 -pix_fmt yuv420p -movflags +faststart client/public/sky/starry-night-loop.mp4
```

The left and right edges don't need to match: the sky mirrors the video. The loop's first and last frames should
match.

## Music (`client/public/music/`)
Songs are processed for the lounge with `scripts/process-music.sh input.mp3 client/public/music/name.mp3` (needs
ffmpeg, and python3 with numpy), then listed in `shared/music.js` with the duration the script prints.

## Typewriter (`client/public/sfx/typewriter.wav`)
One mono 22 kHz WAV of sixteen 0.12 s slots: slots 0-11 single key strikes, 12-15 heavier strikes (space bar and the
carriage-return clank). Cut from the eight CC0 clips of [Typewriter sounds](https://opengameart.org/content/typewriter-sounds)
by Cassie-OrbitGames: each strike starts at its onset, is 110 ms long with a 40 ms fade, and is peak-normalised. To
swap them, keep the slot layout (`SLOT`, `KEYS`, `HEAVY` in `ui/opening.js`).

## Sound
`client/src/audio.js` synthesises everything. To use recordings, load them with `AudioContext.decodeAudioData`
in `start()` and connect them to `ambBus` (ambience) or `fxBus` (effects) so the volume controls keep working.
