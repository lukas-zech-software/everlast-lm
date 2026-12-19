#!/usr/bin/env bash
set -euo pipefail

media_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
sources="$media_root/demo-content"

if [[ "$(uname -s)" == Darwin ]] && [[ -d /opt/homebrew/lib ]]; then
  export DYLD_FALLBACK_LIBRARY_PATH="/opt/homebrew/lib${DYLD_FALLBACK_LIBRARY_PATH:+:$DYLD_FALLBACK_LIBRARY_PATH}"
fi

for title in "Pilot brief" "Opening hours"; do
  pandoc --standalone --from=markdown --to=html5 --css="$sources/handout.css" \
    "$sources/$title.md" | weasyprint --base-url "$sources" - "$sources/$title.pdf"
done
