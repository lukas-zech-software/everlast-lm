# Dev guest browser E2E

This on-demand Playwright test exercises the deployed dev web app and real backend (FR-GA-01/03/04, FR-WM-01, FR-SI-01/03, FR-GC-01/02/06). Run it manually through `pnpm test:e2e:dev` only. It must remain outside CI, release gates, scheduled jobs and all automatic test suites. Its dedicated configuration rejects execution when `CI` is set.

From the repository root, install the locked dependencies and Chrome for Testing through Playwright if needed:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --no-shell chromium
```

Provide the dev web origin and a **fresh, unused** guest invitation URL from that origin with capacity for one notebook, two PDF sources and two successful AI answers. Supply both through environment variables. The following commands prompt for them in zsh and hide the invitation during entry:

```sh
read -r 'EVERLAST_DEV_WEB_ORIGIN?Dev web origin: '
read -rs 'EVERLAST_DEV_INVITE_URL?Dev invitation URL: '
export EVERLAST_DEV_WEB_ORIGIN EVERLAST_DEV_INVITE_URL
pnpm test:e2e:dev
unset EVERLAST_DEV_WEB_ORIGIN EVERLAST_DEV_INVITE_URL
```

The test uses the invitation to activate the guest session without providing login credentials. Running the test acknowledges the demo's tracking disclaimer for the synthetic test session if required. It waits for the notebook grid and guest indicators, creates a notebook, uploads the two committed fictional PDFs, and waits for both sources to be Ready. It then asks two questions, checking both responses for expected facts and citations.

The invitation is consumed by a run. Use a new invitation for every retry. A cold environment may take several minutes to start. The test leaves its notebook and chat available for inspection during the guest session. No real data is included in the fixtures. The invitation URL and credentials must never be committed.

The separate configuration starts no local services and is outside the default `pnpm test:e2e` suite. It has no application module imports or production dependency changes (CC-09).
