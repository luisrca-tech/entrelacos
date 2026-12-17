#!/usr/bin/env bash
# Cuts the couple's panel out of the published 16:9 tutorial clips, without the
# burned-in captions, so it stays readable on a phone.
# Output: public/product/panel-*.mp4 plus .jpg posters.
# Usage: cut-panel-clips.sh [folder with the source clips]
# Without a folder, the sources are downloaded from the public R2 folder.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
out="$here/public/product"
base="https://media.entrelacosbr.site/tutorials/v1"
src="${1:-}"
mkdir -p "$out"

if [[ -z "$src" ]]; then
  src="$(mktemp -d)"
  trap 'rm -rf "$src"' EXIT
  for path in landing/landing-loop-payouts \
    panel/invitations-rsvp; do
    id="$(basename "$path")"
    curl -fsS -o "$src/$id.mp4" "$base/$path/$id.mp4"
  done
fi

# cut <name> <source file> <start> <duration> <filters>
cut() {
  ffmpeg -v error -y -ss "$3" -t "$4" -i "$2" -an -vf "$5" -c:v libx264 \
    -preset slow -crf 23 -pix_fmt yuv420p -movflags +faststart "$out/$1.mp4"
  ffmpeg -v error -y -i "$out/$1.mp4" -frames:v 1 -q:v 3 "$out/$1.jpg"
}

cut panel-rsvp "$src/invitations-rsvp.mp4" 16.4 5 "crop=1276:700:322:170"
cut panel-payout "$src/landing-loop-payouts.mp4" 7.4 3.9 "crop=906:624:507:228"
