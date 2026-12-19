# Everlast LM

Everlast LM turns selected sources into a research notebook. Ask a question, follow a citation to the original passage, then turn the evidence into a mind map or quiz.

**Demo access.** The application is private. Document processing and model calls incur usage-based cloud costs.

[Watch the walkthrough](https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough) · [Engineering](https://lukas-zech-software.github.io/everlast-lm/engineering/) · [Journal](https://lukas-zech-software.github.io/everlast-lm/journal/)

[**v4.5 release**](https://github.com/lukas-zech-software/everlast-lm/pull/239) · [Roadmap](https://github.com/users/lukas-zech-software/projects/2) · [Architecture decisions](docs/solution-architecture.md) · [Engineering journal](LESSONS_LEARNED.md)

## Product and ownership

The workspace combines source selection, grounded chat, a citation inspector and Studio tools. The source selection controls the evidence available to the next answer.

Lukas Zech set the product goals, made architecture decisions, defined verification criteria and reviewed the evidence. Gemini drafted the initial requirements. Coding agents wrote the implementation and tests.

## Architecture

```mermaid
flowchart LR
    UI["Next.js SPA"] -->|HTTP + SSE| API["NestJS API"]
    API -->|Cloud Tasks| Worker["Node.js worker"]
    API --> Scope["Scoped source revisions"]
    Worker --> Scope
    Scope --> DB[("PostgreSQL + pgvector")]
    API --> Model["Vertex AI"]
    Worker --> Model
```

The API and worker share source-scope contracts. The chat path buffers factual answers for citation verification before publishing them. Progress events can stream while text waits. This gives the verifier a complete draft and adds wait time before the first answer text. [Platform design](docs/v4.5-platform-rebuild-design.md) · [Scope contract](packages/contracts/src/scoped-context.ts) · [D13](docs/solution-architecture.md#decisions)

The **v1.0 live Vertex AI gate** found semantic support for **20 of 20** cited passages in the final run of a fixed 50-case synthetic sample. The same run answered **7 of 14** answerable synthesis questions completely. This is historical evidence from a small, model-judged sample. [Evaluation report and limitations](docs/gate-v1-live-evaluation.md#what-the-results-do-not-show)

## Run locally

Use Node.js 26, pnpm 12.0.0 and Docker for the PostgreSQL + pgvector test database.

```sh
pnpm install --frozen-lockfile
pnpm db:test:up
pnpm dev -- --offline
```

Open `http://localhost:3000`. Offline mode uses a test embedder for ingestion and has no model answers. See the [dev runner](scripts/dev.mjs) and [infrastructure guide](infra/README.md) for cloud-backed development.

## Verify

```sh
pnpm lint
pnpm check:kpi-sanity
pnpm test:unit
pnpm eval:deterministic
```

The local portfolio preview runs separately. Use `pnpm --dir site dev` and open the printed URL under `/everlast-lm/`. [Portfolio build and verification](docs/portfolio-site.md#change-verification-cc-09-d30)

## License and contributing

[Apache License 2.0](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

Everlast LM is an independent engineering project inspired by NotebookLM.
