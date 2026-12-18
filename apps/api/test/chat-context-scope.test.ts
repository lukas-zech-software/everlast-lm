import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { StoredMessage } from "@everlast-lm/db";
import { classifyQuery, planChatContext } from "../src/chat/context-plan.ts";
import { selectEligibleHistory } from "../src/chat/chat.service.ts";

/** specs/017 T027 — pure unit tests for chat context planning and provenance history scoping (FR-GC-01, C-02). */

function msg(
  overrides: Partial<StoredMessage> & Pick<StoredMessage, "turn_id" | "role" | "content">,
): StoredMessage {
  return {
    id: randomUUID(),
    seq: 1,
    request_id: randomUUID(),
    kind: overrides.role === "user" ? "question" : "answer",
    provenance: [],
    citations: [],
    code_execution_trace: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("FR-GC-01 / C-02 chat context planning & provenance scope", () => {
  it("deterministically classifies broad whole-collection queries vs detailed queries", () => {
    expect(classifyQuery("Summarize the main themes across all 40 sources")).toBe("broad");
    expect(classifyQuery("Provide an overview across all sources")).toBe("broad");
    expect(classifyQuery("Compare the central themes of all sources")).toBe("broad");
    expect(classifyQuery("What must the reactor coolant pressure be?")).toBe("detailed");
    expect(classifyQuery("Explain section 3.2 of source 4")).toBe("detailed");
  });

  it.each([
    ["COMPARE themes of 12 sources", "broad"],
    ["Compare\n\n the central themes across 12 sources", "broad"],
    ["Compare the central themes\nof all sources", "broad"],
    ["Compare the sources\nthen list themes of all sources", "detailed"],
    ["Compare the sources\u2028then list themes of all sources", "detailed"],
    ["List themes of all sources before you compare the examples", "detailed"],
  ])("preserves comparison classification for %j", (question, expected) => {
    expect(classifyQuery(question)).toBe(expected);
  });

  it("builds a valid context plan for broad queries and fails safely when capacity is exceeded", () => {
    const plan = planChatContext({
      requestId: randomUUID(),
      scopeManifestHash: "a".repeat(64),
      question: "Summarize the main themes across all 40 sources",
      model: "gemini-3.8-flash",
      modelVersion: "001",
      inputLimit: 100_000,
      outputReserve: 4096,
      instructionTokens: 500,
      historyTokens: 200,
      guideTokens: 0,
      chunkMarkerTokens: 100,
      evidenceTokens: 3000,
      requiredGuideIds: [],
      detailChunkIds: [randomUUID()],
    });
    expect(plan.query_class).toBe("broad");
    expect(plan.mode).toBe("retrieval");

    expect(() =>
      planChatContext({
        requestId: randomUUID(),
        scopeManifestHash: "a".repeat(64),
        question: "Summarize the main themes across all 40 sources",
        model: "gemini-3.8-flash",
        modelVersion: "001",
        inputLimit: 10_000,
        outputReserve: 4096,
        instructionTokens: 1000,
        historyTokens: 2000,
        guideTokens: 8000,
        chunkMarkerTokens: 500,
        evidenceTokens: 2000,
      }),
    ).toThrow(/exceeds capacity/i);
  });

  it("selectEligibleHistory drops turns referencing deselected/stale sources or missing provenance", () => {
    const s1 = randomUUID();
    const s2 = randomUUID();
    const t1 = randomUUID();
    const t2 = randomUUID();
    const t3 = randomUUID();
    const t4 = randomUUID();
    const messages: StoredMessage[] = [
      // Turn 1: provenance [s1] -> eligible when snapshot=[s1@1]
      msg({
        turn_id: t1,
        role: "user",
        content: "Q1?",
        provenance: [{ source_id: s1, revision: 1 }],
      }),
      msg({
        turn_id: t1,
        role: "assistant",
        content: "A1.[[1]]",
        provenance: [{ source_id: s1, revision: 1 }],
      }),
      // Turn 2: provenance [s1, s2] -> excluded when s2 is deselected
      msg({
        turn_id: t2,
        role: "user",
        content: "Q2?",
        provenance: [
          { source_id: s1, revision: 1 },
          { source_id: s2, revision: 1 },
        ],
      }),
      msg({
        turn_id: t2,
        role: "assistant",
        content: "A2 secret.",
        provenance: [
          { source_id: s1, revision: 1 },
          { source_id: s2, revision: 1 },
        ],
      }),
      // Turn 3: empty provenance -> excluded
      msg({ turn_id: t3, role: "user", content: "Q3?", provenance: [] }),
      msg({ turn_id: t3, role: "assistant", content: "A3?", provenance: [] }),
      // Turn 4: newer revision provenance -> excluded when snapshot is revision 1
      msg({
        turn_id: t4,
        role: "user",
        content: "Q4?",
        provenance: [{ source_id: s1, revision: 2 }],
      }),
      msg({
        turn_id: t4,
        role: "assistant",
        content: "A4.",
        provenance: [{ source_id: s1, revision: 2 }],
      }),
    ];

    expect(selectEligibleHistory(messages, [{ source_id: s1, revision: 1 }])).toEqual([
      { question: "Q1?", answer: "A1." },
    ]);
  });
});
