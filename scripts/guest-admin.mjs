#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createObjectStorage, GcsGuestGateStorage } from "../packages/cloud/src/index.ts";
import { GUEST_DEFAULT_LIMITS } from "../packages/contracts/src/index.ts";
import {
  createPool,
  databaseConfigFromEnv,
  listGuestAccounts,
  lockGuestAccount,
  provisionGuestInvitation,
  runMigrations,
} from "../packages/db/src/index.ts";

/**
 * Owner-only administrative CLI for Guest Invitation & Time-Limited Demo Access
 * (FR-GA-01, FR-GA-02, FR-GA-05, D22, D31, contracts/guest-cli.md).
 *
 * Commands:
 *   node scripts/guest-admin.mjs create [options]
 *   node scripts/guest-admin.mjs list [--status provisioned|active|locked] [--json]
 *   node scripts/guest-admin.mjs revoke <guest-user-id>
 */

function parseFlags(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

function parsePositiveInt(value, fallback, name) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`--${name} must be a positive integer`);
  }
  return n;
}

const USAGE_TEXT = [
  "Usage:",
  "  node scripts/guest-admin.mjs create [--label <note>] [--hours 24] [--invite-ttl-days 7] [--max-requests 30] [--max-tokens 200000] [--max-output-tokens 2048] [--max-prompt-chars 2000] [--max-notebooks 3] [--max-sources 5] [--max-source-bytes 10000000] [--max-source-words 50000] [--web-origin <url>]",
  "  node scripts/guest-admin.mjs list [--status provisioned|active|locked] [--json]",
  "  node scripts/guest-admin.mjs revoke <guest-user-id>",
].join("\n");

async function handleCreate({ pool, gateStorage, flags, stdout }) {
  const code = randomBytes(32).toString("base64url");
  const codeHash = createHash("sha256").update(code, "utf8").digest("hex");
  const webOrigin = String(
    flags["web-origin"] ?? process.env.WEB_ORIGIN ?? "http://localhost:3000",
  ).replace(/\/+$/, "");

  const provisioned = await provisionGuestInvitation(pool, {
    codeHash,
    label: typeof flags.label === "string" ? flags.label : undefined,
    sessionDurationHours: parsePositiveInt(
      flags.hours,
      GUEST_DEFAULT_LIMITS.sessionDurationHours,
      "hours",
    ),
    inviteTtlDays: parsePositiveInt(
      flags["invite-ttl-days"],
      GUEST_DEFAULT_LIMITS.inviteTtlDays,
      "invite-ttl-days",
    ),
    maxAiRequests: parsePositiveInt(
      flags["max-requests"],
      GUEST_DEFAULT_LIMITS.maxAiRequests,
      "max-requests",
    ),
    maxTotalTokens: parsePositiveInt(
      flags["max-tokens"],
      GUEST_DEFAULT_LIMITS.maxTotalTokens,
      "max-tokens",
    ),
    maxOutputTokensPerCall: parsePositiveInt(
      flags["max-output-tokens"],
      GUEST_DEFAULT_LIMITS.maxOutputTokensPerCall,
      "max-output-tokens",
    ),
    maxPromptChars: parsePositiveInt(
      flags["max-prompt-chars"],
      GUEST_DEFAULT_LIMITS.maxPromptChars,
      "max-prompt-chars",
    ),
    maxNotebooks: parsePositiveInt(
      flags["max-notebooks"],
      GUEST_DEFAULT_LIMITS.maxNotebooks,
      "max-notebooks",
    ),
    maxSourcesPerNotebook: parsePositiveInt(
      flags["max-sources"],
      GUEST_DEFAULT_LIMITS.maxSourcesPerNotebook,
      "max-sources",
    ),
    maxSourceBytes: parsePositiveInt(
      flags["max-source-bytes"],
      GUEST_DEFAULT_LIMITS.maxSourceBytes,
      "max-source-bytes",
    ),
    maxSourceWords: parsePositiveInt(
      flags["max-source-words"],
      GUEST_DEFAULT_LIMITS.maxSourceWords,
      "max-source-words",
    ),
  });

  try {
    await gateStorage.putInvitationManifest({
      codeHash,
      invitationId: provisioned.invitationId,
      guestUserId: provisioned.guestUserId,
      inviteExpiresAt: provisioned.inviteExpiresAt,
    });
  } catch (err) {
    await lockGuestAccount(pool, provisioned.guestUserId, { reason: "revoked" }).catch(
      () => undefined,
    );
    throw err;
  }

  stdout(`Guest User ID:   ${provisioned.guestUserId}`);
  stdout(`Invitation ID:   ${provisioned.invitationId}`);
  stdout(`Session Hours:   ${provisioned.sessionDurationHours}h`);
  stdout(`Invite Expires:  ${provisioned.inviteExpiresAt.toISOString()}`);
  stdout(`One-Time URL:    ${webOrigin}/invite/${code}`);
  stdout("(Save this URL now — the activation code is hashed and cannot be displayed again.)");
  return 0;
}

async function handleList({ pool, flags, stdout }) {
  const status = typeof flags.status === "string" ? flags.status : undefined;
  if (status && !["provisioned", "active", "locked"].includes(status)) {
    throw new Error("--status must be one of provisioned, active, locked");
  }
  const accounts = await listGuestAccounts(pool, status);
  if (flags.json) {
    stdout(JSON.stringify(accounts, null, 2));
    return 0;
  }
  if (accounts.length === 0) {
    stdout("No guest accounts found.");
    return 0;
  }
  for (const a of accounts) {
    stdout(
      `${a.guestUserId} | ${a.guestStatus.padEnd(11)} | label=${a.label ?? "-"} | disclaimer=${a.disclaimerAccepted} | req=${a.requestsUsed}/${a.maxAiRequests} | tok=${a.tokensUsed}/${a.maxTotalTokens} | nb=${a.notebookCount} | exp=${a.expiresAt ? a.expiresAt.toISOString() : "-"}`,
    );
  }
  return 0;
}

async function handleRevoke({ pool, gateStorage, positional, stdout, stderr }) {
  const guestUserId = positional[0];
  if (!guestUserId) {
    throw new Error("Usage: node scripts/guest-admin.mjs revoke <guest-user-id>");
  }
  const locked = await lockGuestAccount(pool, guestUserId, { reason: "revoked" });
  if (!locked) {
    stderr(`Guest account ${guestUserId} not found.`);
    return 1;
  }
  await gateStorage.writeRevocationTombstone(guestUserId, "revoked");
  if (locked.codeHash) {
    await gateStorage.markInvitationManifestStatus(locked.codeHash, "revoked");
  }
  stdout(
    locked.alreadyLocked
      ? `Guest ${guestUserId} was already locked (revocation tombstone ensured).`
      : `Guest ${guestUserId} permanently locked and revoked (notebooks preserved).`,
  );
  return 0;
}

export async function runGuestAdminCli(argv, injected = {}) {
  const stdout = injected.stdout ?? ((line) => console.log(line));
  const stderr = injected.stderr ?? ((line) => console.error(line));
  const [command, ...rest] = argv;

  if (!command || command === "--help" || command === "-h") {
    stdout(USAGE_TEXT);
    return 0;
  }

  const ownsPool = !injected.pool;
  const pool = injected.pool ?? createPool(databaseConfigFromEnv(process.env));
  const gateStorage =
    injected.gateStorage ?? new GcsGuestGateStorage(createObjectStorage(process.env));

  try {
    if (ownsPool) {
      await runMigrations(pool);
    }
    const { flags, positional } = parseFlags(rest);
    if (command === "create") {
      return await handleCreate({ pool, gateStorage, flags, stdout });
    }
    if (command === "list") {
      return await handleList({ pool, flags, stdout });
    }
    if (command === "revoke") {
      return await handleRevoke({ pool, gateStorage, positional, stdout, stderr });
    }

    stderr(`Unknown command: ${command}`);
    return 1;
  } catch (err) {
    stderr(err instanceof Error ? err.message : String(err));
    return 1;
  } finally {
    if (ownsPool && !pool.ended) {
      await pool.end().catch(() => undefined);
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const exitCode = await runGuestAdminCli(process.argv.slice(2));
  process.exit(exitCode);
}
