# Contract: `data.json` (`FR-BI-03`, `NFR-SEC-01`)

Contains every value shown in `report.html`. `schemaVersion` starts at 1 and increases with every incompatible change.

| Field | Content |
| :-- | :-- |
| `schemaVersion` | `1` |
| `label` | `"Synthetic data"`, `"Simulated usage"` or `"Guest usage"` |
| `createdAt` | Time of creation. The only value that differs between two reports on the same data |
| `period` | `from`, `toExclusive`, `days` |
| `sample` | `activeAccounts`, `activeNotebooks`, `attempts`, `directional` |
| `selection` | `limited`, `otherActiveAccounts`, `inactiveListedAccounts` |
| `rating` | `overall`, `reasons[]`: KPI names, `sample` if it is too small, and KPIs that are not rated |
| `kpis` | One entry per KPI below: value or reason, sample, and rating if it is rated |
| `costs` | `currency`, cost per group and feature, `cancelled`, `notAssigned`, `unknownAccount`, `failedCalls`, `pricesValidUntil`, `hosting`, `documentRecognition`, `otherServices[]` |
| `prices` | The entries used, with source and start date |
| `accounts`, `notebooks` | Neutral label, attempts by outcome and days with an attempt |
| `limits` | The stated limits of the data |

## KPIs

| Key | Question | Rated |
| :-- | :-- | :-- |
| `medianPerAccount`, `top10AveragePerAccount` | 1a | |
| `medianPerNotebook`, `top10AveragePerNotebook` | 1a | |
| `top10AccountShare` | 1b | Yes |
| `top10NotebookShare` | 1b | |
| `usableAnswerRate` | 2a | Yes |
| `aiCostPerAnswer`, `aiCostPerAnswerLater` | 2b | |
| `unpaidCostShare` | 2c | Yes |
| `fullCostPerAnswer` | 2d | |
| `chatShareOfAiCost`, `documentsShare`, `studioShare`, `otherShare` | 3a | Chat only |
| `lowChatNotebooks`, `lowChatCostShare` | 3b | |
| `chatAdoption` | 4a | Yes |
| `oneAttempt`, `twoToFourAttempts`, `fiveOrMoreAttempts` | 4b | |
| `twoOrMoreAttempts` | 4b | Yes |
| `twoOrMoreDays` | 4b | |

## Rules

- `costs.pricesValidUntil` is the last day on which all current model prices apply, or `null` if no later price is known.
- `aiCostPerAnswerLater` also has `validFrom`, the date from which it applies.
- `documentRecognition` is `{ calls, pagesPerCall, cost, upperEstimate: true }`.
- "Not available" is `{ "status": "not_available", "reason": "…" }`, never `0`, `null` or a missing field.
- Money is decimal text, so that no digits are lost.
- Forbidden content: internal IDs, email addresses, names, titles, file names, prompts, answers, source text, trace IDs, project and billing table names.
