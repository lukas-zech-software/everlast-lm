# Feature Specification: Fair Guest Allowance (Package 4.7.1)

**Feature Branch**: `027-fair-guest-allowance`
**Created**: 2026-12-30
**Status**: Draft
**Package Source**: `spec/requirements/v4.7/package_4_7_1_fair_guest_allowance.md`
**SRS IDs in Scope**: `FR-GA-07`, `FR-GA-05` (amended 2026-12-30); affected: `FR-GA-06`, `FR-GC-01`, `FR-SI-01`, `NFR-SEC-02`, `C-03` (unchanged)
**Release & Gate**: `v4.7` (`Gate v4.7`)
**Input**: User description: "Make the allowance fair. Only what a guest starts and receives uses a request. Refusals, failed calls and the app's own calls use none, but their tokens count. The token limit stays a hard cap for every AI call. Guests see what is left."

## Source Traceability & Package Scope *(mandatory)*

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-GA-07` | Fair Guest Allowance | [`package_4_7_1_fair_guest_allowance.md#fr-ga-07--fair-guest-allowance`](../../spec/requirements/v4.7/package_4_7_1_fair_guest_allowance.md#fr-ga-07--fair-guest-allowance) | `D36` |
| `FR-GA-05` | Strict Per-Guest LLM & Resource Usage Quotas (amendment) | [`package_4_5_8_guest_invitation_access.md#fr-ga-05--strict-per-guest-llm--resource-usage-quotas`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-05--strict-per-guest-llm--resource-usage-quotas) | `D24`, `D32`, `D36` |

- **Within-Release Prerequisites (`spec/requirements/README.md`)**: Package 4.5.8 and `Gate v4.6`. The release order in the constitution must include `v4.7` before implementation starts.
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Guests are isolated owners of their own workspace. Roles do not change.
- **Data Residency (`D3`)**: `europe-west4`; no new exception.
- **Upstream Flow-Back Status (`CC-01`)**: The answers of 2026-12-30 are in the FR cards, the SRS and `D36`.

## Clarifications

### Session 2026-12-30

- Q: What uses up a request? → A: Only finished results: an answered question, a Studio item or a note action. Uploads and quiz grading use none; their tokens count (`FR-GA-07`).
- Q: How are reading scanned pages and transcribing recordings limited for guests? → A: Both are turned off for guests. They are billed by page and by minute, so the token limit does not cover them (`FR-GA-05`).
- Q: What does the guest see? → A: The requests left, and a warning when less than 20% of the token limit is left (`FR-GA-07`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Requests are spent on results the guest asked for (Priority: P1)

**SRS IDs**: `FR-GA-07`, `FR-GC-01`, `FR-SI-01`
**Actors**: Invited guest

A guest uploads a document and asks questions. Each answer uses one request. Creating the guide, the overview and the follow-up suggestions uses none, and neither does a refusal or an error.

**Why this priority**: Today a guest with 30 requests gets 13 answers after one upload. This is the reason for the release.

**Independent Test**: With the default limits, upload one document through the real import and ask answerable questions until the first rejection. Count the answers: 13 before the change, 30 after it.

**Acceptance Scenarios**:

1. **Given** a guest with the default limits and one uploaded document that is ready, **When** the guest asks answerable questions one after another, **Then** 30 are answered, and the 31st is rejected with `GuestQuotaExceeded` without an AI call (`FR-GA-07`).
2. **Given** 10 requests left, **When** a question is refused because the sources do not answer it, **Then** 10 requests are left and the tokens used are counted (`FR-GA-07`).
3. **Given** 10 requests left, **When** an attempt fails or the guest cancels it, **Then** 10 requests are left, and the tokens of calls already sent are counted (`FR-GA-07`, `FR-GA-05`).
4. **Given** 10 requests left, **When** a Studio item that needs several AI calls is finished, **Then** 9 requests are left (`FR-GA-07`).
5. **Given** 30 requests left, **When** the app creates guide, emoji, overview, report suggestions and follow-up suggestions, **Then** 30 requests are left and their tokens are counted (`FR-GA-07`).

---

### User Story 2 - The cost limit always holds (Priority: P1)

**SRS IDs**: `FR-GA-05`, `NFR-SEC-02`
**Actors**: Owner, who pays for AI use

However a guest uses the app, the AI use of this guest stays within the token limit. This includes refusals, the app's own calls and calls at the same moment.

**Why this priority**: Fewer things now use a request, so the token limit alone protects the bill. A test showed that ten simultaneous calls used 6,000 tokens of a limit of 1,000.

**Independent Test**: Start more simultaneous calls than the limit allows, from the API and the worker, and compare the tokens used with the limit.

**Acceptance Scenarios**:

1. **Given** a token limit that fits one more call, **When** ten calls start at the same moment, **Then** at most one is sent and the tokens used never exceed the limit (`FR-GA-05`).
2. **Given** 1 request left, **When** three questions arrive at the same moment, **Then** at most one reaches the AI model (`FR-GA-05`, `FR-GA-07`).
3. **Given** a call whose largest possible use does not fit into the tokens left, **When** it is about to start, **Then** it is not sent (`FR-GA-05`).
4. **Given** any guest, **When** the guest adds a scanned PDF, a recording or a video without captions, **Then** neither text recognition nor transcription starts, and the guest is told that demo accounts need documents with text (`FR-GA-05`).
5. **Given** an owner account, **When** it uses any function, **Then** nothing is counted or limited by the guest rules (`FR-GA-05`).

---

### User Story 3 - The guest sees what is left (Priority: P2)

**SRS IDs**: `FR-GA-07`, `FR-GA-06`
**Actors**: Invited guest

The welcome screen states how many requests the guest has and what uses one. In the workspace, the number left is always visible next to the remaining time.

**Why this priority**: Without the number, the limit still comes as a surprise.

**Independent Test**: Accept the welcome screen, receive an answer, and compare the number shown with the server's number.

**Acceptance Scenarios**:

1. **Given** a new guest, **When** the welcome screen opens, **Then** it shows the number of requests and explains what uses one (`FR-GA-07`).
2. **Given** 30 requests left, **When** the guest receives an answer, **Then** the workspace shows 29 without a page reload (`FR-GA-07`).
3. **Given** less than 20% of the token limit is left, **When** the guest is in the workspace, **Then** a warning says that the demo's AI functions may end before all requests are used (`FR-GA-07`).
4. **Given** the allowance is used up, **When** the guest opens notebooks, sources, chat history, notes and Studio items, **Then** everything is readable, a notice names the limit that was reached and the owner's contact address, and no AI call starts (`FR-GA-06`, `FR-GA-07`).

### Edge Cases *(mandatory)*

- **Same request sent twice (`FR-GC-01`, `C-03`)**: It is counted once, and the published result is returned.
- **Process stops during an attempt (`FR-GA-05`)**: After the restart the held request is free. Tokens held for calls that may have been sent stay counted.
- **Provider reports no usage (`FR-GA-05`)**: The input and the whole output limit of the call are counted, because a stopped call may still be billed.
- **Google rejects a call with an error (`FR-GA-05`)**: It counts 0 tokens, because Google does not charge for such calls.
- **Answer finished, connection lost (`FR-GA-07`)**: The answer is stored and counts. The guest finds it in the chat history.
- **Only refused questions (`FR-GA-05`)**: The token limit ends this.
- **Token limit reached first (`FR-GA-07`)**: The notice says so, although requests are left.
- **Only one call is too large (`FR-GA-05`)**: The guest is told that smaller requests may still work, and the allowance is not shown as used up. A Source Guide that did not fit is tried again when the source is opened.
- **Source or notebook deleted (`FR-GA-05`)**: Used requests and tokens are not given back.
- **Source deleted during generation (`C-02`, `C-03`)**: Nothing is published, so no request counts. The tokens count.
- **PDF with text pages and scanned pages (`FR-GA-05`)**: The text pages are imported. Pages without text are left out, as empty pages are today.
- **PDF without any text (`FR-GA-05`)**: The import fails with a clear message and frees the source slot under the existing rules.
- **Video link with captions (`FR-SI-01`)**: It works as before, because reading captions makes no paid call.
- **Session expired (`FR-GA-02`)**: No call starts, as today.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (`FR-GA-07`)**: *(Event-driven)* When a guest receives an answered question, a finished Studio item or a finished note action, the system MUST count exactly one request, however many AI calls were needed.
- **FR-002 (`FR-GA-07`)**: *(Unwanted)* If an attempt ends in a refusal, an error or a cancellation, then the system MUST count no request.
- **FR-003 (`FR-GA-07`)**: *(Ubiquitous)* The system MUST count no request for its own calls: Source Guide, topic emoji, notebook overview, report suggestions and follow-up suggestions.
- **FR-004 (`FR-GA-07`)**: *(Ubiquitous)* Preparing an upload and grading a quiz answer MUST count no request.
- **FR-005 (`FR-GA-05`)**: *(Ubiquitous)* The system MUST count the tokens of every AI call for a guest, including refused, failed, cancelled and own calls and the embedding of questions and sources.
- **FR-006 (`FR-GA-05`)**: *(Event-driven)* Before an AI call starts, the system MUST atomically reserve the largest number of tokens it can use, and afterwards replace it with the reported number.
- **FR-007 (`FR-GA-05`)**: *(Ubiquitous)* Tokens used plus tokens reserved MUST never exceed the token limit, also with simultaneous calls from the API and the worker.
- **FR-008 (`FR-GA-05`)**: *(Unwanted)* If the largest possible use of a call does not fit into the tokens left, then the system MUST NOT start it. If fewer tokens are left than four times the output limit per call (8,192 with the defaults), but at most 5% of the token limit, the token limit MUST count as reached. A call that does not fit while the limit is not reached MUST be reported as too large, not as a reached limit, and MUST leave nothing marked as failed for good that can be tried again.
- **FR-009 (`FR-GA-05`)**: *(Unwanted)* If a call was sent and no usage is reported, then the system MUST count its input (exact if known, otherwise estimated) and its whole output limit. If the provider rejected the call with an error status, it MUST count nothing.
- **FR-010 (`FR-GA-07`)**: *(State-driven)* While an attempt that can become a counted request is running, the system MUST hold one request for it, and requests used plus held MUST never exceed the request limit.
- **FR-011 (`FR-GA-05`)**: *(Unwanted)* If either limit is reached, then the system MUST start no AI call for this guest and MUST keep existing content readable.
- **FR-012 (`FR-GA-05`)**: *(Ubiquitous)* The system MUST NOT start text recognition or transcription for a guest, on any import path. It MUST reject recordings before storing them, and MUST tell the guest that demo accounts need documents with text.
- **FR-013 (`FR-GA-07`)**: *(State-driven)* While a guest session is active, the interface MUST show the requests left on the welcome screen and in the workspace, and MUST update the number after each attempt without a page reload. While less than 20% of the token limit is left, it MUST also show a warning.
- **FR-014 (`FR-GA-07`, `FR-GA-06`)**: *(Event-driven)* When the allowance is used up, the interface MUST name the limit that was reached and the owner's contact address.
- **FR-015 (`FR-GA-05`)**: *(Ubiquitous)* Owner accounts MUST NOT be counted or limited by these rules and MUST NOT see the display.
- **FR-016 (`FR-GA-05`)**: *(Ubiquitous)* The default limits stay at 30 requests, 200,000 tokens and 2,048 output tokens per call.

### Key Entities *(include if feature involves data)*

- **Guest allowance (`FR-GA-05`)**: One per guest: both limits, requests used and held, tokens used and reserved.
- **Reservation (`FR-GA-05`, `FR-GA-07`)**: One per AI operation: function, tokens reserved, tokens used, and whether it counted as a request. It contains no content.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-GA-07`, `Gate v4.7` #1)**: With default limits and one real upload, a guest receives 30 answers. Before the change it was 13.
- **SC-002 (`FR-GA-07`, `Gate v4.7` #1)**: Refusals, failures and the app's own calls use 0 requests in all tests.
- **SC-003 (`FR-GA-05`, `Gate v4.7` #2)**: In tests with simultaneous calls, neither limit is exceeded in any run.
- **SC-004 (`FR-GA-05`, `Gate v4.7` #3)**: With the allowance used up, 0 AI calls start and all existing content opens. For guests, 0 text recognition and transcription calls start at any time.
- **SC-005 (`FR-GA-07`)**: The number shown matches the server's number after every attempt in the interface tests.
- **SC-006 (`Gate v4.7` #4)**: The existing automated suites pass, and owner accounts behave as before.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**: All tests run locally with stand-ins for the AI services and cost nothing (`D24`). The stand-ins report realistic token numbers, so that SC-001 also shows whether 30 answers fit into the token limit. The baseline of 13 was measured on 2026-12-30.
- **Existing guests**: No guest has been invited yet, so no used allowance has to be converted.
- **Changed decision**: On 2026-12-21, guests were given the full feature set. Text recognition and transcription are now the exception.
- **Consequence of the strict limit**: A guest can be stopped slightly below the token limit, because the next call might not fit.
- **Out of Scope / Deferred**: Deployment, invitations, top-ups, prices, and labels for guest usage in the pricing report.

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: `FR-GA-05`, `FR-GA-07`. `C-01..C-03`, access checks, publication, cancellation and the restart rule (`D16`) keep their behaviour. Counting a request must agree with publishing the result.
- **Review relevance**: R1 (API and worker share the allowance), R2 (each service decides whether a result counts) and R3 (shared packages use the allowance only through its public port). See `docs/agent-architecture-guardrails.md`.
- **Unresolved ownership questions**: None.
