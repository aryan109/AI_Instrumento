#!/usr/bin/env bash
# Test recordings for C6.4 (format support): a 3-second tone with four clicks at 120 BPM
# (beats at 0.5, 1.0, 1.5, 2.0 s), as WAV, MP3, M4A (AAC) and MP4 (video + AAC).
#   bash fixtures/media/generate.sh
set -euo pipefail
cd "$(dirname "$0")"
SRC="sine=frequency=440:duration=3:sample_rate=44100"
CLICKS="aevalsrc='0.8*sin(2*PI*1800*t)*(lt(mod(t-0.5,0.5),0.02)*gte(t,0.5)*lte(t,2.05))':s=44100:d=3"
ffmpeg -y -loglevel error -f lavfi -i "$SRC" -f lavfi -i "$CLICKS" -filter_complex "[0][1]amix=inputs=2:normalize=0,volume=0.6" tone_3s.wav
ffmpeg -y -loglevel error -i tone_3s.wav -codec:a libmp3lame -b:a 96k tone_3s.mp3
ffmpeg -y -loglevel error -i tone_3s.wav -codec:a aac -b:a 96k tone_3s.m4a
ffmpeg -y -loglevel error -f lavfi -i "color=c=#101830:s=320x180:d=3:r=30" -i tone_3s.wav -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 96k -shortest tone_3s.mp4
ls -l tone_3s.*
