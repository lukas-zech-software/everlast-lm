"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { SignInMethod } from "@everlast-lm/contracts";
import { createApiClient, type ApiClient } from "../api/client.ts";
import type { AuthClient, SessionUser } from "./auth-client.ts";
import { createAuthClient as defaultCreateAuthClient } from "./create-auth-client.ts";

/**
 * Session state (FR-024, FR-020): loads the sign-in method from `/auth/config`, restores the session and exposes a
 * typed API client that carries the token. A rejected or unrefreshable token returns the user to sign-in.
 */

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
    };

export const SessionContext = createContext<Session>({ status: "loading" });

interface Ready {
  method: SignInMethod;
  authClient: AuthClient;
}

export function SessionProvider({
  apiBaseUrl,
  createAuthClient = defaultCreateAuthClient,
  children,
}: {
  apiBaseUrl: string;
  createAuthClient?: (method: SignInMethod, publicApi: ApiClient) => AuthClient;
  children: ReactNode;
}): ReactNode {
  const [ready, setReady] = useState<Ready | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const run = { cancelled: false };
    let unsubscribe: (() => void) | undefined;
    const publicApi = createApiClient({
      baseUrl: apiBaseUrl,
      getToken: () => Promise.resolve(null),
    });
    void (async () => {
      try {
        const { method } = await publicApi.call("authConfig", {});
        const authClient = createAuthClient(method, publicApi);
        unsubscribe = authClient.subscribe((next) => {
          if (!run.cancelled) setUser(next);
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
  }, [apiBaseUrl, createAuthClient, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  const api = useMemo(
    () =>
      ready === null
        ? null
        : createApiClient({
            baseUrl: apiBaseUrl,
            getToken: () => ready.authClient.getToken(),
            onUnauthenticated: () => {
              void ready.authClient.signOut();
            },
          }),
    [apiBaseUrl, ready],
  );

  const session = useMemo<Session>(() => {
    if (failed) return { status: "unavailable", retry };
    if (ready === null || api === null) return { status: "loading" };
    if (user === null) return { status: "signed-out", ...ready };
    return {
      status: "signed-in",
      user,
      api,
      authClient: ready.authClient,
      signOut: () => ready.authClient.signOut(),
    };
  }, [failed, retry, ready, api, user]);

  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useSession(): Session {
  return useContext(SessionContext);
}
