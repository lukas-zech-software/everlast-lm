/**
 * [020-active-learning-cutover] T037 — Gate v4.5 (b): latency spot checks as plain client-side timing through the
 * public API (NFR-PERF-01, DEV-05, DEV-07, D24, D27). One uncounted warm-up request precedes the samples.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { latencyResult } from "./measure.mjs";
import {
  addTextSource,
  createArtifact,
  createNotebook,
  SOURCE_A,
  waitFor,
  waitReady,
} from "./stages.mjs";

const QUESTIONS = [
  "How many pallets does the depot store?",
  "What is stored in hall two?",
  "When are deliveries accepted?",
  "Who approves large transfers?",
  "Where do damaged goods go?",
];

const LATENCY_TABLE = [
  "Monthly scanner latency of the depot.",
  ...["Jan", "Feb", "Mar", "Apr", "May", "Jun"].map((m, i) => `${m} 2025: ${110 + i * 7} ms`),
].join("\n");

const times = async (count, sample) => {
  const samples = [];
  for (let i = 0; i < count; i++) samples.push(await sample(i));
  return samples;
};

async function chatTtft({ client, notebook, source }, count) {
  const ask = (i) => client.chatTurn(notebook, [source], QUESTIONS[i % QUESTIONS.length]);
  return times(count, async (i) => (await ask(i)).ms);
}

/** From `Ready` to `GuideReady`, on a fresh source each time (Gate v2.0 #1). */
async function sourceGuide({ client, notebook }, count) {
  return times(count, async (i) => {
    const source = await addTextSource(client, notebook, `${SOURCE_A}\nRevision note ${i + 1}.`);
    const started = performance.now();
    await waitFor(
      "source guide",
      async () => {
        const path = `/api/notebooks/${notebook}/sources/${source}/guide`;
        const { guide } = await client.call("GET", path);
        if (guide.status === "GuideFailed") throw new Error("source guide failed");
        return guide.status === "GuideReady" ? guide : undefined;
      },
      { intervalMs: 500 },
    );
    return performance.now() - started;
  });
}

const artifactTime =
  (body) =>
  async ({ client, notebook, source }, count) =>
    times(count, async () => (await createArtifact(client, notebook, [source], body)).ms);

/** Complete-upload to `Ready` of the 5-minute reference file. */
async function asr({ client, notebook, audioFixture }, count) {
  const bytes = readFileSync(audioFixture);
  return times(count, async () => {
    const attempt = randomUUID();
    const base = `/api/notebooks/${notebook}/sources`;
    const { items } = await client.call("POST", `${base}/uploads`, {
      files: [
        { attempt_id: attempt, file_name: basename(audioFixture), declared_bytes: bytes.length },
      ],
    });
    const [item] = items;
    await client.upload(item.upload.url, item.upload.headers, bytes);
    const started = performance.now();
    await client.call("POST", `${base}/${item.source.id}/complete`, { attempt_id: attempt });
    await waitReady(client, notebook, item.source.id);
    return performance.now() - started;
  });
}

/**
 * Status: send to the `running_code` event. Boot plus execution: `running_code` to the next event, which the backend
 * emits once the run has settled. Returns no samples when the deployment has no sandbox.
 */
async function sandbox({ client, notebook }, count) {
  const dataset = await addTextSource(client, notebook, LATENCY_TABLE);
  const status = [];
  const execution = [];
  for (let i = 0; i < count; i++) {
    const turn = await client.chatTurn(
      notebook,
      [dataset],
      `Run Python to compute the exact population standard deviation of the monthly latency (run ${i + 1}).`,
    );
    const running = turn.statuses.findIndex((s) => s.phase === "running_code");
    if (running < 0) break;
    const last = turn.statuses.findLastIndex((s) => s.phase === "running_code");
    status.push(turn.statuses[running].ms);
    execution.push((turn.statuses[last + 1]?.ms ?? turn.ms) - turn.statuses[running].ms);
  }
  return { status, execution };
}

function failed(item, error) {
  const message = error instanceof Error ? error.message : String(error);
  return { ...latencyResult(item, []), status: "FAIL", detail: message };
}

export async function runLatencyChecks({ client, cleanup, audioFixture, samples, record }) {
  const notebook = await createNotebook(client, "Gate v4.5 latency spot checks");
  cleanup.push(notebook);
  const source = await addTextSource(client, notebook, SOURCE_A);
  const ctx = { client, notebook, source, audioFixture };
  await client.chatTurn(notebook, [source], "Summarise the depot in one sentence.");

  const checks = [
    ["chat_ttft", chatTtft],
    ["source_guide", sourceGuide],
    ["report", artifactTime({ plugin_type: "report", subtype: "briefing_doc" })],
    ["mindmap", artifactTime({ plugin_type: "mindmap", subtype: "default" })],
  ];
  for (const [item, measure] of checks) {
    try {
      record(latencyResult(item, await measure(ctx, samples)));
    } catch (error) {
      record(failed(item, error));
    }
  }

  if (audioFixture && existsSync(audioFixture)) {
    try {
      record(latencyResult("asr", await asr(ctx, samples)));
    } catch (error) {
      record(failed("asr", error));
    }
  } else {
    record({
      ...latencyResult("asr", []),
      detail: "set AUDIO_SMOKE_FIXTURE to the 5-minute file",
    });
  }

  try {
    const { status, execution } = await sandbox(ctx, samples);
    record(latencyResult("sandbox_status", status));
    record(latencyResult("sandbox_execution", execution));
  } catch (error) {
    record(failed("sandbox_status", error));
    record(failed("sandbox_execution", error));
  }
}
