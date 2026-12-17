import assert from "node:assert/strict";
import test from "node:test";
import { summarizeUsage } from "../release-orchestrator/usage.mjs";

test("T30: incomplete client events cannot fabricate turn or aggregate usage", () => {
  const result = summarizeUsage(
    [
      '{"type":"turn.started"}',
      '{"type":"turn.completed","other_client_usage":1}',
      '{"type":"item.completed","usage":{"input_tokens":1234}}',
      '{"type":"turn.',
    ].join("\n"),
  );
  assert.deepEqual(result, {
    reportedTurnUsage: "UNAVAILABLE",
    aggregateUsage: "UNAVAILABLE",
    completedTurns: 1,
    unreadableEvents: 1,
  });
});

test("T30: token fields remain scoped to the turn that emitted them", () => {
  const result = summarizeUsage(
    [
      '{"type":"turn.completed","usage":{"input_tokens":20,"output_tokens":5}}',
      '{"type":"turn.completed"}',
    ].join("\n"),
  );
  assert.deepEqual(result.reportedTurnUsage, [{ input_tokens: 20, output_tokens: 5 }, null]);
  assert.equal(result.aggregateUsage, "UNAVAILABLE");
});
