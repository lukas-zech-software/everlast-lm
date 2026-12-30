# Research: Fair Guest Allowance

Read from the code on 2026-12-30 (`8b8864b8`). SRS IDs: `FR-GA-05`, `FR-GA-07`.

## What the current code does

| Finding | Where | SRS ID |
| :--- | :--- | :--- |
| One reservation covers a whole attempt and holds a request, but no tokens. Ten simultaneous reservations all start | `packages/db/src/guest/quota-repository.ts` | `FR-GA-05` |
| Finishing always counts a request, also for refusals and the app's own calls | same file, `settleGuestAiQuota` | `FR-GA-07` |
| Releasing after an error drops tokens that were already used | same file, `releaseGuestAiQuota` | `FR-GA-05` |
| The search embedding for note actions and Studio questions runs outside the counted part, so its tokens are never counted | `apps/api/src/notes/notes-assistant.service.ts`, `apps/api/src/studio/grounded-turn.service.ts` | `FR-GA-05` |
| Creating a Studio context cache is billed, but not counted | `packages/studio/src/reports/vertex-model.ts` | `FR-GA-05` |
| A Studio item counts before its citations are checked and before it is published | `packages/studio/src/runner.ts` | `FR-GA-07` |
| Text recognition and transcription run before the allowance is checked, without a page or time limit | `apps/worker/src/ingestion/pipeline.ts`, `media.ts` | `FR-GA-05` |
| An API restart also releases reservations of the running worker | `releaseOrphanedGuestReservations` | `FR-GA-05`, `D16` |

## R1 — Two levels: attempt and AI call

- **Decision**: An *attempt* (question, Studio item, import, guide) holds a request if it can become a counted one. Each *AI call* inside it reserves its own tokens directly before it is sent. The cloud adapters do this, because only they know the exact payload and every retry.
- **Rationale**: One place covers every caller, including retries and parallel calls. The services only decide whether a result counts.
- **Alternatives considered**: Reserving tokens for a whole attempt: a report makes an unknown number of calls, so the number would be a guess. Checking after the call: this is today's gap.

## R2 — The largest possible use of a call

- **Decision**: Input bound = number of UTF-8 bytes of the full request (instructions, contents, schema), because a token covers at least one byte. Output bound = the output limit of the call. If this sum does not fit into the tokens left, the adapter asks Vertex AI for the exact input count (`countTokens` with instructions and generation settings) and reserves that plus the output limit. If counting fails, the call is not sent.
- **Rationale**: The byte bound needs no extra request and is about four times too high. This only matters near the limit, where the exact count is used. `countTokens` generates nothing.
- **Thinking**: Google's guide states that a model stops when it reaches the output limit while it is still reasoning. The limit therefore covers thinking tokens. The adapters already count them as output.
- **Calls without a reported use**: A stopped or timed-out call may still be billed. It counts its input and its whole output limit. A security review found that the first version counted only the input. A call that Google rejects with an error status counts nothing: the [billing page](https://ai.google.dev/gemini-api/docs/billing) says that failed requests are not charged.
- **Embeddings**: They have no output, so only the input is reserved, one call per text section.
- **Remaining risk**: The exact count comes from Google. If the reported use is ever higher than the reservation, the reported number is counted and the difference is logged without content.
- **Alternatives considered**: Characters divided by four: not an upper bound. Always counting exactly: one more request for every call.

## R3 — When the token limit counts as reached

- **Decision**: The allowance is used up when no request is left, or when fewer tokens are left than four times the output limit per call (8,192 with the defaults), but at most 5% of the token limit. New attempts then do not start. A larger call that does not fit is rejected, but the guest can still ask a smaller question.
- **Rationale**: With strict reservations the used tokens rarely reach the limit exactly. Without a threshold, the interface would offer functions that always fail.
- **Found while building**: Without the 5% cap, an invitation with a small token limit would be used up from the start.
- **Alternatives considered**: Locking after the first rejected call: one large report would then also block small questions.

## R4 — When an attempt counts

- **Decision**: The service that publishes the result decides: chat and note actions count when a published answer is not a refusal; a Studio item counts after `publishCompleted`. Ending an attempt runs in `finally`, so a closed connection cannot skip it.
- **Consequence**: Publishing and counting are two transactions. If the process stops exactly between them, the guest gets one result for free. The tokens are counted. This is accepted, because the token limit protects the bill.

## R5 — Restart

- **Decision**: Each attempt stores the process that started it (`api` or `worker`). The API start ends only API attempts: requests are released, reserved tokens become used tokens. Worker attempts stay open. An attempt that is older than 60 minutes belongs to a stopped process, because no Cloud Run request runs longer. It ends when the guest starts the next attempt.
- **Rationale**: The API runs as one instance (`D16`). A sent call may have been billed, so its tokens are never given back.

## R6 — Text recognition and recordings

- **Decision**: For guests, the import gets a text recognition engine that recognises nothing, and the audio and video adapters stop before transcription. The API also rejects recordings before it reserves a source slot. Captions still work.
- **Alternatives considered**: Checking only in the API: links and Drive files show their type only during the import.

## R7 — Do 30 answers fit into 200,000 tokens?

- **Evidence**: The [pricing report](../../business-intelligence/examples/2026-12-23-pricing-dev/data.json) has 58 attempts with €0.1663 for chat and €0.0216 for follow-up suggestions. If all of it had been input at €0.751 and €0.30 per million tokens, this would be at most 3,819 and 1,240 tokens per attempt, assuming that no input was cached. For 30 answers that is about 152,000 tokens.
- **Decision**: The defaults stay. The acceptance test uses 3,900 and 1,300 tokens per answer, so that it also proves the fit.
- **Limit of the evidence**: Six days of our own tests. Longer documents or many Studio items use more. The warning at 20% covers this.

## R8 — Decisions made while building

- **One implementation of the port**: API and worker use the same `createGuestQuotaGate` in `packages/db`. The plan had one per process. Two copies of the same rules could drift apart.
- **No context cache for guests**: Its size is not part of the request, so the byte bound would be wrong. Guests get no cache, and the adapter refuses one. Reports for guests therefore cost a little more per token, inside the limit.
- **Search before a note action or Studio question**: Its embedding is a separate attempt without a request, because the question itself is admitted later.
- **Displayed number**: A finished Studio item is counted right after it becomes visible. The interface therefore reads the number one poll later.
- **A call that does not fit is not a reached limit** (review of the pull request): It has its own message and `limit_reached: false`, so the interface does not disable everything. AI adapters pass the refusal on unchanged, because otherwise it looks like a rate limit of Google and is tried again. A refused Source Guide stores nothing, so the next open tries again.

## R9 — Not covered

- Model Armor screens imported links and is billed by its own token price. It is not an AI answer and is left unchanged. The source limits bound it per import.
- The code sandbox uses computing time, not tokens.
