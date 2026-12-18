# Web UI contract (4.5.5)

Studio panel tiles (disabled without a selected source): Flashcards, Quiz, Learning Overview, Slide Deck, Infographic (`FR-ST-12..17`, `FR-SI-03`). Each opens one setup dialog with the options of [http-api.md](http-api.md#create-variants).

Viewers (in the Studio panel, `data-testid`s taken over from the ported `v4.0-legacy` tests):

| Viewer | Behaviour | SRS |
| :- | :- | :- |
| Flashcards | flip by click/Space, "Card k of N", Got it / Needs review, Explain, Review missed / Practice all again, Reset progress | `FR-ST-13/15` |
| Quiz | hint, submit, verdict + explanation + citations, Explain, score, Review missed, Retake | `FR-ST-14/15` |
| Learning overview | modules with summary, diagram, cards, checkpoint quiz | `FR-ST-12` |
| Slide deck | 16:9 slide, thumbnails, previous/next, notes drawer, Export PPTX/PDF | `FR-ST-16` |
| Infographic | zoom in/out/reset, sources, Export SVG/PNG | `FR-ST-17` |

Diagram and infographic SVG is shown only after `validateSafeDeterministicSvg`, and as an image (`data:` URL), never as injected markup. Failed or unavailable artifacts show no export action.
