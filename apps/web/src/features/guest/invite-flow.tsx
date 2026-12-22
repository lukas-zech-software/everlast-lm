"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { GuestWakeScreen } from "./guest-wake-screen.tsx";

/**
 * Client-side invite entry component (FR-GA-01, FR-GA-04, NFR-SEC-01):
 * Immediately strips the raw activation code from browser history via `window.history.replaceState`
 * before handing it to `onActivate` (never persisted to localStorage/sessionStorage).
 */
export function InviteFlow({
  code,
  onActivate,
}: {
  code: string | null;
  onActivate: (code: string | null) => Promise<void>;
}): ReactNode {
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/invite");
    }
    void onActivate(code);
  }, [code, onActivate]);

  return <GuestWakeScreen message="Validating your invitation link…" />;
}
