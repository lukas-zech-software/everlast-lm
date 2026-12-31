import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppGate } from "../src/components/app-gate.tsx";
import { GuestWakeScreen } from "../src/features/guest/guest-wake-screen.tsx";
import { SessionProvider, useGuestActions } from "../src/lib/auth/session.tsx";

/**
 * [022-guest-invitation-access] T018 — US2: Guest wake polling (`202 starting` -> `200 ready`)
 * and automatic re-wake on `503 environment_state: "paused"` (FR-GA-04, FR-GA-06, SC-004).
 */
describe("US2: Guest wake screen & polling (FR-GA-04, SC-004)", () => {
  const BASE = "http://backend.test";

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function TriggerInvite({ code }: { code: string }) {
    const { activateInvite } = useGuestActions();
    return (
      <button type="button" data-testid="go" onClick={() => void activateInvite(code)}>
        Go
      </button>
    );
  }

  it("names a waiting time that matches the measured starts (T055, FR-018)", () => {
    render(<GuestWakeScreen />);
    expect(screen.getByTestId("guest-wake-screen").textContent).toContain(
      "This usually takes about 4 minutes.",
    );
  });

  const wakeExplanation =
    "The delay is a known limitation of on-demand starts and stops on Google Cloud’s low-cost Cloud SQL tier. Avoiding it would require paying for continuous database availability.";

  it("explains the Cloud SQL startup delay below the estimate (T056, FR-GA-04)", () => {
    render(<GuestWakeScreen />);
    const estimate = screen.getByText(/This usually takes about 4 minutes\./);
    expect(estimate.nextElementSibling).toBe(screen.getByText(wakeExplanation));
  });

  it.each(["Validating your invitation link…", "The database failed to start."])(
    "omits the startup explanation for the custom message %s (T056, FR-GA-04)",
    (message) => {
      render(<GuestWakeScreen message={message} />);
      expect(screen.queryByText(wakeExplanation)).toBeNull();
    },
  );

  it("shows GuestWakeScreen while polling 202 starting and transitions to disclaimer once 200 ready + redeem", async () => {
    let wakeCalls = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith("/auth/config")) {
        return Promise.resolve(
          new Response(JSON.stringify({ method: { kind: "local" } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/guest/config")) {
        return Promise.resolve(
          new Response(JSON.stringify({ enabled: true, contact_email: "owner@example.com" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/guest/wake")) {
        wakeCalls += 1;
        if (wakeCalls === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ state: "starting", poll_after_seconds: 1 }), {
              status: 202,
              headers: { "content-type": "application/json" },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ state: "ready" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      if (url.endsWith("/guest/redeem")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              session_token: "everlast_gst_v1.eyJ2IjoxfQ.sig",
              server_now: "2026-12-21T18:00:00.000Z",
              expires_at: "2026-12-22T18:00:00.000Z",
              session_duration_hours: 24,
              disclaimer_accepted: false,
              disclaimer_accepted_at: null,
              disclaimer_version: "v1",
              contact_email: "owner@example.com",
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
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SessionProvider apiBaseUrl={BASE} wakePollMsOverride={10}>
        <TriggerInvite code="valid-wake-code" />
        <AppGate>
          <p data-testid="workspace">Workspace</p>
        </AppGate>
      </SessionProvider>,
    );

    const btn = await screen.findByTestId("go");
    btn.click();

    await screen.findByTestId("guest-wake-screen");
    await waitFor(() => {
      expect(screen.getByTestId("guest-disclaimer-screen")).toBeTruthy();
    });
    expect(wakeCalls).toBe(2);
  });
});
