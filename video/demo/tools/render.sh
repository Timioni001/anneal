#!/usr/bin/env bash
# Renders each scene on its own, four at a time, then joins them. With scene names, renders only those again.
#   tools/render.sh            tools/render.sh s05 s10
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/scenes
[ -d build/bundle ] && [ -z "$(find src public/raw build/timing.json raw/*.json -newer build/bundle/index.html 2>/dev/null | head -1)" ] || npx remotion bundle src/index.ts --out-dir=build/bundle > build/bundle.log
want=" $* "
jq -r '.scenes[] | "\(.id) \((.start * 30) | round) \(((.start + .length) * 30) | round)"' build/plan.json |
  while read -r id from to; do if [[ "$want" = "  " || "$want" == *" $id "* ]]; then echo "$id $((to - from)) $from-$((to - 1))"; fi; done | sort -k2,2nr |
  xargs -P4 -L1 bash -c 'npx remotion render build/bundle Demo "build/scenes/$0.mp4" --frames="$2" --concurrency=1 --log=error && echo "$0 done"'
jq -r '.scenes[] | "file scenes/\(.id).mp4"' build/plan.json > build/scenes.txt
ffmpeg -v error -y -f concat -safe 0 -i build/scenes.txt -c copy build/picture.mp4
ffprobe -v error -count_packets -select_streams v -show_entries stream=nb_read_packets -of csv=p=0 build/picture.mp4
