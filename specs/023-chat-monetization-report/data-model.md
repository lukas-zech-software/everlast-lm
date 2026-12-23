# Data Model: Chat Pricing Insights (Package 4.6.1)

**Spec**: [spec.md](spec.md) | **Decisions**: [research.md](research.md) | **SRS IDs**: `FR-BI-01..03`, `NFR-SEC-01`, `NFR-OBS-02`, `NFR-OBS-04`

No database change. Everything below exists in memory or in local files.

```mermaid
flowchart LR
  L[Usage events] --> R[Reader]
  T[AI calls] --> R
  P[Promo week generator] --> R
  R --> D[Dataset]
  D --> K[KPIs]
  PR[prices.json] --> K
  B[Billing export] --> K
  K --> G[Ratings] --> F[report.html and data.json]
```

## Input

### Usage event (`NFR-OBS-04`)

| Field | Recorded as | Rule |
| :-- | :-- | :-- |
| time | `timestamp` | Decides whether the event belongs to the period |
| action | `everlast.action` | |
| outcome | `everlast.outcome` | `answered`, `refused` or `failed` for `chat.turn` |
| notebook | `everlast.notebook.id` | Internal, never in the output |
| account | `user.id` | Internal, never in the output |
| trace | `trace` | Links the event to its AI calls |

### AI call (`NFR-OBS-02`)

| Field | Recorded as | Rule |
| :-- | :-- | :-- |
| start | `startTime` | |
| model | `gen_ai.request.model` | Must match a price entry exactly |
| feature | `everlast.feature` | Decides the cost group |
| notebook | `everlast.notebook.id` | |
| input, cached, output | `gen_ai.usage.*` | Input includes cached tokens. Output includes reasoning tokens. A missing cached value is 0 |
| failed | `error.type` | A failed call has no tokens and is only counted |
| trace | trace ID | |
| request finished | Server record in the same trace | Separates "cancelled" from "not assigned" |

Only `generate_content` and `embed_content` records are AI calls. The surrounding workflow, agent and token-counting records are ignored.
All other fields, including questions and answers, are dropped while reading (`NFR-SEC-01`).

### Price entry (`FR-BI-02`)

`{ model, currency, input, cachedInput, output, source, validFrom }`

- Prices are decimal text per 1,000,000 tokens, 0 or higher, with at most six decimal places.
- `source` is required. `validFrom` is a UTC date.
- A model cannot have two entries with the same currency and `validFrom`.
- The entry with the latest `validFrom` on or before the day of the call applies.

### Billing amounts (`FR-BI-02`)

`{ hosting, documentRecognition, currency, otherServices[] }`, for the exact period and before credits. Each amount can be "not available" with a reason.

## Calculated

### Attempt (`FR-BI-01`, `FR-BI-02`)

One `chat.turn` event in the period with its account, notebook, UTC day, outcome and AI cost.

| Chat AI calls | Assigned to |
| :-- | :-- |
| In the trace of a `chat.turn` event: `chat`, `code_execution`, `notes_assistant` | That attempt and its outcome |
| `follow_ups` | Answered attempts |
| `chat`, `code_execution`, `notes_assistant` in a finished request without an event | Cancelled, shown separately |
| `chat`, `code_execution` without a finished request | Not assigned, shown separately |

All four belong to the Chat group. The other groups follow the table in the [spec](spec.md#functional-requirements).

### KPI value (`FR-BI-03`)

`{ status: "available", value, display, sample }` or `{ status: "not_available", reason }`. Shares keep their numerator and denominator, so that ratings use exact values.

### Rating (`FR-BI-03`)

`ready`, `watchlist`, `blocker` or `not_rated` for each of the six KPIs. The overall rating is the worst one. It is at most `watchlist` if the sample is too small or a KPI is not rated.

## Output

- **`data.json`**: described in the [data file contract](contracts/report-data.md).
- **`report.html`**: created only from `data.json`, so that both always agree.

## Simulation (`Gate v4.6` #3)

| Entity | Content | Stored |
| :-- | :-- | :-- |
| Plan | Accounts by label, notebooks, documents and questions per day. No personal data | In the repository |
| Log | One line per attempt: time, day, account label, notebook, channel, outcome, duration | Locally, ignored by Git |
| Progress | Which planned notebooks and questions are done | Locally, ignored by Git |

An attempt in the plan goes from `planned` to `started` to `answered`, `refused` or `failed`. It is never asked again after `started`, because a repeated question would count twice.
