#!/usr/bin/env bash
# Mixes the narration, sets it to -16 LUFS and joins it to build/picture.mp4 as demo.mp4.
set -euo pipefail
cd "$(dirname "$0")/.."
total=$(jq .total build/plan.json); inputs=(); filter=""; mix=""; i=0
while read -r id from to ms; do
  inputs+=(-i "public/voice/$id.wav")
  filter+="[$i]atrim=$from:$to,asetpts=PTS-STARTPTS,aresample=48000,adelay=$ms:all=1[a$i];"; mix+="[a$i]"; i=$((i + 1))
done < <(jq -r '.voice[] | "\(.id) \(.from) \(.to) \(.at * 1000 | round)"' build/plan.json)
ffmpeg -v error -y "${inputs[@]}" -filter_complex "$filter${mix}amix=inputs=$i:normalize=0,apad=whole_dur=$total,atrim=0:$total[out]" -map "[out]" build/mix.wav
m=$(ffmpeg -hide_banner -i build/mix.wav -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { jq -r ".$1" <<<"$m"; }
ffmpeg -v error -y -i build/mix.wav -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,aresample=48000" build/voice.wav
ffmpeg -v error -y -i build/picture.mp4 -i build/voice.wav -map 0:v -map 1:a -c:v libx264 -profile:v high -preset medium -crf 18 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -ac 2 -movflags +faststart -t "$total" demo.mp4
