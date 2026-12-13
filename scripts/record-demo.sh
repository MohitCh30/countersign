#!/usr/bin/env bash
# One-command demo recorder: your screen + a webcam bubble + your mic.
# Usage:   ./scripts/record-demo.sh [output.mp4]
# Stop:    Ctrl+C  (the file is finalized)
# Env:     CAM=/dev/video0  MIC=default  MAX=300  (seconds, hard cap 5 min)
set -euo pipefail

OUT=${1:-demo-$(date +%H%M%S).mp4}
CAM=${CAM:-/dev/video0}
MIC=${MIC:-default}
MAX=${MAX:-300}

echo "Recording to $OUT"
echo "  screen :0.0   cam $CAM   mic $MIC   max ${MAX}s"
echo "Press Ctrl+C to stop."

exec ffmpeg -hide_banner -loglevel warning -stats \
  -f x11grab -framerate 30 -i :0.0 \
  -f v4l2 -framerate 30 -i "$CAM" \
  -f pulse -i "$MIC" \
  -filter_complex "[0:v]fps=30[scr];[1:v]fps=30,scale=360:-2[cam];[scr][cam]overlay=main_w-overlay_w-16:main_h-overlay_h-16[v]" \
  -map "[v]" -map 2:a \
  -c:v libx264 -preset veryfast -crf 23 -pix_fmt yuv420p \
  -c:a aac -b:a 160k \
  -t "$MAX" "$OUT"
