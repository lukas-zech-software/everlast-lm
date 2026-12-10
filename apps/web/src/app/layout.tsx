import { headers } from "next/headers";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { readRuntimeConfig } from "../lib/config/runtime-config.ts";
import { RuntimeConfigBoundary } from "./runtime-config-boundary.tsx";
import "./globals.css";

/**
 * Root layout (FR-017, FR-019, FR-022): rendered per request, so `API_BASE_URL` is read at request time and the
 * CSP nonce from `proxy.ts` reaches Next.js through the request headers.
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
    <html lang="en">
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
