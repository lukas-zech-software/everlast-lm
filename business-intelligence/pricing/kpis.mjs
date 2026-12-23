/**
 * Calculates every value of the pricing report (FR-BI-01, FR-BI-02, D34). No input, output or rounding.
 *
 * Each KPI keeps its exact numerator and denominator, so that ratings never depend on rounding (research R7). Money is
 * counted as in `prices.mjs`.
 */
import { pageCost, PriceError, priceFor, tokenCost } from "./prices.mjs";

/** The most pages one call can send (`ONLINE_PAGE_LIMIT`). The telemetry has no page count (research R8). */
const PAGES_PER_CALL = 15;
const MONEY_UNIT = 1_000_000_000_000n;
const CHAT_IN_TURN = new Set(["chat", "code_execution", "notes_assistant"]);
const GROUPS = {
  chat: [...CHAT_IN_TURN, "follow_ups"],
  documents: ["ingestion", "source_guide"],
  studio: [
    "report",
    "mindmap",
    "data_table",
    "flashcards",
    "quiz",
    "quiz_grading",
    "learning_overview",
    "slide_deck",
    "infographic",
    "report_suggestions",
  ],
};
const NO_ATTEMPTS = "There was no chat attempt in the period.";
const NO_ANSWERS = "There was no answered attempt in the period.";
const NO_COST = "There was no AI cost in the period.";

const share = (numerator, denominator, sample) => ({
  status: "available",
  kind: "share",
  numerator: BigInt(numerator),
  denominator: BigInt(denominator),
  sample,
});
const number = (numerator, denominator, sample) => ({
  ...share(numerator, denominator, sample),
  kind: "number",
});
const money = (numerator, denominator, sample) => ({
  ...share(numerator, denominator, sample),
  kind: "money",
});
const notAvailable = (reason) => ({ status: "not_available", reason });

const sum = (values) => values.reduce((total, value) => total + value, 0);
const utcDay = (time) => new Date(time).toISOString().slice(0, 10);

// Usage and repeat use (FR-BI-01) -------------------------------------------------------------------------------

/** Attempts by outcome and days for one kind of owner: `account` or `notebook`. */
function tally(events, key) {
  const rows = new Map();
  for (const event of events) {
    const row = rows.get(event[key]) ?? { answered: 0, refused: 0, failed: 0, days: new Set() };
    if (event.action === "chat.turn") {
      row[event.outcome] += 1;
      row.days.add(utcDay(event.time));
    }
    rows.set(event[key], row);
  }
  return rows;
}

const attemptsOf = ({ answered, refused, failed }) => answered + refused + failed;

/** Rows without their internal ID, most attempts first. The ID only decides ties, so the order is stable. */
function anonymousRows(rows) {
  return [...rows]
    .toSorted(([idA, a], [idB, b]) => attemptsOf(b) - attemptsOf(a) || (idA < idB ? -1 : 1))
    .map(([, { days, ...outcomes }]) => ({ ...outcomes, days: days.size }));
}

function concentration(rows, of) {
  const counts = rows
    .map(attemptsOf)
    .filter((count) => count > 0)
    .toSorted((a, b) => b - a);
  if (counts.length === 0) {
    const missing = notAvailable(NO_ATTEMPTS);
    return { median: missing, top10Average: missing, top10Share: missing };
  }
  const groupSize = Math.ceil(counts.length / 10);
  const inGroup = sum(counts.slice(0, groupSize));
  const sample = { count: counts.length, of };
  const middle =
    counts[Math.floor((counts.length - 1) / 2)] + counts[Math.floor(counts.length / 2)];
  return {
    median: number(middle, 2, sample),
    top10Average: number(inGroup, groupSize, { ...sample, groupSize }),
    top10Share: share(inGroup, sum(counts), { ...sample, groupSize }),
  };
}

function repeatUse(notebooks) {
  const used = notebooks.filter((row) => attemptsOf(row) > 0);
  const shareWhere = (matches) =>
    used.length === 0
      ? notAvailable(NO_ATTEMPTS)
      : share(used.filter(matches).length, used.length, {
          count: used.length,
          of: "chatNotebooks",
        });
  return {
    chatAdoption:
      notebooks.length === 0
        ? notAvailable("There was no active notebook in the period.")
        : share(used.length, notebooks.length, { count: notebooks.length, of: "activeNotebooks" }),
    oneAttempt: shareWhere((row) => attemptsOf(row) === 1),
    twoToFourAttempts: shareWhere((row) => attemptsOf(row) >= 2 && attemptsOf(row) <= 4),
    fiveOrMoreAttempts: shareWhere((row) => attemptsOf(row) >= 5),
    twoOrMoreAttempts: shareWhere((row) => attemptsOf(row) >= 2),
    twoOrMoreDays: shareWhere((row) => row.days >= 2),
  };
}

function calculateUsage(activity) {
  const accounts = anonymousRows(tally(activity, "account"));
  const notebooks = anonymousRows(tally(activity, "notebook"));
  const perAccount = concentration(accounts, "chatAccounts");
  const perNotebook = concentration(notebooks, "chatNotebooks");
  const totalOf = (outcome) => sum(notebooks.map((row) => row[outcome]));
  return {
    sample: {
      activeAccounts: accounts.length,
      activeNotebooks: notebooks.length,
      attempts: {
        total: sum(notebooks.map(attemptsOf)),
        answered: totalOf("answered"),
        refused: totalOf("refused"),
        failed: totalOf("failed"),
      },
    },
    kpis: {
      medianPerAccount: perAccount.median,
      top10AveragePerAccount: perAccount.top10Average,
      medianPerNotebook: perNotebook.median,
      top10AveragePerNotebook: perNotebook.top10Average,
      top10AccountShare: perAccount.top10Share,
      top10NotebookShare: perNotebook.top10Share,
      ...repeatUse(notebooks),
    },
    accounts,
    notebooks,
  };
}

/** Which records a report covers: everything, or only the listed accounts (FR-005). */
function selectAccounts(activity, listed) {
  const active = new Set(activity.map(({ account }) => account));
  if (!listed) {
    return {
      isSelected: () => true,
      selection: { limited: false, otherActiveAccounts: 0, inactiveListedAccounts: 0 },
    };
  }
  const selected = new Set(listed);
  return {
    isSelected: (account) => selected.has(account),
    selection: {
      limited: true,
      otherActiveAccounts: active.difference(selected).size,
      inactiveListedAccounts: selected.difference(active).size,
    },
  };
}

// Cost (FR-BI-02) ----------------------------------------------------------------------------------------------

const groupOf = (feature) =>
  Object.keys(GROUPS).find((group) => GROUPS[group].includes(feature)) ?? "other";

/**
 * Decides where the cost of each AI call belongs (research R4). An attempt keeps its calls and its follow-up
 * suggestions on the day on which it was recorded; every other call belongs to the day on which it started.
 */
function createAssignment(events) {
  const turns = events.filter(({ action }) => action === "chat.turn");
  const turnByTrace = new Map(turns.map((turn) => [turn.trace, turn]));
  const answersByNotebook = Map.groupBy(
    turns.filter(({ outcome }) => outcome === "answered"),
    ({ notebook }) => notebook,
  );
  const findTurn = ({ feature, trace, notebook, start }) => {
    if (CHAT_IN_TURN.has(feature)) return turnByTrace.get(trace);
    return feature === "follow_ups"
      ? answersByNotebook.get(notebook)?.findLast(({ time }) => time <= start)
      : undefined;
  };
  return (call) => {
    const turn = findTurn(call);
    if (turn) return { kind: "attempt", outcome: turn.outcome, inPeriod: turn.inPeriod };
    const { inPeriod, feature, finished } = call;
    if (groupOf(feature) !== "chat") return { kind: "feature", inPeriod };
    const isCancelled = finished && feature !== "follow_ups";
    return { kind: isCancelled ? "cancelled" : "notAssigned", inPeriod };
  };
}

/** Prices every record and collects all missing prices, so that one message names them all (FR-016). */
function createPricing(prices, currency) {
  const problems = new Set();
  const used = new Set();
  return {
    cost(what, start, calculate) {
      try {
        const price = priceFor(prices, what, { currency, day: utcDay(start) });
        const cost = calculate(price);
        used.add(price);
        return cost;
      } catch (error) {
        if (!(error instanceof PriceError)) throw error;
        problems.add(error.message);
        return 0n;
      }
    },
    finish() {
      if (problems.size > 0) throw new PriceError([...problems].join(" "));
      return prices.filter((price) => used.has(price));
    },
  };
}

const total = (records) => records.reduce((result, { cost }) => result + cost, 0n);

function costByFeature(records) {
  const features = {};
  for (const { feature, cost } of records) features[feature] = (features[feature] ?? 0n) + cost;
  return { cost: total(records), features };
}

function costByGroup(calls, documentCost) {
  const byGroup = Map.groupBy(calls, ({ feature }) => groupOf(feature));
  const groups = Object.fromEntries(
    [...Object.keys(GROUPS), "other"].map((group) => [
      group,
      costByFeature(byGroup.get(group) ?? []),
    ]),
  );
  if (documentCost > 0n) {
    groups.documents.features.document_recognition = documentCost;
    groups.documents.cost += documentCost;
  }
  return groups;
}

/** Notebooks that cause document or Studio cost, but hardly use Chat (question 3b). */
function lowChatUse(calls, turns, activeNotebooks) {
  const attempts = Map.groupBy(turns, ({ notebook }) => notebook);
  const records = calls.filter(
    ({ feature, notebook, cost }) =>
      cost > 0n &&
      ["documents", "studio"].includes(groupOf(feature)) &&
      (attempts.get(notebook)?.length ?? 0) <= 1,
  );
  const notebooks = new Set(records.map(({ notebook }) => notebook)).size;
  const tokenCostTotal = total(calls);
  return {
    lowChatNotebooks: number(notebooks, 1, { count: activeNotebooks, of: "activeNotebooks" }),
    lowChatCostShare:
      tokenCostTotal === 0n
        ? notAvailable(NO_COST)
        : share(total(records), tokenCostTotal, { count: notebooks, of: "lowChatNotebooks" }),
  };
}

/** Cost per answer on the next date on which a new price applies to a model in the data (FR-015). */
/** First day after the period on which a model in the data gets a new price, if one is known. */
function nextPriceDate({ calls, prices, currency, period }) {
  const models = new Set(calls.map(({ model }) => model));
  return prices
    .filter((price) => models.has(price.model) && price.currency === currency)
    .map((price) => price.validFrom)
    .filter((date) => date >= period.toExclusive)
    .toSorted()[0];
}

/** Last day on which all current model prices apply, or `null` if no later price is known (FR-015). */
function pricesValidUntil(input) {
  const next = nextPriceDate(input);
  return next ? new Date(Date.parse(next) - 86_400_000).toISOString().slice(0, 10) : null;
}

function laterCostPerAnswer({ calls, prices, currency, period, answers }) {
  const validFrom = nextPriceDate({ calls, prices, currency, period });
  if (!validFrom) return notAvailable("No later price is known.");
  try {
    const cost = calls
      .filter(({ kind }) => kind === "attempt")
      .reduce((result, call) => {
        const price = priceFor(prices, call, { currency, day: validFrom });
        return result + tokenCost(price, call);
      }, 0n);
    return { ...money(cost, answers.count, answers), validFrom };
  } catch (error) {
    if (!(error instanceof PriceError)) throw error;
    return notAvailable(`Not every price from ${validFrom} is known.`);
  }
}

function costKpis({ usage, costs, calls, prices, currency, period }) {
  const { attempts } = usage.sample;
  const answers = { count: attempts.answered, of: "answers" };
  const attemptSample = { count: attempts.total, of: "attempts" };
  const { answered, refused, failed } = costs.attempts;
  const attemptCost = answered + refused + failed;
  const chat = costs.groups.chat.cost;
  const perAnswer = (create) => (answers.count === 0 ? notAvailable(NO_ANSWERS) : create());
  const shareOfTotal = (group) =>
    costs.total === 0n
      ? notAvailable(NO_COST)
      : share(costs.groups[group].cost, costs.total, {
          count: calls.length + costs.documentRecognition.calls,
          of: "aiCalls",
        });

  return {
    usableAnswerRate:
      attempts.total === 0
        ? notAvailable(NO_ATTEMPTS)
        : share(attempts.answered, attempts.total, attemptSample),
    aiCostPerAnswer: perAnswer(() => money(attemptCost, answers.count, answers)),
    aiCostPerAnswerLater: perAnswer(() =>
      laterCostPerAnswer({ calls, prices, currency, period, answers }),
    ),
    unpaidCostShare:
      attemptCost === 0n
        ? notAvailable("There was no AI cost for chat attempts in the period.")
        : share(refused + failed, attemptCost, attemptSample),
    fullCostPerAnswer: perAnswer(() => {
      if (costs.hosting.status !== "available") return costs.hosting;
      if (costs.total === 0n) return notAvailable(NO_COST);
      // Chat carries the same share of hosting as its share of AI cost (FR-014).
      const hosting = costs.hosting.cost * chat;
      return money(chat * costs.total + hosting, costs.total * BigInt(answers.count), answers);
    }),
    chatShareOfAiCost: shareOfTotal("chat"),
    documentsShare: shareOfTotal("documents"),
    studioShare: shareOfTotal("studio"),
    otherShare: shareOfTotal("other"),
  };
}

function hostingOf(bill) {
  if (bill.hosting.status !== "available") return bill.hosting;
  const [whole, fraction = ""] = bill.hosting.amount.split(".");
  const cost = BigInt(whole) * MONEY_UNIT + BigInt(fraction.slice(0, 12).padEnd(12, "0"));
  return { status: "available", cost };
}

/** AI calls of the period with their place and cost. Calls of accounts that are not listed are left out. */
function priceCalls({ dataset, accounts, isSelected, pricing }) {
  const accountOf = new Map(dataset.events.map(({ notebook, account }) => [notebook, account]));
  const assign = createAssignment(dataset.events);
  const records = dataset.aiCalls
    .map((call) => ({ ...call, ...assign(call), account: accountOf.get(call.notebook) }))
    .filter(({ inPeriod }) => inPeriod);
  const isUnknown = ({ account }) => accounts !== undefined && account === undefined;
  const withCost = (record) => ({
    ...record,
    cost: pricing.cost(record, record.start, (price) => tokenCost(price, record)),
  });
  const selected = records.filter((r) => isUnknown(r) || isSelected(r.account));
  const succeeded = selected.filter(({ failed }) => !failed).map(withCost);
  return {
    calls: succeeded.filter((record) => !isUnknown(record)),
    unknownAccount: total(succeeded.filter(isUnknown)),
    failedCalls: selected.length - succeeded.length,
  };
}

function calculateCosts({ dataset, currency, bill, pricing, priced }) {
  const { calls, unknownAccount, failedCalls } = priced;
  const documentCost = dataset.documentCalls.reduce(
    (result, { start }) =>
      result +
      pricing.cost({ service: "document-recognition" }, start, (price) =>
        pageCost(price, PAGES_PER_CALL),
      ),
    0n,
  );
  const costOf = (matches) => total(calls.filter(matches));
  const attemptCost = (outcome) =>
    costOf((call) => call.kind === "attempt" && call.outcome === outcome);
  return {
    currency,
    total: total(calls) + documentCost,
    groups: costByGroup(calls, documentCost),
    attempts: {
      answered: attemptCost("answered"),
      refused: attemptCost("refused"),
      failed: attemptCost("failed"),
    },
    cancelled: costOf(({ kind }) => kind === "cancelled"),
    notAssigned: costOf(({ kind }) => kind === "notAssigned"),
    unknownAccount,
    failedCalls,
    hosting: hostingOf(bill),
    documentRecognition: {
      calls: dataset.documentCalls.length,
      pagesPerCall: PAGES_PER_CALL,
      cost: documentCost,
      upperEstimate: true,
    },
    otherServices: bill.otherServices,
  };
}

const NO_BILL = { hosting: notAvailable("No billing export was given."), otherServices: [] };

/**
 * @param {object} input
 * @param {Awaited<ReturnType<typeof import("./telemetry.mjs").readDataset>>} input.dataset
 * @param {ReturnType<typeof import("./prices.mjs").loadPrices>} input.prices
 * @param {string} input.currency The only currency whose prices are used
 * @param {{ hosting: object, otherServices: string[] }} [input.bill]
 * @param {string[]} [input.accounts] Limits the report to these internal account IDs
 */
export function calculateKpis({ dataset, prices, currency, bill = NO_BILL, accounts }) {
  const activity = dataset.events.filter(
    ({ inPeriod, action }) => inPeriod && action !== "notebook.deleted",
  );
  const { isSelected, selection } = selectAccounts(activity, accounts);
  const selectedActivity = activity.filter(({ account }) => isSelected(account));
  const usage = calculateUsage(selectedActivity);

  const pricing = createPricing(prices, currency);
  const priced = priceCalls({ dataset, accounts, isSelected, pricing });
  const { calls } = priced;
  const costs = {
    ...calculateCosts({ dataset, currency, bill, pricing, priced }),
    pricesValidUntil: pricesValidUntil({ calls, prices, currency, period: dataset.period }),
  };
  const usedPrices = pricing.finish();
  const turns = selectedActivity.filter(({ action }) => action === "chat.turn");
  return {
    ...usage,
    selection,
    kpis: {
      ...usage.kpis,
      ...costKpis({ usage, costs, calls, prices, currency, period: dataset.period }),
      ...lowChatUse(calls, turns, usage.sample.activeNotebooks),
    },
    costs,
    prices: usedPrices,
  };
}
