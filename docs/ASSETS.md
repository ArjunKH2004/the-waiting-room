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

## Sky (`client/public/sky/`)
`starry-night-loop.webm` (VP9) and `starry-night-loop.mp4` (H.264), a 60-second seamless loop at 1280x720. To
use a different loop, encode both formats with the same names:

```bash
ffmpeg -i loop.mp4 -an -c:v libvpx-vp9 -b:v 0 -crf 40 -row-mt 1 -vf scale=1280:720 client/public/sky/starry-night-loop.webm
```

```bash
ffmpeg -i loop.mp4 -an -c:v libx264 -preset slow -crf 31 -pix_fmt yuv420p -movflags +faststart -vf scale=1280:720 client/public/sky/starry-night-loop.mp4
```

The left and right edges don't need to match: the sky mirrors the video. The loop's first and last frames should
match.

## Sound
`client/src/audio.js` synthesises everything. To use recordings, load them with `AudioContext.decodeAudioData`
in `start()` and connect them to `ambBus` (ambience) or `fxBus` (effects) so the volume controls keep working.
