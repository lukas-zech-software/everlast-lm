# Guest admin CLI

A local command-line tool for the project owner. It creates time-limited guest invitations, shows what each guest has used and revokes access. There is no self-registration: a guest account exists only because the owner created it here.

It is a small [NestJS standalone application](src/main.ts) without an HTTP listener. It runs on the owner's machine and is not part of the API image.

## Usage

Run the commands from the repository root after `pnpm install --frozen-lockfile`.

```sh
# Create an account and print its one-time invitation link
node scripts/guest-admin.mjs create --label "demo" --hours 24 --web-origin "https://<web-origin>"

# Show accounts with their status and usage
node scripts/guest-admin.mjs list --status active

# Lock an account permanently
node scripts/guest-admin.mjs revoke <guest-user-id>
```

`--help` prints every option and needs no database or cloud configuration. Errors go to stderr with exit code 1.

> [!IMPORTANT]
> `create` prints the invitation link once. Only a SHA-256 hash of the code is stored, so a lost link cannot be recovered. Revoke that guest and create a new one.

### `create` options

| Option | Default | Limits |
| :-- | --: | :-- |
| `--label` | none | Owner's note, shown in `list` |
| `--hours` | 24 | Access time, counted from redemption |
| `--invite-ttl-days` | 7 | Days until an unused link expires |
| `--max-requests` | 30 | AI requests per account |
| `--max-tokens` | 200000 | Input and output tokens per account |
| `--max-output-tokens` | 2048 | Output tokens per model call |
| `--max-prompt-chars` | 2000 | Characters per prompt |
| `--max-notebooks` | 3 | Notebooks per account |
| `--max-sources` | 5 | Sources per notebook |
| `--max-source-bytes` | 10000000 | Bytes per source |
| `--max-source-words` | 50000 | Words per source |
| `--web-origin` | `WEB_ORIGIN`, then `http://localhost:3000` | Base URL of the printed link |

`list` accepts `--status provisioned|active|locked` and `--json`. An account is `provisioned` until the guest redeems the link, then `active`, and `locked` after expiry or revocation.

## Configuration

The CLI needs the same database and object storage as the API that will redeem the invitation.

| Variable | Purpose |
| :-- | :-- |
| `DATABASE_URL` | PostgreSQL connection. The standard `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` and `PGPASSWORD` variables work too. |
| `GCS_WORKSPACE_BUCKET` | Workspace bucket, accessed with Application Default Credentials. `STORAGE_BUCKET` takes precedence if both are set. |
| `LOCAL_STORAGE_DIR` | Local storage directory when no bucket is set. Defaults to `.local/storage`. |
| `WEB_ORIGIN` | Default for `--web-origin` |

For a cloud environment, connect through the Cloud SQL Auth Proxy. The Cloud SQL instance must be running, because the CLI does not wake a paused one.

> [!NOTE]
> The CLI never applies database migrations. If the database is missing any migration in this checkout, `create`, `list` and `revoke` name the pending ones and exit with code 1 without doing anything. Use a checkout that matches the deployed version, or migrate the database separately first.

## How it works

- **Create** writes the account, its quotas and the invitation in one PostgreSQL transaction, then publishes a manifest to object storage. The API uses that manifest to check a link before it wakes a paused database. If publishing fails, the CLI locks the new account and prints no link.
- **Revoke** locks the account and ends its sessions in PostgreSQL first, then writes a revocation marker to object storage and updates the manifest. If the storage step fails, run the command again: it is safe to repeat. The guest's notebooks are kept.

| File | Responsibility |
| :-- | :-- |
| [`src/main.ts`](src/main.ts) | Starts the application context and sets the exit code |
| [`src/cli.ts`](src/cli.ts) | Parses arguments and formats output |
| [`src/guest-admin.service.ts`](src/guest-admin.service.ts) | Coordinates the database and storage steps |
| [`src/guest-admin.module.ts`](src/guest-admin.module.ts) | Wires the PostgreSQL and storage adapters |

## Tests

The [tests](test/guest-admin.test.mjs) run the CLI as a child process against a temporary PostgreSQL database and local storage. They cover output, exit codes, a failed manifest write, a repeated revocation and the refusal to run with pending migrations.

```sh
pnpm db:test:up
export TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast
pnpm --filter @everlast-lm/guest-admin test
```

## Related documents

- [CLI contract](../../specs/022-guest-invitation-access/contracts/guest-cli.md) (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`)
- [Decision D32: guest invitations, database wake-up and quotas](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)
- [Requirements for package 4.5.8](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md)
