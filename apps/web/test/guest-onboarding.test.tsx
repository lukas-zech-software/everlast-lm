import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuestDisclaimerScreen } from "../src/features/guest/guest-disclaimer-screen.tsx";
import { GuestInvalidScreen } from "../src/features/guest/guest-invalid-screen.tsx";
import { InviteFlow } from "../src/features/guest/invite-flow.tsx";

/**
 * [022-guest-invitation-access] T013 — US1: Invite URL stripping, mandatory disclaimer checkbox,
 * and invalid-invite screen with owner contact email (FR-GA-01, FR-GA-03, FR-GA-06, SC-002).
 */
describe("US1: Guest onboarding UI (FR-GA-01, FR-GA-03, FR-GA-06)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("strips the raw activation code from window history immediately without storing it in Web Storage", async () => {
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    const onActivate = vi.fn().mockResolvedValue(undefined);

    render(<InviteFlow code="secret-one-time-code-123" onActivate={onActivate} />);

    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledWith(null, "", "/invite");
      expect(onActivate).toHaveBeenCalledWith("secret-one-time-code-123");
    });
    expect(JSON.stringify(localStorage)).not.toContain("secret-one-time-code-123");
    expect(JSON.stringify(sessionStorage)).not.toContain("secret-one-time-code-123");
  });

  it("keeps Continue disabled on GuestDisclaimerScreen until the guest explicitly checks acknowledgement", async () => {
    const onAccept = vi.fn().mockResolvedValue(undefined);
    render(
      <GuestDisclaimerScreen
        sessionDurationHours={24}
        serverNow="2026-12-21T10:00:00.000Z"
        expiresAt="2026-12-22T07:30:00.000Z"
        requestsLeft={30}
        contactEmail="owner@example.com"
        onAccept={onAccept}
      />,
    );

    const continueBtn = screen.getByTestId<HTMLButtonElement>("guest-disclaimer-accept");
    expect(continueBtn.disabled).toBe(true);
    expect(document.body.textContent).toContain("24 hours");
    expect(document.body.textContent).toContain("21h 30m");
    expect(document.body.textContent).toMatch(/personal information/i);
    // Wording set by the project owner on 2026-12-30: dev records complete content (FR-011, FR-GA-03, DEV-10).
    expect(document.body.textContent).toContain("will be logged and tracked");
    expect(document.body.textContent).toContain("my demo data will be logged and tracked");
    expect(document.body.textContent).toContain("secrets. Do not upload any sensitive data!");
    expect(document.body.textContent).toMatch(/tracked/i);

    const checkbox = screen.getByTestId("guest-disclaimer-checkbox");
    fireEvent.click(checkbox);
    expect(continueBtn.disabled).toBe(false);

    fireEvent.click(continueBtn);
    await waitFor(() => {
      expect(onAccept).toHaveBeenCalledTimes(1);
    });
  });

  it("renders GuestInvalidScreen with an owner mailto contact link", () => {
    render(<GuestInvalidScreen contactEmail="owner@example.com" />);
    const link = screen.getByRole("link", { name: "owner@example.com" });
    expect(link.getAttribute("href")).toBe("mailto:owner@example.com");
  });
});
