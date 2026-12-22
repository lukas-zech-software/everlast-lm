import { parseArgs } from "node:util";
import { GuestStatusSchema, type GuestStatus } from "@everlast-lm/contracts";
import type { CreateInvitation, GuestAdminService } from "./guest-admin.service.ts";

const ENTRY = "node scripts/guest-admin.mjs";
const USAGE = [
  "Usage:",
  `  ${ENTRY} create [--label <note>] [--hours 24] [--invite-ttl-days 7] [--max-requests 30] [--max-tokens 200000] [--max-output-tokens 2048] [--max-prompt-chars 2000] [--max-notebooks 3] [--max-sources 5] [--max-source-bytes 10000000] [--max-source-words 50000] [--web-origin <url>]`,
  `  ${ENTRY} list [--status provisioned|active|locked] [--json]`,
  `  ${ENTRY} revoke <guest-user-id>`,
].join("\n");

type Command =
  | { kind: "help" }
  | { kind: "create"; input: CreateInvitation; webOrigin: string }
  | { kind: "list"; status: GuestStatus | undefined; json: boolean }
  | { kind: "revoke"; guestUserId: string };

function positiveInt(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`--${flag} must be a positive integer`);
  }
  return number;
}

function parseCreate(args: string[]): Extract<Command, { kind: "create" }> {
  const { values } = parseArgs({
    args,
    options: {
      label: { type: "string" },
      hours: { type: "string" },
      "invite-ttl-days": { type: "string" },
      "max-requests": { type: "string" },
      "max-tokens": { type: "string" },
      "max-output-tokens": { type: "string" },
      "max-prompt-chars": { type: "string" },
      "max-notebooks": { type: "string" },
      "max-sources": { type: "string" },
      "max-source-bytes": { type: "string" },
      "max-source-words": { type: "string" },
      "web-origin": { type: "string" },
    },
  });
  const webOrigin = values["web-origin"] ?? process.env.WEB_ORIGIN ?? "http://localhost:3000";
  return {
    kind: "create",
    webOrigin: webOrigin.replace(/\/+$/, ""),
    input: {
      label: values.label,
      sessionDurationHours: positiveInt(values.hours, "hours"),
      inviteTtlDays: positiveInt(values["invite-ttl-days"], "invite-ttl-days"),
      maxAiRequests: positiveInt(values["max-requests"], "max-requests"),
      maxTotalTokens: positiveInt(values["max-tokens"], "max-tokens"),
      maxOutputTokensPerCall: positiveInt(values["max-output-tokens"], "max-output-tokens"),
      maxPromptChars: positiveInt(values["max-prompt-chars"], "max-prompt-chars"),
      maxNotebooks: positiveInt(values["max-notebooks"], "max-notebooks"),
      maxSourcesPerNotebook: positiveInt(values["max-sources"], "max-sources"),
      maxSourceBytes: positiveInt(values["max-source-bytes"], "max-source-bytes"),
      maxSourceWords: positiveInt(values["max-source-words"], "max-source-words"),
    },
  };
}

function parseList(args: string[]): Extract<Command, { kind: "list" }> {
  const { values } = parseArgs({
    args,
    options: { status: { type: "string" }, json: { type: "boolean" } },
  });
  const status = GuestStatusSchema.optional().safeParse(values.status);
  if (!status.success) {
    throw new Error("--status must be one of provisioned, active, locked");
  }
  return { kind: "list", status: status.data, json: values.json ?? false };
}

export function parseCommand([name, ...args]: string[]): Command {
  switch (name) {
    case undefined:
    case "--help":
    case "-h":
      return { kind: "help" };
    case "create":
      return parseCreate(args);
    case "list":
      return parseList(args);
    case "revoke": {
      const { positionals } = parseArgs({ args, allowPositionals: true });
      const [guestUserId] = positionals;
      if (!guestUserId || positionals.length !== 1) {
        throw new Error(`Usage: ${ENTRY} revoke <guest-user-id>`);
      }
      return { kind: "revoke", guestUserId };
    }
    default:
      throw new Error(`Unknown command: ${name}`);
  }
}

export function writeHelp(): void {
  process.stdout.write(`${USAGE}\n`);
}

async function listAccounts(
  command: Extract<Command, { kind: "list" }>,
  admin: GuestAdminService,
): Promise<void> {
  const accounts = await admin.list(command.status);
  if (command.json) {
    process.stdout.write(`${JSON.stringify(accounts, null, 2)}\n`);
    return;
  }
  if (accounts.length === 0) {
    process.stdout.write("No guest accounts found.\n");
    return;
  }
  for (const account of accounts) {
    const { guestUserId, guestStatus, label, disclaimerAccepted, requestsUsed, maxAiRequests } =
      account;
    const { tokensUsed, maxTotalTokens, notebookCount, expiresAt } = account;
    process.stdout.write(
      `${guestUserId} | ${guestStatus.padEnd(11)} | label=${label ?? "-"} | disclaimer=${disclaimerAccepted} | req=${requestsUsed}/${maxAiRequests} | tok=${tokensUsed}/${maxTotalTokens} | nb=${notebookCount} | exp=${expiresAt?.toISOString() ?? "-"}\n`,
    );
  }
}

export async function executeCommand(
  command: Exclude<Command, { kind: "help" }>,
  admin: GuestAdminService,
): Promise<void> {
  switch (command.kind) {
    case "create": {
      const guest = await admin.create(command.input);
      process.stdout.write(
        [
          `Guest User ID:   ${guest.guestUserId}`,
          `Invitation ID:   ${guest.invitationId}`,
          `Session Hours:   ${guest.sessionDurationHours}h`,
          `Invite Expires:  ${guest.inviteExpiresAt.toISOString()}`,
          `One-Time URL:    ${command.webOrigin}/invite/${guest.code}`,
          "(Save this URL now — the activation code is hashed and cannot be displayed again.)",
          "",
        ].join("\n"),
      );
      break;
    }
    case "list":
      await listAccounts(command, admin);
      break;
    case "revoke": {
      const { guestUserId } = command;
      const locked = await admin.revoke(guestUserId);
      if (!locked) throw new Error(`Guest account ${guestUserId} not found.`);
      process.stdout.write(
        locked.alreadyLocked
          ? `Guest ${guestUserId} was already locked (revocation tombstone ensured).\n`
          : `Guest ${guestUserId} permanently locked and revoked (notebooks preserved).\n`,
      );
      break;
    }
  }
}
