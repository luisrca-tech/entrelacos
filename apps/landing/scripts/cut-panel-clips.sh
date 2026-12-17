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

# join <name> <source file> <size> <close start> <close seconds> <close crop> \
#   <wide start> <wide seconds> <wide crop>
# The close-up of the numbers, the page they come from, and back: each dissolves
# into the next, and the end into the start, so the loop has no cut.
fade=0.5
join() {
  local wide_in head_in
  wide_in="$(bc <<<"$5-$fade")"
  head_in="$(bc <<<"$wide_in+$8-$fade")"
  ffmpeg -v error -y -i "$2" -an -filter_complex "
    [0]trim=start=$4:duration=$5,setpts=PTS-STARTPTS,crop=$6,scale=$3,fps=30,split[close][again];
    [0]trim=start=$7:duration=$8,setpts=PTS-STARTPTS,crop=$9,scale=$3:flags=lanczos,fps=30,
      format=yuva420p,fade=in:st=0:d=$fade:alpha=1,setpts=PTS+$wide_in/TB[wide];
    [again]trim=duration=$fade,format=yuva420p,fade=in:st=0:d=$fade:alpha=1,setpts=PTS+$head_in/TB[head];
    [close][wide]overlay[both];
    [both][head]overlay,trim=start=$fade:duration=$head_in,setpts=PTS-STARTPTS,format=yuv420p" \
    -c:v libx264 -preset slow -crf 23 -movflags +faststart "$out/$1.mp4"
  ffmpeg -v error -y -i "$out/$1.mp4" -frames:v 1 -q:v 3 "$out/$1.jpg"
}

join panel-rsvp "$src/invitations-rsvp.mp4" 1276:700 \
  15 3.8 "1276:700:322:170" 8.9 3.1 "1488:816:385:60"
join panel-payout "$src/landing-loop-payouts.mp4" 906:624 \
  7.7 3.6 "906:624:507:228" 4.9 2.1 "1488:1024:385:50"
