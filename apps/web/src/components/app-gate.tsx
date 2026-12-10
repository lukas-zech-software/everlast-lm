"use client";

import type { ReactNode } from "react";
import { assertNever } from "@everlast-lm/contracts";
import { SignInScreen } from "../features/sign-in/sign-in-screen.tsx";
import { useSession } from "../lib/auth/session.tsx";
import { ErrorState } from "./error-state.tsx";

/**
 * Shows sign-in, loading or the unavailable state, and the page only when signed in (FR-024, FR-023). Pages are
 * server components, so the signed-in view is passed as rendered children and reads the session itself.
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
    case "signed-in":
      return children;
    default:
      return assertNever(session, "Unknown session state");
  }
}
