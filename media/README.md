# Media production workspace

The captures for the portfolio use the running Everlast LM development application. Demo sources are the fictional Harbour Library pilot handouts. The production workspace is independent of the application and the Astro build.

## Recreate the demo sources

Run `bash automation/build-demo-pdfs.sh` from this directory. The script needs Pandoc and WeasyPrint. Import **Pilot brief.pdf** and **Opening hours.pdf** into the **Harbour Library pilot** notebook. The opening schedule occurs in the second file only.

## Capture a new take

Use a Playwright build that exposes `page.screencast`, Chromium, FFmpeg and cwebp. The capture transport has been tested with Playwright 1.66.0-alpha-2026-12-10 and Chrome on macOS. Set `EVERLAST_MEDIA_PLAYWRIGHT` to an installed Playwright module if it is outside normal Node resolution. Set `EVERLAST_MEDIA_CHROME` to an existing Chromium executable if needed.

Run `node automation/capture-session.mjs` and sign in manually in the browser it opens. The browser uses a temporary clean context. There is no automatic login and recording begins only with a take command. The Node prompt exposes the Playwright `page` for normal interactions with the development UI.

After confirming the intended view and dismissing transient UI, call `await still("workspace")` at the prompt. A motion take uses `await take("notebook-open", async ({ page, click, wait }) => { /* ordinary UI actions */ })`. The click helper records the time and actual point of each click so an editor can place a visual cue later. Wait for loaded content, capture at the existing viewport, and allow time for the viewer to read each important state.

Inspect the images and raw clips in the temporary directory. If they contain only approved demo content, use `acceptStill("workspace")` and `acceptClip("notebook-open", { start: 1, duration: 8 })` with the reviewed time range. The accepted clips are separately reusable and contain no audio or capture metadata. Use the same representative input and output states in the two scoping takes. Record the observed result even when it differs from expectations.

The prompt exits with Ctrl-D, which closes the browser and removes the temporary capture directory. Keep only reviewed media in this repository. Leave the login and any private notebooks outside capture.

## Verify the delivery

Use `bash automation/verify-exports.sh` after generating the screenshots and exports. It checks the required filenames, 1920 × 1080 dimensions, MP4 codec and frame rate, duration, and detectable black frames. Inspect the screenshots, video scenes and transition frames visually before committing.
