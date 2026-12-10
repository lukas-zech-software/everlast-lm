# Web UI Contract: Sources, Inspector & Grounded Chat (Package 4.5.2)

**SRS IDs**: `FR-PL-02`, `FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01`, `FR-WM-07` | **Plan**: [../plan.md](../plan.md)

## Security & Client Boundaries

- Workspace production dependency: `@everlast-lm/contracts` only (`browser-safe` + `contracts-only`).
- `fetch` calls: `apps/web/src/lib/api/client.ts` only (ESLint `no-restricted-globals`).
- `apps/web/src/proxy.ts` CSP `connect-src`: `'self' <API_BASE_URL origin> https://storage.googleapis.com <Identity Platform hosts>` so signed GCS V4 and local `PUT` uploads succeed without relaxing `script-src`/`style-src` nonces.

## Sources Panel & Add Sources Modal (`FR-SI-01`, `FR-SI-03`, `FR-WM-07`)

| Test ID / Selector | Behaviour |
| :- | :- |
| `sources-quota-counter` | `"<used> / <limit> sources"` (plus `"50 / 50 sources used"` semantics) |
| `add-sources-button` | `"+ Add source"` button in Sources header; `disabled` when `sources_used >= source_limit` |
| `add-sources-modal` / `close-add-sources` | Dropzone (`Upload files: PDF, .txt, Markdown`, disabled at limit), file `<input type="file" multiple>`, `"Copied text"` chip (`add-sources-copied-chip`), textarea (`copied-text-input`) + `"Insert"` (`copied-text-insert`) |
| `select-all-sources` | Master checkbox: checked / indeterminate (`aria-checked="mixed"` / `.indeterminate`) / unchecked |
| `source-row` (`data-source-id`) | Per-source checkbox (`source-checkbox`, disabled unless `Ready`), `SourceStatusBadge` (`assertNever` over `SourceStatus` & `SourceMediaType`), clickable title (`source-title`), dismiss error button (`dismiss-source-error`) for `Failed` rows |

- Newly transitioning `Ready` sources auto-select into `activeSourceIds` in the current session only.

## Source Inspector (`FR-SI-04`, `FR-UI-01`)

| Test ID / Selector | Behaviour |
| :- | :- |
| `source-inspector` | Replaces source list inside Left Panel; widens Left Panel while open; close button `close-inspector` returns to source list |
| `inspector-title` | Displays inspected source title |
| `[data-chunk-id="<id>"]` | Chunk passage span inside windowed page view; active cited chunk gets `.highlighted` / `data-highlighted="true"` and scrolls deterministically into viewport (`<= 300 ms`) |
| `inspector-pages-window` | Virtualized/windowed rendering around active page range so `400,000`-word sources jump to late chunks (e.g. `chk_1500`) without tab freeze |

## Grounded Chat Panel & Citations (`FR-GC-01..03`, `FR-GC-06`, `FR-UI-01`)

| Test ID / Selector | Behaviour |
| :- | :- |
| `chat-messages` | Chronological turns; user messages and assistant markdown with inline `[n]` citation badges; deleted-source turns display unavailable placeholder without leaking text |
| `chat-status` | Live phase indicator (`Retrieving`, `Generating`, `Verifying`) while streaming |
| `chat-active-sources-pill` | `"<n> sources"` badge in prompt bar; updates in `<= 50 ms` on checkbox toggle |
| `chat-input` / `chat-send` | Prompt textarea + Send button; `chat-send` disabled while initial sources/history are loading (`GC-E08`), while `activeSourceIds.length === 0` (shows `"Select at least one source"`), or while a turn is streaming |
| `citation-badge` (`data-badge-number`, `data-chunk-id`) | Inline `[n]`; `> 3` badges on a sentence collapse after 3 with expandable `+N` button (`citation-expand`); hover/focus shows `citation-popover` (`<= 300 ms`, flipped inside viewport) with `source_title` + verbatim `snippet` (or `"Source deleted"` with click disabled); click opens Source Inspector (un-collapsing Left Panel or switching to Sources tab on `< 1024 px`) without losing chat draft or scroll |
| `chat-search-input` / `chat-search-results` | Header search input; lists matches (`chat-search-hit`), click scrolls to message & highlights; empty match shows `"No messages found"` |
| `clear-chat-button` | Opens `confirm-dialog`; confirming aborts active stream and clears thread while leaving sources untouched |
