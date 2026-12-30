# Data Model: Fair Guest Allowance

Migration `packages/db/migrations/0004_fair_guest_allowance.sql` (`FR-GA-05`, `FR-GA-07`). It only adds columns with defaults, so the running version keeps working during the deployment.

## `guest_quota_ledgers` (one row per guest)

| Column | Change | Meaning |
| :--- | :--- | :--- |
| `tokens_reserved` | new, `bigint`, default 0, never negative | Tokens of calls that are running |
| `active_reservations` | same column, narrower meaning | Requests held by running attempts that can count |
| `requests_used`, `tokens_used` and limits | unchanged | |

## `guest_quota_reservations` (one row per attempt)

| Column | Change | Meaning |
| :--- | :--- | :--- |
| `holds_request` | new, `boolean`, default `true` | The attempt can become a counted request |
| `counted` | new, `boolean`, default `false` | It was counted |
| `process` | new, `api` or `worker`, default `api` | Who started it (`D16`) |
| `tokens_reserved` | new, `bigint`, default 0, never negative | Its running calls |
| `input_tokens`, `output_tokens` | unchanged | Sum of its finished calls |
| `status` | unchanged | `reserved` → `settled` (counted or tokens used) or `released` (nothing used) |

## Rules

Every change locks the guest's ledger row first (`SELECT … FOR UPDATE`), then the attempt.

1. **Start attempt**: rejected if `requests_used + active_reservations >= max_ai_requests` or if `max_total_tokens - tokens_used < min(4 × max_output_tokens_per_call, 5% of max_total_tokens)`. Running reservations do not count here, so that parallel calls do not close the allowance early; rule 2 still protects the limit. The first rule also applies to attempts that hold no request, but then only with `requests_used`, so that a running question does not block its own suggestions.
2. **Reserve call**: only if `tokens_used + tokens_reserved + n <= max_total_tokens`.
3. **Finish call**: `tokens_reserved - n`, `tokens_used + reported`. Without a report: the input plus the output limit of the call. Rejected by the provider: 0.
4. **End attempt**: `active_reservations - 1` if it held a request; `requests_used + 1` if it counts. A second end changes nothing.
5. **API start**: open API attempts end uncounted, and their reserved tokens become used tokens. Attempts of any process that are older than 60 minutes end the same way when the guest starts the next attempt.
6. **Invariant**: `requests_used + active_reservations <= max_ai_requests` and `tokens_used + tokens_reserved <= max_total_tokens` after every transaction.
