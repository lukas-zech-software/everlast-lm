/**
 * Renders the report for the CEO from the content of `data.json` only (FR-BI-03, D34, research R9): one page with
 * built-in styles and SVG charts, no script, no link and no network request.
 */
import { escapeHtml, formatCurrency, formatNumber } from "../scripts/html.mjs";

const RATING_TEXT = {
  ready: "Ready to price",
  watchlist: "Watchlist",
  blocker: "Blocker",
  not_rated: "Not rated",
};
const RATING_SIGN = { ready: "✓", watchlist: "!", blocker: "✕", not_rated: "–" };
const KPI_NAMES = {
  medianPerAccount: "Attempts per account, median",
  top10AveragePerAccount: "Attempts per account, average of the top 10%",
  medianPerNotebook: "Attempts per notebook, median",
  top10AveragePerNotebook: "Attempts per notebook, average of the top 10%",
  top10AccountShare: "Share of attempts from the top 10% of accounts",
  top10NotebookShare: "Share of attempts from the top 10% of notebooks",
  usableAnswerRate: "Usable answer rate",
  aiCostPerAnswer: "AI cost per answer",
  aiCostPerAnswerLater: "AI cost per answer with the next known prices",
  unpaidCostShare: "Share of cost for refused and failed attempts",
  fullCostPerAnswer: "Full cost per answer with hosting, estimated",
  chatShareOfAiCost: "Chat's share of AI cost",
  documentsShare: "Documents' share of AI cost",
  studioShare: "Studio's share of AI cost",
  otherShare: "Other features' share of AI cost",
  lowChatNotebooks: "Notebooks with document or Studio cost and at most one attempt",
  lowChatCostShare: "Their document and Studio cost, as a share of token cost",
  chatAdoption: "Active notebooks that used Chat",
  oneAttempt: "Chat notebooks with one attempt",
  twoToFourAttempts: "Chat notebooks with two to four attempts",
  fiveOrMoreAttempts: "Chat notebooks with five or more attempts",
  twoOrMoreAttempts: "Chat notebooks with two or more attempts",
  twoOrMoreDays: "Chat notebooks used on two or more days",
};
const SAMPLE_NAMES = {
  chatAccounts: "accounts that used Chat",
  chatNotebooks: "notebooks that used Chat",
  activeNotebooks: "active notebooks",
  attempts: "attempts",
  answers: "answers",
  aiCalls: "AI calls",
  lowChatNotebooks: "notebooks",
};
const GROUP_NAMES = { chat: "Chat", documents: "Documents", studio: "Studio", other: "Other" };

const plural = (count, one, many = `${one}s`) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`;
const was = (count, one) => `${plural(count, one)} ${count === 1 ? "was" : "were"}`;
const lastDay = ({ toExclusive }) =>
  new Date(Date.parse(toExclusive) - 86_400_000).toISOString().slice(0, 10);
const isAvailable = (...kpis) => kpis.every(({ status }) => status === "available");
/** Small amounts need four decimals, larger ones would only look more exact than they are. */
const money = (data, amount) =>
  formatCurrency(amount, data.costs.currency, Number(amount) >= 0.1 ? 2 : 4);
const valueText = (kpi) =>
  isAvailable(kpi) ? kpi.display : `Not available: ${kpi.reason.replace(/\.$/, "")}.`;

const badge = (rating) =>
  `<span class="badge ${rating}"><span aria-hidden="true">${RATING_SIGN[rating]}</span> ${RATING_TEXT[rating]}</span>`;

function sampleText({ sample }) {
  if (!sample) return "";
  const group = sample.groupSize ? `${formatNumber(sample.groupSize)} of ` : "";
  return `${group}${formatNumber(sample.count)} ${SAMPLE_NAMES[sample.of]}`;
}

function kpiTable(data, names) {
  const rows = names.map((name) => {
    const kpi = data.kpis[name];
    const from = kpi.validFrom ? ` (from ${kpi.validFrom})` : "";
    const rating = kpi.rating
      ? `${badge(kpi.rating)}<span class="note">Ready: ${escapeHtml(kpi.readyAt)}</span>`
      : "";
    return `<tr><th scope="row">${escapeHtml(KPI_NAMES[name] + from)}</th>
      <td class="value">${escapeHtml(valueText(kpi))}</td>
      <td>${escapeHtml(sampleText(kpi))}</td><td>${rating}</td></tr>`;
  });
  return table(["Measure", "Value", "Based on", "Rating"], rows);
}

const table = (headers, rows) => `<div class="scroll"><table>
    <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join("")}</tr></thead>
    <tbody>${rows.join("")}</tbody></table></div>`;

/** Horizontal bars. Positions are percentages, so that text keeps its size at every width. */
function barChart(title, bars) {
  const largest = Math.max(...bars.map(({ value }) => value), 0) || 1;
  const rows = bars.map(
    ({ label, value, text }, index) =>
      `<text x="0" y="${index * 44 + 14}">${escapeHtml(label)}: ${escapeHtml(text)}</text>
      <rect class="track" x="0" y="${index * 44 + 21}" width="100%" height="12" rx="3"/>
      <rect class="bar" x="0" y="${index * 44 + 21}" width="${((value / largest) * 100).toFixed(2)}%" height="12" rx="3"/>`,
  );
  return `<svg role="img" aria-label="${escapeHtml(title)}" width="100%" height="${bars.length * 44}">${rows.join("")}</svg>`;
}

const answer = (title, lead, ...content) => `<section class="answer">
    <h2>${escapeHtml(title)}</h2>
    <p class="lead">${escapeHtml(lead)}</p>
    ${content.filter(Boolean).join("\n")}
  </section>`;
const paragraph = (text) => `<p>${escapeHtml(text)}</p>`;

function reasonText(data, name) {
  if (name === "sample") {
    return "The sample is too small: at least 30 active notebooks and 200 attempts are needed.";
  }
  const { rating, readyAt } = data.kpis[name];
  const value = valueText(data.kpis[name]).replace(/\.$/, "");
  return rating === "not_rated"
    ? `${KPI_NAMES[name]} is not rated. ${value}.`
    : `${KPI_NAMES[name]}: ${value}. Ready to price needs ${readyAt}.`;
}

function renderSelection({ selection }) {
  if (!selection.limited) return "";
  return paragraph(
    `Only the listed accounts are counted. ${was(selection.otherActiveAccounts, "other active account")} left out. ${was(selection.inactiveListedAccounts, "listed account")} not active.`,
  );
}

function renderTop(data) {
  const { rating, sample, period } = data;
  const reasons = rating.reasons.map((name) => `<li>${escapeHtml(reasonText(data, name))}</li>`);
  return `<header>
    <h1>Is Chat ready to be priced?</h1>
    <p class="rating">${badge(rating.overall)} <span class="label">${escapeHtml(data.label)}</span></p>
    ${reasons.length > 0 ? `<ul class="reasons">${reasons.join("")}</ul>` : paragraph("All six rated values are in the ready range.")}
    ${paragraph(
      `Period: ${period.from} to ${lastDay(period)} (${plural(period.days, "full day")}, UTC). Sample: ${plural(sample.activeNotebooks, "active notebook")} of ${plural(sample.activeAccounts, "account")} with ${plural(sample.attempts.total, "chat attempt")}.`,
    )}
    ${sample.directional ? '<p class="warning">The sample is small, so all results are directional only.</p>' : ""}
    ${renderSelection(data)}
  </header>`;
}

function renderUsage(data) {
  const { kpis, accounts } = data;
  const { medianPerAccount: median, top10AveragePerAccount: top, top10AccountShare: share } = kpis;
  const lead = isAvailable(median, top)
    ? `A typical account made ${plural(Number(median.value), "chat attempt")}, and the top 10% made ${top.display} on average.`
    : "Nobody used Chat in this period.";
  const size = share.sample?.groupSize;
  const attemptsOf = ({ attempts }) => attempts.answered + attempts.refused + attempts.failed;
  return answer(
    "How much is Chat used?",
    lead,
    isAvailable(share) &&
      paragraph(
        `The top 10% of accounts made ${share.display} of all attempts. ${size <= 3 ? `This rests on only ${plural(size, "account")}, so one person can change it.` : `This rests on ${size} accounts.`}`,
      ),
    isAvailable(share) &&
      barChart(
        "Attempts of the most active accounts",
        accounts.slice(0, 5).map((account) => ({
          label: account.label,
          value: attemptsOf(account),
          text: plural(attemptsOf(account), "attempt"),
        })),
      ),
    kpiTable(data, [
      "medianPerAccount",
      "top10AveragePerAccount",
      "medianPerNotebook",
      "top10AveragePerNotebook",
      "top10AccountShare",
      "top10NotebookShare",
    ]),
  );
}

/** Cost that does not belong to a recorded attempt, and calls whose cost is unknown. */
function costNotes(data) {
  const { cancelled, notAssigned, unknownAccount, failedCalls, otherServices } = data.costs;
  const notes = [
    `Cancelled attempts cost ${money(data, cancelled)}. They count towards Chat, but not towards an answer.`,
  ];
  if (Number(notAssigned) > 0) {
    notes.push(`${money(data, notAssigned)} of Chat's cost could not be assigned to an attempt.`);
  }
  if (Number(unknownAccount) > 0) {
    notes.push(`${money(data, unknownAccount)} is left out, because its account is unknown.`);
  }
  if (failedCalls > 0) {
    notes.push(`${plural(failedCalls, "AI call")} failed. Their cost is unknown.`);
  }
  if (otherServices.length > 0) {
    notes.push(`Not included from the bill: ${otherServices.join(", ")}.`);
  }
  return paragraph(notes.join(" "));
}

function renderCost(data) {
  const { aiCostPerAnswer, aiCostPerAnswerLater, usableAnswerRate, unpaidCostShare } = data.kpis;
  const lead = isAvailable(aiCostPerAnswer)
    ? `One useful answer costs ${aiCostPerAnswer.display} in AI use.`
    : "There is no cost per answer for this period.";
  return answer(
    "What does a useful answer cost?",
    lead,
    isAvailable(usableAnswerRate, unpaidCostShare) &&
      paragraph(
        `${usableAnswerRate.display} of all attempts ended with an answer. Attempts without one caused ${unpaidCostShare.display} of the cost of all attempts, and the cost per answer includes them.`,
      ),
    isAvailable(aiCostPerAnswerLater) &&
      paragraph(
        `From ${aiCostPerAnswerLater.validFrom}, new prices change this to ${aiCostPerAnswerLater.display}.`,
      ),
    costNotes(data),
    kpiTable(data, [
      "usableAnswerRate",
      "aiCostPerAnswer",
      "aiCostPerAnswerLater",
      "unpaidCostShare",
      "fullCostPerAnswer",
    ]),
  );
}

function renderFeatures(data) {
  const { chatShareOfAiCost, lowChatNotebooks, lowChatCostShare } = data.kpis;
  const { groups, total, documentRecognition } = data.costs;
  const bars = Object.entries(GROUP_NAMES).map(([group, label]) => ({
    label,
    value: Number(groups[group].cost),
    text: money(data, groups[group].cost),
  }));
  const features = Object.entries(groups).flatMap(([group, { features: costs }]) =>
    Object.entries(costs).map(
      ([feature, cost]) =>
        `<tr><th scope="row">${escapeHtml(feature)}</th><td>${GROUP_NAMES[group]}</td><td class="value">${escapeHtml(money(data, cost))}</td></tr>`,
    ),
  );
  return answer(
    "Which features cause the cost?",
    isAvailable(chatShareOfAiCost)
      ? `Chat causes ${chatShareOfAiCost.display} of the total AI cost of ${money(data, total)}.`
      : "There was no AI cost in this period.",
    documentRecognition.calls > 0 &&
      paragraph(
        `Documents include up to ${money(data, documentRecognition.cost)} for recognising scanned pages. This is an upper estimate.`,
      ),
    isAvailable(lowChatCostShare) &&
      paragraph(
        `${plural(Number(lowChatNotebooks.value), "notebook")} caused document or Studio cost with at most one chat attempt.`,
      ),
    barChart("AI cost by group of features", bars),
    kpiTable(data, [
      "chatShareOfAiCost",
      "documentsShare",
      "studioShare",
      "otherShare",
      "lowChatNotebooks",
      "lowChatCostShare",
    ]),
    `<details><summary>Cost of each feature</summary>${table(["Feature", "Group", "Cost"], features)}</details>`,
  );
}

function renderRepeatUse(data) {
  const { chatAdoption, twoOrMoreAttempts, twoOrMoreDays } = data.kpis;
  const lead = isAvailable(twoOrMoreDays)
    ? `${twoOrMoreDays.display} of the notebooks that used Chat did so on two or more days.`
    : "Repeat use cannot be shown, because nobody used Chat.";
  return answer(
    "Do people come back?",
    lead,
    isAvailable(chatAdoption, twoOrMoreAttempts) &&
      paragraph(
        `${chatAdoption.display} of all active notebooks used Chat, and ${twoOrMoreAttempts.display} of those made two or more attempts.`,
      ),
    kpiTable(data, [
      "chatAdoption",
      "oneAttempt",
      "twoToFourAttempts",
      "fiveOrMoreAttempts",
      "twoOrMoreAttempts",
      "twoOrMoreDays",
    ]),
  );
}

function renderDetails(data) {
  const usageRows = [...data.accounts, ...data.notebooks].map(
    ({ label, attempts, days }) =>
      `<tr><th scope="row">${escapeHtml(label)}</th>${[attempts.answered, attempts.refused, attempts.failed, days].map((count) => `<td class="value">${formatNumber(count)}</td>`).join("")}</tr>`,
  );
  const priceRows = data.prices.map((price) => {
    const amounts = price.model
      ? [price.input, price.cachedInput, price.output].map((amount = "none") => amount).join(" / ")
      : `${price.per1000Pages} per 1,000 pages`;
    return `<tr><th scope="row">${escapeHtml(price.model ?? "Document recognition")}</th><td>${escapeHtml(`${amounts} ${price.currency}`)}</td><td class="date">${escapeHtml(price.validFrom)}</td><td>${escapeHtml(price.source)}</td></tr>`;
  });
  return `<section>
    <h2>Details</h2>
    <details><summary>Prices used, per 1,000,000 tokens (input / cached input / output)</summary>
      ${table(["Model", "Price", "Valid from", "Source"], priceRows)}</details>
    <details><summary>Accounts and notebooks</summary>
      ${table(["Name", "Answered", "Refused", "Failed", "Days with an attempt"], usageRows)}</details>
  </section>`;
}

const STYLE = `
  :root { color-scheme: light; --ink: #1c2430; --muted: #55606f; --line: #d9dee6; --accent: #2f5fd0; }
  * { box-sizing: border-box; }
  body { margin: 0; color: var(--ink); background: #fff; font: 16px/1.55 system-ui, sans-serif; }
  main { max-width: 860px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { margin: 0 0 12px; font-size: 30px; line-height: 1.2; }
  h2 { margin: 0 0 8px; font-size: 21px; }
  section { margin-top: 40px; padding-top: 24px; border-top: 1px solid var(--line); }
  p { margin: 0 0 12px; }
  .lead { font-size: 18px; font-weight: 600; }
  .rating { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; font-size: 20px; }
  .badge { display: inline-block; padding: 2px 10px; border: 1px solid; border-radius: 6px; font-weight: 650; white-space: nowrap; }
  .ready { color: #14663a; background: #e8f6ee; }
  .watchlist { color: #7a4b00; background: #fff4dc; }
  .blocker { color: #9b1c1c; background: #fdeaea; }
  .not_rated { color: var(--muted); background: #f1f3f6; }
  .label { padding: 2px 10px; border: 1px dashed var(--ink); border-radius: 6px; font-weight: 650; }
  .warning { font-weight: 600; }
  .note { display: block; margin-top: 2px; color: var(--muted); font-size: 13px; }
  .scroll { overflow-x: auto; margin: 12px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { padding: 8px 10px 8px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
  tbody th { font-weight: 500; }
  .value { font-variant-numeric: tabular-nums; font-weight: 650; }
  .date { white-space: nowrap; }
  svg { display: block; margin: 16px 0; overflow: visible; }
  svg text { fill: var(--ink); font-size: 14px; }
  .track { fill: #edf0f5; }
  .bar { fill: var(--accent); }
  details { margin: 12px 0; }
  summary { cursor: pointer; font-weight: 600; }
  .print-label { display: none; }
  @media (max-width: 560px) {
    main { padding: 20px 16px 48px; }
    h1 { font-size: 25px; }
    thead { display: none; }
    tr { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; padding: 8px 0; border-bottom: 1px solid var(--line); }
    th, td { padding: 0; border: 0; }
    td:empty { display: none; }
    td.value, td:last-child { text-align: right; }
  }
  @media print {
    main { max-width: none; padding: 0 12mm 0 0; } /* The label has this column for itself. */
    h2, .lead { break-after: avoid; }
    tr, svg, li { break-inside: avoid; }
    details::details-content { display: block; content-visibility: visible; }
    .scroll { overflow: visible; }
    .print-label { display: block; position: fixed; top: 0; right: 0; padding: 8px 2px; writing-mode: vertical-rl; border: 1px dashed #000; background: #fff; font-weight: 650; }
  }
`;

/** @param {ReturnType<typeof import("./report-data.mjs").buildReportData>} data */
export function renderPricingReport(data) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Chat pricing report, ${escapeHtml(data.label)}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="print-label" aria-hidden="true">${escapeHtml(data.label)}</div>
<main>
  ${renderTop(data)}
  ${renderUsage(data)}
  ${renderCost(data)}
  ${renderFeatures(data)}
  ${renderRepeatUse(data)}
  <section>
    <h2>What this report cannot show</h2>
    <ul>${data.limits.map((limit) => `<li>${escapeHtml(limit)}</li>`).join("")}</ul>
  </section>
  ${renderDetails(data)}
</main>
</body>
</html>
`;
}
