import { render, screen } from "@testing-library/react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readRuntimeConfig } from "../src/lib/config/runtime-config.ts";
import { RuntimeConfigBoundary } from "../src/app/runtime-config-boundary.tsx";

vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ "x-nonce": "abc" })),
}));

/** specs/016 T039 — the backend URL is runtime configuration, read per request (FR-019, SC-005). */

afterEach(() => {
  vi.unstubAllEnvs();
});

function findConfig(node: ReactNode): unknown {
  if (!isValidElement(node)) return undefined;
  const props = (node as ReactElement<Record<string, unknown>>).props;
  if ("config" in props) return props.config;
  const children = props.children as ReactNode;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findConfig(child as ReactNode);
    if (found !== undefined) return found;
  }
  return undefined;
}

describe("FR-019: API_BASE_URL", () => {
  it("is read at request time: two renders with different values differ", async () => {
    const { default: RootLayout } = await import("../src/app/layout.tsx");
    vi.stubEnv("API_BASE_URL", "http://backend-a.test:8080");
    const first = findConfig(await RootLayout({ children: null }));
    vi.stubEnv("API_BASE_URL", "http://backend-b.test:9090");
    const second = findConfig(await RootLayout({ children: null }));
    expect(first).toEqual({ ok: true, apiBaseUrl: "http://backend-a.test:8080" });
    expect(second).toEqual({ ok: true, apiBaseUrl: "http://backend-b.test:9090" });
  });

  it("rejects a missing or non-absolute URL", () => {
    expect(readRuntimeConfig({})).toMatchObject({ ok: false });
    expect(readRuntimeConfig({ API_BASE_URL: "/api" })).toMatchObject({ ok: false });
    expect(readRuntimeConfig({ API_BASE_URL: "ftp://x.test" })).toMatchObject({ ok: false });
  });

  it("shows a visible configuration error instead of the app", () => {
    render(
      <RuntimeConfigBoundary config={readRuntimeConfig({ API_BASE_URL: "nope" })}>
        <p>app</p>
      </RuntimeConfigBoundary>,
    );
    expect(screen.getByTestId("config-error").textContent).toMatch(/API_BASE_URL/);
    expect(screen.queryByText("app")).toBeNull();
  });
});
