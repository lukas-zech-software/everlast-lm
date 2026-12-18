/**
 * Runtime configuration of the frontend (FR-019): the backend URL is read from the environment on every request,
 * so one build runs against any backend without rebuilding.
 */
export type RuntimeConfig = { ok: true; apiBaseUrl: string } | { ok: false; error: string };

export function readRuntimeConfig(env: {
  readonly API_BASE_URL?: string | undefined;
}): RuntimeConfig {
  const raw = env.API_BASE_URL;
  if (raw === undefined || raw === "") {
    return { ok: false, error: "API_BASE_URL is not set. Configure the backend URL and restart." };
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
    return { ok: true, apiBaseUrl: raw.replace(/\/+$/, "") };
  } catch {
    return { ok: false, error: `API_BASE_URL must be an absolute http(s) URL, got "${raw}".` };
  }
}
