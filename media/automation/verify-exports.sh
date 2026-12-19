#!/usr/bin/env bash
set -euo pipefail

media_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$media_root"

verify_still() {
  local asset="$1" codec="$2" dimensions
  dimensions="$(ffprobe -v error -select_streams v:0 \
    -show_entries stream=codec_name,width,height -of csv=p=0 "$asset")"
  [[ "$dimensions" == "$codec,1920,1080" ]] || {
    printf 'Unexpected image format or size for %s (%s)\n' "$asset" "$dimensions" >&2
    return 1
  }
  printf 'OK  %s\n' "$asset"
}

verify_video() {
  local asset="$1" min="$2" max="$3" black
  ffprobe -v error -select_streams v:0 -show_entries \
    stream=codec_name,width,height,r_frame_rate,pix_fmt:format=duration -of json "$asset" |
    jq -e --argjson min "$min" --argjson max "$max" '
      .streams[0] as $v | (.format.duration | tonumber) as $duration |
      $v.codec_name == "h264" and $v.width == 1920 and $v.height == 1080 and
      $v.r_frame_rate == "30/1" and $v.pix_fmt == "yuv420p" and
      $duration >= $min and $duration <= $max
    ' >/dev/null
  black="$(ffmpeg -hide_banner -nostats -v info -i "$asset" -an \
    -vf 'blackdetect=d=0.03:pix_th=0.07:pic_th=0.98' -f null - 2>&1)"
  if [[ "$black" == *black_start:* ]]; then
    printf '%s\n' "$black" | rg 'black_start:' >&2
    return 1
  fi
  printf 'OK  %s\n' "$asset"
}

for shot in workspace answer citation scope sources mind-map quiz; do
  verify_still "screenshots/original/$shot.png" png
  verify_still "screenshots/web/$shot.webp" webp
done
for image in screenshots/original/*.png; do
  case "$(basename "$image" .png)" in
    workspace|answer|citation|scope|sources|mind-map|quiz) continue;;
  esac
  verify_still "$image" png
  verify_still "screenshots/web/$(basename "$image" .png).webp" webp
done

verify_still exports/poster.png png
verify_video exports/everlast-lm-walkthrough.mp4 90 120
verify_video exports/everlast-lm-walkthrough-web.mp4 90 120
verify_video exports/everlast-lm-teaser.mp4 15 20

[[ "$(head -n 1 exports/captions-en.vtt)" == "WEBVTT" ]]
jq -e '.assets | type == "array"' media-manifest.json >/dev/null
for required in exports/transcript-en.md exports/voiceover-en.md production-report.md hyperframes/index.html; do
  [[ -s "$required" ]] || { printf 'Missing %s\n' "$required" >&2; exit 1; }
done
