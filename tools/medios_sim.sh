#!/bin/sh
# Photos and videos for a simulation (medios-sim.js): light copies for the web without metadata (phone, GPS), plus the thumbnail.
# Usage: [DE=9.8 DURA=6.2] tools/medios_sim.sh <original> <folder>/medios <id>   (DE, DURA: only that stretch, in seconds) → <id>.mp4 or <id>.jpg, and <id>-mini.jpg
set -e
in="$1"; out="$2"; id="$3"; mkdir -p "$out"
case "$(printf %s "$in" | tr A-Z a-z)" in
  *.mp4|*.mov|*.m4v|*.3gp) ffmpeg -v error -y ${DE:+-ss $DE} -i "$in" ${DURA:+-t $DURA} -map_metadata -1 -vf "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2" \
      -c:v libx264 -preset slow -crf 27 -pix_fmt yuv420p -c:a aac -b:a 64k -ac 1 -movflags +faststart "$out/$id.mp4"
    ffmpeg -v error -y -ss 1 -i "$out/$id.mp4" -map_metadata -1 -frames:v 1 -vf "scale=480:480:force_original_aspect_ratio=decrease" -q:v 5 "$out/$id-mini.jpg";;
  *) ffmpeg -v error -y -i "$in" -map_metadata -1 -vf "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease" -q:v 4 "$out/$id.jpg"
    ffmpeg -v error -y -i "$in" -map_metadata -1 -vf "scale=480:480:force_original_aspect_ratio=decrease" -q:v 5 "$out/$id-mini.jpg";;
esac
