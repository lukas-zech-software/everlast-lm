"use client";

import type { ReactNode } from "react";
import { assertNever } from "@everlast-lm/contracts";
import { GuestDisclaimerScreen } from "../features/guest/guest-disclaimer-screen.tsx";
import { GuestExpiredScreen } from "../features/guest/guest-expired-screen.tsx";
import { GuestInvalidScreen } from "../features/guest/guest-invalid-screen.tsx";
import { GuestWakeScreen } from "../features/guest/guest-wake-screen.tsx";
import { SignInScreen } from "../features/sign-in/sign-in-screen.tsx";
import { useSession } from "../lib/auth/session.tsx";
import { ErrorState } from "./error-state.tsx";

/**
 * Shows sign-in, loading, guest wake/disclaimer/expired/invalid screens, or the unavailable state,
 * and renders the workspace only when signed in (FR-024, FR-023, FR-GA-01..06).
 */
export function AppGate({ children }: { children: ReactNode }): ReactNode {
  const session = useSession();
  switch (session.status) {
    case "loading":
      return <p data-testid="loading">Loading…</p>;
    case "unavailable":
      return (
        <ErrorState
          message="The service is unavailable. Check your connection and try again."
          onRetry={session.retry}
        />
      );
    case "signed-out":
      return <SignInScreen method={session.method} authClient={session.authClient} />;
    case "guest-waking":
      return (
        <GuestWakeScreen
          message={session.message}
          contactEmail={session.contactEmail}
          onRetry={session.message ? session.retry : undefined}
        />
      );
    case "guest-disclaimer":
      return (
        <GuestDisclaimerScreen
          sessionDurationHours={session.sessionDurationHours}
          serverNow={session.serverNow}
          expiresAt={session.expiresAt}
          requestsLeft={session.requestsLeft}
          contactEmail={session.contactEmail}
          onAccept={session.acceptDisclaimer}
        />
      );
    case "guest-expired":
      return <GuestExpiredScreen contactEmail={session.contactEmail} />;
    case "guest-invalid":
      return <GuestInvalidScreen contactEmail={session.contactEmail} message={session.message} />;
    case "signed-in":
      return children;
    default:
      return assertNever(session, "Unknown session state");
  }
}
