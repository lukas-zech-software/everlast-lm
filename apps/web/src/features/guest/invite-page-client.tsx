"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppGate } from "../../components/app-gate.tsx";
import { useGuestActions, useSession } from "../../lib/auth/session.tsx";
import { InviteFlow } from "./invite-flow.tsx";

/**
 * Coordinates `/invite/[[...code]]` activation with `SessionProvider` and redirects to `/`
 * once the guest completes disclaimer acceptance and enters the workspace (FR-GA-01, FR-GA-03).
 */
export function InvitePageClient({ code }: { code: string | null }): ReactNode {
  const session = useSession();
  const { activateInvite } = useGuestActions();
  const router = useRouter();

  useEffect(() => {
    if (session.status === "signed-in") {
      router.replace("/");
    }
  }, [session.status, router]);

  if (
    session.status === "guest-waking" ||
    session.status === "guest-disclaimer" ||
    session.status === "guest-expired" ||
    session.status === "guest-invalid" ||
    session.status === "signed-in"
  ) {
    return (
      <AppGate>
        <p data-testid="loading">Opening workspace…</p>
      </AppGate>
    );
  }

  return <InviteFlow code={code} onActivate={activateInvite} />;
}
