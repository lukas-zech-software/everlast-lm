# Research (4.5.5)

## R1 Endpoint shape (`FR-PL-01`, `FR-PL-03`)
- **Decision**: extend `CreateStudioArtifactBodySchema` with five variants; add sub-resources under `.../studio/artifacts/:artifactId/`.
- **Rationale**: same lifecycle routes for all `C-03` kinds; typed client and type proofs cover them automatically.
- **Rejected**: a separate active-learning controller tree with its own artifact CRUD.

## R2 Model wiring (`NFR-SEC-01`, `D23`)
- **Decision**: one DI token `LEARNING_STUDIO_MODELS` (five model clients) and one `QUIZ_GRADER` (`StructuredGenerator | null`), Vertex by default, `503`/job failure when unconfigured, test overrides.
- **Rationale**: the registry silently falls back to deterministic doubles when a model is omitted; production must never do that.

## R3 "Explain" (`FR-ST-13/14`, `FR-GC-01`, `D13`)
- **Decision**: reuse `ChatService.runPreparedTurn`, as mindmap drilldown does; guard with `verifyExplainSupportingSources` before building the prompt.
- **Rejected**: porting the v4.0 port/answer adapter (duplicates chat verification).

## R4 Baseline migration (`DEV-08`)
- **Decision**: `0001_baseline.sql` is a cleaned schema-only dump of a database built by the 17 migrations; equivalence is verified by diffing schema dumps of both databases.
- **Rationale**: one readable file without add-then-drop churn. The runner is unchanged.
- **Rejected**: concatenating the files.

## R5 `dev` definition (`FR-PL-01/02`, `D26`)
- **Decision**: in the `compute` module point `api` at `api_image` without `SERVICE_ROLE`, add a `web` service (`web_image`, min 0, logs-only service account), deterministic `run.app` URLs derived from the project number, and delegated Drive secret/IAM in `storage_secrets`/`iam_identity`.
- **Rationale**: card package duties and design §7.7.

## R6 Judged CI job and live runner (`Gate v4.5`, `D24`, `D27`)
- **Decision**: restore the job from `v4.0-legacy` CI on the ported runner; latency checks are plain client timing, `N >= 5`, P95.
- **Rejected**: any signed or calibrated measurement tooling (`D27`).

## R7 Exports (`FR-ST-16/17`)
- **Decision**: port `slide-export`, `infographic-export` and `ooxml-zip` from `v4.0-legacy`; builders already live in contracts. PNG is rasterised in the browser.

## R8 Tests tied to old migration files (`CC-02`, `DEV-08`)
- **Decision**: in `workspace`, `v2-schema`, `note-sources`, `source-sync-foundation` and `code-execution` integration tests, keep every schema and behaviour assertion; replace file-order and upgrade-path assertions with baseline assertions.
- **Rationale**: the card requires one baseline, so upgrade paths between pre-release files no longer exist.
