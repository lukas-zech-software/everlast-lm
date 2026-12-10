import type { ApiClient } from "../api/client.ts";
import { createListeners, type AuthClient, type SessionUser } from "./auth-client.ts";

/**
 * Local adapter (FR-013; development and tests only): `POST /auth/local/login` issues a token that is kept in
 * `sessionStorage` until it expires or the user signs out.
 */

const STORAGE_KEY = "everlast.session";

interface StoredSession {
  token: string;
  email: string;
  expires_at: number;
}

function readStored(): StoredSession | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const { token, email, expires_at } = parsed as Partial<StoredSession>;
    if (typeof token !== "string" || typeof email !== "string" || typeof expires_at !== "number") {
      return null;
    }
    return { token, email, expires_at };
  } catch {
    return null;
  }
}

export function createLocalAuthClient(publicApi: ApiClient): AuthClient {
  const listeners = createListeners();
  const current = (): StoredSession | null => {
    const stored = readStored();
    if (stored !== null && stored.expires_at > Date.now()) return stored;
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  };
  const userOf = (stored: StoredSession | null): SessionUser | null =>
    stored === null ? null : { email: stored.email, displayName: null };
  return {
    init: () => Promise.resolve(userOf(current())),
    async signIn({ email }) {
      const { id_token, expires_in } = await publicApi.call("localLogin", { body: { email } });
      const stored = {
        token: id_token,
        email: email.trim().toLowerCase(),
        expires_at: Date.now() + expires_in * 1000,
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
      listeners.emit(userOf(stored));
    },
    signInWithProvider: () => Promise.reject(new Error("Local sign-in has no identity provider")),
    signOut() {
      sessionStorage.removeItem(STORAGE_KEY);
      listeners.emit(null);
      return Promise.resolve();
    },
    getToken() {
      const stored = current();
      if (stored === null) listeners.emit(null);
      return Promise.resolve(stored?.token ?? null);
    },
    subscribe: listeners.add,
  };
}
