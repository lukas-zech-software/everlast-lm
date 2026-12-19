"use client";

import { useState, type ReactNode, type SyntheticEvent } from "react";
import { assertNever, type SignInMethod } from "@everlast-lm/contracts";
import type { AuthClient } from "../../lib/auth/auth-client.ts";
import styles from "./sign-in-screen.module.css";

/**
 * Sign-in of existing accounts (FR-026, FR-WM-04, D22): controls depend on `method.kind`, switched exhaustively so a
 * new sign-in method fails type-checking here (FR-PL-03 proof P4). There is no sign-up.
 */

const FAILED = "Sign-in failed. Check email and password, or contact your administrator.";

export function SignInScreen({
  method,
  authClient,
}: {
  method: SignInMethod;
  authClient: AuthClient;
}): ReactNode {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(FAILED);
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: SyntheticEvent, withPassword: boolean) => {
    event.preventDefault();
    const trimmed = email.trim();
    void run(() =>
      authClient.signIn(withPassword ? { email: trimmed, password } : { email: trimmed }),
    );
  };

  const emailField = (
    <label className={styles.field}>
      Email
      <input
        data-testid="signin-email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
    </label>
  );

  const controls = () => {
    switch (method.kind) {
      case "local":
        return (
          <form
            className={styles.form}
            onSubmit={(event) => {
              submit(event, false);
            }}
          >
            {emailField}
            <button
              data-variant="primary"
              data-testid="signin-submit"
              type="submit"
              disabled={busy}
            >
              Sign in
            </button>
          </form>
        );
      case "password":
        return (
          <form
            className={styles.form}
            onSubmit={(event) => {
              submit(event, true);
            }}
          >
            {emailField}
            <label className={styles.field}>
              Password
              <input
                data-testid="signin-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                }}
              />
            </label>
            <button
              data-variant="primary"
              data-testid="signin-submit"
              type="submit"
              disabled={busy}
            >
              Sign in
            </button>
          </form>
        );
      case "oidc":
      case "saml":
        return (
          <button
            data-variant="primary"
            data-testid="signin-provider"
            type="button"
            disabled={busy}
            onClick={() => void run(() => authClient.signInWithProvider())}
          >
            Sign in with your organisation
          </button>
        );
      default:
        return assertNever(method, "Unknown sign-in method");
    }
  };

  return (
    <main className={styles.screen}>
      <section className={styles.card}>
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <h1>Everlast LM</h1>
        <p data-testid="signin-message" className={styles.message}>
          Accounts are created by your administrator. Sign in with an existing account.
        </p>
        {controls()}
        {error !== null && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
