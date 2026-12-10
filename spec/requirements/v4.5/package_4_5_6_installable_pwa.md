# Package 4.5.6 — Installable PWA (Optional)

- **Release:** v4.5
- **Goal:** Optionally make the Next.js frontend installable as a Progressive Web App without ever caching user data.
- **FRs:** `FR-PL-04`
- **Gate criteria (SRS §5.4):** Not part of Gate v4.5. The checks on the card below must pass before this package merges into `release/v4.5` (or into `main` after 4.5.5).
- **Out of scope:** Offline reading or editing of notebooks, background sync, push notifications, native app-store packaging.

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including the [integration branch](../README.md#integration-branch-v45). This package may start any time after package 4.5.2 has merged.

---

### FR-PL-04 — Installable PWA (Optional)

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.6 |
| Priority (within package) | P3 |
| Actors | Owner |
| Depends on | FR-PL-02, NFR-EVAL-04 |
| Evidence status | Not applicable: owner requirement (`D26`), no reference-product behaviour |

**Requirement (EARS)**
- *Optional:* Where the PWA is enabled, the frontend shall provide a web manifest (`display: "standalone"`, icons of 192 px and 512 px and a maskable icon) and register a service worker.
- *Ubiquitous:* The service worker shall cache only static build assets and one offline page.
- *Unwanted:* If a response is an API response, media, a chart image or a notebook page, or the request carries an `Authorization` header, then the service worker shall never write it to Cache Storage (`NFR-EVAL-04`).
- *Event:* When the user signs out, the frontend shall delete every Cache Storage entry except the precached static assets and the offline page.
- *Unwanted:* If the browser is offline, then navigation shall show the offline page, never cached notebook content.

**User story:** As the owner, I want to install the app on my device, so that it opens like a native app, without any source content lingering in a browser cache.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| PWA switch | Build or runtime flag | When off, no manifest link and no service worker registration | Off |

**Outputs & state**
- Visible: browser install prompt; offline page when the network is down.
- Persisted: Cache Storage holds static build assets and the offline page only.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: App can be installed
  Given the PWA is enabled
  When the browser loads the home page
  Then a valid web manifest with display "standalone" and 192, 512 and maskable icons is linked
  And a service worker is registered

Scenario: Offline navigation shows the offline page, never stale notebook content
  Given the owner has opened notebook N while online
  When the browser goes offline and navigates to /notebook/N
  Then the offline page is shown
  And no content of notebook N is shown

Scenario: Deleted source content is not served from cache
  Given the owner viewed source S and then deleted it
  When any request for S or its media is repeated
  Then no response for S comes from Cache Storage
```

**Edge & error cases**
- New frontend version deployed → the service worker updates and old precache entries are removed.
- PWA switch turned off after users installed the app → the service worker unregisters itself and clears its caches.

**Measurable criteria**
- A unit test shows that no runtime cache rule matches API, media, chart-image or notebook-page requests, or requests carrying `Authorization`.
- Manifest and offline checks pass in the Playwright suite.

**Deviations from reference:** None.

**Out of scope:** Offline reading or editing; background sync; push notifications.

**Open questions:** None.
