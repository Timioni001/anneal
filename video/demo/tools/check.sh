#!/usr/bin/env bash
# Checks demo.mp4. WHISPER is a Python with faster-whisper and jiwer. Contact sheets go to build/.
cd "$(dirname "$0")/.."
ffprobe -v error -show_entries stream=codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate -show_entries format=duration,size -of compact demo.mp4
ffmpeg -hide_banner -i demo.mp4 -af ebur128=peak=true -f null - 2>&1 | grep -E "^ +(I|Peak):"
ffmpeg -hide_banner -i demo.mp4 -vf "blackdetect=d=0.1:pix_th=0.02:pic_th=0.999" -an -f null - 2>&1 | grep black_start
"$WHISPER" tools/hear.py demo.mp4 -- "$(jq -r '.[].text' scenes.json)" 2>&1 | grep -v Warn
rm -f build/sheet-*.jpg; ffmpeg -v error -y -i demo.mp4 -vf "fps=1/2,scale=900:-1,tile=3x4:padding=6" -q:v 3 build/sheet-%d.jpg
