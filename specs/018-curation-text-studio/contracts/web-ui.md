# Web UI Contract: Curation & Text Studio (Package 4.5.3)

**SRS IDs**: `FR-PL-02`, `FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `FR-NM-01..04`, `FR-ST-10`, `FR-ST-11` | **Plan**: [../plan.md](../plan.md)

The frontend depends only on `@everlast-lm/contracts`; every API call goes through `apps/web/src/lib/api/client.ts`.
Components take contract-typed props, display scalars through typed formatters and switch exhaustively over
unions (`assertNever`). Stable `data-testid` selectors below are the contract for Playwright and component tests;
the implementation may add more and must record changes here.

## Home (`features/home`)

| Element | Selector | Behaviour |
| :- | :- | :- |
| View toggle | `view-grid`, `view-list` | switches immediately; persisted in `localStorage` (`everlast.home.view`) |
| Sort select | `home-sort` | `recent` \| `title_asc` \| `created_desc`; persisted (`everlast.home.sort`); hidden/disabled with 0 notebooks |
| Card / row | `notebook-card` / `notebook-row` | icon, title, formatted date, `card-sources` `"<n> sources"` (`"1 source"`), pin badge; one component with a `layout` prop |
| Pin toggle | `notebook-pin` | pinned first regardless of sort; server-persisted per user |
| Icon button | `notebook-icon` | opens `emoji-picker` (card and workspace header) |
| Empty state | `home-empty` | `"Create your first notebook"` |

## Settings & theme (`features/preferences`, `app/layout.tsx`)

- `settings-menu` in the header: `theme-light`, `theme-dark`, `theme-system`, `output-language` (40 tags),
  `input-language` (`auto` + tags); the workspace header adds `notebook-output-language` (empty = user default /
  browser locale, `effective_output_language` as its title) next to `settings-menu`.
- Before first paint, a nonce-carrying inline script sets `<html data-theme>` from `localStorage`
  (`everlast.theme`); `system` follows `prefers-color-scheme`; the server value replaces it once loaded.

## Sources & Source Guide (`features/sources`)

| Element | Selector | Behaviour |
| :- | :- | :- |
| Guide card | `source-guide` (collapsible, `source-guide-toggle`) | above the inspector text; states `source-guide-pending`, `source-guide-failed` (text still readable) |
| Summary / topics | `source-guide-summary`, `topic-chip` | chip click sends a grounded turn (`Explain “<topic>” using only the selected sources …`, the chat draft is kept), or shows `select-sources-prompt` if the source is not selected; the prompt offers `select-inspected-source` because the source list is hidden behind the inspector |
| Admission limit | `source-guide-limited` | shown on `429 GuideAdmissionLimited` |

## Chat (`features/chat`)

| Element | Selector | Behaviour |
| :- | :- | :- |
| Overview hero | `notebook-overview`, `starter-prompt` (3–5), `overview-pending` | shown in the empty chat for the current selection only; hidden immediately on scope change (`overview-pending` until the new result); `"Add a source to get started"` (`overview-empty`) for empty scope, no request; a starter prompt sends a turn without touching the draft |
| Follow-ups | `follow-up-chip` (0–3) | for the latest `answer` message, above the input after completion; hidden while streaming and after scope change; a failed request shows nothing |
| Configure | `configure-chat` → `chat-config-dialog`, `style-*`, `length-*`, `custom-instructions` (`custom-instructions-counter` `"n / 5000"`), `chat-config-save`, `chat-config-cancel`, `chat-config-indicator` (`"<Style> · <Length>"`, only when not default) | 5,000 accepted / 5,001 rejected (save disabled); empty Custom rejected; a failed save keeps the dialog |
| Toolbar | `save-to-note`, `copy-answer` (`copy-with-citations` default, `copy-without-citations`), `rate-up`, `rate-down` | toast `"Copied to clipboard"`, `"Saved to notes"`; save disabled while pending; with citations keeps `[n]` and appends `Sources:` lines (`[n] Title · p. N`), without strips the markers |
| Feedback | `feedback-popover`, `feedback-category-*`, `feedback-comment`, `feedback-submit` | active thumb stays highlighted; clicking it again clears |

## Right Panel: Notes (`features/notes`) and Studio (`features/studio`)

| Element | Selector | Behaviour |
| :- | :- | :- |
| Add note | `add-note` | creates `New note`, opens `note-editor`, focuses content |
| Editor | `note-title`, `note-content`, `note-toolbar`, `note-save-status` (`saving` / `saved` / `error` / `offline-draft`) | debounced auto-save `≤ 1.0 s`; flush on close; local draft recovery |
| List | `note-item`, `note-select` (checkbox), `note-delete` (confirm) | ordered by `display_order` |
| Saved response | `saved-response-note` (read-only, working `citation-badge`), `convert-to-editable` | |
| Convert | `convert-to-source`, `convert-selected-to-source`, `convert-all-to-source` | disabled with tooltip `"Source limit reached"` at `N_max`, disabled for empty content |
| Assistant bar | `note-assistant-bar`, `assistant-summarize`, `assistant-outline`, `assistant-related`, `assistant-critique` | labels disclose the source snapshot; result appears as a chat message; Related/Critique prompt `select-sources-prompt` with 0 selected sources |
| Report tiles | `report-briefing_doc`, `report-study_guide`, `report-faq`, `report-timeline`, `create-report` | disabled when 0 sources selected |
| Create report modal | `create-report` → `report-modal`, `modal-report-<subtype>` (4 standard formats), `report-suggestion` (3–4), `suggestion-edit`, `custom-report-prompt`, `generate-report`, `suggestions-loading`, `suggestions-unavailable` | standard/custom stay usable while suggestions load (re-requested at the poll interval) or are unavailable; a suggestion generates `dynamic` with its template, an edited template generates `dynamic`, a typed prompt `custom`; Generate needs `1–5,000` characters after trimming |
| Artifact list | `studio-artifact` + `artifact-status-badge` | `"Generating <title>..."` row while `Queued`/`Running`; polled |
| Viewer | `report-viewer`, `report-copy`, `report-delete` (confirm), `report-convert-to-source`, `report-retry` (Failed) | Markdown with working citation badges |
