/**
 * Styles and fonts of the pricing report (FR-BI-03, FR-023, research R9). The colours are a copy of the application's
 * tokens in `apps/web/src/app/globals.css`, because the report must not import from `apps/`. A test compares both.
 */
import { readFileSync } from "node:fs";

export const TOKENS = {
  light: {
    bg: "#f1f3f6",
    surface: "#ffffff",
    "surface-muted": "#f5f7fa",
    text: "#18212f",
    muted: "#536176",
    border: "#d7dfe9",
    accent: "#2459b5",
    "accent-soft": "#e9f1ff",
    "on-accent": "#ffffff",
    danger: "#a9292e",
    "danger-soft": "#fff0ef",
    warning: "#884306",
    "warning-soft": "#fff0ce",
    success: "#17653b",
    "shadow-panel": "0 1px 2px rgb(19 29 43 / 5%)",
  },
  dark: {
    bg: "#131416",
    surface: "#1c1e22",
    "surface-muted": "#24272c",
    text: "#f1f3f4",
    muted: "#bdc1c6",
    border: "#3a3f47",
    accent: "#8ab4f8",
    "accent-soft": "#233348",
    "on-accent": "#131d2b",
    danger: "#ffaba7",
    "danger-soft": "#3b2326",
    warning: "#f8cf78",
    "warning-soft": "#392e1b",
    success: "#8ad8a6",
    "shadow-panel": "0 1px 2px rgb(0 0 0 / 18%)",
  },
};

const variables = (tokens) =>
  Object.entries(tokens)
    .map(([name, value]) => `--${name}: ${value};`)
    .join(" ");

/** The font is built into the page, because the report must work without a network connection. */
function fontFace(family, file, weights) {
  const font = readFileSync(new URL(import.meta.resolve(file))).toString("base64");
  return `@font-face { font-family: "${family}"; font-weight: ${weights}; font-display: block; src: url(data:font/woff2;base64,${font}) format("woff2"); }`;
}

const FONTS = [
  fontFace(
    "Inter Variable",
    "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
    "100 900",
  ),
  fontFace(
    "Space Grotesk Variable",
    "@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2",
    "300 700",
  ),
].join("\n");

export const STYLE = `
  ${FONTS}
  :root {
    ${variables(TOKENS.light)}
    --radius: 0.625rem;
    --radius-panel: 1rem;
    --font-display: "Space Grotesk Variable", system-ui, sans-serif;
    --context: color-mix(in srgb, var(--muted) 55%, var(--surface));
    font-family: "Inter Variable", system-ui, sans-serif;
    color: var(--text);
    background: var(--bg);
    color-scheme: light;
  }
  @media screen and (prefers-color-scheme: dark) {
    :root { ${variables(TOKENS.dark)} color-scheme: dark; }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    line-height: 1.5;
    background: radial-gradient(ellipse 70rem 26rem at 50% 0, var(--accent-soft), transparent);
    background-repeat: no-repeat;
  }
  main { width: min(100%, 76rem); margin-inline: auto; padding: clamp(1.25rem, 4vw, 3rem) clamp(0.75rem, 3vw, 2rem) 4rem; }
  h1, h2 { margin: 0; font-family: var(--font-display); line-height: 1.2; letter-spacing: -0.035em; text-wrap: balance; }
  h1 { font-size: clamp(1.9rem, 5vw, 3rem); }
  h2 { font-size: 1.5rem; }
  p, ul, dl, dd { margin: 0; }

  .top { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 1rem 2rem; }
  .brand { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.75rem; font: 700 1rem/1 var(--font-display); }
  .brand-mark { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: var(--radius); color: var(--on-accent); background: var(--accent); font-size: 1.2rem; }
  .verdict { display: flex; flex-wrap: wrap; gap: 0.5rem; font-weight: 650; }
  .verdict span { padding: 0.4rem 0.9rem; border: 1px solid; border-radius: 999px; }
  .verdict span span { padding: 0; border: 0; }
  .verdict .label { border-style: dashed; color: var(--muted); }
  .ready { color: var(--success); }
  .watchlist { color: var(--warning); }
  .blocker { color: var(--danger); }
  .not_rated { color: var(--muted); }
  .verdict .watchlist { background: var(--warning-soft); }
  .verdict .blocker { background: var(--danger-soft); }

  .heroes, .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
  .heroes { margin: 1.75rem 0 0.75rem; padding: 0; list-style: none; }
  .hero, .panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-panel); box-shadow: var(--shadow-panel); }
  .hero { display: flex; flex-direction: column; padding: clamp(1rem, 2.5vw, 1.5rem); }
  .hero strong { font: 650 clamp(2.4rem, 6vw, 3.5rem)/1 var(--font-display); letter-spacing: -0.04em; }
  .hero-name { margin: 0.6rem 0 0.75rem; font-weight: 600; line-height: 1.35; }
  .hero-note { margin-top: auto; color: var(--muted); font-size: 0.875rem; }

  .panel { margin-top: 0.75rem; padding: clamp(1rem, 3vw, 2rem); }
  .intro > * + * { margin-top: 0.75rem; }
  .lead { font-size: 1.0625rem; font-weight: 600; }
  .muted, .note { color: var(--muted); }
  .note { margin-top: 0.75rem; font-size: 0.875rem; }
  .note strong { color: var(--text); font-weight: 600; }
  .warning { color: var(--warning); font-weight: 600; }
  .content { min-width: 0; margin-top: 1.5rem; }
  .content > * + table, .content > * + .facts, .content > * + details { margin-top: 2rem; }
  .content > details + details { margin-top: 0.75rem; }
  .limits { padding-left: 1.1rem; }
  .limits li + li { margin-top: 0.5rem; }

  .facts { padding-top: 1.25rem; border-top: 1px solid var(--border); }
  .facts > div { display: flex; flex-direction: column-reverse; justify-content: flex-end; }
  .facts dt { color: var(--muted); font-size: 0.875rem; line-height: 1.4; }
  .facts dd { font: 650 1.375rem/1.3 var(--font-display); letter-spacing: -0.02em; }
  .panel > .facts { margin-top: 1.75rem; }

  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 0.9375rem; }
  caption { padding-bottom: 0.5rem; text-align: left; font: 650 1.0625rem/1.3 var(--font-display); letter-spacing: -0.02em; }
  caption small { display: block; margin-top: 0.15rem; color: var(--muted); font: 400 0.875rem/1.4 "Inter Variable", system-ui, sans-serif; letter-spacing: 0; }
  th, td { height: 2.75rem; padding: 0.4rem 0 0.4rem 1rem; border-bottom: 1px solid var(--border); text-align: left; vertical-align: middle; }
  th:first-child { padding-left: 0; }
  thead th { height: auto; color: var(--muted); font-size: 0.8125rem; font-weight: 500; line-height: 1.3; vertical-align: bottom; }
  tbody th { font-weight: 500; line-height: 1.35; overflow-wrap: anywhere; }
  tbody th small { display: block; color: var(--muted); font-size: 0.8125rem; font-weight: 400; }
  tbody tr:last-child > * { border-bottom: 0; }
  .single thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .single tbody tr:first-child > * { border-top: 1px solid var(--border); }
  .number { text-align: right; font-variant-numeric: tabular-nums; }
  td.number { font-weight: 600; }
  .target { font-weight: 400; color: var(--muted); }
  td.rating { font-weight: 600; white-space: nowrap; }
  .name { width: 15rem; }
  .number.column { width: 6.5rem; }
  .target.column { width: 7rem; }
  .rating.column { width: 9rem; }
  .date.column { width: 7rem; }
  .date { white-space: nowrap; }
  .described .name { width: 9rem; }
  .described .number.column { width: 5rem; }

  .bar { position: relative; display: block; height: 0.75rem; }
  .bar i { position: absolute; inset: 0 auto 0 0; min-width: 2px; border-radius: 0 4px 4px 0; background: var(--accent); }
  .bar.whole { border-radius: 0 4px 4px 0; background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
  .bar.context i { background: var(--context); }
  .bar b { position: absolute; inset: -0.3rem auto -0.3rem 0; width: 2px; margin-left: -1px; background: var(--text); }
  .key { display: inline-block; width: 0.75rem; height: 0.75rem; margin-right: 0.35rem; border-radius: 2px; background: var(--accent); vertical-align: -0.05rem; }
  .key.context { background: var(--context); }
  .key.tick { width: 2px; margin: 0 0.45rem 0 0.2rem; border-radius: 0; background: var(--text); }
  .bar, .bar i, .bar b, .key, .verdict span, .brand-mark { print-color-adjust: exact; forced-color-adjust: none; }

  details { border: 1px solid var(--border); border-radius: var(--radius); padding: 0.65rem 1rem; }
  summary { cursor: pointer; font-weight: 600; }
  summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 2px; }
  details table { margin-top: 1rem; }
  .print-label { display: none; }

  @media print, (min-width: 60rem) {
    .heroes, .facts { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .facts.two { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2rem; }
  }
  @media screen and (min-width: 72rem) {
    .columns { display: grid; grid-template-columns: 17rem minmax(0, 1fr); gap: 0 3rem; }
    .columns > .content { margin-top: 0.2rem; }
    .columns > .facts { grid-column: 1 / -1; }
  }
  /* Narrow screens: one block per row. Every number carries its column name. */
  @media screen and (max-width: 48rem) {
    thead, colgroup { display: none; }
    tbody tr { display: grid; grid-template-columns: 1fr auto; align-items: baseline; padding: 0.75rem 0; border-bottom: 1px solid var(--border); }
    tbody tr:last-child { border-bottom: 0; }
    th, td { height: auto; padding: 0; border: 0; }
    tbody th { grid-column: 1 / -1; font-weight: 600; }
    td { display: flex; grid-column: 1 / -1; justify-content: space-between; gap: 1rem; margin-top: 0.25rem; text-align: right; }
    td[data-name]::before { content: attr(data-name); color: var(--muted); font-weight: 400; text-align: left; }
    td.chart { display: block; margin: 0.6rem 0 0.35rem; }
    .single tbody th { grid-column: 1; }
    .single tbody tr:first-child > * { border-top: 0; }
    .single td.number { grid-column: 2; grid-row: 1; }
    .single td.number::before { content: none; }
    .single td.chart { margin-bottom: 0; }
    .hero strong { font-size: 2.25rem; }
    .hero-name { font-size: 0.9375rem; }
  }
  @media print {
    :root { background: #fff; font-size: 12px; }
    body { background: none; }
    main { width: auto; padding: 0 12mm 0 0; } /* The label has this column for itself. */
    .panel { padding: 1rem; box-shadow: none; }
    .hero strong { font-size: 2.25rem; }
    .name { width: 13rem; }
    .intro, caption, thead { break-after: avoid; }
    .hero, .facts, .intro, .limits li, tr, .content > table { break-inside: avoid; }
    summary { break-after: avoid; }
    details::details-content { display: block; content-visibility: visible; }
    .print-label { display: block; position: fixed; top: 0; right: 0; padding: 8px 2px; writing-mode: vertical-rl; border: 1px dashed #000; background: #fff; font-weight: 650; }
  }
`;
