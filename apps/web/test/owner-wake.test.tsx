import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppGate } from "../src/components/app-gate.tsx";
import type { AuthClient } from "../src/lib/auth/auth-client.ts";
import { SessionProvider, useSession } from "../src/lib/auth/session.tsx";

/**
 * [022-guest-invitation-access] T054 — with guest access on, the API starts without the database. The owner's app
 * starts it too, and a request refused for that reason is sent once more (FR-019, FR-GA-04, D32).
 */

const BASE = "http://backend.test";

function json(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

const failure = (status: number, code: string, details?: Record<string, unknown>) =>
  json(status, {
    error: { code, message: `${code} message`, ...(details && { details }) },
    request_id: "00000000-0000-4000-8000-000000000001",
  });

const READY = () => json(200, { state: "ready" });
const STARTING = () => json(202, { state: "starting", poll_after_seconds: 1 });
const NOTEBOOKS = () => json(200, { notebooks: [], notebooks_used: 0, notebook_limit: 100 });

/** A backend whose database is available only after `/guest/wake` has answered `ready`. */
class PausedBackend {
  isReady = false;
  /** Set to false for a backend that stays paused although the start succeeded. */
  canStart = true;
  wakes: string[] = [];
  requests: string[] = [];
  /** Who sent each request in `requests`. */
  senders: string[] = [];
  /** Answers of `/guest/wake` in order; the last one repeats. */
  answers: Array<() => Response> = [READY];

  readonly fetch = (url: string, init?: RequestInit): Promise<Response> => {
    if (url.endsWith("/auth/config")) {
      return Promise.resolve(json(200, { method: { kind: "local" } }));
    }
    if (url.endsWith("/guest/wake")) {
      this.wakes.push(new Headers(init?.headers).get("authorization") ?? "none");
      const response = (this.answers.length > 1 ? this.answers.shift() : this.answers[0])!();
      if (response.status === 200) this.isReady = this.canStart;
      return Promise.resolve(response);
    }
    this.requests.push(url.replace(BASE, ""));
    this.senders.push(new Headers(init?.headers).get("authorization") ?? "none");
    return Promise.resolve(
      this.isReady
        ? NOTEBOOKS()
        : failure(503, "ServiceUnavailable", { environment_state: "paused" }),
    );
  };
}

/** An unsigned token in the format of an ID token; `version` stands for a refresh. */
function idToken(subject: string, version = 1): string {
  const part = (value: object) => btoa(JSON.stringify(value));
  return [part({ alg: "none" }), part({ iss: "test", sub: subject, version }), "none"].join(".");
}

/** What `getToken` returns. Another tab can change it without telling this one. */
let currentToken: string;

function ownerClient(): AuthClient {
  let user: { email: string; displayName: null } | null = {
    email: "owner@example.test",
    displayName: null,
  };
  const listeners = new Set<(next: typeof user) => void>();
  return {
    init: () => Promise.resolve(user),
    signIn: () => Promise.resolve(),
    signInWithProvider: () => Promise.resolve(),
    signOut: () => {
      user = null;
      for (const listener of listeners) listener(null);
      return Promise.resolve();
    },
    getToken: () => Promise.resolve(currentToken),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const results: string[] = [];

function Workspace() {
  const session = useSession();
  if (session.status !== "signed-in") return null;
  const load = () => {
    session.api.call("listNotebooks", {}).then(
      () => results.push("loaded"),
      (err: unknown) => results.push(err instanceof Error ? err.message : "failed"),
    );
  };
  return (
    <div data-testid="workspace">
      <input aria-label="Draft" />
      <button type="button" data-testid="load" onClick={load} />
    </div>
  );
}

async function openWorkspace(backend: PausedBackend) {
  vi.stubGlobal("fetch", vi.fn(backend.fetch));
  render(
    <SessionProvider apiBaseUrl={BASE} wakePollMsOverride={20} createAuthClient={ownerClient}>
      <AppGate>
        <Workspace />
      </AppGate>
    </SessionProvider>,
  );
  await screen.findByTestId("workspace");
}

const load = () => {
  act(() => {
    screen.getByTestId("load").click();
  });
};

const OWNER = `Bearer ${idToken("owner")}`;
const OTHER = `Bearer ${idToken("other")}`;

beforeEach(() => {
  currentToken = idToken("owner");
  localStorage.clear();
  results.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FR-GA-04: the owner's app starts a paused environment", () => {
  it("shows the start screen while the database starts and then opens the workspace", async () => {
    const backend = new PausedBackend();
    backend.answers = [STARTING, STARTING, READY];
    await openWorkspace(backend);
    load();
    await screen.findByTestId("guest-wake-screen");
    await screen.findByTestId("workspace");
    await waitFor(() => {
      expect(results).toEqual(["loaded"]);
    });
    expect(backend.wakes).toEqual([OWNER, OWNER, OWNER]);
  });

  it("repeats the request without leaving the workspace when only the API had restarted", async () => {
    const backend = new PausedBackend();
    await openWorkspace(backend);
    const draft = screen.getByLabelText("Draft");
    fireEvent.change(draft, { target: { value: "half a question" } });
    load();
    await waitFor(() => {
      expect(results).toEqual(["loaded"]);
    });
    expect(backend.requests).toHaveLength(2);
    expect(screen.getByLabelText("Draft")).toBe(draft);
    expect(draft).toHaveProperty("value", "half a question");
  });

  it("starts the environment once for several refused requests", async () => {
    const backend = new PausedBackend();
    await openWorkspace(backend);
    load();
    load();
    load();
    await waitFor(() => {
      expect(results).toEqual(["loaded", "loaded", "loaded"]);
    });
    expect(backend.wakes).toHaveLength(1);
  });

  it("explains a failed start and tries again on request", async () => {
    const backend = new PausedBackend();
    backend.answers = [() => failure(503, "ServiceUnavailable"), STARTING, READY];
    await openWorkspace(backend);
    load();
    const retry = await screen.findByTestId("guest-wake-retry");
    expect(screen.getByText("ServiceUnavailable message")).toBeTruthy();
    expect(backend.wakes).toHaveLength(1);
    act(() => {
      retry.click();
    });
    await screen.findByTestId("workspace");
    expect(backend.isReady).toBe(true);
  });

  it("returns to the sign-in screen when the start is refused because the sign-in expired", async () => {
    const backend = new PausedBackend();
    backend.answers = [() => failure(401, "Unauthenticated")];
    await openWorkspace(backend);
    load();
    await waitFor(() => {
      expect(screen.queryByTestId("workspace")).toBeNull();
    });
    expect(screen.queryByTestId("guest-wake-screen")).toBeNull();
    expect(backend.wakes).toHaveLength(1);
  });

  it("does not repeat a request more than once", async () => {
    const backend = new PausedBackend();
    backend.canStart = false;
    await openWorkspace(backend);
    load();
    await waitFor(() => {
      expect(results).toEqual(["ServiceUnavailable message"]);
    });
    expect(backend.requests).toHaveLength(2);
    expect(backend.wakes).toHaveLength(1);
  });

  it("never repeats a request under another account that signed in meanwhile (NFR-SEC-02)", async () => {
    const backend = new PausedBackend();
    backend.answers = [STARTING];
    await openWorkspace(backend);
    load();
    await screen.findByTestId("guest-wake-screen");
    currentToken = idToken("other");
    backend.answers = [READY];
    await waitFor(() => {
      expect(results).toEqual(["ServiceUnavailable message"]);
    });
    expect(backend.senders).toEqual([OWNER]);

    await screen.findByTestId("workspace");
    load();
    await waitFor(() => {
      expect(results).toEqual(["ServiceUnavailable message", "loaded"]);
    });
    expect(backend.senders).toEqual([OWNER, OTHER]);
  });

  it("repeats a request with the refreshed token of the same account", async () => {
    const backend = new PausedBackend();
    backend.answers = [STARTING];
    await openWorkspace(backend);
    load();
    await screen.findByTestId("guest-wake-screen");
    currentToken = idToken("owner", 2);
    backend.answers = [READY];
    await waitFor(() => {
      expect(results).toEqual(["loaded"]);
    });
    expect(backend.senders).toEqual([OWNER, `Bearer ${idToken("owner", 2)}`]);
  });

  it("does not sign out another account when the first one's sign-in had expired", async () => {
    const backend = new PausedBackend();
    backend.answers = [STARTING];
    await openWorkspace(backend);
    load();
    await screen.findByTestId("guest-wake-screen");
    currentToken = idToken("other");
    backend.answers = [() => failure(401, "Unauthenticated")];
    await screen.findByTestId("workspace");
    expect(backend.senders).toEqual([OWNER]);
  });

  it("does not start anything after another kind of failure", async () => {
    const backend = new PausedBackend();
    await openWorkspace(backend);
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.endsWith("/api/notebooks")
          ? Promise.resolve(failure(503, "ServiceUnavailable"))
          : backend.fetch(url),
      ),
    );
    load();
    await waitFor(() => {
      expect(results).toEqual(["ServiceUnavailable message"]);
    });
    expect(backend.wakes).toHaveLength(0);
  });
});
