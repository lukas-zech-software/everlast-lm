# Portfolio site (`@everlast-lm/portfolio`)

The Astro static site powering the public Everlast LM portfolio on GitHub Pages (`D30`), published under `https://lukas-zech-software.github.io/everlast-lm/`.

It owns the visual Product tour, Engineering case studies, and personal Journal. The Everlast LM application itself remains private; the portfolio publishes only reviewed static copy, approved media assets, and links back to repository evidence.

## Purpose and responsibilities

- **About (`/about/`):** Short career summary from [`src/data/career.ts`](src/data/career.ts): selected stations, no dates, no private contact details. Company names appear only where the owner's public GitHub profile names them.
- **Product tour (`/product/`):** Walks through an example notebook (Harbour Library pilot) from imported PDFs to cited answers, source inspection, deselection scoping, mind map, and quiz, with a captioned walkthrough video and full static fallback without JavaScript.
- **Engineering case studies (`/engineering/`):** Covers architecture, grounded AI, evaluation, agentic development, and observability, linking directly to code, specs, ADRs, reports, and tests in this repository.
- **Journal (`/journal/`):** Build-time Markdown content collection (`glob()`) with draft filtering (`draft: true` by default). Unpublished drafts leave no route or excerpt in the generated output.
- **Static delivery:** Configured in [`astro.config.mjs`](astro.config.mjs) with `output: "static"`, `base: "/everlast-lm"`, and `trailingSlash: "always"` so nested routes resolve cleanly under the GitHub Pages project prefix.

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | None. Static build output (`site/dist/`) only; deployed via `.github/workflows/pages.yml`. |
| Allowed dependencies | `astro`, `sharp`, self-hosted fonts (`@fontsource-variable/inter`, `@fontsource-variable/space-grotesk`), plus build/test tooling (`@astrojs/check`, `parse5`, `typescript` 6.0.2). |
| Workspace isolation | Isolated from the application TypeScript graph and runtime packages (`test/isolation.test.mjs`). Must never import from `apps/*` or shared runtime `packages/*`. |
| Editorial and privacy rules | No private product data, live API calls, raw dev telemetry, unapproved media, or draft leaks (`test/policy.test.mjs`). |

## Architecture

| Path | Responsibility |
| :--- | :--- |
| [`astro.config.mjs`](astro.config.mjs) | Static output, canonical site URL, `/everlast-lm` base path, directory build format |
| [`src/pages/`](src/pages/) | Routes: `/`, `/about/`, `/product/`, `/engineering/*`, `/journal/`, `/journal/[slug]/`, and `/404` |
| [`src/layouts/`](src/layouts/) | `Base.astro` shell (header, footer, skip link, metadata) and `CaseStudy.astro` |
| [`src/components/`](src/components/) | Navigation, footer, runtime diagram, walkthrough player, tour figures and evidence lists |
| [`src/content.config.ts`](src/content.config.ts) & [`src/content/journal/`](src/content/journal/) | Journal Markdown collection schema and entries |
| [`src/data/`](src/data/) & [`src/lib/`](src/lib/) | Topic/media registries, base-path helper, draft/publication filters and tour metadata |
| [`src/assets/`](src/assets/) & [`public/`](public/) | Approved local visuals, captions (`.vtt`), walkthrough video and share images |
| [`src/styles/`](src/styles/) | Global, editorial and story stylesheets |
| [`test/`](test/) | Dist-level verification (`links`, `isolation`, `policy`, `product`, `build-fixtures`) |

## Build, preview and test

Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --dir site dev
pnpm --dir site check
pnpm --dir site build
pnpm --dir site test:dist
pnpm --dir site preview
```

Open the printed preview URL under `/everlast-lm/`. Generated `site/dist/` and `site/.astro/` directories are ignored by Git.

## Related documents

- [Portfolio implementation and maintenance guide (`D30`)](../docs/portfolio-site.md)
- [Portfolio media register](../docs/portfolio-media.md)
- [Media production workspace](../media/README.md)
- [Decision `D30`](../docs/solution-architecture.md#d30--static-project-portfolio-2026-12-19)
