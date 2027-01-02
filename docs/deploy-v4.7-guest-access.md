# Deploying v4.7 to `dev` (guest access)

Traceability: `FR-GA-01..07`, `D29`/`DEV-10`, `D32`, `D35`, `D36`, [infrastructure contract](../specs/022-guest-invitation-access/contracts/infrastructure.md).

**Run on 2026-12-30, up to step 9 of the smoke check.** A coding agent ran the commands after the project owner had approved them. The project owner did every step in the browser.
The smoke check found an error, and the correction was deployed the same night. The project owner decided to repeat the open steps after the remaining work. See [what the first run showed](#what-the-first-run-showed).

**What this deployment does:** it replaces the version of 2026-12-19 (`fb03db0b`) on `dev` and switches on guest access. The database keeps its data.
It does not need to be recreated, because the three new migrations only add to it or remove an unused index.

**The order:** prepare → images → backup → secret → apply → first sign-in → smoke check → first invitation.

## Two errors found while writing this runbook

Both are fixed together with this runbook, each with a test that failed before. So deploy only a version of `main` that contains this file.

| Error | What would have happened |
| :-- | :-- |
| The worker got the guest secret, but had no right to read it | Cloud Run was expected to refuse the new worker, so `tofu apply` would have failed |
| Only a guest could start a paused database, not the owner's sign-in | After every start of the API, the owner would only have got errors until a guest opened the app |

## Decisions

**1. Complete questions and answers are recorded, also for guests.** The project owner decided this on 2026-12-30.

- `dev` keeps `telemetry_content_mode = "full"`. That is the default, so nothing has to be changed.
- Logs and traces then contain complete questions, answers and error details. This is allowed on `dev`, because guests accept a notice first (`DEV-10`).
- To stop recording content later, set `"redacted"` and deploy again. [A test](../scripts/test/pricing-redacted.test.mjs) shows that the pricing report
  still works then. It has not been tried with data from the cloud.

**2. The notice says so.** [The welcome screen](../apps/web/src/features/guest/guest-disclaimer-screen.tsx) tells guests that everything they enter *will be*
logged, and ends that point with "Do not upload any sensitive data!". The project owner set this wording on 2026-12-30.

**3. The contact address.** Every guest sees it. It is stored in your private variables file, not in the repository.

## 1. Prepare

Use a clean checkout of `main` that contains this file. Set these once per shell:

```bash
export PROJECT=<project-id> REGION=europe-west4 TAG=$(git rev-parse --short HEAD)
export REPO=$REGION-docker.pkg.dev/$PROJECT/everlast-dev-containers
export API_SA=everlast-dev-api-sa@$PROJECT.iam.gserviceaccount.com
export VARS=$HOME/.config/everlast-lm/dev.auto.tfvars
```

Write down what runs now. The way back needs these image names.

```bash
for s in api worker web; do gcloud run services describe everlast-dev-$s --region=$REGION --project=$PROJECT --format='value(spec.template.spec.containers[].image)'; done
```

```bash
gcloud run jobs describe everlast-dev-render --region=$REGION --project=$PROJECT --format='value(spec.template.spec.template.spec.containers[].image)'
```

Copy the variables file, then change the original:

```bash
cp "$VARS" "$VARS.before-v4.7.bak"
```

| Variable | New value |
| :-- | :-- |
| `api_image`, `web_image`, `worker_image`, `render_image` | The images from step 2, with their digest (`@sha256:…`) instead of the tag |
| `guest_access_enabled` | `true` |
| `guest_contact_email` | Your contact address |
| `guest_idle_pause_minutes` | `30` |
| `db_activation_policy` | `"NEVER"`. This no longer stops or starts the database. It switches off the alert that would report every pause as a failure |

Keep `mount_secrets = true`. Without it, the API does not get the guest secret, and guests lose their session whenever the API restarts.

## 2. Build and push the images

```bash
gcloud auth configure-docker $REGION-docker.pkg.dev
```

```bash
docker buildx build --platform linux/amd64 -f apps/api/Dockerfile -t $REPO/api:$TAG --push .
```

```bash
docker buildx build --platform linux/amd64 -f apps/web/Dockerfile -t $REPO/web:$TAG --push .
```

```bash
docker buildx build --platform linux/amd64 -f Dockerfile -t $REPO/worker:$TAG --push .
```

```bash
docker buildx build --platform linux/amd64 -f apps/render/Dockerfile -t $REPO/render:$TAG --push .
```

## 3. Start the database and back it up

From here on, the database costs money until it is paused again.

```bash
gcloud sql instances patch everlast-dev-pg --activation-policy=ALWAYS --project=$PROJECT
```

```bash
gcloud sql backups create --instance=everlast-dev-pg --description="before v4.7" --project=$PROJECT
```

Continue only when the backup has succeeded.

## 4. Create the guest secret

The API cannot start while the secret is empty. So create the secret first, then fill it, then deploy.

```bash
tofu -chdir=infra/environments/dev init -backend-config="bucket=everlast-lm-dev-tfstate" -backend-config="prefix=opentofu/state/dev"
```

```bash
tofu -chdir=infra/environments/dev plan -var-file="$VARS" -target='module.v1_foundation.module.storage_secrets.google_secret_manager_secret_iam_member.api_guest_session_secret' -out=tfplan.secret
```

The plan must add the secret `everlast-dev-guest-session-secret` and the API's right to read it. It must not change or destroy anything else.

```bash
tofu -chdir=infra/environments/dev apply tfplan.secret
```

This writes a random value into the secret without showing it:

```bash
openssl rand -base64 48 | tr -d '\n' | gcloud secrets versions add everlast-dev-guest-session-secret --data-file=- --project=$PROJECT
```

## 5. Deploy

Nobody should be using the app, and no import or Studio job should be running.

```bash
tofu -chdir=infra/environments/dev plan -var-file="$VARS" -out=tfplan.v47
```

Read the plan before you apply it.

| The plan must show | It must not show |
| :-- | :-- |
| New images for `api`, `web`, `worker` and `render` | The database or the storage bucket being replaced or destroyed |
| `GUEST_ACCESS_ENABLED = "true"` for `api`, `worker` and `web` | `GUEST_SESSION_SECRET` for `worker` |
| `EVERLAST_TELEMETRY_CONTENT` unchanged, with the value `full` | Older images, or secrets being removed |
| The role `everlast_dev_sql_lifecycle` with exactly two rights, for the API only | New rights for `web` |

It can also show alert rules and dashboards that were merged after 2026-12-19. With `alerting_enabled = false`, the alert rules are still created, but switched off.
The browser key for the sign-in can change too, if Google has replaced it since the last deployment.

```bash
tofu -chdir=infra/environments/dev apply tfplan.v47
```

Then delete both plan files. They contain the values from your variables file. Git ignores both names.

```bash
rm infra/environments/dev/tfplan.secret infra/environments/dev/tfplan.v47
```

## 6. First sign-in and migrations

The API now starts without the database. This must answer with `"enabled":true` and your contact address:

```bash
curl -s "$(tofu -chdir=infra/environments/dev output -raw api_origin)/guest/config"
```

**Sign in to the web app with your own account.** The first sign-in connects the API to the database and applies three migrations:

| Migration | What it does |
| :-- | :-- |
| `0002_guest_access.sql` | Adds guest accounts, invitations, sessions and limits |
| `0003_drop_unused_vector_index.sql` | Removes a search index that was never used |
| `0004_fair_guest_allowance.sql` | Adds the fields for the fair allowance |

Check that your notebooks are still there and that one question gets an answer.

### Connect the guest tool

The guest tool runs on your computer and uses the API's database account. This gives you the right to do so for four hours:

```bash
gcloud iam service-accounts add-iam-policy-binding $API_SA --project=$PROJECT --member="user:$(gcloud config get-value account)" --role=roles/iam.serviceAccountTokenCreator --condition="expression=request.time < timestamp('$(date -u -v+4H +%Y-%m-%dT%H:%M:%SZ)'),title=guest-admin"
```

Start the connection in a second terminal and leave it open. Set the variables from step 1 there first.

```bash
cloud-sql-proxy --port=55432 --auto-iam-authn --impersonate-service-account=$API_SA "${PROJECT}:${REGION}:everlast-dev-pg"
```

In the first terminal:

```bash
export PGHOST=127.0.0.1 PGPORT=55432 PGDATABASE=everlast PGUSER=everlast-dev-api-sa@$PROJECT.iam
```

```bash
export GCS_WORKSPACE_BUCKET=$(tofu -chdir=infra/environments/dev output -raw workspace_bucket_name) WEB_ORIGIN=$(tofu -chdir=infra/environments/dev output -raw web_origin)
```

```bash
node scripts/guest-admin.mjs list
```

An empty list means that all migrations are applied. If one is missing, the tool names it and stops.

## 7. Smoke check

Create a test guest with a small limit. Two hours leave enough time for the pause.

```bash
node scripts/guest-admin.mjs create --label "smoke-test" --hours 2 --max-requests 2
```

Pause the database, so that the check starts like a real visit:

```bash
gcloud sql instances patch everlast-dev-pg --activation-policy=NEVER --project=$PROJECT
```

This shows whether the database is on (`ALWAYS`) or paused (`NEVER`):

```bash
gcloud sql instances describe everlast-dev-pg --format="value(settings.activationPolicy)" --project=$PROJECT
```

Use a private browser window for the guest. Write down what you see, including failures.

| # | Do this | Expected | Seen |
| :-- | :-- | :-- | :-- |
| 1 | Open `<web origin>/invite/invalid-code-test` | "Invalid" screen with the contact address. The database stays `NEVER` | As expected |
| 2 | Open the link of the test guest | Start screen, then the welcome screen. The database is `ALWAYS`. Note how long it took | **Failed twice** with "Internal server error", because the database was still starting. The third try worked, 3 minutes 44 seconds after the first |
| 3 | Read and accept the notice | The workspace opens. It shows the time left and 2 requests, but no account settings | As expected, also after a reload, after going back and after opening the link again |
| 4 | Create a notebook and upload a short text file | The file becomes ready. Still 2 requests left | As expected. Ready after about 18 seconds |
| 5 | Ask one question about the file | An answer with a source reference. 1 request left | As expected |
| 6 | Ask a second question, then a third | The second is answered. The third is not possible, and a notice names the limit. Notebook and answers stay readable | As expected. 2 of 2 requests and 19,328 of 200,000 tokens used |
| 7 | Close every tab of the app, but keep the private window open with an empty tab. Wait 35 minutes | The database is `NEVER` | As expected. It paused by itself 30 minutes after the last request |
| 8 | Open the web app again in that private window | The start screen, then the notebook from before | **Not completed.** With the corrected version, the start screen stayed without an error. But the check began 3 minutes before the session ended, so the guest was locked out before the database was ready |
| 9 | Run `node scripts/guest-admin.mjs list`, then `revoke <guest-user-id>` | 2 of 2 requests used. The guest is locked out at the next click, and `list` shows `locked` | `list` showed 2 of 2 requests, then `locked`. The lockout at the next click could not be seen, because the session had already ended |
| 10 | Close every tab of the app and wait 35 minutes again. Do not pause the database by hand here, because the API would not notice. Then sign in with your own account | The app starts the database, and your notebooks open | |

If step 4 stays unfinished, the worker may be missing rights on the new tables. The rights were set up for future tables in the
[v4.5 deployment](deploy-v4.5-cutover.md#grant-the-worker-access-to-the-tables-unverified). Repeat its four `GRANT` and `ALTER` lines, without the check
below them, because that check expects the old schema.

The results belong in the [validation record](../specs/022-guest-invitation-access/validation.md). A step that was not run is `UNAVAILABLE`.

### What the first run showed

- **The app said "ready" too early.** Google reports a running database seconds after the start command. The database could be used only about three minutes
  later, and it restarts once on the way. Now the app waits until a connection works and the database has been up for 30 seconds.
- **A start takes 3 to 4 minutes,** not 30 to 90 seconds as the start screen said. The text is corrected.
- **The first deployment stopped** because Google rejected one alert rule. The rule is corrected.
- **The command for the database connection failed in zsh,** the standard shell on a Mac. It is corrected above.

The corrected app is on `dev` since 2026-12-30, 23:49 UTC ([pull request 308](https://github.com/lukas-zech-software/everlast-lm/pull/308)). An invitation from a paused database (step 2) worked with it on
2026-12-31, in 3 minutes 44 seconds. Not seen with it yet: a returning guest and the owner's sign-in from a paused database (steps 8 and 10), and the lockout at the next click (step 9). The project owner accepted these three steps without a run on 2027-01-02, for release v4.7.0. To run them later, start step 8 at least 10 minutes before the session ends.

### Clean up

Stop the database connection in the second terminal, then remove the temporary right:

```bash
gcloud iam service-accounts remove-iam-policy-binding $API_SA --project=$PROJECT --member="user:$(gcloud config get-value account)" --role=roles/iam.serviceAccountTokenCreator --all
```

You need the right and the connection again whenever you create, list or revoke guests. The database must be running then.

## Measure the first guests

The [measures and targets](../specs/022-guest-invitation-access/story/03-measures.md) are agreed. The
[report guide](../business-intelligence/README.md#report-on-invited-guests) explains how to create the report. It must run at most 29 days after the day of the
first visit, because Google deletes the records. Write that day down.

## What it costs

| Item | Cost |
| :-- | --: |
| Database while it runs | About $0.07 to $0.09 per hour, from the $50 to $65 per month in the [infrastructure guide](../infra/README.md#7-finops--demo-operations-d4--architecture-5455) |
| Database while it is paused | About $3.40 per month for storage, as before |
| AI use of one guest | At most €1.50 |

- **The AI limit** assumes that all 200,000 tokens are charged at €7.51 per million, the highest price of the chat model from 1 January 2027
  ([price list](../business-intelligence/pricing/prices.json)). Real use is cheaper, because most tokens are input.
- **A visit** keeps the database running until 30 minutes after the last action. A guest who is active for 24 hours costs about $2 for the database.
- **Not included:** Cloud Run, storage and code execution. Real costs per guest are not measured yet.
- **What saves money:** the database now pauses by itself, also after your own use.

## The way back

Start with the smallest step that solves the problem.

**1. Lock one guest.** Run `node scripts/guest-admin.mjs revoke <guest-user-id>`. The guest's notebooks are kept.

**2. Switch guest access off.** The app then needs the running database at its start, so start it first:

```bash
gcloud sql instances patch everlast-dev-pg --activation-policy=ALWAYS --project=$PROJECT
```

Set `guest_access_enabled = false` and `db_activation_policy = "ALWAYS"` in the variables file. Then plan and apply as in step 5. This also deletes the
guest secret, so all guest sessions end. The database no longer pauses by itself. To switch guest access on again, repeat step 4.

**3. Go back to the old version.** Do step 2, but also put the old image names back. The migrations stay: the old version ignores them, and they only
added fields with default values and removed an unused index. This follows from the code and was not tried.

**4. Restore the backup.** Only if data was damaged. It replaces everything that was stored after the backup, so it needs a separate decision.
