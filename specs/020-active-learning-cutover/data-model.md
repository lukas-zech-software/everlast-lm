# Data Model (4.5.5)

No new tables or columns; the schema only moves into `0001_baseline.sql` (`DEV-08`).

| Entity | Storage | Notes | SRS |
| :- | :- | :- | :- |
| Studio artifact | `studio_artifacts` | `plugin_type` `flashcards`, `quiz`, `learning_overview`, `slide_deck`, `infographic`, subtype `default`; payload schemas in `package-v4-1.ts` / `package-v4-2.ts` | `C-03`, `FR-ST-12..17` |
| Job | `jobs` (`studio` queue) | non-report kinds get an outbox row and survive an API restart | `C-03`, `D16` |
| Learning progress | `learning_progress` | key `(user_id, artifact_id)`; `item_id -> {status, attempts, last_reviewed_at}`; cascades | `FR-ST-15` |

States: `Queued -> Running -> Completed | Failed | Cancelled`; items `Unseen -> needs_review <-> mastered`; reset returns to `Unseen`.
