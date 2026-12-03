import http from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestDatabase } from "@everlast-lm/db/testing";
import { HashingTestEmbedder, LocalObjectStorage } from "@everlast-lm/cloud";
import { createApp, type AppDeps } from "@everlast-lm/api/app";
import { LocalIdentityIssuer } from "@everlast-lm/api/auth/identity";
import { ChatService } from "@everlast-lm/api/chat/service";
import { createV2Runtime } from "@everlast-lm/api/v2/runtime";
import type { GroundedModel, GroundedModelInput } from "@everlast-lm/api/chat/model";
import type { GroundedDraft } from "@everlast-lm/api/chat/draft";
import { createWorkerHandler } from "@everlast-lm/worker";
import {
  e2eAdapters,
  e2eDelegationBroker,
  e2eSandbox,
  e2eScreener,
  handleE2eControl,
} from "./e2e-v3-doubles.ts";

function trimTrailingChars(value: string, chars: string): string {
  let end = value.length;
  while (end > 0 && chars.includes(value.charAt(end - 1))) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * TEST-ONLY E2E server (FR-UI-01, FR-SI-01/03/04, FR-GC-01/02/03/06, Gate v1.0 #1/#3).
 * Real API, real PostgreSQL (fresh database), real ingestion worker and local versioned storage. Two clearly
 * labelled test doubles replace cloud AI: a lexical embedder and a deterministic fixture model that cites
 * retrieved chunks sharing keywords with the question (or refuses). UI behavior, scoping, verification and
 * citation navigation are therefore real; answer quality is measured separately by the judged eval suite.
 */

const STOP = new Set([
  "what",
  "which",
  "does",
  "with",
  "that",
  "this",
  "from",
  "about",
  "have",
  "there",
  "their",
  "where",
  "when",
  "summarize",
  "tell",
  "please",
  "repeat",
]);

class FixtureModel implements GroundedModel {
  readonly id = "e2e-fixture-model";

  generate({ question, chunks, history }: GroundedModelInput): Promise<GroundedDraft> {
    // FR-GC-08 (specs/010): statistics are delegated to the sandbox; ambiguous sample/population intent is clarified.
    const previous = history.at(-1)?.question ?? "";
    const statistical =
      /standard deviation/i.test(question) ||
      (/standard deviation/i.test(previous) && /population|sample/i.test(question));
    if (statistical) {
      let intent: "stdev" | "pstdev" | null = null;
      if (/sample/i.test(question)) {
        intent = "stdev";
      } else if (/population/i.test(question)) {
        intent = "pstdev";
      }
      if (!intent) {
        return Promise.resolve({
          status: "clarify",
          sentences: [],
          clarification_question:
            "Should the 12 months be treated as the whole population or a sample?",
        });
      }
      const op = /retry/i.test(question) ? "raise" : intent;
      const dataset = chunks.flatMap((c) =>
        [...c.text.matchAll(/(\w{3}) 2025: (\d+) ms/g)].map((m) => ({
          label: `${m[1]} 2025`,
          value: m[2]!,
          unit: "ms",
          chunk_id: c.chunk_id,
        })),
      );
      if (dataset.length > 0) {
        return Promise.resolve({
          status: "compute",
          sentences: [],
          computation: {
            intent:
              intent === "stdev" ? "sample standard deviation" : "population standard deviation",
            dataset,
            code: `# FIXTURE:${op}\nimport json, statistics\nimport matplotlib.pyplot as plt\nrows = json.load(open('data.json'))['values']\nvals = [r['value'] for r in rows]\nemit('${intent === "stdev" ? "Sample" : "Population"} standard deviation', statistics.${intent}(vals), unit='ms', sources=[r['chunk_id'] for r in rows])\nplt.plot(vals)\nplt.savefig('chart_1.png')\n`,
          },
        });
      }
    }
    const words = (question.toLowerCase().match(/[\p{L}\p{N}$.]{4,}/gu) ?? [])
      .map((w) => trimTrailingChars(w, ".?"))
      .filter((w) => !STOP.has(w));
    const matchWord = (text: string, w: string) => {
      const lower = text.toLowerCase();
      return (
        lower.includes(w) ||
        (w.endsWith("s") && lower.includes(w.slice(0, -1))) ||
        lower.includes(`${w}s`)
      );
    };
    const hits = chunks.filter((c) => words.some((w) => matchWord(c.text, w)));
    if (hits.length === 0) {
      return Promise.resolve({
        status: "not_in_sources",
        missing_topic: trimTrailingChars(question, "?.!"),
        sentences: [],
      });
    }
    return Promise.resolve({
      status: "answered",
      // First sentence matching keywords or first sentence of the chunk's body text; Markdown heading lines (e.g. a converted note's title) are skipped.
      sentences: hits.slice(0, 8).map((c) => {
        const body =
          c.text
            .split("\n")
            .filter((line) => !line.startsWith("#"))
            .join("\n")
            .trim() || c.text;
        const candidateSentences = body.split(/(?<=[.!?])\s/);
        const matchingSentence =
          candidateSentences.find((s) => words.some((w) => matchWord(s, w))) ??
          candidateSentences[0]!;
        return {
          text: matchingSentence.slice(0, 300),
          citations: [c.chunk_id],
          kind: "claim" as const,
        };
      }),
    });
  }

  correctCode(input: { intent: string }): Promise<string> {
    const fn = /sample/i.test(input.intent) ? "stdev" : "pstdev";
    const label = fn === "stdev" ? "Sample" : "Population";
    return Promise.resolve(
      `# FIXTURE:${fn}\nimport json, statistics\nimport matplotlib.pyplot as plt\nrows = json.load(open('data.json'))['values']\nvals = [r['value'] for r in rows]\nemit('${label} standard deviation', statistics.${fn}(vals), unit='ms', sources=[r['chunk_id'] for r in rows])\nplt.plot(vals)\nplt.savefig('chart_1.png')\n`,
    );
  }
}

export async function startE2eServer(port: number) {
  const db = await createTestDatabase();
  const dir = await mkdtemp(join(tmpdir(), "everlast-e2e-"));
  const baseUrl = `http://127.0.0.1:${port}`;
  const storage = new LocalObjectStorage({ root: dir, publicBaseUrl: baseUrl });
  const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
  const issuer = new LocalIdentityIssuer({ NODE_ENV: "test" });
  // Package 3.1 (specs/009): real Office normalization + labelled provider doubles (Drive, consent, screening).
  const worker = createWorkerHandler(
    {
      pool: db.pool,
      storage,
      embedder,
      ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
      adapters: e2eAdapters(storage),
      screener: e2eScreener,
    },
    { NODE_ENV: "test" },
  );
  let pending: Promise<unknown> = Promise.resolve();
  const notifyJobs = () => {
    pending = pending.then(() => worker.drain());
  };
  // Note-sources run the real v1 ingestion with the same storage and lexical embedder (FR-NM-03, Gate v2.0 #2).
  const v2 = createV2Runtime({
    pool: db.pool,
    sourceLimit: Number(process.env.MAX_SOURCES_PER_NOTEBOOK ?? 50),
    model: new FixtureModel(),
    storage,
    embedder,
    notifyJobs,
  });
  const deps: AppDeps = {
    pool: db.pool,
    config: {
      port,
      authMode: "local",
      projectId: "e2e",
      sourceLimit: Number(process.env.MAX_SOURCES_PER_NOTEBOOK ?? 50),
      checkRevocation: false,
      webDistDir: fileURLToPath(new URL("../dist", import.meta.url)),
    },
    verifier: issuer.verifier,
    localIssuer: issuer,
    storage,
    embedder,
    chat: new ChatService({
      pool: db.pool,
      embedder,
      model: new FixtureModel(),
      // FR-GC-08 (specs/010): labelled sandbox TEST DOUBLE; outputs still pass the real validation/publication path.
      codeExecution: { runtime: e2eSandbox, storage },
      resolvePreferences: (owner, notebook, locale) => v2.chatPreferences(owner, notebook, locale),
    }),
    // Release v2 PoC stores (D16); no generation client, so Source Guide/overview/follow-ups report 503.
    v2,
    notifyJobs,
    delegationBroker: e2eDelegationBroker,
    // T055: public test identifiers; Google's scripts are faked per test with network routes.
    pickerConfig: {
      developerKey: "e2e-public-picker-key",
      appId: "000000000000",
      clientId: "e2e-client.apps.example.test",
    },
  };
  const app = createApp(deps);
  const server = http.createServer((req, res) => {
    void handleE2eControl(req, res).then((handled) => {
      if (!handled) app(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const close = async () => {
    server.close();
    await db.drop();
  };
  return { server, db, close };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.E2E_PORT ?? 4317);
  const { close } = await startE2eServer(port);
  console.log(
    `E2E server on http://127.0.0.1:${port} (TEST DOUBLES: lexical embedder + fixture model)`,
  );
  const stop = () => void close().finally(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
