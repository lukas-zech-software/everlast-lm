#!/usr/bin/env node
/**
 * State and KPIs of the Google Cloud resources of one environment (D1, D3, D4, NFR-OBS-02..04, §5.4–§5.5).
 * Read-only. Run `pnpm infra:status --help` for the options.
 */
import { styleText } from "node:util";
import { checkEnvironment, connect, parseInfraArgs, plainText, runCli } from "./infra/gcp.mjs";
import { createMetrics } from "./infra/metrics.mjs";
import { SECTIONS } from "./infra/sections.mjs";

const USAGE = `State and KPIs of the Google Cloud resources of one environment

Usage: pnpm infra:status [dev|staging|prod] [options]

Options:
  --minutes <n>    Period of the KPIs (default: 60, up to 1440)
  --project <id>   Google Cloud project (default: GCP_PROJECT_ID, then gcloud config)
  --help           Show this help

Yellow: 5xx or failure rate from 1%, load from 70%. Red: from 5% and 90%.
Values reach Cloud Monitoring 2 to 4 minutes late.`;

const COLOURS = { good: "green", warn: "yellow", bad: "red" };

export function renderTable({ title, columns, rows, empty = "None found." }) {
  const lines = ["", styleText("bold", title)];
  if (rows.length === 0) {
    return [...lines, `  ${empty}`].join("\n");
  }
  const cells = rows.map((row) =>
    row.map((cell) => {
      const { text, level } = typeof cell === "object" ? cell : { text: cell };
      return { text: plainText(text), level };
    }),
  );
  const widths = columns.map((column, index) =>
    Math.max(column.length, ...cells.map((row) => row[index].text.length)),
  );
  const line = (row) =>
    `  ${row
      .map(({ text, level }, index) => {
        const padded = text.padEnd(widths[index]);
        return level ? styleText(COLOURS[level], padded) : padded;
      })
      .join("  ")
      .trimEnd()}`;
  lines.push(styleText("dim", line(columns.map((text) => ({ text })))));
  return [...lines, ...cells.map((row) => line(row))].join("\n");
}

/** Reads all sections at once. A section that fails says so and does not hide the others. */
export async function collectStatus(context, sections = SECTIONS) {
  const results = await Promise.allSettled(sections.map(([, read]) => read(context)));
  return results.map((result, index) =>
    result.status === "fulfilled"
      ? { failed: false, text: renderTable(result.value) }
      : {
          failed: true,
          text: `\n${styleText("bold", sections[index][0])}\n  ${styleText("red", `UNAVAILABLE: ${plainText(result.reason.message)}`)}`,
        },
  );
}

async function main(argv) {
  const options = parseInfraArgs(argv, { minutes: 60, maxMinutes: 1440 });
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  const env = checkEnvironment(options.env ?? options.positionals[0] ?? "dev");
  const { projectId, request } = connect(options.project);
  console.log(
    `Everlast LM: ${env} in ${projectId}, last ${options.minutes} minutes, ${new Date().toISOString()}`,
  );
  const metrics = createMetrics(request, projectId, { minutes: options.minutes });
  const results = await collectStatus({ request, metrics, projectId, env });
  console.log(results.map(({ text }) => text).join("\n"));
  return results.some(({ failed }) => failed) ? 1 : 0;
}

if (import.meta.main) {
  await runCli(main);
}
