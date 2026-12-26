/** Escaping and number formats shared by both local reports (FR-BI-03, NFR-SEC-01, D34). */

export function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatNumber(value, decimals = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "—";
  }
  return num.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCurrency(value, currency = "USD", decimals = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "—";
  }
  return num.toLocaleString("en-US", {
    style: "currency",
    currency: /^[A-Z]{3}$/.test(currency) ? currency : "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
