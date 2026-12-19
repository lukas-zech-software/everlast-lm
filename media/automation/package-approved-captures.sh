#!/usr/bin/env bash
set -euo pipefail

raw="${1:?Supply the temporary directory containing the reviewed original takes.}"
media_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$media_root"
mkdir -p screenshots/{original,web} recordings exports

for name in workspace answer citation scope sources mind-map quiz source-guide learning-overview flashcards notes notebook-list; do
  cp "$raw/$name.png" "screenshots/original/$name.png"
  cwebp -quiet -lossless -z 8 -metadata none \
    "screenshots/original/$name.png" -o "screenshots/web/$name.webp"
done

clip() {
  local take="$1" name="$2" start="$3" duration="$4" crop="$5"
  ffmpeg -y -v error -ss "$start" -i "$raw/$take.webm" -t "$duration" \
    -map_metadata -1 -an -vf "crop=$crop,fps=30" -c:v libx264 -crf 15 \
    -pix_fmt yuv420p -movflags +faststart "recordings/$name.mp4"
}

# Keep the entire interaction and response latency wherever the account bar is the only crop.
# Isolate the first composer before the answer so the generated Overview IDs stay outside frame.
clip notebook-open notebook-open 0.1 5.3 "1518:1080:0:96"
clip grounded-chat ask-question 0.15 7.15 "1088:226:420:930"
clip grounded-chat grounded-answer 7.55 4.2 "1518:1080:0:96"
clip citation-open citation-open 0.15 10.4 "1518:1080:0:96"
clip source-scope source-scope 0 13.3 "1920:1080:0:96"
clip source-scope source-selection 0.3 2 "1920:1080:0:96"
clip source-scope follow-up-question 2.3 8.5 "1920:1080:0:96"
clip citation-open original-passage 4.8 5 "1518:1080:0:96"
clip mind-map mind-map 1.25 8.7 "416:754:1504:96"
clip learning-overview learning-overview 1.4 4.25 "416:838:1504:96"
clip quiz quiz 0 8.4 "416:772:1504:361"
clip flashcards flashcards 0 4.9 "416:648:1504:96"

node automation/compose-media.mjs
