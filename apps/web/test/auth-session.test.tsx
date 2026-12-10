import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { AuthClient, SessionUser } from "../src/lib/auth/auth-client.ts";
import { createLocalAuthClient } from "../src/lib/auth/local-auth-client.ts";
import { SessionProvider, useSession } from "../src/lib/auth/session.tsx";
import { createApiClient } from "../src/lib/api/client.ts";

/** specs/016 T056 — the signed-in session (FR-024, FR-020). */

const BASE = "http://backend.test";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let fetchMock: Mock<(url: string, init?: RequestInit) => Promise<Response>>;

beforeEach(() => {
  fetchMock = vi.fn((url: string) => {
    if (url.endsWith("/auth/config"))
      return Promise.resolve(json(200, { method: { kind: "local" } }));
    if (url.endsWith("/auth/local/login")) {
      return Promise.resolve(json(200, { id_token: "local-token", expires_in: 3600 }));
    }
    return Promise.resolve(json(200, { notebooks: [], notebooks_used: 0, notebook_limit: 100 }));
  });
  vi.stubGlobal("fetch", fetchMock);
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Probe() {
  const session = useSession();
  if (session.status !== "signed-in") return <p data-testid="status">{session.status}</p>;
  return (
    <div>
      <p data-testid="status">signed-in:{session.user.email}</p>
      <button
        type="button"
        data-testid="load"
        onClick={() => void session.api.call("listNotebooks", {}).catch(() => undefined)}
      />
      <button type="button" data-testid="sign-out" onClick={() => void session.signOut()} />
    </div>
  );
}

function fakeClient(user: SessionUser | null, token: () => Promise<string | null>): AuthClient {
  let current = user;
  const listeners = new Set<(u: SessionUser | null) => void>();
  return {
    init: () => Promise.resolve(current),
    signIn: () => Promise.resolve(),
    signInWithProvider: () => Promise.resolve(),
    async signOut() {
      current = null;
      for (const listener of listeners) listener(null);
      await Promise.resolve();
    },
    getToken: token,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

describe("FR-020: the API client carries the session token", () => {
  it("attaches the token from the AuthClient port", async () => {
    const client = fakeClient({ email: "a@b.test", displayName: null }, () =>
      Promise.resolve("token-123"),
    );
    render(
      <SessionProvider apiBaseUrl={BASE} createAuthClient={() => client}>
        <Probe />
      </SessionProvider>,
    );
    await screen.findByText("signed-in:a@b.test");
    act(() => {
      screen.getByTestId("load").click();
    });
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url.endsWith("/api/notebooks"));
      expect(new Headers(call?.[1]?.headers).get("authorization")).toBe("Bearer token-123");
    });
  });
});

describe("FR-024: expiry and sign-out", () => {
  it("returns to the sign-in screen when the backend rejects the token", async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith("/auth/config")
          ? json(200, { method: { kind: "local" } })
          : json(401, { error: { code: "Unauthenticated", message: "Expired" }, request_id: "r" }),
      ),
    );
    const client = fakeClient({ email: "a@b.test", displayName: null }, () =>
      Promise.resolve("stale"),
    );
    render(
      <SessionProvider apiBaseUrl={BASE} createAuthClient={() => client}>
        <Probe />
      </SessionProvider>,
    );
    await screen.findByText("signed-in:a@b.test");
    act(() => {
      screen.getByTestId("load").click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed-out");
    });
  });

  it("local adapter: an expired stored token is not used and the user is signed out", async () => {
    const api = createApiClient({ baseUrl: BASE, getToken: () => Promise.resolve(null) });
    sessionStorage.setItem(
      "everlast.session",
      JSON.stringify({ token: "old", email: "a@b.test", expires_at: Date.now() - 1000 }),
    );
    const client = createLocalAuthClient(api);
    expect(await client.init()).toBeNull();
    expect(await client.getToken()).toBeNull();
    expect(sessionStorage.getItem("everlast.session")).toBeNull();
  });

  it("local adapter: sign-in stores the session, sign-out clears it", async () => {
    const api = createApiClient({ baseUrl: BASE, getToken: () => Promise.resolve(null) });
    const client = createLocalAuthClient(api);
    await client.signIn({ email: "dev@example.test" });
    expect(await client.getToken()).toBe("local-token");
    expect(sessionStorage.getItem("everlast.session")).not.toBeNull();
    await client.signOut();
    expect(await client.getToken()).toBeNull();
    expect(sessionStorage.getItem("everlast.session")).toBeNull();
  });

  it("sign-out from the session returns to the sign-in screen", async () => {
    const client = fakeClient({ email: "a@b.test", displayName: null }, () => Promise.resolve("t"));
    render(
      <SessionProvider apiBaseUrl={BASE} createAuthClient={() => client}>
        <Probe />
      </SessionProvider>,
    );
    await screen.findByText("signed-in:a@b.test");
    act(() => {
      screen.getByTestId("sign-out").click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed-out");
    });
  });
});
