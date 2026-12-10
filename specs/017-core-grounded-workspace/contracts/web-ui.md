# Web UI Contract: Sources, Inspector & Grounded Chat (Package 4.5.2)

**SRS IDs**: `FR-PL-02`, `FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01`, `FR-WM-07` | **Plan**: [../plan.md](../plan.md)

## Security & Client Boundaries

- Workspace production dependency: `@everlast-lm/contracts` only (`browser-safe` + `contracts-only`).
- `fetch` calls: `apps/web/src/lib/api/client.ts` only (ESLint `no-restricted-globals`).
- `apps/web/src/proxy.ts` CSP `connect-src`: `'self' <API_BASE_URL origin> https://storage.googleapis.com <Identity Platform hosts>` so signed GCS V4 and local `PUT` uploads succeed without relaxing `script-src`/`style-src` nonces.

## Sources Panel & Add Sources Modal (`FR-SI-01`, `FR-SI-03`, `FR-WM-07`)

| Test ID / Selector | Behaviour |
| :- | :- |
| `source-quota` | `"<used> / <limit> sources"` |
| `add-source` | `"+ Add source"` button in Sources header; `disabled` when `sources_used >= source_limit` |
| `add-sources-modal` / `close-add-sources` | Dropzone (`Upload files: PDF, .txt, Markdown`, disabled at limit), file `<input type="file" multiple>`, `"Copied text"` chip (`copied-text`), textarea (`paste-text`) + `"Insert"` (`insert-text`) |
| `select-all` | Master checkbox: checked / indeterminate (`aria-checked="mixed"` / `.indeterminate`) / unchecked |
| `source-row` (`data-source-id`) | Per-source checkbox (`source-checkbox`, disabled unless `Ready`), `SourceStatusBadge` (`assertNever` over `SourceStatus` & `SourceMediaType`), clickable title (`source-title`), dismiss error button (`dismiss-source-error`) for `Failed` rows |

- Newly transitioning `Ready` sources auto-select into `activeSourceIds` in the current session only.

## Source Inspector (`FR-SI-04`, `FR-UI-01`)

| Test ID / Selector | Behaviour |
| :- | :- |
| `source-inspector` (`data-source-id`, `data-highlight`) | Replaces source list inside Left Panel; widens Left Panel while open; close button `inspector-close` returns to source list |
| `inspector-title` | Displays inspected source title |
| `[data-chunk-id="<id>"]` | Chunk passage span inside `inspector-scroll`; active cited chunk sets `data-highlight="true"` and scrolls deterministically into viewport (`<= 300 ms`) |
| `inspector-scroll` (`<section data-page>`) | Virtualized/windowed page rendering around active page range (`WINDOW_RADIUS`) so `400,000`-word sources jump to late chunks (e.g. `chk_1500`) without tab freeze |

## Grounded Chat Panel & Citations (`FR-GC-01..03`, `FR-GC-06`, `FR-UI-01`)

| Test ID / Selector | Behaviour |
| :- | :- |
| `chat-messages` (`message-user`, `message-assistant`) | Chronological turns; user messages and assistant markdown with inline `[n]` citation badges; deleted-source turns display unavailable placeholder without leaking text |
| `chat-status` | Live phase indicator (`Retrieving`, `Generating`, `Verifying`) while streaming |
| `sources-pill` | `"<n> sources"` badge in prompt bar; updates in `<= 50 ms` on checkbox toggle |
| `chat-input` / `send` / `select-sources-prompt` | Prompt textarea + Send button; `send` disabled while initial sources/history are loading (`GC-E08`), while `activeSourceIds.length === 0` (shows `"Select at least one source"` in `select-sources-prompt`), or while a turn is streaming |
| `citation-badge` (`data-badge-number`, `data-chunk-id`) | Inline `[n]`; `> 3` badges on a sentence collapse after 3 with expandable `+N` button (`citation-expand`); hover/focus shows `citation-popover` (`<= 300 ms`, flipped inside viewport) with `source_title` + verbatim `snippet` (or `"Source deleted"` with click disabled); click opens Source Inspector (un-collapsing Left Panel or switching to Sources tab on `< 1024 px`) without losing chat draft or scroll |
| `chat-search` / `search-hit` / `no-search-results` | Header search input; lists matching hits (`search-hit`), click scrolls to message & highlights; empty match shows `"No messages found"` (`no-search-results`) |
| `clear-chat` | Opens `confirm-dialog`; confirming aborts active stream and clears thread while leaving sources untouched |
