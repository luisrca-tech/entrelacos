#!/usr/bin/env bash
# Cuts the clips of the scrolling layout (touch, small screens) out of the
# recordings of the pinned scene. Those hold a keyframe per frame, for winding;
# these only play, so they weigh a fraction of it.
# Output: public/product/page-*.mp4 plus .jpg posters.
# Run it again after scripts/record_product_clips.py.
set -euo pipefail

out="$(cd "$(dirname "$0")/.." && pwd)/public/product"

# cut <name> <recording> <start> <duration> [filter]
cut() {
  ffmpeg -v error -y -ss "$3" -t "$4" -i "$out/$2.mp4" -an \
    -vf "${5:-null}" -c:v libx264 \
    -preset slow -crf 25 -pix_fmt yuv420p -movflags +faststart "$out/page-$1.mp4"
  ffmpeg -v error -y -i "$out/page-$1.mp4" -frames:v 1 -q:v 3 "$out/page-$1.jpg"
}

# A screen at rest only drifts: there and back again, so the loop has no jump.
drift="split[go][back];[back]reverse[back];[go][back]concat"

cut letters take-letters 0 7.6
cut botanical take-botanical 0.9 4.4
cut time take-letters 7.6 1.6 "$drift"
cut place take-letters 10.3 1.6 "$drift"
cut rsvp take-rsvp 3.7 4.9
cut gift take-gift 0.9 8.3
cut real take-real 0.9 5.3
