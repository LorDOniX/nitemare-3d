#!/bin/sh
# Vyrenderuje všech 15 skladeb ze SND.DAT do MP3 pro remake.
# Potřebuje: cc/clang, ffmpeg s libmp3lame.  Použití: ./render-all.sh ../../dos-game/SND.DAT ../../n3d-remake/public/original/music
set -e
DAT=${1:-../../dos-game/SND.DAT}
OUT=${2:-../../n3d-remake/public/original/music}
HERE=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
cc -O2 -o "$TMP/render_worx" "$HERE/render_worx.c" "$HERE/nuked_opl3/opl3.c" -lm
mkdir -p "$OUT"
echo "{" > "$TMP/music.json"
for t in $(seq 1 15); do
  n=$(printf "%02d" "$t")
  "$TMP/render_worx" "$DAT" "$t" "$TMP/tune$n.wav"
  ffmpeg -hide_banner -loglevel error -y -i "$TMP/tune$n.wav" -ar 44100 -ac 1 -codec:a libmp3lame -q:a 2 "$OUT/tune$n.mp3"
  frames=$(( ($(wc -c < "$TMP/tune$n.wav") - 44) / 2 ))
  sep=","; [ "$t" = 15 ] && sep=""
  echo "\"$t\": $(awk "BEGIN{printf \"%.4f\", $frames/49716}")$sep" >> "$TMP/music.json"
done
echo "}" >> "$TMP/music.json"
cp "$TMP/music.json" "$OUT/music.json"
rm -rf "$TMP"
echo "Hotovo: $OUT"
