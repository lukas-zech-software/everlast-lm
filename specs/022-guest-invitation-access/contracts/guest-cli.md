# Owner CLI Contract (Package 4.5.8)

**Traceability**: `FR-GA-01`, `FR-GA-02`, `FR-GA-05`, `D22`/`DEV-06`, `D32`.

`node scripts/guest-admin.mjs` starts the owner-only NestJS standalone app in `apps/guest-admin` for provisioning guest accounts, generating one-time invitation links, auditing active/locked guests, and revoking access. It runs locally against the target database (`DATABASE_URL` or Cloud SQL Proxy) and GCS workspace bucket (`GCS_WORKSPACE_BUCKET`) with keyless ADC. It has no HTTP listener and ships separately from the API image.

**Schema precondition**: Before `create`, `list` or `revoke`, the CLI checks `schema_migrations` read-only. If any migration in the checkout is not applied, it names the pending migrations on stderr and exits `1` without running the command. It never applies migrations. `--help` and argument errors need no database.

---

## Commands

### 1. Provision Guest Account & Invitation (`create`)

```bash
node scripts/guest-admin.mjs create \
  [--label "<owner-note>"] \
  [--hours 24] \
  [--invite-ttl-days 7] \
  [--max-requests 30] \
  [--max-tokens 200000] \
  [--max-output-tokens 2048] \
  [--max-prompt-chars 2000] \
  [--max-notebooks 3] \
  [--max-sources 5] \
  [--max-source-bytes 10000000] \
  [--max-source-words 50000] \
  [--web-origin "https://everlast-dev-web-...run.app"]
```

- **Behavior**:
  1. Generates 32 bytes (256 bits) of cryptographic randomness encoded as URL-safe base64 (`code`) and computes `code_hash = sha256(code)`.
  2. Inside a single PostgreSQL transaction: inserts `users` (`account_type = 'guest'`, `guest_status = 'provisioned'`, `issuer = 'everlast:guest'`, `subject = 'guest:<uuid>'`, `email = NULL`), `guest_quota_ledgers` (with defaults or flag overrides), and `guest_invitations` (`status = 'pending'`, `code_hash`).
  3. Writes the GCS pre-wake manifest `guest-gate/invitations/<code_hash>.json` (`status: "pending"`). If the GCS write fails, locks the guest in a compensating database transaction and exits non-zero without printing an invitation.
  4. Prints the guest and invitation UUIDs, session duration, invite expiry, and the **one-time invitation URL** (`${webOrigin}/invite/${code}`) **once** to stdout (never stored in plaintext).
- **Exit codes**: `0` on success; `1` on validation, DB, or GCS error.

### 2. List Guest Accounts & Usage (`list`)

```bash
node scripts/guest-admin.mjs list [--status provisioned|active|locked] [--json]
```

- **Behavior**: Queries `users` (`account_type = 'guest'`) joined with `guest_invitations` and `guest_quota_ledgers`; prints table (or JSON) with `guest_user_id`, `label`, `status`, `expires_at`, `disclaimer_accepted`, `requests_used / max_requests`, `tokens_used / max_tokens`, and notebook count. Never prints activation codes (only hashes exist).

### 3. Revoke / Lock Guest Access (`revoke`)

```bash
node scripts/guest-admin.mjs revoke <guest-user-id>
```

- **Behavior**:
  1. Inside a single PostgreSQL transaction: transitions `users.guest_status = 'locked'`, sets `guest_locked_at = now()`, sets `guest_sessions.revoked_at = now()` for all open sessions, and transitions `guest_invitations.status = 'revoked'` (if pending) or `'invalidated'` (if redeemed). Preserves all guest notebooks/sources/chats/notes/artifacts untouched (`FR-GA-02`).
  2. Removes/updates the GCS pre-wake manifest `guest-gate/invitations/<code_hash>.json` AND writes the GCS revocation tombstone `guest-gate/revoked/<guest-user-id>.json`.
- **Idempotency**: Revoking an already-locked guest succeeds cleanly and ensures GCS tombstones are present.
