/** [023-chat-monetization-report] The simulated week (Gate v4.6 #3, FR-033 to FR-035). No test uses a network. */
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runSimulationCli } from "../usage-simulation/cli.mjs";
import { loadPlan } from "../usage-simulation/plan.mjs";
import { SourceFailedError } from "../cloud-dev/stages.mjs";
import { resolveTarget } from "../usage-simulation/runner.mjs";
import { connectUser } from "../usage-simulation/user.mjs";
import { counter, googleApi, usageEntry } from "./helpers/pricing.mjs";

const root = await mkdtemp(join(tmpdir(), "everlast-simulation-"));
after(() => rm(root, { recursive: true, force: true }));

const DEV = {
  api: "https://everlast-dev-api-abc123-ez.a.run.app",
  web: "https://everlast-dev-web-abc123-ez.a.run.app",
};
const LOCAL = { api: "http://127.0.0.1:4318", web: "http://localhost:4317" };
const PASSWORD = "PLANTED-SIGN-IN-VALUE";
const EMAIL = "planted.user@example.test";
const NOON = new Date("2027-01-12T12:00:00Z");

/** Two accounts, three notebooks, two days: 3 questions on day 1 and 2 on day 2. */
const PLAN = {
  days: 2,
  startDate: "2027-01-12",
  limits: { attemptsPerDay: 10, minutesPerDay: 30, failuresInRow: 3 },
  accounts: ["heavy", "typical"],
  documents: {
    handbook: { text: "Handbook text", questions: ["Q1", "Q2", "Q3", "Q4"] },
    winter: { text: "Winter text", questions: ["W1", "W2"] },
  },
  notebooks: [
    {
      label: "N01",
      account: "heavy",
      title: "Operations",
      documents: ["handbook", "winter"],
      via: "api",
      createdOn: 1,
      reports: 1,
      questions: [2, 2],
    },
    {
      label: "N02",
      account: "typical",
      title: "Season",
      documents: ["winter"],
      via: "browser",
      createdOn: 1,
      reports: 0,
      questions: [1, 0],
    },
    {
      label: "N03",
      account: "typical",
      title: "Archive",
      documents: ["handbook"],
      via: "api",
      createdOn: 2,
      reports: 0,
      questions: [0, 0],
    },
  ],
};

/** Stands in for the application. `ask` can be replaced to simulate failures. */
function application({ ask = () => ({ outcome: "answered" }), addDocument = () => {} } = {}) {
  const calls = { signIns: [], notebooks: [], documents: [], reports: [], questions: [] };
  const connect = async ({ account, credentials }) => {
    calls.signIns.push(account);
    assert.equal(credentials.email, EMAIL);
    return {
      createNotebook: async (title) => {
        calls.notebooks.push(title);
        return `id-of-${title}`;
      },
      addDocument: async (notebook, text, attemptId) => {
        calls.documents.push([notebook, text, attemptId]);
        await addDocument(calls.documents.length);
        return `source-${calls.documents.length}`;
      },
      createReport: async (notebook) => {
        calls.reports.push(notebook);
      },
      ask: async (question) => {
        calls.questions.push(question);
        return ask(question, calls.questions.length);
      },
      close: async () => {},
    };
  };
  return { calls, connect };
}

async function simulate(
  argv,
  { app = application(), urls = LOCAL, plan = PLAN, dir, ...deps } = {},
) {
  const folder = dir ?? (await mkdtemp(join(root, "run-")));
  const planFile = join(folder, "plan.json");
  await writeFile(planFile, JSON.stringify(plan));
  const lines = [];
  const code = await runSimulationCli([...argv, "--plan", planFile, "--state", folder], {
    env: {
      SIMULATION_API_URL: urls.api,
      SIMULATION_WEB_URL: urls.web,
      ...Object.fromEntries(
        ["HEAVY", "TYPICAL"].flatMap((name) => [
          [`SIMULATION_${name}_EMAIL`, EMAIL],
          [`SIMULATION_${name}_PASSWORD`, PASSWORD],
        ]),
      ),
    },
    now: () => NOON,
    connect: app.connect,
    isReady: async () => true,
    log: (line) => lines.push(line),
    error: (line) => lines.push(line),
    ...deps,
  });
  const readLog = async () => {
    const text = await readFile(join(folder, "attempts.jsonl"), "utf8").catch(() => "");
    return text.split("\n").flatMap((line) => (line ? [JSON.parse(line)] : []));
  };
  const output = lines.join("\n");
  assert.ok(!output.includes(PASSWORD) && !output.includes(EMAIL), "sign-in data in a message");
  return { code, output, calls: app.calls, dir: folder, attempts: await readLog() };
}
const day = (number, ...more) => ["run", "--day", String(number), ...more];

// Where and when -----------------------------------------------------------------------------------------------

test("Gate v4.6 #3: only a local copy or dev is accepted, and both addresses must match", () => {
  assert.equal(resolveTarget(LOCAL.api, LOCAL.web), "local");
  assert.equal(resolveTarget(DEV.api, DEV.web), "dev");
  for (const [api, web] of [
    [DEV.api, LOCAL.web],
    [LOCAL.api, DEV.web],
    ["https://everlast-prod-api-abc123-ez.a.run.app", DEV.web],
    ["https://everlast-dev-api-abc123.example.test", DEV.web],
    ["https://example.test/everlast-dev-api-abc.run.app", DEV.web],
    [DEV.api.replace("https", "http"), DEV.web],
    [DEV.web, DEV.api],
    ["not an address", DEV.web],
    [undefined, DEV.web],
  ]) {
    assert.throws(() => resolveTarget(api, web), undefined, `${api} ${web}`);
  }
});

test("Gate v4.6 #3 / D24: dev needs a confirmation", async () => {
  const { code, output, calls } = await simulate(day(1), { urls: DEV });
  assert.equal(code, 2);
  assert.match(output, /--confirm-cloud-run/);
  assert.equal(calls.signIns.length, 0);
});

test("Gate v4.6 #3: a day runs on dev only on its planned UTC date", async () => {
  const onDev = { urls: DEV };
  const right = await simulate(day(1, "--confirm-cloud-run"), onDev);
  assert.equal(right.code, 0, right.output);
  assert.equal(right.attempts.length, 3);

  const wrong = await simulate(day(2, "--confirm-cloud-run"), onDev);
  assert.equal(wrong.code, 1);
  assert.match(wrong.output, /2027-01-13/);
  assert.equal(wrong.calls.signIns.length, 0);

  const { startDate, ...withoutDate } = PLAN;
  assert.ok(startDate);
  const undated = await simulate(day(1, "--confirm-cloud-run"), { ...onDev, plan: withoutDate });
  assert.equal(undated.code, 1);
  assert.match(undated.output, /startDate/);
  assert.equal(undated.calls.signIns.length, 0);
});

test("Gate v4.6 #3: a local rehearsal needs neither a confirmation nor the planned date", async () => {
  const { code } = await simulate(day(2));
  assert.equal(code, 0);
});

test("Gate v4.6 #3: the run on dev stops when the planned date ends", async () => {
  let time = new Date("2027-01-12T23:59:00Z");
  const app = application({
    ask: () => {
      time = new Date("2027-01-13T00:00:00Z");
      return { outcome: "answered" };
    },
  });
  const { code, output, attempts } = await simulate(day(1, "--confirm-cloud-run"), {
    urls: DEV,
    app,
    now: () => time,
  });
  assert.equal(code, 1);
  assert.equal(attempts.length, 1);
  assert.match(output, /date/);
});

test("Gate v4.6 #3: the run does not start while the application is not ready", async () => {
  const { code, output, calls } = await simulate(day(1), { isReady: async () => false });
  assert.equal(code, 1);
  assert.match(output, /database/);
  assert.equal(calls.signIns.length, 0);
});

// The plan -----------------------------------------------------------------------------------------------------

test("D24: a plan without limits is refused", async () => {
  const { limits, ...unlimited } = PLAN;
  for (const plan of [
    unlimited,
    ...Object.keys(limits).flatMap((name) => [
      { ...PLAN, limits: { ...limits, [name]: undefined } },
      { ...PLAN, limits: { ...limits, [name]: 0 } },
    ]),
  ]) {
    const { code, output, calls } = await simulate(day(1), { plan });
    assert.equal(code, 1);
    assert.match(output, /limit/i);
    assert.equal(calls.signIns.length, 0);
  }
});

test("Gate v4.6 #3: a plan that cannot work is refused before the first request", () => {
  const change = (fields) => ({
    ...PLAN,
    notebooks: [{ ...PLAN.notebooks[0], ...fields }, ...PLAN.notebooks.slice(1)],
  });
  assert.equal(loadPlan(PLAN).days, 2);
  for (const [broken, reason] of [
    [change({ account: "nobody" }), /account/],
    [change({ documents: ["missing"] }), /document/],
    [change({ label: "N02" }), /N02/],
    [change({ via: "email" }), /via/],
    [change({ questions: [2] }), /days/],
    [change({ questions: [4, 3] }), /questions/],
    [change({ createdOn: 2 }), /created/],
    [{ ...PLAN, limits: { ...PLAN.limits, attemptsPerDay: 2 } }, /day 1.*limit/i],
    [{ ...PLAN, accounts: ["someone@example.test"] }, /account/],
    [{ ...PLAN, startDate: "12 January" }, /startDate/],
  ]) {
    assert.throws(() => loadPlan(broken), reason);
  }
});

test("Gate v4.6 #3 / SC-003: the proposed week is large enough and contains nothing personal", async () => {
  const file = new URL("../usage-simulation/week.json", import.meta.url);
  const text = await readFile(file, "utf8");
  const plan = loadPlan(JSON.parse(text));
  assert.equal(plan.days, 7);
  assert.equal(plan.startDate, undefined, "the owner sets the date");
  assert.ok(plan.accounts.length >= 10);
  assert.ok(plan.notebooks.length >= 30);
  const attempts = plan.notebooks.flatMap(({ questions }) => questions).reduce((a, b) => a + b, 0);
  assert.ok(attempts >= 200, String(attempts));
  assert.ok(plan.notebooks.some(({ via }) => via === "browser"));
  assert.doesNotMatch(text, /@|password/i);
});

// Limits -------------------------------------------------------------------------------------------------------

test("D24: the limit on attempts counts earlier runs of the day", async () => {
  const limits = { ...PLAN.limits, attemptsPerDay: 4 };
  const first = await simulate(day(1), { plan: { ...PLAN, limits } });
  assert.equal(first.attempts.length, 3);
  // Somebody changes the plan and starts the same day again.
  const [notebook] = PLAN.notebooks;
  const changed = { ...PLAN, limits, notebooks: [{ ...notebook, label: "N04" }] };
  const second = await simulate(day(1), { plan: changed, dir: first.dir });
  assert.equal(second.code, 1);
  assert.equal(second.attempts.length, 4);
  assert.match(second.output, /limit of 4 attempts/);
});

test("D24: the run stops at the time limit", async () => {
  let time = NOON.getTime();
  const app = application({
    ask: () => {
      time += 16 * 60_000;
      return { outcome: "answered" };
    },
  });
  const { code, output, attempts } = await simulate(day(1), { app, now: () => new Date(time) });
  assert.equal(code, 1);
  assert.equal(attempts.length, 2);
  assert.match(output, /30 minutes/);
});

test("D24: the run stops after consecutive failures, and an answer resets the count", async () => {
  const plan = { ...PLAN, limits: { ...PLAN.limits, failuresInRow: 2 } };
  const failing = application({ ask: () => ({ outcome: "failed" }) });
  const stopped = await simulate(day(1), { app: failing, plan });
  assert.equal(stopped.code, 1);
  assert.equal(stopped.attempts.length, 2);
  assert.match(stopped.output, /2 failures in a row/);

  const mixed = application({
    ask: (_, number) => ({ outcome: number === 2 ? "refused" : "failed" }),
  });
  const finished = await simulate(day(1), { app: mixed, plan });
  assert.equal(finished.code, 0, finished.output);
  assert.equal(finished.attempts.length, 3);
});

test("NFR-SEC-01: sign-in data never appears in files or messages, even when sign-in fails", async () => {
  const connect = async ({ credentials }) => {
    throw new Error(`rejected ${credentials.email} ${credentials.password}`);
  };
  const { code, output, dir } = await simulate(day(1), { app: { calls: {}, connect } });
  assert.equal(code, 1);
  assert.match(output, /heavy/);
  for (const file of await readdir(dir)) {
    const text = await readFile(join(dir, file), "utf8");
    assert.ok(!text.includes(PASSWORD) && !text.includes(EMAIL), file);
  }
});

test("Gate v4.6 #3: missing sign-in data is named before the first request", async () => {
  const { code, output, calls } = await simulate(day(1), {
    urls: DEV,
    env: { SIMULATION_API_URL: LOCAL.api, SIMULATION_WEB_URL: LOCAL.web },
  });
  assert.equal(code, 1);
  assert.match(output, /SIMULATION_HEAVY_EMAIL/);
  assert.equal(calls.signIns.length, 0);
});

// The log ------------------------------------------------------------------------------------------------------

test("Gate v4.6 #3: each attempt is one line with the fields of the data model", async () => {
  const outcomes = ["answered", "refused", "failed"];
  const app = application({ ask: (_, number) => ({ outcome: outcomes[number - 1] }) });
  const { code, attempts, calls } = await simulate(day(1), { app });
  assert.equal(code, 0);
  assert.deepEqual(attempts[0], {
    time: NOON.toISOString(),
    day: 1,
    account: "heavy",
    notebook: "N01",
    question: "N01-1",
    channel: "api",
    outcome: "answered",
    durationMs: 0,
  });
  assert.deepEqual(
    attempts.map(({ notebook, channel, outcome }) => [notebook, channel, outcome]),
    [
      ["N01", "api", "answered"],
      ["N01", "api", "refused"],
      ["N02", "browser", "failed"],
    ],
  );
  assert.deepEqual(
    calls.questions.map(({ text, notebook, sources }) => [text, notebook, sources.length]),
    [
      ["Q1", "id-of-Operations", 2],
      ["W1", "id-of-Operations", 2],
      ["W1", "id-of-Season", 1],
    ],
  );
});

test("Gate v4.6 #3: continuing a day repeats nothing", async () => {
  const first = await simulate(day(1));
  const again = await simulate(day(1), { dir: first.dir });
  assert.equal(again.code, 0);
  assert.equal(again.attempts.length, 3);
  assert.deepEqual(
    [again.calls.notebooks, again.calls.documents, again.calls.reports, again.calls.questions],
    [[], [], [], []],
  );
  const next = await simulate(day(2), { dir: first.dir });
  assert.deepEqual(next.calls.notebooks, ["Archive"]);
  assert.deepEqual(
    next.calls.questions.map(({ text }) => text),
    ["Q2", "W2"],
  );
  assert.equal(next.attempts.length, 5);
});

test("Gate v4.6 #3: a question that was started is never asked again, and its result is unknown", async () => {
  const dir = await mkdtemp(join(root, "run-"));
  const cutDir = await mkdtemp(join(root, "cut-"));
  const app = application({
    ask: async (_, number) => {
      // What is on the disk if the power fails while the second question is open.
      if (number === 2) await cp(dir, cutDir, { recursive: true });
      return { outcome: "answered" };
    },
  });
  await simulate(day(1), { app, dir });
  const next = await simulate(day(1), { dir: cutDir });
  assert.equal(next.code, 0, next.output);
  assert.deepEqual(
    next.attempts.map(({ question, outcome }) => [question, outcome]),
    [
      ["N01-1", "answered"],
      ["N01-2", "unknown"],
      ["N02-1", "answered"],
    ],
  );
  assert.equal(next.calls.questions.length, 1);
});

test("Gate v4.6 #3: an attempt without a visible result is unknown", async () => {
  const app = application({
    ask: (_, number) => {
      if (number === 1) throw new Error(`connection of ${EMAIL} lost`);
      return { outcome: "answered" };
    },
  });
  const { code, attempts } = await simulate(day(1), { app });
  assert.equal(code, 0);
  assert.deepEqual(
    attempts.map(({ outcome }) => outcome),
    ["unknown", "answered", "answered"],
  );
  assert.ok(!JSON.stringify(attempts).includes(EMAIL));
});

test("Gate v4.6 #3: continuing after a lost connection repeats the same upload request", async () => {
  const lost = application({
    addDocument: (number) => {
      if (number === 1) throw new Error("connection lost");
    },
  });
  const first = await simulate(day(1), { app: lost });
  assert.equal(first.code, 1);
  const next = await simulate(day(1), { dir: first.dir });
  assert.equal(next.code, 0, next.output);
  const [[, , sent]] = first.calls.documents;
  const [[, , repeated], [, , other]] = next.calls.documents;
  assert.match(sent, /^[0-9a-f-]{36}$/);
  assert.equal(repeated, sent); // The API answers a known attempt with the existing document.
  assert.notEqual(other, sent);
});

test("Gate v4.6 #3: a document that the application rejected is sent as a new one", async () => {
  const rejected = application({
    addDocument: () => {
      throw new SourceFailedError("source failed");
    },
  });
  const first = await simulate(day(1), { app: rejected });
  assert.equal(first.code, 1);
  const next = await simulate(day(1), { dir: first.dir });
  assert.equal(next.code, 0, next.output);
  assert.notEqual(next.calls.documents[0][2], first.calls.documents[0][2]);
});

/** A website on which the chat input cannot be used. */
const brokenWebsite = {
  newContext: async () => ({
    close: async () => {},
    newPage: async () => ({
      goto: async () => {},
      url: () => "",
      context: () => ({ close: async () => {} }),
      getByRole: () => ({ click: async () => {} }),
      getByTestId: (name) => ({
        waitFor: async () => {},
        click: async () => {},
        fill: async () => {
          if (name === "chat-input") throw new Error("the input is disabled");
        },
      }),
      waitForResponse: async () => {
        await nextTurn();
        throw new Error("the page was closed");
      },
    }),
  }),
};

test("Gate v4.6 #3: a question that cannot be typed fails alone and does not end the run", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(
      url.endsWith("/auth/config")
        ? { method: { kind: "local" } }
        : { id_token: "fake-test-token" },
    ),
  );
  const unhandled = t.mock.fn();
  process.on("unhandledRejection", unhandled);
  t.after(() => process.off("unhandledRejection", unhandled));
  const user = await connectUser({
    apiUrl: LOCAL.api,
    webUrl: LOCAL.web,
    credentials: { email: EMAIL },
    openBrowser: async () => brokenWebsite,
  });
  await assert.rejects(user.ask({ via: "browser", notebook: "n", text: "Q" }), /input is disabled/);
  await nextTurn();
  await nextTurn();
  assert.equal(unhandled.mock.callCount(), 0);
});

test("Gate v4.6 #3: check signs in with each account and does nothing else", async () => {
  const { code, calls, attempts } = await simulate(["check"], { urls: DEV });
  assert.equal(code, 0);
  assert.deepEqual(calls.signIns, ["heavy", "typical"]);
  assert.deepEqual([calls.notebooks, calls.questions, attempts], [[], [], []]);
});

for (const argv of [
  [],
  ["dance"],
  ["run"],
  ["run", "--day", "3"],
  ["run", "--day", "x"],
  ["compare"],
  ["accounts"],
  ["check", "--force"],
]) {
  test(`Gate v4.6 #3: "${argv.join(" ")}" is a wrong option`, async () => {
    const { code, calls } = await simulate(argv);
    assert.equal(code, 2);
    assert.equal(calls.signIns.length, 0);
  });
}

// Comparison and account list ----------------------------------------------------------------------------------

async function compare(attempts, outcomes) {
  const app = application({ ask: (_, number) => ({ outcome: outcomes[number - 1] }) });
  const { dir } = await simulate(day(1), { app });
  const report = join(dir, "data.json");
  await writeFile(report, JSON.stringify({ sample: { attempts } }));
  return simulate(["compare", "--report", report], { dir });
}

test("Gate v4.6 #3: compare accepts equal counts", async () => {
  const { code, output } = await compare({ total: 3, answered: 2, refused: 1, failed: 0 }, [
    "answered",
    "refused",
    "answered",
  ]);
  assert.equal(code, 0, output);
});

test("Gate v4.6 #3: compare names the difference per outcome", async () => {
  const { code, output } = await compare({ total: 3, answered: 1, refused: 2, failed: 0 }, [
    "answered",
    "refused",
    "answered",
  ]);
  assert.equal(code, 1);
  assert.match(output, /answered.*2.*1.*-1/);
  assert.match(output, /refused.*1.*2.*\+1/);
});

test("Gate v4.6 #3: compare never accepts unknown results", async () => {
  const { code, output } = await compare({ total: 2, answered: 2, refused: 0, failed: 0 }, [
    "answered",
    "unknown",
    "answered",
  ]);
  assert.equal(code, 1);
  assert.match(output, /unknown.*1/);
});

test("Gate v4.6 #3: accounts finds the IDs through the logged notebooks and prints none", async () => {
  const { dir } = await simulate(day(1));
  const time = "2027-01-12T12:00:00Z";
  const entries = [
    usageEntry({ time, notebook: "id-of-Operations", account: "internal-id-heavy" }),
    usageEntry({ time, notebook: "id-of-Season", account: "internal-id-typical" }),
    usageEntry({ time, notebook: "of-somebody-else", account: "internal-id-other" }),
  ];
  const google = (found) => ({
    dir,
    now: () => new Date("2027-01-15T00:00:00Z"),
    fetch: googleApi({
      entries: found,
      tokens: [counter({ "everlast.token.kind": "input" }, 0)],
      turns: [counter({ "everlast.action": "chat.turn" }, found.length)],
    }).fetch,
    signInToGoogle: () => ({ projectId: "everlast-test", token: "fake-test-token" }),
    wait: async () => {},
  });
  const file = join(dir, "accounts.txt");
  const { code, output } = await simulate(["accounts", "--out", file], google(entries));
  assert.equal(code, 0, output);
  assert.equal(await readFile(file, "utf8"), "internal-id-heavy\ninternal-id-typical\n");
  assert.ok(!output.includes("internal-id"));

  const other = join(dir, "other.txt");
  const missing = await simulate(["accounts", "--out", other], google(entries.slice(0, 1)));
  assert.equal(missing.code, 1);
  assert.match(missing.output, /typical/);
  await assert.rejects(readFile(other));
});
