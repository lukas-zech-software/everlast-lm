/**
 * Runtime configuration of the frontend (FR-019, FR-GA-06): the backend URL and optional guest
 * demo flags are read from the environment on every request, so one build runs against any backend.
 */
export type RuntimeConfig =
  | {
      ok: true;
      apiBaseUrl: string;
      guestAccessEnabled?: boolean | undefined;
      guestContactEmail?: string | undefined;
    }
  | { ok: false; error: string };

export function readRuntimeConfig(env: {
  readonly API_BASE_URL?: string | undefined;
  readonly GUEST_ACCESS_ENABLED?: string | undefined;
  readonly GUEST_CONTACT_EMAIL?: string | undefined;
}): RuntimeConfig {
  const raw = env.API_BASE_URL;
  if (raw === undefined || raw === "") {
    return { ok: false, error: "API_BASE_URL is not set. Configure the backend URL and restart." };
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
    const guestAccessEnabled = env.GUEST_ACCESS_ENABLED === "true";
    const guestContactEmail = env.GUEST_CONTACT_EMAIL?.trim() ?? "";
    return {
      ok: true,
      apiBaseUrl: raw.replace(/\/+$/, ""),
      ...(guestAccessEnabled ? { guestAccessEnabled: true } : {}),
      ...(guestContactEmail ? { guestContactEmail } : {}),
    };
  } catch {
    return { ok: false, error: `API_BASE_URL must be an absolute http(s) URL, got "${raw}".` };
  }
}
