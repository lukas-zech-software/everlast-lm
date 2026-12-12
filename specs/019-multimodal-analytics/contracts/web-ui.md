# Web UI Contract: Multimodal Ingestion & Analytics (Package 4.5.4)

**SRS IDs**: `FR-PL-02`, `FR-SI-01` (Subset B), `FR-SI-04`, `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18` | **Plan**: [../plan.md](../plan.md)

The frontend (`apps/web`) keeps `@everlast-lm/contracts` as its sole workspace production dependency; every API `fetch` lives in `apps/web/src/lib/api/client.ts` (including helpers for chart image URLs/auth fetch, table `.csv`/`.xlsx` blob download, and Drive start-ticket redirect URLs). Components receive contract-typed props, format scalars via typed helpers, and switch over unions with `assertNever`.

## Sources Dialog, Management & Inspector (`features/sources/`)

| Element | Selector (`data-testid`) | Behaviour |
| :- | :- | :- |
| Add Sources modal | `add-sources-dialog`, `tab-upload`, `tab-website`, `tab-youtube`, `tab-drive`, `tab-copied-text` | File upload accepts `.pdf`, `.txt`, `.md`, `.docx`, `.pptx`, `.mp3`, `.wav`, `.m4a`; Website/Video URL inputs; Drive link + `"Connect Google Drive"` (redirects to API `start_url`) + `"Choose from Google Drive"` Picker when configured |
| Source menu (`⋮`) | `source-menu-trigger`, `source-action-rename`, `source-action-delete`, `source-action-resync` | Rename input (`1–200` code points, trimmed); delete confirmation dialog; Re-sync button on `web` and `drive` sources (`"Syncing..."` indicator, `"Sync already in progress"` / error toast) |
| Inspector media & transcript | `inspector-audio-player`, `inspector-video-player`, `inspector-youtube-link`, `transcript-segment`, `transcript-timestamp` | Displays `display_time` (`mm:ss`), highlights and scrolls to cited segment, seeks player to `start_ms` on citation click (or `#t=` on link) |
| Format badges/icons | `source-type-icon` | Distinct icons for PDF, text, Office doc/slides, web, video, audio, note |

## Grounded Chat: Code Execution & Charts (`features/chat/`)

| Element | Selector (`data-testid`) | Behaviour |
| :- | :- | :- |
| Running status | `chat-status` | Shows `"Running code…"` during `CodeGenerating`/`SandboxRunning` (not counted as TTFT) |
| Execution container | `code-execution`, `computed-label`, `computed-chart`, `chart-download`, `chart-unavailable` | Renders exact `repr()` values with `Computed` pill; embeds authorized chart URL (`<img>`) or `chart-unavailable` placeholder after `410` invalidation; download button |
| Inspect code drawer | `code-drawer`, `code-drawer-toggle`, `code-attempt`, `code-published`, `code-unpublished`, `code-source`, `code-stdout`, `code-stderr` | Collapsible `"View executed code"` showing attempts 1..2 in execution order, explicitly marking the final attempt and published outputs |

## Studio Panel: Mindmaps & Data Tables (`features/studio/`)

| Element | Selector (`data-testid`) | Behaviour |
| :- | :- | :- |
| Studio generator tiles | `studio-tile-mindmap`, `studio-tile-data_table`, `data-table-modal`, `data-table-prompt`, `data-table-generate` | Disabled when `|S_aktiv| = 0`; optional Data Table focus prompt (`0–2,000` code points, rejected if over limit) + schema presets |
| Mindmap viewer | `studio-mindmap-viewer`, `mindmap-toolbar`, `mindmap-zoom-in`, `mindmap-zoom-out`, `mindmap-fit`, `mindmap-export-svg`, `mindmap-export-png`, `studio-ai-generated-badge`, `mindmap-insufficient-evidence-note`, `mindmap-canvas`, `mindmap-node`, `mindmap-node-body`, `mindmap-node-label`, `mindmap-node-toggle` | Pan/zoom/fit SVG canvas (`>= 30 fps` / `<= 33.3 ms` P95 up to 120 nodes); depth 2 initially expanded; `>`/`<` toggles branch; clicking `mindmap-node-body` sends server-verified drilldown or displays `select-sources-prompt` if supporting sources are deselected; SVG & `2x` Canvas PNG export |
| Data Table viewer | `studio-table-viewer`, `studio-data-table`, `table-sort-column`, `table-row`, `table-row-item`, `table-cell-supported`, `table-cell-missing`, `table-cell-conflict`, `table-conflict-value`, `table-conflict-badge`, `table-citation-badge`, `table-export-csv`, `table-export-xlsx`, `studio-table-ai-label` | Sortable columns preserving all rows (`ordered_row_ids`); cell citation badges opening Inspector; `"N/A (Not in sources)"` for missing cells; `[Conflict]` badge with all alternatives and individual citations; CSV & XLSX download |
