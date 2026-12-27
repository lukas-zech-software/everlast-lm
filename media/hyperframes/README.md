# HyperFrames compositions (`hyperframes`)

The standalone HyperFrames video project inside [`media/`](../README.md) that assembles the approved Harbour Library pilot screen recordings and stills into the Everlast LM portfolio walkthrough (`105 s`, `3,150` frames) and teaser (`18 s`, `540` frames) at `1920 × 1080`, `30 fps`.

It is completely independent of the Everlast LM application workspace (`pnpm-workspace.yaml`) and the Astro build.

## Purpose and responsibilities

- **Main walkthrough (`index.html`):** Eight HTML scene compositions covering opening, research workspace, grounded chat, citation verification, source deselection scope, mind map, active learning (overview, quiz, flashcards), and engineering outro.
- **Teaser (`teaser/index.html`):** Short four-scene cut highlighting opening, citation verification, source scoping, and mind map.
- **Silent-first visual design:** Follows the visual spec in [`SPEC.md`](SPEC.md) using the app's real light-theme captures, `#eaf1fa` ground, `#14263f` ink, and `#245aa5` accent; paired externally with the English WebVTT caption track.

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Workspace isolation | Not a pnpm workspace member of the root repository and has no runtime dependencies on `apps/*`, `packages/*`, or `site/`. |
| Media inputs | Consumes only reviewed recordings and stills bundled under `assets/` (and `teaser/assets/`). No live network fetches, login chrome, or unreviewed captures. |
| Vendored runtime | Bundles GSAP (`assets/vendor/gsap.min.js`) locally with its upstream licence notice so compositions render offline and deterministically. |
| CLI execution | Scripts invoke pinned `hyperframes@0.10.51` via `npx --yes`. |

## Structure

| Path | Responsibility |
| :--- | :--- |
| [`index.html`](index.html), [`hyperframes.json`](hyperframes.json), [`meta.json`](meta.json) | Main 105-second walkthrough project entry and configuration |
| [`compositions/`](compositions/) | Scene HTML files (`opening`, `research`, `grounding`, `citation`, `scope`, `connections`, `learning`, `outro`) |
| [`assets/`](assets/) | Local CSS, approved MP4 clips, PNG stills and vendored `gsap.min.js` |
| [`teaser/`](teaser/) | Self-contained 18-second teaser project with its own `index.html`, `compositions/`, `assets/` and `hyperframes.json` |
| [`SPEC.md`](SPEC.md) | Visual, motion and frame-by-frame scene specification |
| [`REVIEW.md`](REVIEW.md) | Review notes for the video export |

## Scripts

Run from `media/hyperframes/`:

```sh
npm run dev     # hyperframes preview
npm run check   # hyperframes check
npm run render  # hyperframes render
npm run share   # hyperframes share
```

Note: regenerating scene files via `../automation/compose-media.mjs` overwrites direct edits in `compositions/`. See [`media/README.md`](../README.md) for the full capture, verification and rendering workflow.

## Related documents

- [Media production workspace](../README.md)
- [Video specification](SPEC.md)
- [Portfolio media register](../../docs/portfolio-media.md)
- [Portfolio site](../../site/README.md)
