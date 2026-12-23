/**
 * Renders the report for the CEO from the content of `data.json` only (FR-BI-03, D34, research R9): one page with
 * built-in styles and charts, no script, no link and no network request.
 */
import { escapeHtml, formatCurrency, formatNumber } from "../scripts/html.mjs";
import { STYLE } from "./page-style.mjs";

const RATING_TEXT = {
  ready: "Ready to price",
  watchlist: "Watchlist",
  blocker: "Blocker",
  not_rated: "Not rated",
};
const RATING_SIGN = { ready: "✓", watchlist: "!", blocker: "✕", not_rated: "–" };
const SEVERITY = { blocker: 0, watchlist: 1, not_rated: 1, ready: 2 };
/** The rated KPIs in the order of the requirement card. */
const RATED_NAMES = {
  usableAnswerRate: "Attempts with a usable answer",
  unpaidCostShare: "Cost of refused and failed attempts",
  top10AccountShare: "Attempts made by the busiest 10% of accounts",
  chatShareOfAiCost: "AI cost caused by Chat",
  chatAdoption: "Active notebooks that used Chat",
  twoOrMoreAttempts: "Chat notebooks with two or more attempts",
};
const GROUPS = {
  chat: { name: "Chat", share: "chatShareOfAiCost" },
  documents: { name: "Documents", share: "documentsShare" },
  studio: { name: "Studio", share: "studioShare" },
  other: { name: "Other", share: "otherShare" },
};
const MAX_ACCOUNT_BARS = 8;
const NONE = "–";

const plural = (count, one, many = `${one}s`) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`;
const was = (count, one) => `${plural(count, one)} ${count === 1 ? "was" : "were"}`;
const isAvailable = (...kpis) => kpis.every(({ status }) => status === "available");
const display = (kpi) => (isAvailable(kpi) ? kpi.display : NONE);
const share = (kpi) => (isAvailable(kpi) ? Number(kpi.value) : 0);
const chatAttempts = ({ value }) => `chat ${value === "1" ? "attempt" : "attempts"}`;
const attemptsOf = ({ attempts }) => attempts.answered + attempts.refused + attempts.failed;
const paragraph = (text, className = "") =>
  `<p${className && ` class="${className}"`}>${escapeHtml(text)}</p>`;

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
/** For example "31 Dec 2026". */
const dateText = (date) => DATE_FORMAT.format(new Date(date));

/** For example "14–20 Dec 2026". */
function periodText({ from, toExclusive }) {
  const lastDay = new Date(Date.parse(toExclusive) - 86_400_000);
  return DATE_FORMAT.formatRange(new Date(from), lastDay).replaceAll(/\s*–\s*/g, "–");
}

/** Amounts of one column get the same number of decimals: two, or four where two would hide small amounts. */
function moneyColumn(data, amounts) {
  const values = amounts.map(Number);
  const smallest = Math.min(...values.filter((value) => value > 0));
  const decimals = Math.max(...values) >= 1 && smallest >= 0.005 ? 2 : 4;
  return values.map((value) => formatCurrency(value, data.costs.currency, decimals));
}

/** Plain numbers of one column get the same number of decimals. Missing ones become a dash. */
function numberColumn(texts) {
  const decimals = Math.max(...texts.map((text = "") => text.split(".")[1]?.length ?? 0));
  return texts.map((text) =>
    text === undefined || text === NONE ? NONE : formatNumber(text, decimals),
  );
}

const ratingText = (rating) =>
  `<span aria-hidden="true">${RATING_SIGN[rating]}</span> ${RATING_TEXT[rating]}`;

/** Names the values a table shows as a dash, with their reasons. */
function missingNotes(kpis) {
  return Object.entries(kpis)
    .filter(([, kpi]) => !isAvailable(kpi))
    .map(
      ([name, { reason }]) =>
        `<p class="note"><strong>${escapeHtml(name)}</strong> Not available: ${escapeHtml(reason)}</p>`,
    )
    .join("");
}

/**
 * A bar from 0 to `part` (0 to 1). `whole` shows what 100% would be, `mark` draws a target, and `context` greys out
 * rows that are only there for comparison.
 */
function bar({ part, whole = false, context = false, mark }) {
  const width = (Math.min(Math.max(part, 0), 1) * 100).toFixed(2);
  const className = ["bar", whole && "whole", context && "context"].filter(Boolean).join(" ");
  const fill = part > 0 ? `<i style="width:${width}%"></i>` : "";
  const target = mark === undefined ? "" : `<b style="left:${mark}%"></b>`;
  return `<span class="${className}">${fill}${target}</span>`;
}

/**
 * Every table of the page. Each column holds one kind of value in one format, and a chart is one of the columns, so
 * that names, bars and numbers line up. The headers of a single value column are hidden, but screen readers read them.
 *
 * @param {{ name: string, kind?: "number" | "target" | "rating" | "date" | "text" }[]} columns
 * @param {{ name: string, hint?: string, bar?: object, cells: string[] }[]} rows Cells of the kind "rating" are markup
 */
function table({ caption, hint = "", first, columns, rows }) {
  const hasBars = rows.some((row) => row.bar);
  const hasText = columns.some(({ kind }) => kind === "text");
  const hasFixedWidths = hasBars || columns.some(({ kind }) => kind === "date");
  const className = (kind = "number") => (kind === "text" ? "" : kind);
  const classes = [columns.length === 1 && "single", hasText && "described"].filter(Boolean);
  const headers = [
    `<th scope="col" class="name">${escapeHtml(first)}</th>`,
    hasBars ? '<th aria-hidden="true"></th>' : "",
    ...columns.map(
      ({ name, kind }) =>
        `<th scope="col" class="${className(kind)} ${hasFixedWidths ? "column" : ""}">${escapeHtml(name)}</th>`,
    ),
  ];
  const body = rows.map(({ name, hint: detail, bar: chart, cells }) => {
    const values = cells.map((cell, index) => {
      const { name: column, kind } = columns[index];
      return `<td class="${className(kind)}" data-name="${escapeHtml(column)}">${kind === "rating" ? cell : escapeHtml(cell)}</td>`;
    });
    const chartCell = hasBars ? `<td class="chart" aria-hidden="true">${bar(chart)}</td>` : "";
    const small = detail ? ` <small>${escapeHtml(detail)}</small>` : "";
    return `<tr><th scope="row">${escapeHtml(name)}${small}</th>${chartCell}${values.join("")}</tr>`;
  });
  return `<table class="${classes.join(" ")}">
    <caption>${escapeHtml(caption)}${hint && `<small>${hint}</small>`}</caption>
    ${columns.length === 1 ? '<colgroup><col class="name"><col><col class="number column"></colgroup>' : ""}
    <thead><tr>${headers.join("")}</tr></thead>
    <tbody>${body.join("\n")}</tbody></table>`;
}

const facts = (entries, className = "") =>
  `<dl class="facts ${className}">${entries
    .map(([name, value]) => `<div><dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("")}</dl>`;

const answer = (title, lead, intro, content) => `<section class="answer panel columns">
    <div class="intro"><h2>${escapeHtml(title)}</h2>
    <p class="lead">${escapeHtml(lead)}</p>
    ${intro.filter(Boolean).join("\n")}</div>
    <div class="content">${content.filter(Boolean).join("\n")}</div>
  </section>`;

function renderTop({ rating, label }) {
  return `<header class="top">
    <div><p class="brand"><span class="brand-mark" aria-hidden="true">E</span> Everlast LM</p>
    <h1>Is Chat ready to be priced?</h1></div>
    <p class="verdict"><span class="${rating.overall}">${ratingText(rating.overall)}</span> <span class="label">${escapeHtml(label)}</span></p>
  </header>`;
}

/** The four values the owner wants to see first. */
function renderHeroes({ kpis, costs }) {
  const target = ({ rating, readyAt }) =>
    rating === "ready"
      ? `<span class="ready">✓ Meets the target of ${readyAt}</span>`
      : `<span class="${rating}">${RATING_SIGN[rating]} Misses the target of ${readyAt}</span>`;
  const { medianPerAccount, top10AveragePerAccount, usableAnswerRate } = kpis;
  const { chatShareOfAiCost, twoOrMoreDays } = kpis;
  const [chatCost, totalCost] = moneyColumn({ costs }, [costs.groups.chat.cost, costs.total]);
  const heroes = [
    {
      kpi: medianPerAccount,
      name: `${chatAttempts(medianPerAccount)} by a typical account`,
      note: () => `The busiest 10% made ${display(top10AveragePerAccount)} on average`,
    },
    {
      kpi: usableAnswerRate,
      name: "of attempts got a usable answer",
      note: () => target(usableAnswerRate),
    },
    {
      kpi: chatShareOfAiCost,
      name: "of the AI cost comes from Chat",
      note: () => `${chatCost} of ${totalCost}`,
    },
    {
      kpi: twoOrMoreDays,
      name: "of chat notebooks came back on another day",
      note: () => `${plural(twoOrMoreDays.sample.count, "notebook")} used Chat`,
    },
  ];
  const boxes = heroes.map(
    ({ kpi, name, note }) =>
      `<li class="hero"><strong>${escapeHtml(display(kpi))}</strong><span class="hero-name">${name}</span>
      <span class="hero-note">${isAvailable(kpi) ? note() : `Not available: ${escapeHtml(kpi.reason)}`}</span></li>`,
  );
  return `<ul class="heroes">${boxes.join("\n")}</ul>`;
}

const CHECK_TITLES = {
  ready: "Why it is ready",
  watchlist: "Why it is on the watchlist",
  blocker: "Why it is blocked",
};

function checkSummary({ rating, sample }, ratings) {
  const missed = ratings.filter((value) => value === "watchlist" || value === "blocker").length;
  const unrated = ratings.filter((value) => value === "not_rated").length;
  const total = ratings.length;
  return [
    missed > 0
      ? `${missed} of ${total} values ${missed === 1 ? "misses its" : "miss their"} target.`
      : unrated === 0 && `All ${total} values meet their target.`,
    unrated > 0 &&
      `${unrated} of ${total} values ${unrated === 1 ? "is" : "are"} not available, so ${unrated === 1 ? "it is" : "they are"} not rated.`,
    rating.reasons.includes("sample") && "The sample is too small.",
    sample.directional &&
      "All results are directional only. At least 30 active notebooks and 200 attempts are needed.",
  ].filter(Boolean);
}

function renderChecks(data) {
  const { kpis, rating, sample, selection, period } = data;
  const checks = Object.entries(RATED_NAMES)
    .map(([key, name]) => ({ name, kpi: kpis[key], isReason: rating.reasons.includes(key) }))
    .toSorted((a, b) => b.isReason - a.isReason || SEVERITY[a.kpi.rating] - SEVERITY[b.kpi.rating]);
  const [lead, ...more] = checkSummary(
    data,
    checks.map(({ kpi }) => kpi.rating),
  );
  return `<section class="panel columns">
    <div class="intro"><h2>${CHECK_TITLES[rating.overall]}</h2>
    ${paragraph(lead, "lead")}
    ${more.map((text) => paragraph(text, "warning")).join("")}
    ${selection.limited ? paragraph(`Only the listed accounts are counted. ${was(selection.otherActiveAccounts, "other active account")} left out. ${was(selection.inactiveListedAccounts, "listed account")} not active.`, "muted") : ""}
    </div>
    <div class="content">${table({
      caption: "Six values decide the rating",
      hint: '<span class="key tick"></span>The line in each bar is the target.',
      first: "Value",
      columns: [
        { name: "Result" },
        { name: "Target", kind: "target" },
        { name: "Rating", kind: "rating" },
      ],
      rows: checks.map(({ name, kpi }) => ({
        name,
        bar: { part: share(kpi), whole: true, mark: Number(/\d+/.exec(kpi.readyAt)[0]) },
        cells: [
          display(kpi),
          kpi.readyAt,
          `<span class="${kpi.rating}">${ratingText(kpi.rating)}</span>`,
        ],
      })),
    })}
    ${missingNotes(Object.fromEntries(checks.map(({ name, kpi }) => [name, kpi])))}</div>
    ${facts([
      [`Period, ${plural(period.days, "full day")} in UTC`, periodText(period)],
      ["Active accounts", formatNumber(sample.activeAccounts)],
      ["Active notebooks", formatNumber(sample.activeNotebooks)],
      ["Chat attempts", formatNumber(sample.attempts.total)],
    ])}
  </section>`;
}

function accountBars({ kpis, accounts }) {
  const active = accounts.filter((account) => attemptsOf(account) > 0);
  const shown = active.slice(0, MAX_ACCOUNT_BARS);
  const rest = active.slice(MAX_ACCOUNT_BARS);
  const busiest = kpis.top10AccountShare.sample.groupSize;
  const restAttempts = rest.reduce((sum, account) => sum + attemptsOf(account), 0);
  const chart = table({
    caption: "Attempts of the most active accounts",
    hint: '<span class="key"></span>Busiest 10% &nbsp; <span class="key context"></span>Other accounts',
    first: "Account",
    columns: [{ name: "Attempts" }],
    rows: shown.map((account, index) => ({
      name: account.label,
      bar: { part: attemptsOf(account) / attemptsOf(shown[0]), context: index >= busiest },
      cells: [formatNumber(attemptsOf(account))],
    })),
  });
  return rest.length === 0
    ? chart
    : chart +
        paragraph(
          `${plural(rest.length, "more account")} made ${plural(restAttempts, "attempt")} in total.`,
          "note",
        );
}

function renderUsage(data) {
  const { kpis } = data;
  const { medianPerAccount, top10AveragePerAccount, top10AccountShare } = kpis;
  const { medianPerNotebook, top10AveragePerNotebook, top10NotebookShare } = kpis;
  const hasChat = isAvailable(medianPerAccount, top10AveragePerAccount, top10AccountShare);
  const size = top10AccountShare.sample?.groupSize;
  const medians = numberColumn([medianPerAccount, medianPerNotebook].map(display));
  const averages = numberColumn([top10AveragePerAccount, top10AveragePerNotebook].map(display));
  const sampleSize = ({ sample }, key) => (sample ? formatNumber(sample[key]) : NONE);
  return answer(
    "How much is Chat used?",
    hasChat
      ? `A typical account made ${medianPerAccount.display} ${chatAttempts(medianPerAccount)}, and the top 10% made ${top10AveragePerAccount.display} on average.`
      : "Nobody used Chat in this period.",
    [
      hasChat &&
        paragraph(
          size <= 3
            ? `The top 10% rests on only ${plural(size, "account")}, so one person can change it.`
            : `The top 10% rests on ${size} accounts.`,
          "muted",
        ),
    ],
    [
      hasChat && accountBars(data),
      table({
        caption: "Typical use and the busiest 10%",
        first: "Attempts per",
        columns: [
          { name: "Typical (median)" },
          { name: "Busiest 10%, average" },
          { name: "Busiest 10%, share of all" },
          { name: "Number that used Chat" },
          { name: "Number in the busiest 10%" },
        ],
        rows: [
          ["Account", top10AccountShare],
          ["Notebook", top10NotebookShare],
        ].map(([name, kpi], index) => ({
          name,
          cells: [
            medians[index],
            averages[index],
            display(kpi),
            sampleSize(kpi, "count"),
            sampleSize(kpi, "groupSize"),
          ],
        })),
      }),
      missingNotes({ "Attempts per account": medianPerAccount }),
    ],
  );
}

/** Cost that does not belong to a recorded attempt, and calls whose cost is unknown. */
function costNotes(data) {
  const { cancelled, notAssigned, unknownAccount, failedCalls, otherServices } = data.costs;
  const [cancelledText, notAssignedText, unknownText] = [
    cancelled,
    notAssigned,
    unknownAccount,
  ].map((amount) => moneyColumn(data, [amount])[0]);
  return [
    `Cancelled attempts cost ${cancelledText}. They count towards Chat, but not towards an answer.`,
    Number(notAssigned) > 0 &&
      `${notAssignedText} of Chat's cost could not be assigned to an attempt.`,
    Number(unknownAccount) > 0 && `${unknownText} is left out, because its account is unknown.`,
    failedCalls > 0 && `${plural(failedCalls, "AI call")} failed. Their cost is unknown.`,
    otherServices.length > 0 && `Not included from the bill: ${otherServices.join(", ")}.`,
  ]
    .filter(Boolean)
    .map((text) => paragraph(text, "note"))
    .join("");
}

/** Until when the current prices are valid, as far as the price list says. */
function priceValidity({ costs: { pricesValidUntil }, kpis }) {
  if (!pricesValidUntil) {
    return "The current prices have no known end date, and no new prices are known.";
  }
  const until = `The current prices are valid until ${dateText(pricesValidUntil)}.`;
  const isIncomplete = isAvailable(kpis.aiCostPerAnswer) && !isAvailable(kpis.aiCostPerAnswerLater);
  return isIncomplete ? `${until} Not every price after that is known.` : until;
}

const byCost = (a, b) => Number(b.cost) - Number(a.cost);

function renderCost(data) {
  const { aiCostPerAnswer, aiCostPerAnswerLater, fullCostPerAnswer, unpaidCostShare } = data.kpis;
  const { attempts } = data.sample;
  const perAnswer = {
    "AI use": aiCostPerAnswer,
    ...(isAvailable(aiCostPerAnswerLater) && {
      [`AI use with the prices from ${dateText(aiCostPerAnswerLater.validFrom)}`]:
        aiCostPerAnswerLater,
    }),
    "AI use and hosting, estimated": fullCostPerAnswer,
  };
  const highest = Math.max(...Object.values(perAnswer).map(share)) || 1;
  const outcomes = ["answered", "refused", "failed"];
  const outcomeCosts = moneyColumn(
    data,
    outcomes.map((outcome) => data.costs.attempts[outcome]),
  );
  return answer(
    "What does a useful answer cost?",
    isAvailable(aiCostPerAnswer)
      ? `One useful answer costs ${aiCostPerAnswer.display} in AI use.`
      : "There is no cost per answer for this period.",
    [
      isAvailable(aiCostPerAnswer, unpaidCostShare) &&
        paragraph(
          `This includes the attempts without an answer. They caused ${unpaidCostShare.display} of the cost of all attempts.`,
          "muted",
        ),
    ],
    [
      table({
        caption: "Cost per useful answer",
        hint: `Based on ${plural(attempts.answered, "answer")}`,
        first: "What is included",
        columns: [{ name: "Per answer" }],
        rows: Object.entries(perAnswer).map(([name, kpi]) => ({
          name,
          bar: { part: share(kpi) / highest },
          cells: [display(kpi)],
        })),
      }),
      missingNotes(perAnswer),
      paragraph(priceValidity(data), "note"),
      table({
        caption: `How ${plural(attempts.total, "attempt")} ended`,
        first: "Outcome",
        columns: [{ name: "Attempts" }, { name: "AI cost" }],
        rows: outcomes.map((outcome, index) => ({
          name: `${outcome[0].toUpperCase()}${outcome.slice(1)}`,
          bar: { part: attempts[outcome] / (attempts.total || 1), whole: true },
          cells: [formatNumber(attempts[outcome]), outcomeCosts[index]],
        })),
      }),
      costNotes(data),
    ],
  );
}

function renderFeatures(data) {
  const { kpis, costs } = data;
  const { chatShareOfAiCost, lowChatNotebooks, lowChatCostShare } = kpis;
  const groups = Object.entries(GROUPS)
    .map(([group, { name, share: key }]) => ({
      name,
      kpi: kpis[key],
      ...costs.groups[group],
    }))
    .toSorted(byCost);
  const groupCosts = moneyColumn(
    data,
    groups.map(({ cost }) => cost),
  );
  const features = groups
    .flatMap(({ name: group, features: ofGroup }) =>
      Object.entries(ofGroup).map(([feature, cost]) => ({
        name: `${feature[0].toUpperCase()}${feature.slice(1).replaceAll("_", " ")}`,
        group,
        cost,
      })),
    )
    .toSorted(byCost);
  const featureCosts = moneyColumn(
    data,
    features.map(({ cost }) => cost),
  );
  const { calls, cost: recognitionCost } = costs.documentRecognition;
  return answer(
    "Which features cause the cost?",
    isAvailable(chatShareOfAiCost)
      ? `Chat causes ${chatShareOfAiCost.display} of the total AI cost of ${moneyColumn(data, [costs.total])[0]}.`
      : "There was no AI cost in this period.",
    [
      calls > 0 &&
        paragraph(
          `Documents include up to ${moneyColumn(data, [recognitionCost])[0].replace(/(\.\d\d)00$/, "$1")} for recognising scanned pages. This is an upper estimate.`,
          "muted",
        ),
    ],
    [
      table({
        caption: "AI cost by group of features",
        hint: isAvailable(chatShareOfAiCost)
          ? `Based on ${plural(chatShareOfAiCost.sample.count, "AI call")}`
          : "",
        first: "Group",
        columns: [{ name: "AI cost" }, { name: "Share" }],
        rows: groups.map(({ name, kpi }, index) => ({
          name,
          bar: { part: share(kpi), whole: true },
          cells: [groupCosts[index], display(kpi)],
        })),
      }),
      missingNotes({ "Shares of AI cost": chatShareOfAiCost }),
      isAvailable(lowChatNotebooks, lowChatCostShare) &&
        facts(
          [
            [
              `of ${plural(lowChatNotebooks.sample.count, "active notebook")} caused document or Studio cost with at most one chat attempt`,
              lowChatNotebooks.display,
            ],
            ["of the token cost is their document and Studio cost", lowChatCostShare.display],
          ],
          "two",
        ),
      features.length > 0 &&
        `<details><summary>Cost of each feature</summary>${table({
          caption: "AI cost by feature",
          first: "Feature",
          columns: [{ name: "Group", kind: "text" }, { name: "AI cost" }],
          rows: features.map(({ name, group }, index) => ({
            name,
            cells: [group, featureCosts[index]],
          })),
        })}</details>`,
    ],
  );
}

function renderRepeatUse(data) {
  const { chatAdoption, twoOrMoreAttempts, twoOrMoreDays } = data.kpis;
  const { oneAttempt, twoToFourAttempts, fiveOrMoreAttempts } = data.kpis;
  const shareRows = (entries, hint) =>
    Object.entries(entries).map(([name, kpi]) => ({
      name,
      hint: hint?.(kpi),
      bar: { part: share(kpi), whole: true },
      cells: [display(kpi)],
    }));
  const base = ({ sample }) =>
    sample &&
    `of ${plural(sample.count, sample.of === "chatNotebooks" ? "chat notebook" : "active notebook")}`;
  const comeBack = {
    "Active notebooks that used Chat": chatAdoption,
    "Chat notebooks with two or more attempts": twoOrMoreAttempts,
    "Chat notebooks used on two or more days": twoOrMoreDays,
  };
  return answer(
    "Do people come back?",
    isAvailable(twoOrMoreDays)
      ? `${twoOrMoreDays.display} of the notebooks that used Chat did so on two or more days.`
      : "Repeat use cannot be shown, because nobody used Chat.",
    [],
    [
      table({
        caption: "From the first attempt to regular use",
        first: "Notebooks",
        columns: [{ name: "Share" }],
        rows: shareRows(comeBack, base),
      }),
      missingNotes(comeBack),
      isAvailable(oneAttempt) &&
        table({
          caption: "Attempts per chat notebook",
          hint: `Based on ${plural(oneAttempt.sample.count, "notebook")} that used Chat`,
          first: "Attempts",
          columns: [{ name: "Share" }],
          rows: shareRows({
            One: oneAttempt,
            "Two to four": twoToFourAttempts,
            "Five or more": fiveOrMoreAttempts,
          }),
        }),
    ],
  );
}

function priceTables({ prices }) {
  const models = prices.filter(({ model }) => model);
  const services = prices.filter(({ model }) => !model);
  const priceTable = ({ caption, rows, first, amounts }) => {
    const columns = amounts.map(([, key]) => numberColumn(rows.map((price) => price[key])));
    return table({
      caption,
      first,
      columns: [
        ...amounts.map(([name]) => ({ name })),
        { name: "Valid from", kind: "date" },
        { name: "Source", kind: "text" },
      ],
      rows: rows.map((price, index) => ({
        name: price.model ?? "Document recognition",
        cells: [...columns.map((column) => column[index]), price.validFrom, price.source],
      })),
    });
  };
  return [
    models.length > 0 &&
      priceTable({
        caption: `Models, ${models[0].currency} per 1,000,000 tokens`,
        rows: models,
        first: "Model",
        amounts: [
          ["Input", "input"],
          ["Cached input", "cachedInput"],
          ["Output", "output"],
        ],
      }),
    services.length > 0 &&
      priceTable({
        caption: `Services, ${services[0].currency} per 1,000 pages`,
        rows: services,
        first: "Service",
        amounts: [["Price", "per1000Pages"]],
      }),
  ].filter(Boolean);
}

function renderDetails(data) {
  const usage = (caption, first, rows) =>
    table({
      caption,
      first,
      columns: ["Answered", "Refused", "Failed", "Days with an attempt"].map((name) => ({ name })),
      rows: rows.map(({ label, attempts, days }) => ({
        name: label,
        cells: [attempts.answered, attempts.refused, attempts.failed, days].map((count) =>
          formatNumber(count),
        ),
      })),
    });
  return `<section class="panel columns">
    <div class="intro"><h2>Details</h2></div>
    <div class="content">
    <details><summary>Prices used</summary>${priceTables(data).join("\n")}</details>
    <details><summary>Accounts</summary>${usage("Attempts per account", "Account", data.accounts)}</details>
    <details><summary>Notebooks</summary>${usage("Attempts per notebook", "Notebook", data.notebooks)}</details>
    </div>
  </section>`;
}

/** @param {ReturnType<typeof import("./report-data.mjs").buildReportData>} data */
export function renderPricingReport(data) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>Chat pricing report, ${escapeHtml(data.label)}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="print-label" aria-hidden="true">${escapeHtml(data.label)}</div>
<main>
  ${renderTop(data)}
  ${renderHeroes(data)}
  ${renderChecks(data)}
  ${renderUsage(data)}
  ${renderCost(data)}
  ${renderFeatures(data)}
  ${renderRepeatUse(data)}
  <section class="panel columns">
    <div class="intro"><h2>What this report cannot show</h2></div>
    <ul class="content limits">${data.limits.map((limit) => `<li>${escapeHtml(limit)}</li>`).join("")}</ul>
  </section>
  ${renderDetails(data)}
</main>
</body>
</html>
`;
}
