import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GuestQuotaBanner } from "../src/features/guest/guest-quota-banner.tsx";
import { ChatPanel } from "../src/features/chat/chat-panel.tsx";
import { SessionContext, type Session } from "../src/lib/auth/session.tsx";
import { fakeApi } from "./support.tsx";

/**
 * [022-guest-invitation-access] T025 — US3: Guest quota-exhausted banner & AI control guard
 * while keeping existing messages readable (FR-GA-05, FR-GA-06, SC-005, SC-006).
 */
describe("US3: Guest quota exhaustion UI (FR-GA-05, FR-GA-06)", () => {
  it("renders GuestQuotaBanner with owner mailto contact link", () => {
    render(<GuestQuotaBanner contactEmail="owner@example.com" limit={null} />);
    const banner = screen.getByTestId("guest-quota-banner");
    expect(banner.textContent).toMatch(/usage limit/i);
    const link = screen.getByRole("link", { name: "owner@example.com" });
    expect(link.getAttribute("href")).toBe("mailto:owner@example.com");
  });

  it("disables chat send and renders GuestQuotaBanner when guest quota is exhausted while keeping history visible", () => {
    const { api } = fakeApi({});
    const guestSession: Session = {
      status: "signed-in",
      accountKind: "guest",
      user: { email: null, displayName: null },
      api,
      authClient: {
        init: () => Promise.resolve(null),
        signIn: () => Promise.resolve(),
        signInWithProvider: () => Promise.resolve(),
        signOut: () => Promise.resolve(),
        getToken: () => Promise.resolve("everlast_gst_v1.tok.sig"),
        subscribe: () => () => undefined,
      },
      signOut: () => Promise.resolve(),
      guest: {
        serverNow: "2026-12-21T18:00:00.000Z",
        expiresAt: "2026-12-22T18:00:00.000Z",
        sessionDurationHours: 24,
        contactEmail: "owner@example.com",
        quota: {
          requests_used: 30,
          max_requests: 30,
          tokens_used: 200_000,
          max_tokens: 200_000,
          max_output_tokens_per_call: 2_048,
          max_prompt_chars: 2_000,
          max_notebooks: 3,
          max_sources_per_notebook: 5,
          max_source_bytes: 10_000_000,
          max_source_words: 50_000,
          exhausted: true,
          requests_left: 0,
          tokens_low: true,
          exhausted_limit: "requests",
        },
        markQuotaExhausted: vi.fn(),
        markExpired: vi.fn(),
        refreshSession: vi.fn().mockResolvedValue(undefined),
      },
    };

    render(
      <SessionContext value={guestSession}>
        <ChatPanel
          messages={[
            {
              id: "m1",
              turn_id: "t1",
              role: "assistant",
              kind: "answer",
              content: "Previous grounded answer remains readable.",
              citations: [],
              code_execution_trace: null,
              created_at: "2026-12-21T18:01:00.000Z",
              unavailable_reason: null,
              feedback: null,
            },
          ]}
          activeSourceCount={1}
          readyToSend={true}
          streamingPhase={null}
          draft="Another question"
          onDraftChange={vi.fn()}
          onSend={vi.fn()}
          onSelectCitation={vi.fn()}
          fetchChart={vi.fn()}
        />
      </SessionContext>,
    );

    expect(screen.getByTestId("guest-quota-banner")).toBeTruthy();
    expect(screen.getByTestId<HTMLButtonElement>("send").disabled).toBe(true);
    expect(screen.getByText("Previous grounded answer remains readable.")).toBeTruthy();
  });
});
