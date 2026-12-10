/**
 * Authentication port of the frontend (FR-WM-04, FR-024, D22): views and the API client depend on this interface;
 * the local adapter (development/tests) and the Firebase adapter (Identity Platform) implement it. Accounts are
 * created by an administrator; nothing here creates one.
 */

export interface SessionUser {
  email: string | null;
  displayName: string | null;
}

export interface SignInInput {
  email: string;
  password?: string;
}

export interface AuthClient {
  /** Restores a stored session or a completed redirect; `null` when signed out. */
  init: () => Promise<SessionUser | null>;
  /** Email sign-in (local: email only; password: email and password). */
  signIn: (input: SignInInput) => Promise<void>;
  /** OIDC/SAML redirect sign-in. */
  signInWithProvider: () => Promise<void>;
  signOut: () => Promise<void>;
  /** A valid ID token, refreshed when needed; `null` (and signed out) when it cannot be refreshed. */
  getToken: () => Promise<string | null>;
  subscribe: (listener: (user: SessionUser | null) => void) => () => void;
}

/** Shared listener bookkeeping for adapters. */
export function createListeners(): {
  add: (listener: (user: SessionUser | null) => void) => () => void;
  emit: (user: SessionUser | null) => void;
} {
  const listeners = new Set<(user: SessionUser | null) => void>();
  return {
    add(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(user) {
      for (const listener of listeners) listener(user);
    },
  };
}
