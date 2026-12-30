"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  GUEST_DEFAULT_LIMITS,
  GuestLimitKindSchema,
  type EndpointName,
  type GuestLimitKind,
  type GuestQuotaSummary,
  type GuestSessionResponse,
  type SignInMethod,
} from "@everlast-lm/contracts";
import { createApiClient, type ApiClient } from "../api/client.ts";
import { ApiError } from "../api/errors.ts";
import type { AuthClient, SessionUser } from "./auth-client.ts";
import { createAuthClient as defaultCreateAuthClient } from "./create-auth-client.ts";
import { isSameAccount } from "./token-account.ts";

/**
 * Session state (FR-024, FR-020, FR-GA-01..06):
 * Supports standard admin-provisioned owner accounts AND time-limited guest demo sessions
 * (wake-up polling, persisted disclaimer gate, live countdown/quota tracking, automatic expiry lockout).
 */

const GUEST_TOKEN_KEY = "everlast.guest.token";
const WAKE_TIMEOUT_MS = 300_000;

/** Calls besides chat and note actions that can use a guest's requests or tokens (FR-GA-07). */
const USES_ALLOWANCE: ReadonlySet<EndpointName> = new Set<EndpointName>([
  "explainLearningItem",
  "mindmapDrilldown",
  "getNotebookOverview",
  "getMessageFollowUps",
  "getReportSuggestions",
  "gradeQuizAnswer",
]);

export interface GuestSessionContext {
  readonly serverNow: string;
  readonly expiresAt: string;
  readonly sessionDurationHours: number;
  readonly contactEmail: string;
  readonly quota: GuestQuotaSummary;
  readonly markQuotaExhausted: (details?: GuestLimitDetails) => void;
  readonly markExpired: () => void;
  /** Loads what is left of the allowance (FR-GA-07). Never fails; without an answer the last state stays. */
  readonly refreshSession: () => Promise<void>;
}

interface GuestLimitDetails {
  contactEmail?: string | undefined;
  limit?: GuestLimitKind | undefined;
}

export type Session =
  | { status: "loading" }
  | { status: "unavailable"; retry: () => void }
  | { status: "signed-out"; method: SignInMethod; authClient: AuthClient }
  | {
      status: "signed-in";
      user: SessionUser;
      api: ApiClient;
      authClient: AuthClient;
      signOut: () => Promise<void>;
      accountKind?: "owner" | "guest" | undefined;
      guest?: GuestSessionContext | undefined;
    }
  | {
      status: "guest-waking";
      message?: string | undefined;
      contactEmail: string;
      retry: () => void;
    }
  | {
      status: "guest-disclaimer";
      sessionDurationHours: number;
      expiresAt: string;
      serverNow: string;
      disclaimerVersion: string;
      requestsLeft: number;
      contactEmail: string;
      acceptDisclaimer: () => Promise<void>;
    }
  | { status: "guest-expired"; contactEmail: string }
  | { status: "guest-invalid"; contactEmail: string; message?: string | undefined };

export interface GuestActions {
  activateInvite: (code: string | null) => Promise<void>;
}

export const SessionContext = createContext<Session>({ status: "loading" });
const GuestActionsContext = createContext<GuestActions>({
  activateInvite: () => Promise.resolve(),
});

interface Ready {
  method: SignInMethod;
  authClient: AuthClient;
}

type GuestState =
  | { kind: "none" }
  | {
      kind: "waking";
      message?: string | undefined;
      code?: string | undefined;
      token?: string | undefined;
    }
  | { kind: "disclaimer"; token: string; info: GuestSessionResponse }
  | { kind: "active"; token: string; info: GuestSessionResponse }
  | { kind: "expired"; contactEmail: string }
  | { kind: "invalid"; contactEmail: string; message?: string | undefined };

function readStoredGuestToken(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(GUEST_TOKEN_KEY);
  } catch {
    return null;
  }
}

function isEnvironmentPausedError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 503) return false;
  return (
    err.details?.environment_state === "paused" || err.details?.environment_state === "starting"
  );
}

function errorContactEmail(err: unknown): string | undefined {
  return err instanceof ApiError && typeof err.details?.contact_email === "string"
    ? err.details.contact_email
    : undefined;
}

function stateFromGuestInfo(token: string, info: GuestSessionResponse): GuestState {
  return info.disclaimer_accepted
    ? { kind: "active", token, info }
    : { kind: "disclaimer", token, info };
}

function writeStoredGuestToken(token: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (token === null) window.localStorage.removeItem(GUEST_TOKEN_KEY);
    else window.localStorage.setItem(GUEST_TOKEN_KEY, token);
  } catch {
    // Ignore storage quota / privacy-mode errors.
  }
}

const NOOP_GUEST_AUTH_CLIENT: AuthClient = {
  init: () => Promise.resolve(null),
  signIn: () => Promise.resolve(),
  signInWithProvider: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
  getToken: () => Promise.resolve(null),
  subscribe: () => () => undefined,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function SessionProvider({
  apiBaseUrl,
  initialContactEmail = "",
  wakePollMsOverride,
  createAuthClient = defaultCreateAuthClient,
  children,
}: {
  apiBaseUrl: string;
  initialContactEmail?: string | undefined;
  wakePollMsOverride?: number | undefined;
  createAuthClient?: (method: SignInMethod, publicApi: ApiClient) => AuthClient;
  children: ReactNode;
}): ReactNode {
  const [ready, setReady] = useState<Ready | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [contactEmail, setContactEmail] = useState(initialContactEmail);
  const [guestState, setGuestState] = useState<GuestState>({ kind: "none" });
  /** Set while the environment starts for the owner; with a message when that failed. */
  const [ownerWake, setOwnerWake] = useState<{ message?: string } | null>(null);
  const ownerWakeRun = useRef<Promise<boolean> | null>(null);
  const wakeAbortRef = useRef(0);
  /** Number of the last started and of the last shown load of the guest session. */
  const refreshes = useRef({ started: 0, shown: 0 });

  const publicApi = useMemo(
    () =>
      createApiClient({
        baseUrl: apiBaseUrl,
        getToken: () => Promise.resolve(null),
      }),
    [apiBaseUrl],
  );

  const fetchGuestContactEmail = useCallback(async (): Promise<string> => {
    try {
      const cfg = await publicApi.call("guestConfig", {});
      if (cfg.contact_email) {
        setContactEmail(cfg.contact_email);
        return cfg.contact_email;
      }
    } catch {
      // Fallback to initialContactEmail.
    }
    return contactEmail;
  }, [publicApi, contactEmail]);

  const pollUntilReady = useCallback(
    async (
      input: { code?: string; token?: string; onStarting?: () => void },
      runId: number,
    ): Promise<"ready" | "aborted"> => {
      const deadline = Date.now() + WAKE_TIMEOUT_MS;
      const client = createApiClient({
        baseUrl: apiBaseUrl,
        getToken: () => Promise.resolve(input.token ?? null),
      });
      for (;;) {
        if (wakeAbortRef.current !== runId) return "aborted";
        const res = await client.call("guestWake", {
          body: input.code ? { code: input.code } : {},
        });
        if (wakeAbortRef.current !== runId) return "aborted";
        if (res.state === "ready") return "ready";
        input.onStarting?.();
        if (Date.now() >= deadline) {
          throw new Error("The demo environment took too long to start. Please try again.");
        }
        const delayMs = wakePollMsOverride ?? Math.max(1_000, res.poll_after_seconds * 1_000);
        await sleep(delayMs);
      }
    },
    [apiBaseUrl, wakePollMsOverride],
  );

  const applyLoadedGuestInfo = useCallback((token: string, info: GuestSessionResponse) => {
    if (info.contact_email) setContactEmail(info.contact_email);
    setGuestState(stateFromGuestInfo(token, info));
  }, []);

  const expireGuestFromError = useCallback(
    async (err: unknown, fallbackEmail?: string) => {
      writeStoredGuestToken(null);
      const email = errorContactEmail(err) ?? fallbackEmail ?? (await fetchGuestContactEmail());
      setGuestState({ kind: "expired", contactEmail: email });
    },
    [fetchGuestContactEmail],
  );

  const wakeAndRestoreGuest = useCallback(
    async (client: ApiClient, token: string, runId: number): Promise<void> => {
      setGuestState({ kind: "waking", token });
      try {
        const woke = await pollUntilReady({ token }, runId);
        if (woke !== "ready") return;
        const info = await client.call("guestSession", {});
        if (wakeAbortRef.current !== runId) return;
        applyLoadedGuestInfo(token, info);
      } catch (wakeErr) {
        if (wakeAbortRef.current !== runId) return;
        if (wakeErr instanceof ApiError && wakeErr.code === "GuestSessionExpired") {
          await expireGuestFromError(wakeErr);
          return;
        }
        setGuestState({
          kind: "waking",
          token,
          message:
            wakeErr instanceof Error
              ? wakeErr.message
              : "Could not wake the demo environment. Please retry.",
        });
      }
    },
    [applyLoadedGuestInfo, expireGuestFromError, pollUntilReady],
  );

  const restoreGuestToken = useCallback(
    async (token: string, runId: number): Promise<void> => {
      const client = createApiClient({
        baseUrl: apiBaseUrl,
        getToken: () => Promise.resolve(token),
      });
      try {
        const info = await client.call("guestSession", {});
        if (wakeAbortRef.current !== runId) return;
        applyLoadedGuestInfo(token, info);
      } catch (err) {
        if (wakeAbortRef.current !== runId) return;
        if (isEnvironmentPausedError(err)) {
          await wakeAndRestoreGuest(client, token, runId);
          return;
        }
        if (err instanceof ApiError && err.code === "GuestSessionExpired") {
          await expireGuestFromError(err);
          return;
        }
        setFailed(true);
      }
    },
    [apiBaseUrl, applyLoadedGuestInfo, expireGuestFromError, wakeAndRestoreGuest],
  );

  const handleActivateInviteError = useCallback(
    (err: unknown, code: string, fallbackEmail: string) => {
      if (err instanceof ApiError && err.code === "GuestInvitationInvalid") {
        setGuestState({
          kind: "invalid",
          contactEmail: errorContactEmail(err) ?? fallbackEmail,
          message: err.message,
        });
        return;
      }
      if (err instanceof ApiError && err.code === "GuestSessionExpired") {
        setGuestState({
          kind: "expired",
          contactEmail: errorContactEmail(err) ?? fallbackEmail,
        });
        return;
      }
      setGuestState({
        kind: "waking",
        code,
        message:
          err instanceof Error
            ? err.message
            : "Could not start the demo environment. Please retry.",
      });
    },
    [],
  );

  const activateInvite = useCallback(
    async (code: string | null): Promise<void> => {
      const runId = ++wakeAbortRef.current;
      const email = await fetchGuestContactEmail();
      if (wakeAbortRef.current !== runId) return;

      if (!code || code.trim() === "") {
        const stored = readStoredGuestToken();
        if (stored) {
          await restoreGuestToken(stored, runId);
          return;
        }
        setGuestState({ kind: "invalid", contactEmail: email });
        return;
      }

      setGuestState({ kind: "waking", code });
      try {
        const woke = await pollUntilReady({ code }, runId);
        if (woke !== "ready") return;
        const redeemed = await publicApi.call("guestRedeem", { body: { code } });
        if (wakeAbortRef.current !== runId) return;
        writeStoredGuestToken(redeemed.session_token);
        const { session_token: token, ...info } = redeemed;
        applyLoadedGuestInfo(token, info);
      } catch (err) {
        if (wakeAbortRef.current !== runId) return;
        handleActivateInviteError(err, code, email);
      }
    },
    [
      applyLoadedGuestInfo,
      fetchGuestContactEmail,
      handleActivateInviteError,
      pollUntilReady,
      publicApi,
      restoreGuestToken,
    ],
  );

  useEffect(() => {
    const run = { cancelled: false };
    let unsubscribe: (() => void) | undefined;

    const storedGuestToken = readStoredGuestToken();
    if (storedGuestToken) {
      const runId = ++wakeAbortRef.current;
      void restoreGuestToken(storedGuestToken, runId);
      return () => {
        run.cancelled = true;
      };
    }

    void (async () => {
      try {
        const { method } = await publicApi.call("authConfig", {});
        const authClient = createAuthClient(method, publicApi);
        unsubscribe = authClient.subscribe((next) => {
          if (run.cancelled) return;
          setUser(next);
          // A failed start must not greet the next person who signs in.
          setOwnerWake(null);
        });
        const restored = await authClient.init();
        if (run.cancelled) return;
        setUser(restored);
        setReady({ method, authClient });
        setFailed(false);
      } catch {
        if (!run.cancelled) setFailed(true);
      }
    })();
    return () => {
      run.cancelled = true;
      unsubscribe?.();
    };
  }, [apiBaseUrl, createAuthClient, attempt, publicApi, restoreGuestToken]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  const markGuestExpired = useCallback(
    (emailOverride = contactEmail) => {
      writeStoredGuestToken(null);
      setGuestState({ kind: "expired", contactEmail: emailOverride });
    },
    [contactEmail],
  );

  const markGuestQuotaExhausted = useCallback((details?: GuestLimitDetails) => {
    if (details?.contactEmail) setContactEmail(details.contactEmail);
    setGuestState((current) => {
      if (current.kind !== "active") return current;
      return {
        ...current,
        info: {
          ...current.info,
          contact_email: details?.contactEmail ?? current.info.contact_email,
          quota: {
            ...current.info.quota,
            exhausted: true,
            exhausted_limit: details?.limit ?? current.info.quota.exhausted_limit,
          },
        },
      };
    });
  }, []);

  /**
   * Starts the environment for the owner (FR-019). Requests refused at the same time share one start. The workspace
   * stays on screen unless the database has to start first.
   */
  const wakeForOwner = useCallback(
    (authClient: AuthClient): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        let token: string | null = null;
        try {
          token = await authClient.getToken();
          if (token === null) return false;
          const woke = await pollUntilReady(
            {
              token,
              onStarting: () => {
                setOwnerWake({});
              },
            },
            wakeAbortRef.current,
          );
          setOwnerWake(null);
          return woke === "ready";
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            setOwnerWake(null);
            // Only the account that was refused: another one may have signed in meanwhile.
            if (isSameAccount(token, await authClient.getToken())) await authClient.signOut();
            return false;
          }
          setOwnerWake({
            message:
              err instanceof Error ? err.message : "Could not start the environment. Please retry.",
          });
          return false;
        } finally {
          ownerWakeRun.current = null;
        }
      };
      ownerWakeRun.current ??= run();
      return ownerWakeRun.current;
    },
    [pollUntilReady],
  );

  const ownerApi = useMemo(
    () =>
      ready === null
        ? null
        : createApiClient({
            baseUrl: apiBaseUrl,
            getToken: () => ready.authClient.getToken(),
            onUnauthenticated: () => {
              void ready.authClient.signOut();
            },
            wakeEnvironment: () => wakeForOwner(ready.authClient),
          }),
    [apiBaseUrl, ready, wakeForOwner],
  );

  const guestToken =
    guestState.kind === "active" || guestState.kind === "disclaimer" ? guestState.token : null;

  const refreshGuestSession = useCallback(async (client: ApiClient, token: string) => {
    const load = ++refreshes.current.started;
    try {
      const info = await client.call("guestSession", {});
      // Answers can overtake each other; an older one must not replace a newer number.
      if (load <= refreshes.current.shown) return;
      refreshes.current.shown = load;
      setGuestState((current) =>
        current.kind === "active" && current.token === token ? { ...current, info } : current,
      );
    } catch {
      // The API client has already reported an ended session or a paused environment.
    }
  }, []);

  const guestApi = useMemo(() => {
    if (guestToken === null) return null;
    const refresh = () => refreshGuestSession(client, guestToken);
    const client = createApiClient({
      baseUrl: apiBaseUrl,
      getToken: () => Promise.resolve(guestToken),
      onGuestSessionExpired: (email) => markGuestExpired(email),
      onGuestQuotaExceeded: (details) => {
        // False: only this call was too large, smaller ones may still work (FR-GA-05).
        if (details?.limit_reached !== false) {
          markGuestQuotaExhausted({
            contactEmail:
              typeof details?.contact_email === "string" ? details.contact_email : undefined,
            limit: GuestLimitKindSchema.safeParse(details?.limit).data,
          });
        }
        void refresh();
      },
      onDisclaimerRequired: () => {
        setGuestState((current) =>
          current.kind === "active"
            ? {
                kind: "disclaimer",
                token: current.token,
                info: { ...current.info, disclaimer_accepted: false },
              }
            : current,
        );
      },
      onEnvironmentPaused: () => {
        const runId = ++wakeAbortRef.current;
        void restoreGuestToken(guestToken, runId);
      },
    });
    const thenRefresh = async <T,>(turn: Promise<T>): Promise<T> => {
      try {
        return await turn;
      } finally {
        void refresh();
      }
    };
    return {
      refresh,
      api: {
        ...client,
        call: (name, options) => {
          const result = client.call(name, options);
          return USES_ALLOWANCE.has(name) ? thenRefresh(result) : result;
        },
        streamChatTurn: (...args) => thenRefresh(client.streamChatTurn(...args)),
        streamNoteAssistant: (...args) => thenRefresh(client.streamNoteAssistant(...args)),
      } satisfies ApiClient,
    };
  }, [
    apiBaseUrl,
    guestToken,
    markGuestExpired,
    markGuestQuotaExhausted,
    refreshGuestSession,
    restoreGuestToken,
  ]);

  const acceptDisclaimer = useCallback(async () => {
    if (guestState.kind !== "disclaimer" || !guestApi) return;
    const res = await guestApi.api.call("acceptGuestDisclaimer", {
      body: {
        acknowledged: true,
        disclaimer_version:
          guestState.info.disclaimer_version || GUEST_DEFAULT_LIMITS.disclaimerVersion,
      },
    });
    setGuestState({
      kind: "active",
      token: guestState.token,
      info: {
        ...guestState.info,
        disclaimer_accepted: res.disclaimer_accepted,
        disclaimer_accepted_at: res.disclaimer_accepted_at,
        disclaimer_version: res.disclaimer_version,
      },
    });
  }, [guestState, guestApi]);

  const session = useMemo<Session>(() => {
    if (guestState.kind === "waking") {
      return {
        status: "guest-waking",
        message: guestState.message,
        contactEmail,
        retry: () => {
          if (guestState.code) void activateInvite(guestState.code);
          else if (guestState.token) {
            const runId = ++wakeAbortRef.current;
            void restoreGuestToken(guestState.token, runId);
          }
        },
      };
    }
    if (guestState.kind === "disclaimer") {
      return {
        status: "guest-disclaimer",
        sessionDurationHours: guestState.info.session_duration_hours,
        expiresAt: guestState.info.expires_at,
        serverNow: guestState.info.server_now,
        disclaimerVersion: guestState.info.disclaimer_version,
        requestsLeft: guestState.info.quota.requests_left,
        contactEmail: guestState.info.contact_email || contactEmail,
        acceptDisclaimer,
      };
    }
    if (guestState.kind === "expired") {
      return { status: "guest-expired", contactEmail: guestState.contactEmail };
    }
    if (guestState.kind === "invalid") {
      return {
        status: "guest-invalid",
        contactEmail: guestState.contactEmail,
        message: guestState.message,
      };
    }
    if (guestState.kind === "active" && guestApi !== null) {
      return {
        status: "signed-in",
        accountKind: "guest",
        user: { email: null, displayName: null },
        api: guestApi.api,
        authClient: NOOP_GUEST_AUTH_CLIENT,
        signOut: () => Promise.resolve(),
        guest: {
          serverNow: guestState.info.server_now,
          expiresAt: guestState.info.expires_at,
          sessionDurationHours: guestState.info.session_duration_hours,
          contactEmail: guestState.info.contact_email || contactEmail,
          quota: guestState.info.quota,
          markQuotaExhausted: markGuestQuotaExhausted,
          markExpired: () => markGuestExpired(guestState.info.contact_email || contactEmail),
          refreshSession: guestApi.refresh,
        },
      };
    }
    if (failed) return { status: "unavailable", retry };
    if (ready === null || ownerApi === null) return { status: "loading" };
    if (user === null) return { status: "signed-out", ...ready };
    if (ownerWake !== null) {
      return {
        status: "guest-waking",
        message: ownerWake.message,
        contactEmail,
        retry: () => {
          setOwnerWake({});
          void wakeForOwner(ready.authClient);
        },
      };
    }
    return {
      status: "signed-in",
      accountKind: "owner",
      user,
      api: ownerApi,
      authClient: ready.authClient,
      signOut: () => ready.authClient.signOut(),
    };
  }, [
    guestState,
    contactEmail,
    activateInvite,
    restoreGuestToken,
    acceptDisclaimer,
    guestApi,
    markGuestQuotaExhausted,
    markGuestExpired,
    failed,
    retry,
    ready,
    ownerApi,
    ownerWake,
    wakeForOwner,
    user,
  ]);

  const guestActions = useMemo<GuestActions>(() => ({ activateInvite }), [activateInvite]);

  return (
    <GuestActionsContext value={guestActions}>
      <SessionContext value={session}>{children}</SessionContext>
    </GuestActionsContext>
  );
}

export function useSession(): Session {
  return useContext(SessionContext);
}

export function useGuestActions(): GuestActions {
  return useContext(GuestActionsContext);
}
