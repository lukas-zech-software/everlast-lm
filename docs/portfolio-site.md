# Everlast LM portfolio implementation and maintenance

Implementation plan and maintenance guide, 2026-12-19. [D30](solution-architecture.md#d30--static-project-portfolio-2026-12-19) covers the public website.
The product remains private. The Pages publication checklist is separate from the implementation.
See [capture list and draft storyboard](portfolio-media.md). English is the publication language.

## Editorial routing and upkeep (D30, CC-01)

Give visitors three paths within the first screen. A recruiter can see the workspace, a technical reviewer can
inspect a decision and its evidence, and a peer can read how the author's thinking changed. Each path works as
a direct landing page with context, navigation and a link back to the repository.

| Change or question | Primary home | Update elsewhere only where relevant |
| --- | --- | --- |
| What is this, can I try it, who did what, how do I run it? | Root README | Home repeats access status and links to the tour. Keep commands in README. |
| What can a user accomplish? | `/product/` | Home shows one example. README links to the tour. Use actual released behaviour. |
| Why does it work, how was it verified? | `/engineering/` and topic routes | Link to code, ADRs, tests and reports. Put one representative trade-off in README. |
| What surprised me or changed my mind? | `/journal/<slug>/` | Link to technical records. Keep factual chronology and reproductions in LESSONS_LEARNED.md. |
| Requirement, contract, architecture or evaluation changed | SRS, FR card, decision, test or report first per AGENTS.md | Audit summaries, release labels, screenshots, article corrections and links. Keep historical results dated. |
| New release | Release record and technical evidence | Review README, home, Product and Engineering together. Record affected pages or why unchanged in the PR. No automatic journal entry. |

Use a single canonical explanation per topic. A product screenshot can link to the engineering explanation
and a reflection without repeating their text. Use stable slugs, descriptive link text and a permanent GitHub
commit link for historical evidence. Resolve relative paths in repository Markdown locally.
Keep journal drafts and private notes out of the public Git history if sensitive. Draft flags affect the site only.

## Delivery sequence (D30, CC-02, CC-08, CC-09)

| Contract | Owner and paths | Responsibility and dependencies | Regression evidence |
| --- | --- | --- | --- |
| D30, FR-PL-01..03 | Portfolio, `site/src/pages/`, `site/src/layouts/`, `site/src/components/` | Static presentation wired through Astro routes and the base layout. Local modules, Astro and self-hosted fonts. No public runtime exports. | `site/test/links.test.mjs`, `site/test/isolation.test.mjs`. Prefix, canonical URLs, link targets and workspace isolation. |
| D30, NFR-SEC-01 | Portfolio, `site/src/content.config.ts`, `site/src/lib/`, `site/src/data/` | Build-time editorial decisions, approved local assets and publication flags. No private product data or services. | `site/test/policy.test.mjs`. Draft filtering, valid assets and pending fallback. |
| D30, CC-09 | GitHub Pages, `.github/workflows/pages.yml` | Read-only static build, separate permissioned deployment job. Only the tested site artifact crosses that boundary. | Pages PR workflow and artifact tests. Deployment requires separate publication authorization. |

C-01..C-03 and ownership of authorization, transactions, quota, dispatch and cancellation are outside the static site boundary.

Each step is a reviewable change. Run the existing repo gates and the applicable checks below.
No application FR package, feature pin change, new live evaluation or cloud deployment is required for editorial work.

### 1. Static foundation and preview (D30, FR-PL-01..03)

- [x] Add `site` explicitly to `pnpm-workspace.yaml` alongside apps and packages. Use one root lockfile,
  the repository Node/pnpm versions and local site dependencies (Astro 7, TypeScript 6 for its language tools). Verify Astro compatibility on that toolchain,
  frozen install with existing build policy, recursive CI and root lint. Keep the app TypeScript graph separate.
- [x] Create `site/package.json`, `astro.config.mjs`, `tsconfig.json`, `src/layouts/Base.astro`,
  `src/components/`, `src/pages/`, `src/content.config.ts`, `src/content/journal/` and `src/assets/`.
  Scripts are `dev` (astro dev), `check` (astro check), `build` (astro build), `preview` (astro preview)
  and `test:dist` (site-owned static output tests). Ignore `site/dist/` and `site/.astro/`.
- [x] Configure static output, site `https://lukas-zech-software.github.io`, base `/everlast-lm` and consistent
  trailing slashes. Use one helper based on `import.meta.env.BASE_URL` for internal links and public assets.
  Derive canonicals and share images from the full route. Never hard-code domain-root paths in page content.
- [x] Write failing fixture tests before implementing link resolution, draft exclusion and media fallback.
  Provide shared navigation, one footer menu on every page (`FooterNav.astro`), skip link, focus styles, reduced motion, titles, descriptions, 404 and GitHub link.
  Completion means direct reload of a nested route works under the project prefix on desktop and mobile.

### 2. Home and Product (D26, D30, NFR-SEC-01)

- [x] `src/pages/index.astro` opens with a single benefit, the private-access notice, a large product visual,
  and three links labelled Explore the product, Inspect the engineering and Read the journal.
  Use a short authorship line naming agentic development: who sets goals and acceptance criteria, engineered the workflow and decides what ships. Do not write that the owner directs coding agents.
- [x] `src/pages/product.astro` follows a single example notebook from import through a cited answer,
  source inspection, changed selection, mind map and quiz. Use plain English captions and a link to the corresponding
  engineering decision. Place V01 above the tour, use S01 as its poster and reuse that visual on home.
- [x] Build the keyed media component from the [register](portfolio-media.md). Test missing, available and
  invalid assets. Publish useful text when media is absent. The tour must work without JavaScript or video.
  No login buttons or pretend interactive application controls.

### 3. Engineering (D13, D26, D28, D29, NFR-EVAL-01..04)

Use `src/pages/engineering/index.astro` as a short index. Each topic gets a stable route with the question,
chosen approach, drawback, evidence and a related journal or Product link.

| Route under /engineering/ | Opening question | Evidence to inspect |
| --- | --- | --- |
| architecture/ | What changed when the API and UI moved apart? | [Platform design](v4.5-platform-rebuild-design.md), [type proofs](../scripts/type-proofs.mjs), Cloud Run diagram and cost choices |
| ai/ | Can a deselected source affect the next answer? | [Scope contract](../packages/contracts/src/scoped-context.ts), [chat service](../apps/api/src/chat/), hybrid retrieval, buffering and refusal |
| evaluation/ | Does a valid citation support the claim? | [Eval suite](../packages/evals/), [v1 report](gate-v1-live-evaluation.md), [v4 report](gate-v4-live-evaluation.md). Mark release, sample, method and limitations beside every number. |
| agentic-development/ | How does the agentic workflow run, and how does the owner decide and verify? | [Agent instructions](../AGENTS.md), [audit](architecture-refactoring-baseline.md), [release orchestrator](../scripts/release-orchestrator/). Distinguish coding agents from runtime agents. |
| observability/ | Why did the telemetry check miss a bad attribute? | [Weaver registry](../telemetry/registry/everlast.yaml), [negative checks](../specs/021-observability-telemetry/validation.md), [catalog](TELEMETRY_CATALOG.md). Weaver governs telemetry. |

### 4. Journal (D21, D24, D28, D30)

- [x] Use a build-time Markdown collection via `glob()`. Schema fields are title, summary, publication date,
  tags, related evidence URLs, optional updated date and draft (default true). Use stable unique file stems for slugs.
  Share one published-entry selector between index, related links, metadata and `getStaticPaths()` for
  `src/pages/journal/[slug].astro`. Test with a draft fixture that must leave no route or excerpt in output.
- [x] Start with the architecture audit, the misleading Weaver check and KPI calibration from the
  [journal record](../LESSONS_LEARNED.md). For each, outline expectation, observation, decision, cost and
  what the author would do differently. Confirm personal interpretations with Lukas before publication.
  Keep unpublished pieces out of the navigation. If none are ready, link to the existing journal record.
- [x] For corrections preserve publication date and slug. Add an updated date and note for material changes.
  Set the publication date on first approval, then clear the draft flag. Do not generate opinions from commits.

### 5. Pages delivery and README cutover (D30, CC-09)

- [x] Establish `.github/workflows/pages.yml` with PR validation and main-only deployment. Include site files,
  workflow, root manifest, workspace config, lockfile and any additional build inputs in triggers.
  Use the repo toolchain from the root and explicit build steps for this monorepo. Upload only `site/dist/`
  with GitHub's Pages artifact action. Deploy that same artifact through `actions/deploy-pages` in the
  `github-pages` environment after checks. Pin actions per repo practice. Build with contents read only.
  Grant pages write and id-token write only to deployment. Serialize deployments, guard manual runs to main.
- [ ] Enable GitHub Actions as the Pages source when publishing is authorized. Verify the resulting website from
  a signed-out browser, including deep links, mobile navigation, missing media, captions and the GitHub return link.
  On failure revert the site change and redeploy the last verified revision. Keep app workflows untouched.
- [ ] Only after smoke tests pass, point the GitHub About website field to the project homepage and update its
  summary to describe the working product, owner role and agentic approach. Preserve the roadmap link in README.
- [x] Apply the pre-publication README cutover.
- [ ] Check all public destinations again after publishing and after media replacements.

## README cutover draft (D26, D30)

Keep the top short enough that the access notice appears before badges or a large banner. Example copy usable now:

> **Everlast LM** turns selected sources into a research notebook with cited answers, mind maps and quizzes.
>
> **Demo access** — There is no public live demo. I keep the application private because document processing
> and model calls incur usage-based cloud costs.

After publication add **Product tour · Engineering · Journal** with verified direct URLs. Change the first label
to **Watch the walkthrough** only when a playable recording exists. Follow with one screenshot, a short ownership
statement, a compact architecture diagram, one scoped evaluation result and one trade-off. Keep current release,
local setup, verification, license and contribution links. Explicitly say offline mode has no model answers
([dev runner](../scripts/dev.mjs)). Move long process history and decision tables to the linked evidence.
Replace obsolete banner counts. Avoid duplicating screenshots by linking to the same approved source asset.

## Change verification (CC-09, D30)

Run from the root in a fresh worktree after step 1:

```sh
pnpm install --frozen-lockfile
pnpm --dir site check
pnpm --dir site build
pnpm --dir site test:dist
pnpm --dir site preview
```

Open the printed preview origin under `/everlast-lm/`. Check keyboard navigation, 390 px and 1440 px layouts,
text zoom, image alt text and a direct article refresh. Automated output tests crawl local href, src, srcset,
anchors and canonical URLs, reject prefix escapes and missing targets, and enforce draft and media rules.
For documentation links also run `node scripts/check-spec-integrity.mjs`. Record changed routes and check outcomes.

**Boundary evidence.** The site owns presentation and build-time publication. The app TypeScript graph,
runtime exports, migration inventory and release gates are outside this change. Root lint runs Astro sync before typed ESLint on a clean checkout. Site tests reject imports
and aliases into applications or shared runtime packages. Builds use local content without production traces,
model invocation or private API calls. The Pages workflow packages only the verified `site/dist/` directory.

## Implementation references

Consulted via Docker MCP Gateway, `astro-docs` / `search_astro_docs` for deployment and collections.
Recheck action versions and toolchain support when implementing.

- [Astro on GitHub Pages](https://docs.astro.build/en/guides/deploy/github/)
- [Astro content collections](https://docs.astro.build/en/guides/content-collections/)
- [Astro image handling](https://docs.astro.build/en/guides/images/)
- [GitHub Pages custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
