"use client";

import type { ReactNode } from "react";
import { ToastProvider } from "../components/toast.tsx";
import { SessionProvider } from "../lib/auth/session.tsx";

/** Client providers (FR-019, FR-020): toasts and the signed-in session with its typed API client. */
export function Providers({
  apiBaseUrl,
  children,
}: {
  apiBaseUrl: string;
  children: ReactNode;
}): ReactNode {
  return (
    <ToastProvider>
      <SessionProvider apiBaseUrl={apiBaseUrl}>{children}</SessionProvider>
    </ToastProvider>
  );
}
