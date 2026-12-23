# Render (`@everlast-lm/render`)

The isolated `everlast-render` Cloud Run Job (`FR-SI-01`, `NFR-SEC-01`, `NFR-SEC-02`, `D3`). Each execution converts exactly one private object inside a single source namespace:

- `office-to-pdf`: DOCX/PPTX → PDF using headless LibreOffice after OOXML sanitization
- `audio-to-flac`: MP3/WAV/M4A → mono 16 kHz FLAC using `ffmpeg`

It runs in a separate container image and isolated VPC without NAT (Private Google Access only), with no HTTP server, no database access, and no credentials passed in job arguments.

## Purpose and responsibilities

- **Hardened Office normalization:** Strips dangerous parts and active content from DOCX/PPTX archives before LibreOffice reads them (`src/sanitize.ts`), then runs `soffice` with an isolated profile that disables macros, active content, locking and external links.
- **Hardened audio preprocessing:** Runs `ffmpeg` with `-protocol_whitelist file`, a forced demuxer per allowed format (`mp3`, `wav`, `mov` for `m4a`), no video stream (`-vn`), mono `16000` Hz FLAC output, and a hard timeout.
- **Strict request validation:** Accepts only allowlisted `RENDER_*` environment overrides (`parseRenderRequest`), validates UUIDs and numeric storage generations, and ensures `inputObject` and `outputObject` share the exact same `notebooks/<uuid>/(sources|studio)/<uuid>/` namespace.
- **Trace-correlated content-free logging:** Joins the originating worker trace via `TRACEPARENT` without exporting OTel spans. Logs only operation IDs, command, byte counts, exit codes and signals (never converter `stderr` or document names in standard mode; `DEV-10` / `D29` applies only in development full-content mode).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | `.` (`src/main.ts`) for unit/config tests and direct execution. Not imported by other deployment applications; invoked out-of-process as a Cloud Run Job by `apps/worker`. |
| Allowed dependencies | `@everlast-lm/cloud`, `@everlast-lm/telemetry`, and `jsdom` (XML parser with no DTD/external entity resolution). |
| Forbidden dependencies | No database package, no web/API/worker imports, no model SDKs, no network egress beyond Private Google Access to Cloud Storage. |
| Process execution | Uses `execFile` with `shell: false`, fixed temp filenames inside a per-execution `mkdtemp` directory (removed in `finally`), hard timeouts (`180 s` Office, `300 s` audio), and a `200,000,000`-byte output limit. |
| Security invariants | OOXML parts must be allowlisted in `[Content_Types].xml`, reachable from `_rels/.rels` via allowlisted relationship types, and images must pass magic-byte validation. |

## Architecture

| File | Responsibility |
| :--- | :--- |
| [`src/main.ts`](src/main.ts) | Entry point, `parseRenderRequest`, LibreOffice/ffmpeg command builders, `executeRender`, and trace-correlated structured logging |
| [`src/sanitize.ts`](src/sanitize.ts) | Namespace-aware OOXML sanitizer (content-type allowlist, relationship graph rebuild, dangerous part/element removal, image magic-byte check) |
| [`src/zip.ts`](src/zip.ts) | Minimal ZIP reader/writer used by the OOXML sanitizer |
| [`Dockerfile`](Dockerfile) | Multi-stage image bundling `libreoffice-writer-nogui`, `libreoffice-impress-nogui`, `ffmpeg`, `fonts-dejavu-core` and runtime deps as user `node` |

## Runtime inputs

| Variable | Description |
| :--- | :--- |
| `RENDER_COMMAND` | `office-to-pdf` or `audio-to-flac` |
| `RENDER_OPERATION_ID` | UUID identifying the operation |
| `RENDER_INPUT_OBJECT` / `RENDER_OUTPUT_OBJECT` | Private object paths inside the same notebook/source or notebook/studio namespace |
| `RENDER_INPUT_GENERATION` | Numeric object generation (1–30 digits) |
| `RENDER_INPUT_FORMAT` | `docx` / `pptx` for `office-to-pdf`; `mp3` / `wav` / `m4a` for `audio-to-flac` |
| `TRACEPARENT` | Optional W3C traceparent passed by the worker for log correlation |

## Build, run and test

From the repository root:

```sh
pnpm --filter @everlast-lm/render typecheck
pnpm test:unit
```

Production image (built from the repository root):

```sh
docker build -f apps/render/Dockerfile -t everlast-render .
```

Tests live under [`test/`](test/) and verify request validation, OOXML sanitization, failure-log redaction, and trace-log correlation.

## Related documents

- [Worker service](../worker/README.md)
- [Development content mode (`D29`)](../../docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15)
- [Infrastructure guide](../../infra/README.md)
