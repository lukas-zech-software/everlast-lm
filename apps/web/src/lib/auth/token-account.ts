function accountOf(token: string): string | null {
  try {
    const payload = (token.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    const { iss, sub } = JSON.parse(atob(payload)) as { iss?: unknown; sub?: unknown };
    return typeof iss === "string" && typeof sub === "string" ? JSON.stringify([iss, sub]) : null;
  } catch {
    return null;
  }
}

/**
 * Whether two ID tokens belong to the same account (NFR-SEC-02). A refreshed token does; a token that cannot be read
 * does not. This only prevents mix-ups in the browser: the API verifies every token itself.
 */
export function isSameAccount(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  if (a === b) return true;
  const account = accountOf(a);
  return account !== null && account === accountOf(b);
}
