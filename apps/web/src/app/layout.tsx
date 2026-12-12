import { headers } from "next/headers";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { readRuntimeConfig } from "../lib/config/runtime-config.ts";
import { THEME_SCRIPT } from "../features/preferences/theme.ts";
import { RuntimeConfigBoundary } from "./runtime-config-boundary.tsx";
import "./globals.css";

/**
 * Root layout (FR-017, FR-019, FR-022): rendered per request, so `API_BASE_URL` is read at request time and the
 * CSP nonce from `proxy.ts` reaches Next.js through the request headers and the inline theme script (FR-UI-02).
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Everlast LM" };

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}): Promise<ReactNode> {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* FR-UI-02: applies the stored theme before the first paint (nonce for the strict CSP, FR-022). */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body data-nonce={nonce === undefined ? undefined : "present"}>
        <RuntimeConfigBoundary
          config={readRuntimeConfig({ API_BASE_URL: process.env.API_BASE_URL })}
        >
          {children}
        </RuntimeConfigBoundary>
      </body>
    </html>
  );
}
