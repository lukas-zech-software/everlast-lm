import { describe, expect, it } from "vitest";
import {
  AcceptGuestDisclaimerBodySchema,
  AppErrorCodeSchema,
  ENDPOINTS,
  GUEST_DEFAULT_LIMITS,
  GuestConfigResponseSchema,
  GuestRedeemBodySchema,
  GuestRedeemResponseSchema,
  GuestSessionResponseSchema,
  GuestWakeBodySchema,
  GuestWakeResponseSchema,
} from "../src/index.ts";

/**
 * [022-guest-invitation-access] T001 — Guest invitation & quota contracts (FR-GA-01..06, FR-PL-03).
 */
describe("Guest invitation & quota contracts (FR-GA-01..06)", () => {
  it("exposes owner-approved default guest limits (Q1 -> A)", () => {
    expect(GUEST_DEFAULT_LIMITS).toEqual({
      sessionDurationHours: 24,
      inviteTtlDays: 7,
      idlePauseMinutes: 30,
      maxAiRequests: 30,
      maxTotalTokens: 200_000,
      maxOutputTokensPerCall: 2_048,
      maxPromptChars: 2_000,
      maxNotebooks: 3,
      maxSourcesPerNotebook: 5,
      maxSourceBytes: 10_000_000,
      maxSourceWords: 50_000,
      disclaimerVersion: "v1",
    });
  });

  it("includes all 8 guest error codes in AppErrorCodeSchema", () => {
    for (const code of [
      "GuestInvitationInvalid",
      "GuestSessionExpired",
      "DisclaimerRequired",
      "GuestQuotaExceeded",
      "GuestPromptTooLong",
      "GuestAccountRestricted",
      "GuestRateLimited",
      // [027-fair-guest-allowance] T003 (FR-GA-05)
      "GuestFileTypeUnavailable",
    ]) {
      expect(AppErrorCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it("registers all guest endpoints in ENDPOINTS manifest", () => {
    expect(ENDPOINTS.guestConfig.path).toBe("/guest/config");
    expect(ENDPOINTS.guestConfig.public).toBe(true);
    expect(ENDPOINTS.guestWake.path).toBe("/guest/wake");
    expect(ENDPOINTS.guestWake.public).toBe(true);
    expect(ENDPOINTS.guestRedeem.path).toBe("/guest/redeem");
    expect(ENDPOINTS.guestRedeem.public).toBe(true);
    expect(ENDPOINTS.guestSession.path).toBe("/guest/session");
    expect(ENDPOINTS.guestSession.public).toBe(false);
    expect(ENDPOINTS.acceptGuestDisclaimer.path).toBe("/guest/disclaimer/accept");
    expect(ENDPOINTS.acceptGuestDisclaimer.public).toBe(false);
  });

  it("validates guest wake, redeem, session, and disclaimer schemas strictly", () => {
    expect(
      GuestConfigResponseSchema.safeParse({ enabled: true, contact_email: "a@b.com" }).success,
    ).toBe(true);
    expect(GuestWakeBodySchema.safeParse({ code: "abc123def456" }).success).toBe(true);
    expect(GuestWakeBodySchema.safeParse({}).success).toBe(true);
    expect(GuestWakeResponseSchema.safeParse({ state: "ready" }).success).toBe(true);
    expect(
      GuestWakeResponseSchema.safeParse({ state: "starting", poll_after_seconds: 4 }).success,
    ).toBe(true);
    expect(GuestRedeemBodySchema.safeParse({ code: "  " }).success).toBe(false);
    expect(
      AcceptGuestDisclaimerBodySchema.safeParse({
        acknowledged: false,
        disclaimer_version: "v1",
      }).success,
    ).toBe(false);
    expect(
      AcceptGuestDisclaimerBodySchema.safeParse({
        acknowledged: true,
        disclaimer_version: "v1",
      }).success,
    ).toBe(true);
    const quota = {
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
      // [027-fair-guest-allowance] T003: what is left, the warning and the reached limit (FR-GA-07).
      requests_left: 30,
      tokens_low: false,
      exhausted_limit: null,
    };
    const baseSession = {
      server_now: "2026-12-21T18:50:00.000Z",
      expires_at: "2026-12-22T18:50:00.000Z",
      session_duration_hours: 24,
      disclaimer_accepted: false,
      disclaimer_accepted_at: null,
      disclaimer_version: "v1",
      contact_email: "owner@example.com",
      quota,
    };
    expect(GuestSessionResponseSchema.safeParse(baseSession).success).toBe(true);
    for (const invalid of [
      { requests_left: -1 },
      { requests_left: undefined },
      { tokens_low: undefined },
      { exhausted_limit: "money" },
    ]) {
      expect(
        GuestSessionResponseSchema.safeParse({ ...baseSession, quota: { ...quota, ...invalid } })
          .success,
      ).toBe(false);
    }
    expect(
      GuestRedeemResponseSchema.safeParse({
        ...baseSession,
        session_token: "everlast_gst_v1.payload.sig",
      }).success,
    ).toBe(true);
  });
});
