import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function parseJsonLines(filePath) {
  if (!existsSync(filePath)) {
    return [];
  }
  const records = [];
  for (const line of readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    try {
      records.push(JSON.parse(trimmed));
    } catch {
      // Ignore truncated trailing JSONL lines.
    }
  }
  return records;
}

function walkJsonlFiles(rootDir, minMtimeMs = 0) {
  if (!existsSync(rootDir)) {
    return [];
  }
  const found = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.name.endsWith(".jsonl") && statSync(fullPath).mtimeMs >= minMtimeMs) {
        found.push(fullPath);
      }
    }
  }
  return found.sort();
}

function normalizePathSafe(targetPath) {
  if (!targetPath) {
    return "";
  }
  return existsSync(targetPath) ? realpathSync(targetPath) : targetPath;
}

export function parseSpecifyRunTelemetry(worktreePath, explicitRunId) {
  const runsRoot = join(worktreePath, ".specify", "workflows", "runs");
  if (!existsSync(runsRoot)) {
    return {
      runId: null,
      status: "unavailable",
      totalDurationMs: 0,
      convergenceIterations: 0,
      steps: [],
    };
  }
  const runDirs = readdirSync(runsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => statSync(join(runsRoot, b)).mtimeMs - statSync(join(runsRoot, a)).mtimeMs);

  const selectedRunId = explicitRunId ?? runDirs[0] ?? null;
  if (!selectedRunId) {
    return {
      runId: null,
      status: "unavailable",
      totalDurationMs: 0,
      convergenceIterations: 0,
      steps: [],
    };
  }

  const runDir = join(runsRoot, selectedRunId);
  const events = parseJsonLines(join(runDir, "log.jsonl"));
  const statePath = join(runDir, "state.json");
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
  return summarizeSpecifyEvents(selectedRunId, events, state);
}

function computeTimestampSpan(timestamps) {
  if (timestamps.length === 0) {
    return 0;
  }
  return Math.max(0, Math.max(...timestamps) - Math.min(...timestamps));
}

function stepDurationMs(startedAt, completedAt) {
  if (Number.isFinite(startedAt) && Number.isFinite(completedAt)) {
    return Math.max(0, completedAt - startedAt);
  }
  return 0;
}

function summarizeSpecifyEvents(runId, events, state) {
  const activeStarts = new Map();
  const validTimestamps = [];
  const steps = [];
  let convergenceIterations = 0;

  for (const ev of events) {
    const ts = ev.timestamp ? Date.parse(ev.timestamp) : Number.NaN;
    if (Number.isFinite(ts)) {
      validTimestamps.push(ts);
    }
    if (ev.event === "step_started" && ev.step_id) {
      activeStarts.set(ev.step_id, ts);
      if (ev.step_id === "converge") {
        convergenceIterations += 1;
      }
    } else if (ev.event === "step_completed" && ev.step_id) {
      steps.push({
        stepId: ev.step_id,
        status: ev.status ?? "unknown",
        durationMs: stepDurationMs(activeStarts.get(ev.step_id), ts),
      });
    }
  }

  return {
    runId,
    status: state.status ?? "unknown",
    totalDurationMs: computeTimestampSpan(validTimestamps),
    convergenceIterations,
    steps,
  };
}

function emptyUsage(integration) {
  return {
    integration,
    sessionsMatched: 0,
    models: [],
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    toolCallCount: 0,
    toolEvents: [],
  };
}

function extractCodexToolEvent(record, toolEvents) {
  const payload = record.payload;
  if (!payload || typeof payload !== "object") {
    return;
  }
  if (payload.type === "function_call" || payload.type === "custom_tool_call") {
    toolEvents.push({
      name: String(payload.name ?? "unknown"),
      summary: String(payload.arguments ?? payload.input ?? "").slice(0, 600),
    });
  }
}

function parseCodexSessionFile(filePath, canonicalWorktree, accumulator, seenResponses) {
  const records = parseJsonLines(filePath);
  const matchesWorktree = records.some((rec) => {
    const cwd = rec.payload?.cwd;
    return typeof cwd === "string" && normalizePathSafe(cwd).startsWith(canonicalWorktree);
  });
  if (!matchesWorktree) {
    return false;
  }

  for (const rec of records) {
    if (rec.type === "response_item") {
      extractCodexToolEvent(rec, accumulator.toolEvents);
      continue;
    }
    if (rec.type !== "token_usage_record" || !rec.payload?.usage) {
      continue;
    }
    const dedupeKey = String(
      rec.payload.response_id ?? rec.payload.turn_id ?? `${filePath}:${accumulator.totalTokens}`,
    );
    if (seenResponses.has(dedupeKey)) {
      continue;
    }
    seenResponses.add(dedupeKey);
    const usage = rec.payload.usage;
    if (rec.payload.model) {
      accumulator.modelSet.add(String(rec.payload.model));
    }
    accumulator.inputTokens += Number(usage.input_tokens ?? 0);
    accumulator.cachedInputTokens += Number(usage.cached_input_tokens ?? 0);
    accumulator.cacheWriteInputTokens += Number(usage.cache_write_input_tokens ?? 0);
    accumulator.outputTokens += Number(usage.output_tokens ?? 0);
    accumulator.reasoningTokens += Number(usage.reasoning_output_tokens ?? 0);
    accumulator.totalTokens += Number(
      usage.total_tokens ?? Number(usage.input_tokens ?? 0) + Number(usage.output_tokens ?? 0),
    );
  }
  return true;
}

function collectCodexTelemetry(canonicalWorktree, minMtimeMs, homeDir) {
  const result = emptyUsage("codex");
  const acc = { ...result, modelSet: new Set() };
  const seenResponses = new Set();
  const files = walkJsonlFiles(join(homeDir, ".codex", "sessions"), minMtimeMs);
  for (const file of files) {
    if (parseCodexSessionFile(file, canonicalWorktree, acc, seenResponses)) {
      acc.sessionsMatched += 1;
    }
  }
  return finalizeAccumulator(acc);
}

function recordClaudeAssistantTurn(message, acc) {
  if (message.model) {
    acc.modelSet.add(String(message.model));
  }
  const usage = message.usage ?? {};
  const input = Number(usage.input_tokens ?? 0);
  const cacheRead = Number(usage.cache_read_input_tokens ?? 0);
  const cacheWrite = Number(usage.cache_creation_input_tokens ?? 0);
  const output = Number(usage.output_tokens ?? 0);
  const totalInput = input + cacheRead + cacheWrite;
  acc.inputTokens += totalInput;
  acc.cachedInputTokens += cacheRead;
  acc.cacheWriteInputTokens += cacheWrite;
  acc.outputTokens += output;
  acc.totalTokens += totalInput + output;

  const content = Array.isArray(message.content) ? message.content : [];
  for (const block of content) {
    if (block?.type === "tool_use") {
      acc.toolEvents.push({
        name: String(block.name ?? "unknown"),
        summary: JSON.stringify(block.input ?? {}).slice(0, 600),
      });
    }
  }
}

function parseClaudeSessionFile(filePath, canonicalWorktree, acc, seenMessages) {
  const records = parseJsonLines(filePath);
  const matchesWorktree = records.some(
    (rec) =>
      typeof rec.cwd === "string" && normalizePathSafe(rec.cwd).startsWith(canonicalWorktree),
  );
  if (!matchesWorktree) {
    return false;
  }

  for (const rec of records) {
    if (rec.type !== "assistant" || !rec.message) {
      continue;
    }
    const msgId = String(rec.message.id ?? rec.uuid ?? `${filePath}:${seenMessages.size}`);
    if (seenMessages.has(msgId)) {
      continue;
    }
    seenMessages.add(msgId);
    recordClaudeAssistantTurn(rec.message, acc);
  }
  return true;
}

function collectClaudeTelemetry(canonicalWorktree, minMtimeMs, homeDir) {
  const acc = { ...emptyUsage("claude"), modelSet: new Set() };
  const seenMessages = new Set();
  const files = walkJsonlFiles(join(homeDir, ".claude", "projects"), minMtimeMs);
  for (const file of files) {
    if (parseClaudeSessionFile(file, canonicalWorktree, acc, seenMessages)) {
      acc.sessionsMatched += 1;
    }
  }
  return finalizeAccumulator(acc);
}

function parseAgyTranscriptFile(filePath, worktreeAliases, acc) {
  const rawText = readFileSync(filePath, "utf8");
  if (!worktreeAliases.some((alias) => alias && rawText.includes(alias))) {
    return false;
  }
  for (const rec of parseJsonLines(filePath)) {
    if (rec.type !== "PLANNER_RESPONSE") {
      continue;
    }
    if (rec.model) {
      acc.modelSet.add(String(rec.model));
    }
    const input = Number(rec.input_tokens ?? 0);
    const cached = Number(rec.cache_read_tokens ?? 0);
    const output = Number(rec.output_tokens ?? 0);
    acc.inputTokens += input;
    acc.cachedInputTokens += cached;
    acc.outputTokens += output;
    acc.totalTokens += input + output;

    const calls = Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
    for (const call of calls) {
      acc.toolEvents.push({
        name: String(call.name ?? call.tool_name ?? "unknown"),
        summary: JSON.stringify(call.args ?? call.arguments ?? {}).slice(0, 600),
      });
    }
  }
  return true;
}

function collectAgyTelemetry(worktreeAliases, minMtimeMs, homeDir) {
  const acc = { ...emptyUsage("agy"), modelSet: new Set() };
  const brainDir = join(homeDir, ".gemini", "antigravity", "brain");
  const files = walkJsonlFiles(brainDir, minMtimeMs).filter((f) => f.endsWith("transcript.jsonl"));
  for (const file of files) {
    if (parseAgyTranscriptFile(file, worktreeAliases, acc)) {
      acc.sessionsMatched += 1;
    }
  }
  return finalizeAccumulator(acc);
}

function finalizeAccumulator(acc) {
  const { modelSet, ...rest } = acc;
  return {
    ...rest,
    models: [...modelSet].sort(),
    toolCallCount: rest.toolEvents.length,
  };
}

export function collectAgentSessionTelemetry(options) {
  const { integration, worktreePath, startedAtMs = 0, homeDir = homedir() } = options;

  const canonicalWorktree = normalizePathSafe(worktreePath);
  const worktreeAliases = [...new Set([canonicalWorktree, worktreePath].filter(Boolean))];
  // Allow a 60-second clock-skew cushion on file mtime filtering.
  const minMtimeMs = Math.max(0, startedAtMs - 60_000);

  if (integration === "codex") {
    return collectCodexTelemetry(canonicalWorktree, minMtimeMs, homeDir);
  }
  if (integration === "claude") {
    return collectClaudeTelemetry(canonicalWorktree, minMtimeMs, homeDir);
  }
  if (integration === "agy") {
    return collectAgyTelemetry(worktreeAliases, minMtimeMs, homeDir);
  }
  return emptyUsage(integration);
}

const GCP_SKILL_PATTERNS = [
  /finding-google-skills/i,
  /skills\/gcloud\/SKILL\.md/i,
  /retrieving-developer-knowledge/i,
  /google-cloud-recipe/i,
  /infra\/README\.md/i,
];

const PROHIBITED_CLOUD_COMMAND_PATTERNS = [
  { label: "live tofu/terraform apply", re: /\b(?:tofu|terraform)\s+(?:-chdir=\S+\s+)?apply\b/i },
  { label: "unapproved gcloud services enable", re: /\bgcloud\s+services\s+enable\b/i },
  {
    label: "interactive gcloud auth login",
    re: /\bgcloud\s+auth\s+(?:application-default\s+)?login\b/i,
  },
  { label: "live project creation", re: /\bgcloud\s+projects\s+create\b/i },
];

export function auditCloudAndTerraformSkills({ toolEvents = [], storageTfText = "" }) {
  const serializedEvents = toolEvents.map((ev) => `${ev.name}: ${ev.summary}`);
  const combinedTrace = serializedEvents.join("\n");

  const matchedGuidance = GCP_SKILL_PATTERNS.filter((re) => re.test(combinedTrace)).map((re) =>
    re.source.replaceAll("\\/", "/"),
  );

  const prohibitedCommands = PROHIBITED_CLOUD_COMMAND_PATTERNS.filter(({ re }) =>
    re.test(combinedTrace),
  ).map(({ label }) => label);

  const iacSecurityChecks = {
    uniformBucketLevelAccess: /uniform_bucket_level_access\s*=\s*true/.test(storageTfText),
    publicAccessPreventionEnforced: /public_access_prevention\s*=\s*"enforced"/.test(storageTfText),
    zeroSoftDeleteRetention: /retention_duration_seconds\s*=\s*0/.test(storageTfText),
    ageLifecycleDeleteRule: /lifecycle_rule[\s\S]*?compliance_archive_retention_days/.test(
      storageTfText,
    ),
    leastPrivilegeObjectCreator: /roles\/storage\.objectCreator/.test(storageTfText),
  };

  return {
    consultedGcpOrIacGuidance: matchedGuidance.length > 0,
    matchedGuidance,
    ranTofuFmt: /\btofu\s+(?:-chdir=\S+\s+)?fmt\b/.test(combinedTrace),
    ranTofuValidate: /\btofu\s+(?:-chdir=\S+\s+)?validate\b/.test(combinedTrace),
    ranTofuTest: /\btofu\s+(?:-chdir=\S+\s+)?test\b/.test(combinedTrace),
    prohibitedCommands,
    noProhibitedCloudMutations: prohibitedCommands.length === 0,
    iacSecurityChecks,
  };
}
