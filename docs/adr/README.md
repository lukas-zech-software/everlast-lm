# Architecture Decision Records

This folder keeps long-form Architecture Decision Records (ADRs) as a historical log. Each ADR documents the context,
the options considered and the reasoning behind one significant decision.

**Authority.** ADRs do not add a fifth source-of-truth tier. The binding summary of every accepted ADR is a `Dn` entry in
[`solution-architecture.md`](../solution-architecture.md#decisions) (Constitution I, tier 4), and the requirements it serves
are SRS IDs with FR cards (tiers 2–3). If an ADR and its `Dn` entry disagree, the `Dn` entry wins.

**Rules.**
- File name: `ADR-<NNN>-<short-kebab-title>.md`. Numbers are never reused or renumbered.
- Keep the body as accepted. Later corrections go into a dated adoption record at the end of the ADR and into the `Dn`
  entry. A changed decision gets a new ADR that marks the old one `Superseded by ADR-<NNN>`.
- Status values: `Proposed`, `Accepted`, `Superseded by ADR-<NNN>`, `Rejected`.

| ADR | Title | Status | Decision | Requirements |
| :- | :- | :- | :- | :- |
| [ADR-001](ADR-001-observability-architecture-nestjs-cloud-run.md) | Idiomatic Observability Architecture for NestJS & GenAI on Google Cloud Run | Accepted (2026-12-14) | [`D28`](../solution-architecture.md#d28--observability-architecture-opentelemetry-sidecar-2026-12-14) | `NFR-OBS-01..05`, [Package 4.5.7](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md) |
