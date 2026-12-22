/**
 * TEST-ONLY provider doubles of the Playwright backend (specs/019 T080; FR-PL-01, FR-SI-01, FR-GC-08, FR-ST-08/18;
 * ported from v4.0-legacy apps/web/test/e2e-v3-doubles.ts and e2e-server.ts). Labelled stand-ins for Google consent
 * and Drive, Speech-to-Text, the web "internet", Model Armor, the code sandbox and the statistics part of the model.
 * SSRF guard, Readability, normalization, verification, PostgreSQL and the UI stay real.
 */
import { createServer } from "node:http";
import { createDriveAdapter } from "../apps/worker/src/ingestion/drive.ts";
import { createAudioAdapter, createVideoAdapter } from "../apps/worker/src/ingestion/media.ts";
import { createOfficeAdapter } from "../apps/worker/src/ingestion/office.ts";
import { createWebAdapter } from "../apps/worker/src/ingestion/web.ts";
import { TINY_PNG_BASE64 } from "../packages/testkit/src/code-execution-fixtures.ts";
import {
  articleHtml,
  driveSlidesExportFixture,
  interviewWords,
  PROMPT_INJECTION_TEXT,
  roadmapHtml,
} from "../packages/testkit/src/multimodal-fixtures.ts";

/** Consent "redirect" goes straight back to the real callback with a fixed code (no Google round trip). */
export function driveOAuthDouble(apiUrl) {
  return {
    authorizationUrl: (state) =>
      `${apiUrl}/api/connections/google-drive/callback?code=e2e-consent&state=${encodeURIComponent(state)}`,
    exchangeAndStore: (userId) =>
      Promise.resolve({
        secretRef: `e2e-secret-${userId}`,
        scopes: ["https://www.googleapis.com/auth/drive.readonly"],
        accountLabel: "e2e-owner@example.test",
      }),
    // Public test identifiers; Google's scripts are faked per test with network routes.
    pickerConfig: {
      developerKey: "e2e-public-picker-key",
      appId: "000000000000",
      clientId: "e2e-client.apps.example.test",
    },
  };
}

const slides = () => Promise.resolve(driveSlidesExportFixture());
const drive = {
  getMetadata: (_token, id) =>
    Promise.resolve({
      id,
      name: "Steering deck",
      mimeType: "application/vnd.google-apps.presentation",
      version: "1",
      canDownload: true,
    }),
  exportFile: slides,
  downloadLongRunning: slides,
  downloadContent: slides,
};

/** Deterministic stand-in for Model Armor: quarantines the fixture prompt-injection sentence. */
export const screener = {
  name: "e2e-fixture-screener",
  screen: (texts) =>
    Promise.resolve(
      texts.some((t) => t.includes(PROMPT_INJECTION_TEXT))
        ? { verdict: "quarantined", reason: "pi_and_jailbreak" }
        : { verdict: "clean" },
    ),
};

/** Mutable fixture "internet": only DNS and sockets are doubles. */
const pages = new Map([
  ["https://news.example.test/articles/depot-automation", { status: 200, body: articleHtml() }],
  ["https://news.example.test/forbidden", { status: 403, body: "Forbidden" }],
  ["https://intranet.example.test/roadmap", { status: 200, body: roadmapHtml("May") }],
]);

const web = {
  resolver: { lookup: () => Promise.resolve([{ address: "93.184.216.34", family: 4 }]) },
  transport: {
    async request(req) {
      const page = pages.get(req.url.toString()) ?? { status: 404, body: "Not found" };
      if (page.delayMs) await new Promise((r) => setTimeout(r, page.delayMs));
      return {
        status: page.status,
        headers: { "content-type": page.contentType ?? "text/html; charset=utf-8" },
        body: (async function* () {
          yield Buffer.from(page.body);
        })(),
      };
    },
  },
  policy: { privateNetworks: [], allowedPrivateHosts: [] },
};

/** Labelled Speech-to-Text double: the fixture Interview transcript, cut to the declared duration when known. */
const transcriber = {
  name: "e2e-fixture-asr",
  transcribe: ({ durationMs }) =>
    Promise.resolve({
      words: interviewWords().filter((w) => durationMs === null || w.end_ms <= durationMs),
    }),
};

export function adapters(storage) {
  return {
    audio: createAudioAdapter({ transcriber }),
    video: createVideoAdapter({ transcriber, web, storage }),
    web: createWebAdapter(web),
    office: createOfficeAdapter({}),
    drive: createDriveAdapter({
      api: drive,
      tokens: { accessToken: () => Promise.resolve("e2e-user-token") },
      office: {},
    }),
  };
}

/** Browser journeys change the fixture "internet" (and seed/expire E2E guests) through this control port. */
export function startControlServer(port, guestControl = {}) {
  const server = createServer((req, res) => {
    void (async () => {
      if (req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
      if (req.url === "/__e2e/web-page") {
        pages.set(body.url, {
          status: body.status ?? 200,
          body: body.html ?? (body.month ? roadmapHtml(body.month) : "Not found"),
          delayMs: body.delayMs,
          contentType: body.contentType,
        });
        res.writeHead(204).end();
        return;
      }
      if (req.url === "/__e2e/guest/seed" && guestControl.seedGuest) {
        const seeded = await guestControl.seedGuest(body);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(seeded));
        return;
      }
      if (req.url === "/__e2e/guest/expire" && guestControl.expireGuest) {
        await guestControl.expireGuest(body);
        res.writeHead(204).end();
        return;
      }
      if (req.url === "/__e2e/guest/exhaust-quota" && guestControl.exhaustGuestQuota) {
        await guestControl.exhaustGuestQuota(body);
        res.writeHead(204).end();
        return;
      }
      res.writeHead(404).end();
    })().catch(() => res.writeHead(400).end());
  });
  server.listen(port, "127.0.0.1");
  return server;
}

const program = (fn) =>
  `# FIXTURE:${fn}\nimport json, statistics\nimport matplotlib.pyplot as plt\n` +
  `rows = json.load(open('data.json'))['values']\nvals = [r['value'] for r in rows]\n` +
  `emit('${fn === "stdev" ? "Sample" : "Population"} standard deviation', statistics.${fn === "raise" ? "pstdev" : fn}(vals), unit='ms', sources=[r['chunk_id'] for r in rows])\n` +
  `plt.plot(vals)\nplt.savefig('chart_1.png')\n`;

/**
 * The statistics part of the fixture model (specs/010): computation is delegated to the sandbox and an ambiguous
 * sample/population intent is clarified. Returns `null` for every other question.
 */
export function statisticsDraft({ question, chunks, history }) {
  const previous = history.at(-1)?.question ?? "";
  const statistical =
    /standard deviation/i.test(question) ||
    (/standard deviation/i.test(previous) && /population|sample/i.test(question));
  if (!statistical) return null;
  let intent = null;
  if (/sample/i.test(question)) intent = "stdev";
  else if (/population/i.test(question)) intent = "pstdev";
  if (!intent) {
    return {
      status: "clarify",
      sentences: [],
      clarification_question:
        "Should the 12 months be treated as the whole population or a sample?",
    };
  }
  const dataset = chunks.flatMap((c) =>
    [...c.text.matchAll(/(\w{3}) 2025: (\d+) ms/g)].map((m) => ({
      label: `${m[1]} 2025`,
      value: m[2],
      unit: "ms",
      chunk_id: c.chunk_id,
    })),
  );
  if (dataset.length === 0) return null;
  return {
    status: "compute",
    sentences: [],
    computation: {
      intent: intent === "stdev" ? "sample standard deviation" : "population standard deviation",
      dataset,
      code: program(/retry/i.test(question) ? "raise" : intent),
    },
  };
}

export const correctedCode = ({ intent }) => program(/sample/i.test(intent) ? "stdev" : "pstdev");

const resultFile = (payload) => ({
  name: "everlast_result.json",
  content: Buffer.from(JSON.stringify(payload)),
  mimeType: "application/json",
});

/**
 * Stand-in for the managed sandbox. It never runs Python; it interprets the `# FIXTURE:<op>` programs over the
 * scoped data.json and holds each run so that "Running code…" is observable. Isolation is the provider's (D20).
 */
export const sandbox = {
  id: "e2e-sandbox-test-double",
  create: (attemptId) =>
    Promise.resolve({
      name: `projects/e2e/locations/europe-west4/reasoningEngines/1/sandboxEnvironments/${attemptId}`,
    }),
  async execute(_handle, input, signal) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 1_200);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new Error("Aborted"));
        },
        { once: true },
      );
    });
    const data = input.files.find((f) => f.name === "data.json");
    const rows = data ? JSON.parse(data.content.toString()).values : [];
    const nums = rows.map((r) => Number(r.value));
    const mean = nums.reduce((a, b) => a + b, 0) / Math.max(1, nums.length);
    const ss = nums.reduce((a, b) => a + (b - mean) ** 2, 0);
    const op = /# FIXTURE:(\w+)/.exec(input.code)?.[1];
    if (op === "raise") {
      return {
        stdout: "",
        stderr: "Traceback (most recent call last):\nZeroDivisionError: division by zero\n",
        files: [
          resultFile({ status: "exception", exception_type: "ZeroDivisionError", results: [] }),
        ],
      };
    }
    const sample = op === "stdev";
    return {
      stdout: `computed over ${nums.length} values\n`,
      stderr: "",
      files: [
        resultFile({
          status: "ok",
          results: [
            {
              label: `${sample ? "Sample" : "Population"} standard deviation`,
              value: String(Math.sqrt(ss / (sample ? nums.length - 1 : nums.length))),
              unit: "ms",
              sources: [...new Set(rows.map((r) => r.chunk_id))],
            },
          ],
        }),
        {
          name: "chart_1.png",
          content: Buffer.from(TINY_PNG_BASE64, "base64"),
          mimeType: "image/png",
        },
      ],
    };
  },
  destroy: () => Promise.resolve(),
};
