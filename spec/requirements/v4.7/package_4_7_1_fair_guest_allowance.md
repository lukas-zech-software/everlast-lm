# Package 4.7.1 — Fair Guest Allowance

- **Release:** v4.7
- **Goal:** Let guests spend their allowance on what they ask for, show them what is left, and make the cost limit strict before the first invitation is sent.
- **FRs:** `FR-GA-07`, and the amendment of 2026-12-30 to [`FR-GA-05`](../v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-05--strict-per-guest-llm--resource-usage-quotas) (SRS §3.6)
- **Gate criteria (SRS §5.4):** Gate v4.7 #1 to #4
- **Out of scope:** Deployment and invitations; payment or self-service top-ups; limits for the owner's accounts; prices or tiers for customers; new data in the pricing report.

**Why.** With the default limits and one uploaded document, a guest got 13 answers. The app's own calls used up the rest, and refused answers counted too. The same check found that simultaneous calls can pass the token limit, and that reading scanned pages is not limited at all. See the [report](../../../specs/022-guest-invitation-access/story/16-report.md). The business request is fictional; the measurements are real.

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules). Builds on package 4.5.8 (`FR-GA-01..06`, `D32`).

## Binding rules for every card in this package

- **Two limits, two purposes.** The *request limit* is what the guest sees and spends. The *token limit* protects the bill and covers every AI call.
- **Counted request.** Something the guest starts and receives: an answered question, a finished Studio item, or a finished note action.
- **App's own call.** An AI call the guest did not ask for, such as Source Guide, topic emoji, notebook overview, report suggestions and follow-up suggestions.
- **Used up.** A guest's allowance is used up when either limit is reached. From then on no AI call of any kind starts for this guest, and everything that exists stays readable.
- **Server-side (`NFR-SEC-02`).** Both limits are enforced on the server. The display only informs.

---

### FR-GA-07 — Fair Guest Allowance

| Field | Value |
| :- | :- |
| Release / Package | v4.7 / 4.7.1 |
| Priority (within package) | P1 |
| Actors | Invited guest; owner (pays for AI use) |
| Depends on | `FR-GA-05`, `FR-GA-06`, `FR-GC-01`, `FR-SI-01`, `C-03`, `NFR-OBS-04` |
| Evidence status | Not applicable: owner requirement (2026-12-30), no reference-product behaviour |

**Requirement (EARS)**
- *Event:* When a guest receives an answer, a finished Studio item or a finished note action, the system shall count exactly one request, however many AI calls were needed.
- *Unwanted:* If an attempt ends in a refusal, an error or a cancellation, then the system shall count no request and shall still count the tokens that were used.
- *Event:* When the system makes one of its own calls for a guest, it shall count no request and shall count the tokens.
- *Event:* When a guest uploads a source or has a quiz answer graded, the system shall count no request and shall count the tokens.
- *State:* While an attempt that can become a counted request is running, the system shall hold one request for it, so that simultaneous attempts cannot pass the request limit.
- *State:* While a guest session is active, the interface shall show how many requests are left, on the welcome screen and in the workspace.
- *State:* While less than 20% of the token limit is left, the interface shall warn that the demo's AI functions may end before all requests are used.
- *Event:* When an attempt ends, the interface shall update the number without a page reload.
- *Unwanted:* If the allowance is used up, then the system shall start no AI call for this guest, shall say which limit was reached, and shall keep existing content readable.
- *Unwanted:* If a single AI call is too large for the tokens left while the token limit is not reached, then the system shall say that smaller requests may still work, and shall not show the allowance as used up.

**User story:** As a guest, I want my allowance to be spent only on results I asked for, and to see what is left, so that I can plan what to try.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: local tests with stand-ins, `$0`, no paid calls)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Request limit | Positive integer | Set per invitation (`FR-GA-05`) | 30, unchanged |
| Token limit | Positive integer | Set per invitation (`FR-GA-05`) | 200,000, unchanged |
| Warning | Share of the token limit left | Fixed | Below 20% |

**Outputs & state**
- Visible: requests left; a warning when few tokens are left; a notice when the allowance is used up, with the owner's contact address.
- Persisted: for each attempt, its tokens and whether it counted as a request.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: All requests are available for questions
  Given a guest with the default limits and one uploaded document that is ready
  When the guest asks questions that the document answers, one after another
  Then the guest receives 30 answers
  And the 31st question is rejected with 429 GuestQuotaExceeded and makes no AI call

Scenario: A refused answer costs no request
  Given a guest with 10 requests left
  When the guest asks a question that the document does not answer
  Then the answer is refused and 10 requests are left
  And the tokens of the attempt are counted

Scenario: A failed attempt costs no request
  Given a guest with 10 requests left
  When the AI call for a question fails
  Then 10 requests are left

Scenario: The app's own calls cost no request
  Given a guest with 30 requests left
  When a document is uploaded and its guide, emoji and the overview are created
  Then 30 requests are left
  And the tokens of these calls are counted

Scenario: One request left, three questions at once
  Given a guest with 1 request left
  When the guest sends 3 questions at the same moment
  Then at most 1 question reaches the AI model

Scenario: The guest sees what is left
  Given a guest with 30 requests left
  When the guest receives an answer
  Then the workspace shows 29 requests left without a page reload

Scenario: The allowance is used up
  Given a guest whose allowance is used up
  When the guest opens notebooks, sources, chat history and Studio items
  Then everything is readable and no AI call starts
```

**Edge & error cases**
- The same request is sent twice (`request_id` replay) → counted once.
- A Studio item needs several AI calls → one request.
- A question needs a code run or a correction → one request.
- The process stops during an attempt → after the restart, the held request is free again.
- A guest asks only questions that are refused → the token limit ends this.
- An owner account → no counting and no display.

**Measurable criteria**
- Answers after one real upload with default limits: 13 before the change, 30 after it.
- Requests counted for refusals, failures and the app's own calls: 0.

**Deviations from reference:** None.

**Out of scope:** Different prices per action; giving unused requests to another guest.

**Open questions:** None. Decided by the owner on 2026-12-30: uploads and quiz grading use no request; text recognition and transcription are off for guests; the guest sees the requests left and a warning when less than 20% of the token limit is left.
