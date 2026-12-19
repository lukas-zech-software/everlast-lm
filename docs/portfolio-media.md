# Everlast LM media register and draft walkthrough

[Website plan](portfolio-site.md) · D30, D29, NFR-SEC-01, NFR-EVAL-04.
The [media manifest](../media/media-manifest.json) records the reviewed captures and exports. Astro uses S01–S07, the P01 poster and the 1:45 V01 web copy on Home, Product and the Engineering articles. They were captured in Everlast LM Dev on 19 December 2026. The capture session could not verify the deployed build ID.
The following example is fictional. Record actual product behaviour and replace captions that do not match.

## Prepare one reusable notebook

Create an English notebook called **Harbour Library pilot** with two short, self-authored PDFs.
Use distinctive titles, enough supporting paragraphs for a short quiz and a visible heading above each key fact.

- **A · Pilot brief** — The library plans a six-week trial of evening study sessions. Describe the audience,
  volunteer roles, quiet areas and feedback process. Leave opening times and weekdays unspecified.
- **B · Opening hours** — The study room opens on Thursdays from 18:00 to 21:00 during the trial.
  Include a short explanation of staffing and why these hours were chosen. Only B supplies the schedule.

With both selected ask “When can students use the evening study room?” Inspect the citation, deselect B
and ask the same question in the same conversation. Check the actual outcome before recording.
If the answer leaks the schedule, record a finding privately and investigate. Do not edit the sequence to imply success.
Restore both sources before generating Studio examples. Prepare artifacts in advance and mark any time cuts.

## Capture checklist and placeholder map

Use a clean test account, consistent English UI, browser zoom and theme. Capture at 1920 × 1080 or larger,
preferably PNG, excluding the browser chrome. Keep useful controls visible. Supply originals by filename.
The website implementer handles responsive crops and conversion. The first four images are enough for a useful tour.

| Ready | ID and filename | Placement | Capture this state | Suggested alt text, verify against capture |
| --- | --- | --- | --- | --- |
| [x] | S01 `workspace.png` | Home | Wide view with both sources, a short cited answer and Studio visible. No open menus. | The library notebook shows two selected sources, a cited answer and Studio tools. |
| [x] | S02 `answer.png` | Product, Engineering AI | Focus on the question and answer with a readable citation marker and both sources selected. | The answer gives the study room hours and cites Opening hours. |
| [x] | S03 `citation.png` | Product, Engineering Evaluation | Click that citation. Keep the matching passage and answer legible together. | The source inspector highlights the schedule behind the answer. |
| [x] | S04 `scope.png` | Product, Engineering AI | Show B unchecked, repeated question and actual response. Keep the selection visible. | With only the pilot brief selected, the schedule is no longer supported. |
| [x] | S05 `sources.png` | Product introduction | Show the imported PDFs ready, with their descriptive titles. | Two documents are available in the notebook. |
| [x] | S06 `mind-map.png` | Product, visual learning | Open the mind map, expand one useful branch and fit labels in frame. | A mind map groups the pilot goals, activities and staffing. |
| [x] | S07 `quiz.png` | Product, active learning | Show a completed quiz question with its explanation. The captured quiz is embedded in Learning Overview. | A quiz explains the answer to a question about the pilot. |
| [ ] | S08 `trace.png` | Engineering Observability only, optional | Use a safe test trace with request and inference durations. Crop or omit identifiers. | A trace separates request duration from individual inference calls. |
| [x] | S09 `source-guide.png` | Product, source inspection | Opening hours Source Guide and original page. | The Source Guide summarises Opening hours above the document. |
| [x] | S10 `learning-overview.png` | Product, learning tools | A cited learning module from the notebook. | Learning Overview shows a cited module on the evening study pilot. |
| [x] | S11 `flashcards.png` | Product, active recall | A flipped flashcard in Learning Overview. | The back of the flashcard gives the pilot's purpose with a citation. |
| [x] | S12 `notes.png` | Product, note workflow | A cited chat response saved to Notes. | The Notes pane shows the saved answer about study-room hours. |
| [x] | S13 `notebook-list.png` | Product introduction | The prepared notebook in the notebook list. | Harbour Library pilot appears in the notebook list with two sources. |

**Before committing:** inspect every frame and still for names, emails, URLs, credentials, IDs, personal content,
notifications and full-mode telemetry. Strip metadata, use only approved sanitized exports and never commit raw footage.
If S08 cannot be shared safely, use a labelled architecture diagram. Keep a note of version and capture date.

## Component contract

Maintain `site/src/data/media.ts` keyed by S01–S08, P01 and V01 with state, filename, alt text, caption, aspect ratio,
release and optional video URL, poster, transcript and captions. Place approved stills under `site/src/assets/tour/`.
Resolve available files with a build-time glob so absent placeholders never cause broken imports.
For V01, place the approved MP4 or WebM and its English WebVTT track in the same asset directory.
Use the filenames in `url` and `captions`, with a separate `descriptions` track when available. Put an HTTPS link to the approved video in `fallback`.
Reference IDs in pages, e.g. `<TourFigure id="S03" />`, and generate responsive images from approved sources.

- **Pending** — local preview shows a labelled 16:9 frame with ID and brief. Public builds show explanatory text
  or omit optional figures. The prominent S01 slot uses a labelled notebook illustration until a capture exists. Never link to an empty file, show a fake screenshot or render a disabled play button.
- **Ready** — verify file, release, actual description and approval before switching state. Fail the build for missing
  ready assets or unknown keys. Check image enlargement and keyboard dismissal. Use the approved P01 walkthrough poster.
- **Replacing** — preserve key and filename, update release and copy, run the site checks in the plan and inspect all
  placements. The same image can have different captions. Avoid baking UI text into decorative overlays.

## V01 — product walkthrough

Place it near the top of Product with the private-access notice and a direct anchor `#walkthrough`.
Home links directly to the player. Use a user-initiated player, a real poster, duration, English captions,
a plain-text transcript and an external viewing fallback. Load any external player only after a click.
Keep the page usable with third-party embeds blocked. No autoplay, simulated responses or public app link.

The published player pairs [the narrated web export](../media/exports/everlast-lm-walkthrough-web.mp4) with the timed narration captions, supplied visual descriptions and an inline transcript. The outline below is the original capture brief.

| Time | Picture and action | Suggested English voiceover |
| --- | --- | --- |
| 00–08 | Start in the populated S01 workspace, move to the source list. | “I have two documents about a library pilot. Can I check when the study room opens?” |
| 08–20 | Show both documents and their selected state. Type the question. | “One document describes the pilot. The other contains the opening hours.” |
| 20–36 | Submit. Wait for the real response and point to the citation. | “Everlast LM answers using the sources I selected. I can check where that answer came from.” |
| 36–50 | Open the citation. Pause on the highlighted line. | “Here is the original passage. I can compare the answer with the schedule myself.” |
| 50–70 | Deselect B and repeat the question. Hold on the actual response. | “What if I remove the schedule? The remaining brief describes the pilot, but it does not give the hours.” |
| 70–90 | Restore B. Open the prepared mind map, then one quiz explanation. | “I can explore how the project fits together and turn the same material into a short quiz.” |
| 90–100 | Return to the notebook. End on the Engineering link. | “I defined the goals and verification criteria. Coding agents wrote the application and tests. Explore Engineering to see how I checked the results.” |

Adjust narration after recording. Use slow cursor movements, short readable pauses and visible cuts for waiting time.
Keep Weaver traces for a separate optional Engineering clip. Suggested handoff is a 1080p MP4, WebVTT subtitles,
a transcript and a poster. Keep unreviewed footage outside Git. Embed only an approved public copy.
