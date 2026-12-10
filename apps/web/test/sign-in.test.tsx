import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SignInMethod } from "@everlast-lm/contracts";
import type { AuthClient } from "../src/lib/auth/auth-client.ts";
import { SignInScreen } from "../src/features/sign-in/sign-in-screen.tsx";

const firebaseAuth = vi.hoisted(() => ({
  getAuth: vi.fn(() => ({ tenantId: null as string | null })),
  signInWithEmailAndPassword: vi.fn(() =>
    Promise.resolve({ user: { email: "existing@example.test", displayName: null } }),
  ),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithRedirect: vi.fn(() => Promise.resolve()),
  getRedirectResult: vi.fn(() => Promise.resolve(null)),
  onAuthStateChanged: vi.fn(() => () => undefined),
  signOut: vi.fn(() => Promise.resolve()),
  OAuthProvider: vi.fn(function OAuthProvider(this: { id: string }, id: string) {
    this.id = id;
  }),
  SAMLAuthProvider: vi.fn(function SAMLAuthProvider(this: { id: string }, id: string) {
    this.id = id;
  }),
}));
vi.mock("firebase/auth", () => firebaseAuth);
vi.mock("firebase/app", () => ({ initializeApp: vi.fn(() => ({})) }));

/**
 * specs/016 T055 — sign-in of existing accounts only (FR-026, D22, NFR-SEC-02). Ported from v4.0-legacy
 * apps/web/test/password-signin.test.ts (DOM harness → Testing Library, DEV-08) and extended.
 */

const FIREBASE = { api_key: "k", auth_domain: "p.firebaseapp.com" };

function fakeClient(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    init: () => Promise.resolve(null),
    signIn: vi.fn(() => Promise.resolve()),
    signInWithProvider: vi.fn(() => Promise.resolve()),
    signOut: () => Promise.resolve(),
    getToken: () => Promise.resolve(null),
    subscribe: () => () => undefined,
    ...overrides,
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("FR-026 / D22: no sign-up anywhere", () => {
  for (const method of [
    { kind: "local" },
    { kind: "password", firebase: FIREBASE },
    { kind: "oidc", provider_id: "oidc.corporate", firebase: FIREBASE },
    { kind: "saml", provider_id: "saml.okta", firebase: FIREBASE },
  ] satisfies SignInMethod[]) {
    it(`${method.kind}: shows the administrator message and no sign-up control`, () => {
      render(<SignInScreen method={method} authClient={fakeClient()} />);
      expect(screen.queryByTestId("signup")).toBeNull();
      expect(screen.getByTestId("signin-message").textContent).toMatch(/administrator/i);
    });
  }
});

describe("FR-WM-04: controls per sign-in method", () => {
  it("local: email only; trims the email", async () => {
    const client = fakeClient();
    render(<SignInScreen method={{ kind: "local" }} authClient={client} />);
    expect(screen.queryByTestId("signin-password")).toBeNull();
    fireEvent.change(screen.getByTestId("signin-email"), {
      target: { value: " dev@example.test " },
    });
    fireEvent.click(screen.getByTestId("signin-submit"));
    await waitFor(() => {
      expect(client.signIn).toHaveBeenCalledWith({ email: "dev@example.test" });
    });
  });

  it("password: email and password; failed sign-in shows the v4.0 message", async () => {
    const client = fakeClient({ signIn: vi.fn(() => Promise.reject(new Error("auth/wrong"))) });
    render(<SignInScreen method={{ kind: "password", firebase: FIREBASE }} authClient={client} />);
    fireEvent.change(screen.getByTestId("signin-email"), { target: { value: " a@b.test " } });
    fireEvent.change(screen.getByTestId("signin-password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByTestId("signin-submit"));
    expect(
      await screen.findByText(
        "Sign-in failed. Check email and password, or contact your administrator.",
      ),
    ).toBeTruthy();
    expect(client.signIn).toHaveBeenCalledWith({ email: "a@b.test", password: "pw" });
  });

  it("oidc and saml: one provider button that starts the redirect", async () => {
    for (const method of [
      { kind: "oidc", provider_id: "oidc.corporate", firebase: FIREBASE },
      { kind: "saml", provider_id: "saml.okta", firebase: FIREBASE },
    ] satisfies SignInMethod[]) {
      const client = fakeClient();
      const { unmount } = render(<SignInScreen method={method} authClient={client} />);
      expect(screen.queryByTestId("signin-email")).toBeNull();
      fireEvent.click(screen.getByTestId("signin-provider"));
      await waitFor(() => {
        expect(client.signInWithProvider).toHaveBeenCalledTimes(1);
      });
      unmount();
    }
  });
});

describe("NFR-SEC-02: the Firebase adapter signs existing accounts in and never creates one", () => {
  it("password: signInWithEmailAndPassword with the given email; createUser never called", async () => {
    const { createFirebaseAuthClient } = await import("../src/lib/auth/firebase-auth-client.ts");
    const client = createFirebaseAuthClient({
      kind: "password",
      firebase: { ...FIREBASE, tenant_id: "t1" },
    });
    await client.signIn({ email: "existing@example.test", password: "password-value" });
    expect(firebaseAuth.signInWithEmailAndPassword).toHaveBeenCalledWith(
      expect.anything(),
      "existing@example.test",
      "password-value",
    );
    expect(firebaseAuth.createUserWithEmailAndPassword).not.toHaveBeenCalled();
    const auth = firebaseAuth.getAuth.mock.results[0]?.value as { tenantId: string | null };
    expect(auth.tenantId).toBe("t1");
  });

  it("oidc/saml: redirect with OAuthProvider or SAMLAuthProvider for the configured provider", async () => {
    const { createFirebaseAuthClient } = await import("../src/lib/auth/firebase-auth-client.ts");
    await createFirebaseAuthClient({
      kind: "oidc",
      provider_id: "oidc.corporate",
      firebase: FIREBASE,
    }).signInWithProvider();
    await createFirebaseAuthClient({
      kind: "saml",
      provider_id: "saml.okta",
      firebase: FIREBASE,
    }).signInWithProvider();
    expect(firebaseAuth.OAuthProvider).toHaveBeenCalledWith("oidc.corporate");
    expect(firebaseAuth.SAMLAuthProvider).toHaveBeenCalledWith("saml.okta");
    expect(firebaseAuth.signInWithRedirect).toHaveBeenCalledTimes(2);
  });
});
