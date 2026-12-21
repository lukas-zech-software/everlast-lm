import type { ReactNode } from "react";
import type { RuntimeConfig } from "../lib/config/runtime-config.ts";
import { Providers } from "./providers.tsx";

/** Renders the app with its runtime configuration, or a visible configuration error (FR-019, FR-023). */
export function RuntimeConfigBoundary({
  config,
  children,
}: {
  config: RuntimeConfig;
  children: ReactNode;
}): ReactNode {
  if (!config.ok) {
    return (
      <main className="config-error" data-testid="config-error" role="alert">
        <h1>Configuration error</h1>
        <p>{config.error}</p>
      </main>
    );
  }
  return (
    <Providers apiBaseUrl={config.apiBaseUrl} guestContactEmail={config.guestContactEmail}>
      {children}
    </Providers>
  );
}
