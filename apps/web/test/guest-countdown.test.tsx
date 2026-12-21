import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuestCountdownBadge } from "../src/features/guest/guest-countdown-badge.tsx";
import { GuestExpiredScreen } from "../src/features/guest/guest-expired-screen.tsx";

/**
 * [022-guest-invitation-access] T031 — US4: Guest countdown badge ticks, low-time warning (< 60m),
 * automatic expiry callback at 0, and GuestExpiredScreen contact email (FR-GA-02, FR-GA-06, SC-006).
 */
describe("US4: Guest countdown & expired screen (FR-GA-02, FR-GA-06)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T18:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("displays remaining time using server clock offset, marks warning under 60 min, and fires onExpired at 0", () => {
    const onExpired = vi.fn();
    render(
      <GuestCountdownBadge
        serverNow="2026-12-21T18:00:00.000Z"
        expiresAt="2026-12-21T18:02:00.000Z"
        onExpired={onExpired}
      />,
    );

    const badge = screen.getByTestId("guest-countdown");
    expect(badge.getAttribute("data-warning")).toBe("true");
    expect(badge.textContent).toMatch(/2m|1m 59s/);

    act(() => {
      vi.advanceTimersByTime(121_000);
    });
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it("renders GuestExpiredScreen with owner mailto contact link", () => {
    render(<GuestExpiredScreen contactEmail="owner@example.com" />);
    expect(screen.getByTestId("guest-expired-screen")).toBeTruthy();
    const link = screen.getByRole("link", { name: "owner@example.com" });
    expect(link.getAttribute("href")).toBe("mailto:owner@example.com");
  });
});
