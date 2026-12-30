# Contract: Guest Allowance

## Port `GuestQuotaGate` (`packages/contracts/src/guest.ts`, `FR-GA-05`, `FR-GA-07`)

Replaces `reserveAiCall`, `settleAiCall` and `releaseAiCall`. `getLimitsForUser` stays and also returns `allowPaidMedia: false`.

| Method | Result |
| :--- | :--- |
| `beginAttempt({ userId, feature, holdsRequest })` | `{ attemptId, maxOutputTokens }`, or `null` for owner accounts. Throws `GuestQuotaExceeded` or `GuestSessionExpired` |
| `assertAvailable(userId)` | Same checks without holding anything; used before work is queued |
| `reserveTokens({ attemptId, tokens })` | `true` or `false` if it does not fit |
| `finishTokens({ attemptId, reserved, inputTokens, outputTokens })` | Counts the use |
| `endAttempt({ attemptId, counted })` | Releases or counts the held request |

`packages/cloud` exports one helper, `openGuestAttempt(gate, input)`, with `run(fn)` and `end({ counted })`. AI adapters call `meterGuestCall(...)`, which does nothing outside a guest attempt. If a call is rejected, `run` throws `GuestQuotaExceeded` even if a library has replaced the original error.

## HTTP

| Case | Response |
| :--- | :--- |
| Allowance used up, or a call does not fit | `429 GuestQuotaExceeded` with the existing details plus `limit`: `requests` or `tokens` |
| Guest adds a recording | per file: `GuestFileTypeUnavailable`, "Demo accounts need documents with text. Scans and recordings are not supported." |
| Guest adds a PDF without text or a video without captions | source status `Failed` with the same code and message |
| `GET /guest/session`, field `quota` | new fields `requests_left`, `tokens_low` (below 20%) and `exhausted_limit`: `requests`, `tokens` or `null` |

## Interface

| Place | Text |
| :--- | :--- |
| Welcome screen | "You have 30 AI requests. Each answer, Studio item or note action uses one. Refused questions and errors use none." |
| Workspace and home page | "29 of 30 requests left" |
| Warning | "Your demo is close to its overall AI limit. It may end before all requests are used." |
| Used up | Names the limit, says that everything stays readable, and shows the contact address |

The number is loaded again after each chat answer, note action, finished Studio item and rejected request.
