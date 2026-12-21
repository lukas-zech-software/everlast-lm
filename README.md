<div align="center">

<img src="docs/assets/readme-header.png" width="100%" alt="everlast-lm — Agentic Software Engineering Showcase. Lukas Zech, AI Product Engineer.">

<h3><strong>Zero hand-written application code. 100% agentic implementation.</strong></h3>

<p>
  <strong>Everlast LM</strong> is a research notebook with source-scoped chat, passage-level citations and Studio tools for mind maps, quizzes and slide decks.<br>
  I set the product goals, made the architecture decisions and defined how to verify the result. Coding agents wrote the application and its tests.
</p>

<p>
  <a href="https://lukas-zech-software.github.io/everlast-lm/"><img alt="Portfolio on GitHub Pages" src="https://img.shields.io/badge/Portfolio-GitHub_Pages-0F172A?style=for-the-badge&logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMjJEM0VFIiBzdHJva2Utd2lkdGg9IjIiPjxjaXJjbGUgY3g9IjEyIiBjeT0iMTIiIHI9IjEwIi8%2BPHBhdGggZD0iTTIgMTJoMjBNMTIgMmExNSAxNSAwIDAgMSAwIDIwTTEyIDJhMTUgMTUgMCAwIDAgMCAyMCIvPjwvc3ZnPg%3D%3D"></a>
  <a href="https://lukas-zech-software.github.io/everlast-lm/engineering/"><img alt="Five engineering case studies" src="https://img.shields.io/badge/Engineering-5_Case_Studies-4F46E5?style=for-the-badge&logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZmZmZiIgZD0iTTQgNC41QTIuNSAyLjUgMCAwIDEgNi41IDJIMjB2MTVINi41YTEgMSAwIDAgMCAwIDJIMjB2M0g2LjVBMi41IDIuNSAwIDAgMSA0IDE5LjV6Ii8%2BPC9zdmc%2B"></a>
  <a href="https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough"><img alt="Watch the 1:45 walkthrough" src="https://img.shields.io/badge/Walkthrough-1%3A45_Video-DC2626?style=for-the-badge&logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZmZmZiIgZD0iTTggNXYxNGwxMS03eiIvPjwvc3ZnPg%3D%3D"></a>
</p>

<p>
  <a href="https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/"><img alt="Approach: spec-driven, agent-built" src="https://img.shields.io/badge/approach-spec--driven_%C2%B7_agent--built-22D3EE?style=flat-square"></a>
  <a href="#-about-me"><img alt="Role: AI Product Engineer" src="https://img.shields.io/badge/role-AI_Product_Engineer-818CF8?style=flat-square"></a>
  <a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/lukas-zech-software/everlast-lm/ci.yml?branch=main&style=flat-square&label=CI&logo=githubactions&logoColor=white"></a>
  <a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/spec-integrity.yml"><img alt="Spec integrity" src="https://img.shields.io/github/actions/workflow/status/lukas-zech-software/everlast-lm/spec-integrity.yml?branch=main&style=flat-square&label=spec%20integrity"></a>
  <a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/pages.yml"><img alt="Portfolio Pages" src="https://img.shields.io/github/actions/workflow/status/lukas-zech-software/everlast-lm/pages.yml?branch=main&style=flat-square&label=pages"></a>
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache_2.0-64748B?style=flat-square"></a>
  <br>
  <a href="apps/web/"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js_16-111827?style=flat-square&logo=nextdotjs&logoColor=white"></a>
  <a href="apps/api/"><img alt="NestJS 12" src="https://img.shields.io/badge/NestJS_12-E0234E?style=flat-square&logo=nestjs&logoColor=white"></a>
  <a href="package.json"><img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript_7-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="packages/db/"><img alt="PostgreSQL + pgvector" src="https://img.shields.io/badge/PostgreSQL_%2B_pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white"></a>
  <a href="docs/v4.5-platform-rebuild-design.md"><img alt="Google Cloud: Cloud Run and Vertex AI" src="https://img.shields.io/badge/Cloud_Run_%C2%B7_Vertex_AI-4285F4?style=flat-square&logo=googlecloud&logoColor=white"></a>
  <a href="infra/README.md"><img alt="OpenTofu" src="https://img.shields.io/badge/OpenTofu-FFDA18?style=flat-square&logo=opentofu&logoColor=black"></a>
  <a href="telemetry/registry/everlast.yaml"><img alt="OpenTelemetry" src="https://img.shields.io/badge/OpenTelemetry-7B5CF5?style=flat-square&logo=opentelemetry&logoColor=white"></a>
</p>

<p>
  <sub><em>The README introduces me as an engineer. · The repository provides the proof. · The software is the demonstration artifact.</em></sub><br>
  <sub>🔒 Private application · No public live demo. Document processing and model calls incur usage-based cloud costs.</sub>
</p>

</div>

<br>

## 🔭 At a glance: why this repository exists

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎯 Motivation</h3>
      <p>The brief was a single sentence: <em>“Build a NotebookLM clone. Implementation, scope and structure are up to you.”</em></p>
      <p>Rather than ship a quick demo, I used the open brief to find out what it takes to steer coding agents from a blank repository to a multi-service cloud product <strong>without writing the application code by hand</strong>.</p>
      <p>The result is a working research notebook. The repository holds the specifications, decisions, tests and release evidence behind it.</p>
    </td>
    <td width="50%" valign="top">
      <h3>🧭 My contribution &amp; role</h3>
      <p>I did not write the application code or tests. I owned the decisions around them:</p>
      <ul>
        <li><strong>Product goals and acceptance criteria</strong>: what “done” means for each requirement</li>
        <li><strong>Architecture</strong>: 30 recorded <a href="docs/solution-architecture.md">decisions</a> (<code>D1</code>–<code>D30</code>), including the v4.5 platform rebuild</li>
        <li><strong>Verification design</strong>: which checks must pass, and where a deliberate break must fail</li>
        <li><strong>Review</strong>: diffs, test results and release evidence</li>
      </ul>
      <p><sub>Gemini drafted the initial requirements analysis. Coding agents wrote the application code and tests from the specifications.</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ Technical challenges</h3>
      <ul>
        <li><strong>Green builds hid architectural drift.</strong> TypeScript and behavioural tests passed while an audit counted 293 boundary violations. Dependency rules became a CI gate (<code>CC-09</code>). In v4.5 the exception inventory is empty. <a href="LESSONS_LEARNED.md#close-the-loop-on-the-original-audit">Lessons learned</a></li>
        <li><strong>A valid citation can still miss the claim.</strong> The evaluation checks citation validity and claim support separately. In the final v1.0 gate run on a fixed 50-case synthetic sample, 20 of 20 cited passages were supported and 7 of 14 synthesis questions were answered completely. <a href="docs/gate-v1-live-evaluation.md#final-results-run-3">Run results</a></li>
        <li><strong>A passing check that could not see the fault.</strong> A privacy filter removed a test’s unknown span attribute before Weaver inspected it. The live-check now observes raw spans. <a href="specs/021-observability-telemetry/validation.md">Validation record</a></li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚙️ The agentic engineering process</h3>
      <p><code>Specification → Architecture → Agentic implementation → Verification</code></p>
      <ol>
        <li><strong>Specify</strong>: an <a href="spec/System_Requirements_Specification_Gemeni_Notebook.md">SRS</a> and <a href="spec/requirements/README.md">FR cards</a> with EARS requirements and Gherkin scenarios</li>
        <li><strong>Decide</strong>: architecture decisions plus the <a href=".specify/memory/constitution.md">constitution</a> gates <code>CC-01</code>–<code>CC-09</code></li>
        <li><strong>Implement</strong>: agents work one FR package at a time with <a href="https://github.com/github/spec-kit">Spec Kit</a>, failing tests before code (<code>CC-02</code>). <a href="specs/">21 feature packages</a> so far</li>
        <li><strong>Verify</strong>: type proofs, architecture checks, evaluations and <a href=".github/workflows/ci.yml">CI</a></li>
      </ol>
      <p>➡️ <a href="https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/"><strong>How I directed and verified an agent-built product</strong></a></p>
    </td>
  </tr>
</table>

> **Where the engineering happens in an agentic workflow:** writing acceptance criteria, reviewing diffs and probing failures. The approach works best when the reviewer can reproduce the evidence without relying on an agent’s completion summary.

## ⏱️ Choose your entry point by time budget

| Time | Best for | Start here | What you get |
| :-- | :-- | :-- | :-- |
| **2 min** | Recruiters | ▶️ [**Walkthrough video (1:45)**](https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough) | The product in use, from imported documents to a cited answer and into Studio |
| **5 min** | Hiring managers | 🌐 [**Portfolio**](https://lukas-zech-software.github.io/everlast-lm/) → [Agentic development](https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/) | What I decided, what the agents built and how I checked it |
| **10+ min** | Tech leads, CTOs | 📐 [**Engineering case studies**](https://lukas-zech-software.github.io/everlast-lm/engineering/) · [Journal](https://lukas-zech-software.github.io/everlast-lm/journal/) | Five decision stories (architecture, grounded AI, evaluation, observability, agentic development), each linked to code, tests and evidence |
| **Deep dive** | Engineers | 🗂️ [Requirements](spec/requirements/README.md) · [Feature specs](specs/) · [`AGENTS.md`](AGENTS.md) · [Decisions](docs/solution-architecture.md) · [Tests](apps/api/test/) · [Commits](https://github.com/lukas-zech-software/everlast-lm/commits/main) | The artifacts behind every claim, from requirement to test |

## 👋 About me

<table>
  <tr>
    <td>
      <h3>Lukas Zech · AI Product Engineer</h3>
      <p>Everlast LM shows how I work with coding agents. I define the product goals, the architecture and the checks. The agents build against them, and I review the result against evidence I can reproduce.</p>
      <p>
        <a href="https://lukas-zech-software.github.io/everlast-lm/"><img alt="Portfolio" src="https://img.shields.io/badge/Portfolio-0F172A?style=for-the-badge&logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMjJEM0VFIiBzdHJva2Utd2lkdGg9IjIiPjxjaXJjbGUgY3g9IjEyIiBjeT0iMTIiIHI9IjEwIi8%2BPHBhdGggZD0iTTIgMTJoMjBNMTIgMmExNSAxNSAwIDAgMSAwIDIwTTEyIDJhMTUgMTUgMCAwIDAgMCAyMCIvPjwvc3ZnPg%3D%3D"></a>
        <a href="https://github.com/lukas-zech-software"><img alt="GitHub: lukas-zech-software" src="https://img.shields.io/badge/GitHub-lukas--zech--software-24292F?style=for-the-badge&logo=github&logoColor=white"></a>
        <a href="https://lukas-zech-software.github.io/everlast-lm/journal/"><img alt="Journal" src="https://img.shields.io/badge/Journal-4F46E5?style=for-the-badge&logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZmZmZiIgZD0iTTQgNC41QTIuNSAyLjUgMCAwIDEgNi41IDJIMjB2MTVINi41YTEgMSAwIDAgMCAwIDJIMjB2M0g2LjVBMi41IDIuNSAwIDAgMSA0IDE5LjV6Ii8%2BPC9zdmc%2B"></a>
      </p>
    </td>
  </tr>
</table>

---

## 📚 Technical reference

> The product tour, engineering case studies and journal live on **[GitHub Pages](https://lukas-zech-software.github.io/everlast-lm/)**. This section is for engineers who want to inspect or run the code.
>
> [**v4.5 release**](https://github.com/lukas-zech-software/everlast-lm/pull/239) · [Roadmap](https://github.com/users/lukas-zech-software/projects/2) · [Architecture decisions](docs/solution-architecture.md) · [Repository notes](LESSONS_LEARNED.md)

### Architecture

The [Next.js SPA](apps/web/src/features/) and [NestJS API](apps/api/src/) run as separate Cloud Run services. The browser resolves the API origin at runtime. NestJS owns notebook authorization and request coordination. A [Node.js worker](apps/worker/src/) handles durable jobs, and an [isolated render job](apps/render/src/) handles Office conversion and export. The compute services can scale to zero, with one Cloud SQL PostgreSQL instance as the baseline fixed cost. [v4.5 platform design](docs/v4.5-platform-rebuild-design.md)

```mermaid
flowchart LR
    UI["Next.js SPA"] -->|HTTP + SSE| API["NestJS API"]
    API -->|Cloud Tasks| Worker["Node.js worker"]
    Worker --> Render["Cloud Run render job"]
    API --> Scope["Scoped source revisions"]
    Worker --> Scope
    Scope --> DB[("PostgreSQL + pgvector + full-text search")]
    API --> Model["Vertex AI"]
    Worker --> Model
```

Studio jobs share the [C-03 plugin contract](packages/contracts/src/studio.ts) for lifecycle and publication. The API and worker export telemetry through OpenTelemetry Collector sidecars. The [Weaver registry](telemetry/registry/everlast.yaml) defines the signal contract, with redacted export by default and a [development-only content mode](docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15).

<details>
<summary><strong>Follow one answer: what happens when a source is deselected?</strong></summary>

<br>

The previous reply stays visible in the notebook, while the next turn excludes that source from both retrieval and eligible conversation history. The [browser regression](apps/web/test/e2e/chat.spec.ts) checks the selected IDs, the new response and the old reply. The [history tests](apps/api/test/chat-context-scope.test.ts) cover deselected and stale revisions.

1. **Capture the scope.** The API authorizes the notebook and pins the selected source IDs and revisions for the turn. Eligible conversation history is filtered against that scope. [C-02 contract](packages/contracts/src/scoped-context.ts) · [Chat service](apps/api/src/chat/chat.service.ts)
2. **Retrieve evidence.** PostgreSQL combines full-text and pgvector rankings using reciprocal rank fusion. Each normalized chunk retains a locator so the UI can return to the original passage. [Scoped retrieval](packages/db/src/scoped-context.ts) · [C-01 chunk contract](packages/contracts/src/document-chunk.ts)
3. **Verify before publishing.** Progress events stream over SSE. Factual text waits while the verifier checks citations against the retrieved chunks. The verifier withholds an invalid draft and returns a refusal. Buffering adds time before the first answer text. Whether a cited passage supports a claim is evaluated separately. [Draft verifier](apps/api/src/chat/verifier.ts) · [Evaluation harness](packages/evals/)

</details>

### Engineering evidence

| What was checked | Evidence |
| --- | --- |
| **A breaking API contract reaches the UI.** The v4.5 type proof renames the notebook response field `title` to `name` and expects a compiler diagnostic in the React notebook card. | [Proof mutation](scripts/type-proofs/P2-contract-field-rename.patch) · [Type proof runner](scripts/type-proofs.mjs) |
| **Architecture rules catch violations that functional tests miss.** The original audit found 293 boundary violations. In v4.5, the migration exception inventory was empty and CI still enforced dependency boundaries. Workflow ownership also receives manual review. | [Audit](docs/architecture-refactoring-baseline.md) · [Exception inventory](scripts/architecture-policy.json) · [Checks and review procedure](docs/agent-architecture-guardrails.md) |
| **A valid citation can still fail to support a claim.** In the final v1.0 Vertex AI gate run on a fixed 50-case synthetic sample, the model judge found support for 20 of 20 cited passages. The same run answered 7 of 14 answerable synthesis questions completely. | [Run results](docs/gate-v1-live-evaluation.md#final-results-run-3) · [Limitations](docs/gate-v1-live-evaluation.md#what-the-results-do-not-show) |
| **A telemetry test can pass because a filter hides the fault.** Weaver now sees raw spans in the isolated negative check. A separate filtered copy lets the harness check what normal export would retain. | [Telemetry validation](specs/021-observability-telemetry/validation.md) · [Project notes](LESSONS_LEARNED.md#a-privacy-filter-hid-the-signal-that-weaver-needed) |

### Project structure

| Path | Contents |
| :-- | :-- |
| [`apps/`](apps/) | Deployable services: `web` (Next.js SPA), `api` (NestJS), `worker` (durable jobs), `render` (Office conversion and export) |
| [`packages/`](packages/) | Shared libraries: `contracts`, `db`, `studio`, `notes`, `evals`, `telemetry`, `cloud`, `testkit` |
| [`spec/`](spec/) | System requirements specification and FR cards per release |
| [`specs/`](specs/) | Spec Kit feature packages with spec, plan and tasks |
| [`docs/`](docs/) | Architecture decisions, gate evaluations, design notes and runbooks |
| [`infra/`](infra/README.md) · [`telemetry/`](telemetry/) | OpenTofu infrastructure and the Weaver signal registry |
| [`site/`](site/) | Astro source of the GitHub Pages portfolio |

### Run locally

Use Node.js 26, pnpm 12.0.0 and Docker for the PostgreSQL + pgvector test database.

```sh
pnpm install --frozen-lockfile
pnpm db:test:up
pnpm dev -- --offline
```

Open `http://localhost:3000`. Offline mode uses a test embedder for ingestion and has no model answers. See the [dev runner](scripts/dev.mjs) and [infrastructure guide](infra/README.md) for cloud-backed development.

<details>
<summary><strong>Verification commands</strong></summary>

<br>

```sh
pnpm lint
pnpm check:kpi-sanity
pnpm test:unit
pnpm test:contract
pnpm type-proofs
```

With the local test database running, use `pnpm test:integration` and `pnpm eval:deterministic`. See [CI](.github/workflows/ci.yml) for the Playwright, telemetry and release-evaluation jobs.

The local portfolio preview runs separately. Use `pnpm --dir site dev` and open the printed URL under `/everlast-lm/`. [Portfolio build and verification](docs/portfolio-site.md#change-verification-cc-09-d30)

</details>

### License and contributing

[Apache License 2.0](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

<sub>Everlast LM is an independent engineering project inspired by NotebookLM. It is not affiliated with or endorsed by Google.</sub>
