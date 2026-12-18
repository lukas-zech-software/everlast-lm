import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tokenFields = ["input_tokens", "cached_input_tokens", "output_tokens"];

export function summarizeUsage(jsonl) {
  const turns = [];
  let unreadableEvents = 0;
  for (const line of jsonl.split("\n").filter(Boolean)) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      unreadableEvents += 1;
      continue;
    }
    if (event?.type !== "turn.completed") continue;
    const tokens = Object.fromEntries(
      tokenFields
        .filter((field) => Number.isSafeInteger(event.usage?.[field]) && event.usage[field] >= 0)
        .map((field) => [field, event.usage[field]]),
    );
    turns.push(Object.keys(tokens).length ? tokens : null);
  }
  return {
    reportedTurnUsage: turns.some(Boolean) ? turns : "UNAVAILABLE",
    aggregateUsage: "UNAVAILABLE",
    completedTurns: turns.length,
    unreadableEvents,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const data = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
    process.stdout.write(`${JSON.stringify(summarizeUsage(data), null, 2)}\n`);
  } catch {
    process.stderr.write("release-orchestrator usage: unable to read the event stream\n");
    process.exitCode = 2;
  }
}
