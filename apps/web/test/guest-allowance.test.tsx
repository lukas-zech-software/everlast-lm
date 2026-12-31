import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GUEST_FILE_TYPE_MESSAGE,
  type EndpointName,
  type GuestQuotaSummary,
} from "@everlast-lm/contracts";
import { AppGate } from "../src/components/app-gate.tsx";
import { ToastProvider } from "../src/components/toast.tsx";
import { GuestQuotaBanner } from "../src/features/guest/guest-quota-banner.tsx";
import { AddSourcesDialog } from "../src/features/sources/add-sources-dialog.tsx";
import { useStudioArtifacts } from "../src/features/studio/use-studio-artifacts.ts";
import { WorkspaceHeader } from "../src/features/workspace/workspace-header.tsx";
import {
  SessionContext,
  SessionProvider,
  useSession,
  type Session,
} from "../src/lib/auth/session.tsx";
import { authClient, fakeApi, notebook, QUOTA } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/** [027-fair-guest-allowance] T024 — US3: guests see what is left (FR-GA-06, FR-GA-07, SC-005). */

const NOTEBOOK_ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";
const BASE = "http://backend.test";
const LOW_TEXT = /close to its overall AI limit.*may end before all requests are used/i;

function quota(over: Partial<GuestQuotaSummary> = {}): GuestQuotaSummary {
  return {
    requests_used: 0,
    max_requests: 30,
    tokens_used: 0,
    max_tokens: 200_000,
    max_output_tokens_per_call: 2_048,
    max_prompt_chars: 2_000,
    max_notebooks: 3,
    max_sources_per_notebook: 5,
    max_source_bytes: 10_000_000,
    max_source_words: 50_000,
    exhausted: false,
    requests_left: 30,
    tokens_low: false,
    exhausted_limit: null,
    ...over,
  };
}

const used = (count: number, over: Partial<GuestQuotaSummary> = {}) =>
  quota({ requests_used: count, requests_left: 30 - count, ...over });

describe("What is left of the guest allowance, from the server (FR-GA-07, SC-005)", () => {
  let current: GuestQuotaSummary;
  let accepted: boolean;
  /** Set by a test to hold back or replace the answers of `GET /guest/session`. */
  let sessionAnswer: (() => Promise<Response>) | null;
  let turn: () => Response;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const sse = (event: string, data: unknown) =>
    new Response(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`, { status: 200 });
  const info = () => ({
    server_now: "2026-12-30T10:00:00.000Z",
    expires_at: "2026-12-31T10:00:00.000Z",
    session_duration_hours: 24,
    disclaimer_accepted: accepted,
    disclaimer_accepted_at: accepted ? "2026-12-30T10:00:00.000Z" : null,
    disclaimer_version: "v1",
    contact_email: "owner@example.com",
    quota: current,
  });
  const limitError = (limit: "requests" | "tokens") => ({
    error: {
      code: "GuestQuotaExceeded",
      message: "Demo AI usage limit reached.",
      details: { limit },
    },
    request_id: "req-1",
  });

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("everlast.guest.token", "everlast_gst_v1.synthetic");
    current = quota();
    accepted = true;
    sessionAnswer = null;
    turn = () => sse("final", { messages: [], replayed: false });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/guest/session")) {
          return sessionAnswer ? sessionAnswer() : Promise.resolve(json(info()));
        }
        return Promise.resolve(turn());
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  let session: Session;
  function Probe() {
    session = useSession();
    return session.status === "signed-in" ? (
      <WorkspaceHeader
        notebook={notebook(NOTEBOOK_ID, "Guest notebook")}
        onDelete={vi.fn()}
        onMissing={vi.fn()}
      />
    ) : null;
  }

  function open() {
    render(
      <ToastProvider>
        <SessionProvider apiBaseUrl={BASE}>
          <AppGate>
            <Probe />
          </AppGate>
        </SessionProvider>
      </ToastProvider>,
    );
  }

  function api() {
    if (session.status !== "signed-in") throw new Error("not signed in");
    return session.api;
  }

  const ask = () =>
    api()
      .streamChatTurn(NOTEBOOK_ID, {
        message: "What is left?",
        active_source_ids: [NOTEBOOK_ID],
        request_id: NOTEBOOK_ID,
      })
      .catch(() => undefined);
  const noteAction = () =>
    api()
      .streamNoteAssistant(NOTEBOOK_ID, {
        note_ids: [NOTEBOOK_ID],
        action: "summarize",
        active_source_ids: [],
        request_id: NOTEBOOK_ID,
      })
      .catch(() => undefined);

  /** The answer does not matter here; the number is loaded after failures too. */
  const other = (name: EndpointName) => () =>
    api()
      .call(name, { params: {}, body: {} } as never)
      .catch(() => undefined);

  const shown = (text: string) =>
    waitFor(() => {
      expect(screen.getByTestId("guest-requests-left").textContent).toBe(text);
    });

  it("explains on the welcome screen how many requests there are and what uses one", async () => {
    accepted = false;
    open();
    const screenText = (await screen.findByTestId("guest-disclaimer-screen")).textContent;
    expect(screenText).toContain(
      "You have 30 AI requests. Each answer, Studio item or note action uses one. Refused questions and errors use none.",
    );
  });

  it.each<[string, () => Promise<unknown>]>([
    ["a chat answer", ask],
    ["a note action", noteAction],
    // T034: explanations and mind map questions use a request; the app's own calls change the warning.
    ["a quiz explanation", other("explainLearningItem")],
    ["a mind map question", other("mindmapDrilldown")],
    ["the overview", other("getNotebookOverview")],
    ["follow-up suggestions", other("getMessageFollowUps")],
    ["a graded quiz answer", other("gradeQuizAnswer")],
    ["report suggestions", other("getReportSuggestions")],
  ])("shows the new number after %s without a reload", async (_name, run) => {
    open();
    await shown("30 of 30 requests left");
    current = used(1);
    await act(async () => {
      await run();
    });
    await shown("29 of 30 requests left");
  });

  it("loads the state again after a rejection and names the limit", async () => {
    open();
    await shown("30 of 30 requests left");
    current = used(4, { exhausted: true, exhausted_limit: "tokens", tokens_low: true });
    turn = () => json(limitError("tokens"), 429);
    await act(async () => {
      await ask();
    });
    await shown("26 of 30 requests left");
    if (session.status !== "signed-in") throw new Error("not signed in");
    expect(session.guest?.quota).toEqual(current);
  });

  it("keeps the limit named by a rejection when the state cannot be loaded", async () => {
    open();
    await shown("30 of 30 requests left");
    sessionAnswer = () => Promise.reject(new TypeError("offline"));
    turn = () => sse("error", limitError("tokens"));
    await act(async () => {
      await ask();
    });
    if (session.status !== "signed-in") throw new Error("not signed in");
    expect(session.guest?.quota).toMatchObject({ exhausted: true, exhausted_limit: "tokens" });
  });

  it("does not call the allowance used up when only one call was too large (FR-008, FR-014)", async () => {
    open();
    await shown("30 of 30 requests left");
    sessionAnswer = () => Promise.reject(new TypeError("offline"));
    const { error, request_id } = limitError("tokens");
    turn = () =>
      sse("error", {
        error: { ...error, details: { limit: "tokens", limit_reached: false } },
        request_id,
      });
    await act(async () => {
      await ask();
    });
    if (session.status !== "signed-in") throw new Error("not signed in");
    expect(session.guest?.quota).toMatchObject({ exhausted: false, exhausted_limit: null });
  });

  it("does not replace a newer number with a slower, older answer", async () => {
    open();
    await shown("30 of 30 requests left");
    let releaseOld: (response: Response) => void = () => undefined;
    sessionAnswer = () => new Promise((resolve) => (releaseOld = resolve));
    current = used(1);
    const old = json(info());
    await act(async () => {
      await ask();
    });
    sessionAnswer = null;
    current = used(2);
    await act(async () => {
      await ask();
    });
    await shown("28 of 30 requests left");
    await act(async () => {
      releaseOld(old);
      await Promise.resolve();
    });
    await shown("28 of 30 requests left");
  });
});

describe("Display in the workspace (FR-GA-06, FR-GA-07)", () => {
  const refreshSession = vi.fn(() => Promise.resolve());

  function guest(api: ReturnType<typeof fakeApi>["api"], summary: GuestQuotaSummary): Session {
    return {
      status: "signed-in",
      accountKind: "guest",
      user: { email: null, displayName: null },
      api,
      authClient,
      signOut: () => Promise.resolve(),
      guest: {
        serverNow: "2026-12-30T10:00:00.000Z",
        expiresAt: "2026-12-31T10:00:00.000Z",
        sessionDurationHours: 24,
        contactEmail: "owner@example.com",
        quota: summary,
        markQuotaExhausted: vi.fn(),
        markExpired: vi.fn(),
        refreshSession,
      },
    };
  }
  const owner = (api: ReturnType<typeof fakeApi>["api"]): Session => ({
    status: "signed-in",
    accountKind: "owner",
    user: { email: null, displayName: "Owner" },
    api,
    authClient,
    signOut: () => Promise.resolve(),
  });

  beforeEach(() => {
    refreshSession.mockClear();
  });

  function header(session: Session) {
    render(
      <ToastProvider>
        <SessionContext value={session}>
          <WorkspaceHeader
            notebook={notebook(NOTEBOOK_ID, "Guest notebook")}
            onDelete={vi.fn()}
            onMissing={vi.fn()}
          />
        </SessionContext>
      </ToastProvider>,
    );
  }

  it("warns when less than 20% of the tokens is left, and not before", () => {
    const { api } = fakeApi({});
    header(guest(api, used(10)));
    expect(screen.queryByTestId("guest-tokens-low")).toBeNull();
    header(guest(api, used(10, { tokens_low: true })));
    expect(screen.getByTestId("guest-tokens-low").textContent).toMatch(LOW_TEXT);
  });

  it("does not warn any more once the allowance is used up", () => {
    const { api } = fakeApi({});
    header(guest(api, used(10, { tokens_low: true, exhausted: true, exhausted_limit: "tokens" })));
    expect(screen.queryByTestId("guest-tokens-low")).toBeNull();
  });

  it.each([
    ["requests", /used all of your demo's AI requests/i],
    ["tokens", /reached its overall AI limit, although requests may be left/i],
  ] as const)("names the %s limit in the notice", (limit, text) => {
    render(<GuestQuotaBanner contactEmail="owner@example.com" limit={limit} />);
    const banner = screen.getByTestId("guest-quota-banner");
    expect(banner.textContent).toMatch(text);
    expect(banner.textContent).toMatch(/still read/i);
    expect(screen.getByRole("link", { name: "owner@example.com" })).toBeTruthy();
  });

  it("shows nothing about an allowance to owners (FR-GA-05)", () => {
    header(owner(fakeApi({}).api));
    expect(screen.queryByTestId("guest-requests-left")).toBeNull();
    expect(screen.queryByTestId("guest-tokens-low")).toBeNull();
  });

  function dialog(session: Session) {
    const none = vi.fn(() => Promise.resolve());
    render(
      <SessionContext value={session}>
        <AddSourcesDialog
          open
          quota={QUOTA}
          busy={false}
          onClose={vi.fn()}
          onUploadFiles={none}
          onSubmitCopiedText={() => Promise.resolve(true)}
        />
      </SessionContext>,
    );
    return screen.getByTestId<HTMLInputElement>("file-input").accept;
  }

  it("tells guests which files work and what their limits are (FR-GA-05)", () => {
    const accept = dialog(guest(fakeApi({}).api, quota()));
    const text = screen.getByTestId("upload-dropzone").textContent;
    expect(text).toContain(GUEST_FILE_TYPE_MESSAGE);
    expect(text).toContain("Up to 10 MB and 50,000 words per source.");
    expect(text).not.toMatch(/mp3|wav|m4a/i);
    expect(accept).toContain(".pdf");
    expect(accept).not.toMatch(/mp3|wav|m4a|audio/);
  });

  it("keeps recordings for owners", () => {
    const accept = dialog(owner(fakeApi({}).api));
    const text = screen.getByTestId("upload-dropzone").textContent;
    expect(text).toContain("MP3, WAV, M4A");
    expect(text).toContain("Up to 200 MB and 500,000 words per source.");
    expect(accept).toContain(".mp3");
  });

  it("loads the state again when a Studio item is finished", async () => {
    const row = {
      id: "a1",
      notebook_id: NOTEBOOK_ID,
      plugin_type: "report",
      subtype: "briefing",
      title: "Report",
      created_at: "2026-12-30T10:00:00.000Z",
      updated_at: "2026-12-30T10:00:00.000Z",
    };
    let status = "Running";
    const { api } = fakeApi({ listStudioArtifacts: () => ({ artifacts: [{ ...row, status }] }) });
    function Studio() {
      const { artifacts } = useStudioArtifacts({
        notebookId: NOTEBOOK_ID,
        activeSourceIds: [],
        pollMs: 10,
      });
      return <p data-testid="studio-status">{artifacts[0]?.status}</p>;
    }
    render(
      <ToastProvider>
        <SessionContext value={guest(api, quota())}>
          <Studio />
        </SessionContext>
      </ToastProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("studio-status").textContent).toBe("Running");
    });
    expect(refreshSession).not.toHaveBeenCalled();
    status = "Completed";
    await waitFor(() => {
      expect(refreshSession).toHaveBeenCalledTimes(1);
    });
  });
});
