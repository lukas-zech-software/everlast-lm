# Everlast LM media production

Captured on 19 December 2026 in the designated Dev application using the Harbour Library pilot notebook. The working portfolio reference was local commit `789605e`. The app did not show a verifiable deployed build ID in the recorded workspace.

## Product evidence

Both original English PDFs reached Ready. With both sources selected, the question “When can students use the evening study room?” returned Thursdays from 18:00 to 21:00 with a citation to Opening hours. The citation opened the original PDF and highlighted the chunk containing that schedule.

With Opening hours unchecked, the same question in the same conversation returned that the selected sources did not contain the specific days or hours. The old cited answer stayed in the chat history. The new reply did not cite or repeat the schedule. Both sources were subsequently restored.

The mind map completed after one retry. Learning Overview completed on its first attempt. Its embedded quiz accepts a choice, shows a correctness result with supporting text, and links to the source. Its embedded flashcards flip and expose a cited answer. The first chat response was also saved as a read-only note.

## Media

- S01–S07 and S09–S13 are available as lossless 1920 × 1080 PNG and WebP pairs. The [manifest](media-manifest.json) records placement, alt text and exact filenames.
- The 105-second [walkthrough](exports/everlast-lm-walkthrough.mp4), [web version](exports/everlast-lm-walkthrough-web.mp4) and 18-second [teaser](exports/everlast-lm-teaser.mp4) were made from the same real capture session. [Poster](exports/poster.png), [English captions](exports/captions-en.vtt), [transcript](exports/transcript-en.md) and [voiceover script](exports/voiceover-en.md) accompany them.
- [Editable HyperFrames scenes](hyperframes/) use local footage. [Reusable interaction clips](recordings/) are trimmed review copies of the separate browser takes. [Automation](automation/) records the workflow and can rebuild the packaging.

## Issues and omissions

- The initial mind-map attempt failed. The standalone quiz failed on its first attempt and retry. The standalone flashcards, Briefing doc and Data Table each failed on their first attempt. The application displayed generic generation errors. No infrastructure or application changes were made to diagnose them.
- S07 shows the quiz from Learning Overview. S11 shows a flashcard from the same artifact. Slide Deck and Infographic were available as controls and were left out of the selected tour to avoid additional generation.
- The generated Notebook Overview exposed internal source identifiers in its prose. It was omitted from public-facing footage. S13 shows the notebook list. No separately authorised, privacy-reviewed trace was available for S08.
- The native Studio panel is narrow. Mind-map node labels use the product's own ellipses, even after zooming out. The original interface remains intact in S06. The video frames the active panel more closely.

The browser capture excluded the account bar. The first-question clip isolates the real composer so the underlying Notebook Overview identifiers stay out of frame. Normalised clips contain no capture metadata or audio. Waiting was not accelerated. A long idle hold after the second answer was trimmed. The earlier and later answers remain in their observed order.

## Quality checks

HyperFrames 0.10.51 lint and browser checks passed for both projects. Scene, transition and phone-width snapshots were reviewed. Decoded MP4 frames were reviewed by scene and at the cut points. FFprobe verified 1920 × 1080 H.264 at 30 fps. All MP4s have fast-start layout. FFmpeg flagged no black intervals. The PNG and lossless WebP pairs decode to identical pixels, and the original PNGs contain no textual or EXIF chunks. A local OCR screen of the stills, reusable clips and sampled final web frames found no account email or source UUIDs. The 15 caption cues are ordered and fit the main timeline.

The notebook-open and overview shots were recorded after preparing the two chat exchanges. The two question submissions and both observed results retain their genuine order in the walkthrough. The research opening is framed around the notebook and chat, keeping preparatory job-status cards outside the shot.

The repository link and architecture checks passed. The delivery changes are the standalone media package and the capture register.

## Audio and accessibility

Both walkthrough MP4s contain the same English narration, generated from the [voiceover script](exports/voiceover-en.md) with Gemini’s Sulafat voice. The [48 kHz, 24-bit narration master](exports/everlast-lm-narration-en.wav) starts at 00:00 and spans the 1:45 timeline. Both exports retain their original video streams and carry AAC-LC audio aligned with the narration master in all eight scenes. The teaser is silent. The English WebVTT describes the visuals for the Astro player.

## Astro placement

Use the S01 WebP for the home view and the V01 web copy for the user-initiated player at Product's `#walkthrough`. Pair the video with the approved poster, English WebVTT and adjacent transcript link. Use S02–S07 in the existing Product figure slots. Add S09–S13 to the media registry when their optional placements are approved. Preserve the private-access notice. If the teaser is added as a motion accent, prefer muted and inline playback, a static fallback and reduced-motion handling.

After importing the approved files into `site/src/assets/tour/`, update the matching registry keys and run the existing Astro checks. The integration and publication are outside this media delivery.
