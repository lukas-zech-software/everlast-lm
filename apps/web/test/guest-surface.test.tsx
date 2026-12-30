import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/toast.tsx";
import { HomePage } from "../src/features/home/home-page.tsx";
import { WorkspaceHeader } from "../src/features/workspace/workspace-header.tsx";
import { SessionContext, type Session } from "../src/lib/auth/session.tsx";
import { fakeApi, notebook } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/**
 * [022-guest-invitation-access] T035 — US5: Restricted guest account surface
 * (zero SettingsMenu, zero user-profile/email/Sign-out; mounts countdown badge) (FR-GA-06, SC-006).
 */
describe("US5: Restricted guest UI surface (FR-GA-06, SC-006)", () => {
  function guestSession(api: ReturnType<typeof fakeApi>["api"]): Session {
    return {
      status: "signed-in",
      accountKind: "guest",
      user: { email: "should-never-render@internal.local", displayName: "hidden-guest" },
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
        },
        markQuotaExhausted: vi.fn(),
        markExpired: vi.fn(),
        refreshSession: vi.fn().mockResolvedValue(undefined),
      },
    };
  }

  it("hides SettingsMenu and renders GuestCountdownBadge in HomePage for guests", async () => {
    const { api } = fakeApi({
      listNotebooks: () => ({ notebooks: [], notebooks_used: 0, notebook_limit: 3 }),
    });
    render(
      <ToastProvider>
        <SessionContext value={guestSession(api)}>
          <HomePage />
        </SessionContext>
      </ToastProvider>,
    );
    await screen.findByTestId("notebook-grid");
    expect(screen.getByTestId("guest-countdown")).toBeTruthy();
    expect(screen.queryByTestId("settings-button")).toBeNull();
    expect(screen.queryByTestId("user-profile")).toBeNull();
    expect(document.body.textContent).not.toContain("should-never-render@internal.local");
  });

  it("hides SettingsMenu, user-profile, email, and Sign out in WorkspaceHeader for guests", () => {
    const { api } = fakeApi({});
    render(
      <ToastProvider>
        <SessionContext value={guestSession(api)}>
          <WorkspaceHeader
            notebook={notebook("0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e", "Guest Notebook")}
            onDelete={vi.fn()}
            onMissing={vi.fn()}
          />
        </SessionContext>
      </ToastProvider>,
    );
    expect(screen.getByTestId("guest-countdown")).toBeTruthy();
    expect(screen.queryByTestId("settings-button")).toBeNull();
    expect(screen.queryByTestId("user-profile")).toBeNull();
    expect(screen.queryByText(/sign out/i)).toBeNull();
    expect(document.body.textContent).not.toContain("should-never-render@internal.local");
  });
});
