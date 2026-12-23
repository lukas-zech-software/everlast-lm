/**
 * Calculates every value of the pricing report (FR-BI-01, FR-BI-02, D34). No input, output or rounding.
 *
 * Each KPI keeps its exact numerator and denominator, so that ratings never depend on rounding (research R7).
 */
const NO_ATTEMPTS = "There was no chat attempt in the period.";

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

/**
 * @param {{ dataset: Awaited<ReturnType<typeof import("./telemetry.mjs").readDataset>>, accounts?: string[] }} input
 *   `accounts` limits the report to these internal account IDs.
 */
export function calculateKpis({ dataset, accounts }) {
  const activity = dataset.events.filter(
    ({ inPeriod, action }) => inPeriod && action !== "notebook.deleted",
  );
  const { isSelected, selection } = selectAccounts(activity, accounts);
  return {
    selection,
    ...calculateUsage(activity.filter(({ account }) => isSelected(account))),
  };
}
