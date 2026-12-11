#!/usr/bin/env bash
# Turn a song into lounge ambience ("Christmas music in an empty mall"), as used for client/public/music/:
#   slowed 10% (pitch drops with it), high-pass 200 Hz, low-pass 4 kHz, +2.5 dB around 1.5 kHz,
#   a big empty-hall reverb (60 ms pre-delay, ~5 s decay, damped highs, full stereo width:
#   wet 0 dB, dry -12 dB), levelled to -20 LUFS, MP3 80 kbps.
# Usage: scripts/process-music.sh input.mp3 client/public/music/name.mp3
# Needs ffmpeg, and python3 with numpy for the impulse response (made once, next to this script).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
ir="$here/hall-ir.wav"
[ -f "$ir" ] || python3 -I "$here/make-hall-ir.py" "$ir"
ffmpeg -y -v error -i "$1" -i "$ir" -filter_complex "\
[0:a]aresample=44100,asetrate=39690,aresample=44100,\
highpass=f=200:p=2,lowpass=f=4000:p=2,equalizer=f=1500:t=o:w=1:g=2.5,asplit=2[d][s];\
[s][1:a]afir=gtype=rms[wet];[d]volume=-12dB[dry];\
[wet][dry]amix=inputs=2:normalize=0,loudnorm=I=-20:TP=-2:LRA=11,aresample=44100" \
  -map_metadata -1 -c:a libmp3lame -b:a 80k "$2"
echo "$2: $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$2") s (put this duration in shared/music.js)"
