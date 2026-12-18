/**
 * Typed display formatters (FR-030, FR-PL-03 proofs P3/P5): a contract change from number/ISO string to another
 * type fails type-checking where these are called.
 */

const COUNT = new Intl.NumberFormat("en-US");
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export function formatCount(value: number): string {
  return COUNT.format(value);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DATE_TIME.format(date);
}
