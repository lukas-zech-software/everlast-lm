import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { WorkspaceShell } from "../src/features/workspace/workspace-shell.tsx";

/** specs/016 T083 — the empty three-panel workspace shell (FR-047, FR-048, FR-UI-01). */

function setWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
}

beforeEach(() => {
  localStorage.clear();
});

describe("FR-047: panels and empty states", () => {
  it("renders Sources, Chat and Studio with empty states at 1440 px", () => {
    setWidth(1440);
    render(<WorkspaceShell />);
    for (const id of ["panel-sources", "panel-chat", "panel-studio"]) {
      expect(screen.getByTestId(id).textContent.length).toBeGreaterThan(0);
    }
    // US4/AC1 (specs/016 T102): the Studio panel's empty state.
    expect(screen.getByTestId("panel-studio").textContent).toContain(
      "Notes and Studio tools will appear here",
    );
    expect(screen.getByTestId("workspace").getAttribute("data-layout")).toBe("columns");
    expect(screen.queryByTestId("workspace-tabs")).toBeNull();
  });
});

describe("FR-048: independent collapse with persistence", () => {
  it("collapses and expands each side independently", () => {
    setWidth(1440);
    render(<WorkspaceShell />);
    const workspace = screen.getByTestId("workspace");
    fireEvent.click(screen.getByTestId("collapse-left"));
    expect(workspace.hasAttribute("data-left-collapsed")).toBe(true);
    expect(workspace.hasAttribute("data-right-collapsed")).toBe(false);
    fireEvent.click(screen.getByTestId("collapse-right"));
    expect(workspace.hasAttribute("data-right-collapsed")).toBe(true);
    fireEvent.click(screen.getByTestId("expand-left"));
    expect(workspace.hasAttribute("data-left-collapsed")).toBe(false);
    expect(JSON.parse(localStorage.getItem("everlast.layout") ?? "")).toEqual({
      left_collapsed: false,
      right_collapsed: true,
    });
    fireEvent.click(screen.getByTestId("expand-right"));
    expect(workspace.hasAttribute("data-right-collapsed")).toBe(false);
  });

  it("declares a panel transition of at most 200 ms", () => {
    const css = readFileSync(
      resolve(process.cwd(), "apps/web/src/features/workspace/workspace-shell.module.css"),
      "utf8",
    );
    const durations = [...css.matchAll(/transition:[^;]*?(\d+)ms/g)].map((m) => Number(m[1]));
    expect(durations.length).toBeGreaterThan(0);
    expect(Math.max(...durations)).toBeLessThanOrEqual(200);
  });
});

describe("FR-048: tabs below 1024 px", () => {
  it("shows tabs with Chat selected and switches panels", () => {
    setWidth(800);
    render(<WorkspaceShell />);
    expect(screen.getByTestId("workspace").getAttribute("data-layout")).toBe("tabs");
    expect(screen.getByTestId("tab-chat").getAttribute("aria-selected")).toBe("true");
    // Inactive tabs stay mounted but hidden, so chat scroll, search and draft survive a tab switch (FR-UI-01).
    expect(screen.getByTestId("panel-chat").getAttribute("aria-hidden")).toBeNull();
    expect(screen.getByTestId("panel-sources").getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(screen.getByTestId("tab-sources"));
    expect(screen.getByTestId("panel-sources").getAttribute("aria-hidden")).toBeNull();
    expect(screen.getByTestId("panel-chat").getAttribute("aria-hidden")).toBe("true");
  });
});
