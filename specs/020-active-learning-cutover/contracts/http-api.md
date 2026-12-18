# HTTP contract (4.5.5)

Base `/api/notebooks/:notebookId/studio`. All routes: `NotebookOwnershipGuard` (`403`), unknown artifact `404 ArtifactNotFound`, invalid body `422 ValidationFailed`, empty scope `400 EmptyScope` (`FR-PL-01`, `NFR-SEC-02`).

| Endpoint | Route | Body | Response | SRS |
| :- | :- | :- | :- | :- |
| `createStudioArtifact` | `POST artifacts` | adds variants below | `202` artifact | `FR-ST-12..17` |
| `getLearningProgress` | `GET artifacts/:id/progress` | — | progress | `FR-ST-15` |
| `recordLearningProgress` | `POST artifacts/:id/progress` | `item_id`, `outcome` | progress | `FR-ST-15` |
| `resetLearningProgress` | `POST artifacts/:id/progress/reset` | `confirm: true` | progress | `FR-ST-15` |
| `gradeQuizAnswer` | `POST artifacts/:id/grade` | `question_id`, `answer` | verdict, explanation, citations, progress | `FR-ST-14` |
| `explainLearningItem` | `POST artifacts/:id/explain` | `item_id`, `item_kind?`, `active_source_ids`, `output_language?` | prompt, chat messages | `FR-ST-13/14` |
| `exportInfographic` | `POST artifacts/:id/export-infographic` | `format: svg\|png` | export scene | `FR-ST-17` |
| (binary) | `POST artifacts/:id/export-slides` | `format: pptx\|pdf` | file, `Cache-Control: private, no-store` | `FR-ST-16` |

## Create variants
All carry `subtype: "default"`, `active_source_ids`, `request_id`, `output_language?`.

| `plugin_type` | Options |
| :- | :- |
| `flashcards` | `difficulty?`, `card_count?` (`fewer\|standard\|more`), `focus_prompt?` <= 1,000 |
| `quiz` | `difficulty?`, `question_count?` 5–25, `focus_prompt?` <= 1,000 |
| `learning_overview` | `section_count?` 3–6, `focus_prompt?` <= 1,000 |
| `slide_deck` | `slide_count?` 5–20, `focus_prompt?` <= 2,000 |
| `infographic` | `style?`, `focus_prompt?` <= 1,000 |

## Errors
`409 ArtifactNotCompleted` (grade/explain/progress write/export before `Completed` or wrong kind), `409 SupportingSourcesRequired` (explain), `409 SourceSnapshotInvalid` / `403` (sources changed or access lost).

## Type proof (`FR-PL-03`)
The proof set gains one type of this slice (`LearningProgressDto` or a slide-deck field): renaming it must fail the typecheck in contracts, API and web.
