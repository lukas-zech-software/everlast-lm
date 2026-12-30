# Infrastructure Contract: OpenTofu Changes (Package 4.5.8)

**Traceability**: `FR-GA-01..06`, `D3`, `D4`, `D14`, `D16`, `D29`/`DEV-10`, `D32`, `CC-07`, `CC-08`.

All changes stay inside `infra/` as OpenTofu IaC. **Zero new Google Cloud APIs** are enabled (`sqladmin.googleapis.com`, `storage.googleapis.com`, `secretmanager.googleapis.com`, `cloudtasks.googleapis.com`, and `run.googleapis.com` are already in `infra/modules/project_services/main.tf`). **Zero new Cloud Run services** and **zero new datastores** are added.

---

## 1. New Input Variables (`infra/stacks/v1_foundation/variables.tf` & `infra/environments/*/variables.tf`)

| Variable | Type | Default | Constraint / Purpose |
| :--- | :--- | :--- | :--- |
| `guest_access_enabled` | `bool` | `false` | Master feature switch (`GUEST_ACCESS_ENABLED`). When `false`, `everlast-api` keeps eager DB startup and rejects `/guest/*` with `404`. |
| `guest_contact_email` | `string` | `""` | Owner contact email (`GUEST_CONTACT_EMAIL`) passed to both `everlast-api` and `everlast-web`. Precondition fails plan if `guest_access_enabled == true && trimspace(guest_contact_email) == ""`. |
| `guest_idle_pause_minutes` | `number` | `30` | Idle auto-pause threshold (`GUEST_IDLE_PAUSE_MINUTES`, `>= 5` and `<= 240`). |

---

## 2. IAM Changes (`infra/modules/iam_identity/main.tf`)

- **Custom role `everlast_<env>_sql_lifecycle`** (created when `guest_access_enabled = true`):
  - Permissions: `["cloudsql.instances.get", "cloudsql.instances.update"]` ONLY (cannot create, delete, export, or modify IAM users).
  - Bound to `everlast-<env>-api-sa` (`google_project_iam_member`), enabling `everlast-api` to inspect and patch `activationPolicy` (`ALWAYS` ↔ `NEVER`) on `everlast-<env>-pg` via keyless ADC.
- **`everlast-web-sa` unchanged**: Keeps ONLY `roles/logging.logWriter` (`D26`, `CC-09`).
- **Existing `tasks_invoker` SA reused**: Cloud Tasks already uses `everlast-<env>-tasks-sa` for OIDC tokens; `everlast-api` verifies its OIDC JWT email on `POST /internal/idle-check`.

---

## 3. Secret Manager (`infra/modules/storage_secrets/main.tf`)

- Add secret `everlast-<env>-guest-session-secret` (regional replication in `europe-west4`, `D3`) holding the HMAC-SHA256 signing key for `everlast_gst_v1.*` tokens, granted `roles/secretmanager.secretAccessor` exclusively to `everlast-<env>-api-sa` (never to `web`, `worker`, or `render`).
- Mounted onto `everlast-api` only, as `GUEST_SESSION_SECRET`, when `guest_access_enabled = true` and `mount_secrets = true`.

---

## 4. Database Drift Protection (`infra/modules/database/main.tf`)

- On `google_sql_database_instance.postgres`: add `lifecycle { ignore_changes = [settings[0].activation_policy] }` (with traceability comment referencing `FR-GA-04`, `D32`) so runtime wake-up/auto-pause transitions between `NEVER` and `ALWAYS` do not trigger unwanted restarts or drift on subsequent `tofu apply` runs.

---

## 5. Compute Environment Wiring (`infra/modules/compute/main.tf`)

- **`everlast-api`** (`min_instance_count = 0`, `api_max_instances = 1` unchanged per `D16`):
  - `GUEST_ACCESS_ENABLED = tostring(var.guest_access_enabled)`
  - `GUEST_CONTACT_EMAIL = var.guest_contact_email`
  - `GUEST_IDLE_PAUSE_MINUTES = tostring(var.guest_idle_pause_minutes)`
  - `CLOUD_SQL_INSTANCE_NAME = "${local.name_prefix}-pg"` (so `SqlInstanceController` targets only this environment's instance)
  - `GUEST_SESSION_SECRET` via `secret_key_ref` when enabled
  - Precondition: `guest_access_enabled == false || trimspace(guest_contact_email) != ""`
- **`everlast-web`** (`min_instance_count = 0` unchanged):
  - `GUEST_ACCESS_ENABLED = tostring(var.guest_access_enabled)`
  - `GUEST_CONTACT_EMAIL = var.guest_contact_email`
- **`DEV-10` precondition unchanged**: `telemetry_content_mode == "redacted" || environment == "dev"` continues to fail plans that attempt `full` on `staging` or `prod` (`D29` amended 2026-12-21).

---

## 6. Verification (`tofu test`)

Mocked OpenTofu unit tests (`infra/modules/*/tests/*.tftest.hcl`) verify:
1. `guest_access_enabled = true` with empty `guest_contact_email` fails plan (fail-closed, `FR-GA-06`).
2. `guest_access_enabled = true` grants ONLY `cloudsql.instances.get` and `cloudsql.instances.update` to `api-sa` and zero new roles to `web-sa`.
3. `guest_access_enabled = false` adds zero SQL lifecycle IAM bindings and keeps `GUEST_ACCESS_ENABLED = "false"`.
4. `DEV-10` precondition continues rejecting `telemetry_content_mode = "full"` on `staging`/`prod`.
