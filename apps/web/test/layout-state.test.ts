import { beforeEach, describe, expect, it } from "vitest";
import {
  LAYOUT_STORAGE_KEY,
  initialLayout,
  layoutModeFor,
  saveLayoutPreference,
} from "../src/features/workspace/layout-state.ts";

/** specs/016 T082 — workspace layout state (FR-048, FR-UI-01). */

beforeEach(() => {
  localStorage.clear();
});

describe("FR-048: defaults by viewport width", () => {
  it("uses tabs below 1024 px with Chat selected", () => {
    expect(layoutModeFor(1023)).toBe("tabs");
    expect(initialLayout(1023)).toMatchObject({ mode: "tabs", tab: "chat" });
  });

  it("collapses Studio between 1024 and 1279 px", () => {
    for (const width of [1024, 1279]) {
      expect(initialLayout(width)).toMatchObject({
        mode: "columns",
        leftCollapsed: false,
        rightCollapsed: true,
      });
    }
  });

  it("opens both side panels from 1280 px", () => {
    expect(initialLayout(1280)).toMatchObject({
      mode: "columns",
      leftCollapsed: false,
      rightCollapsed: false,
    });
  });
});

describe("FR-048: stored preference", () => {
  it("overrides the column defaults", () => {
    saveLayoutPreference({ leftCollapsed: true, rightCollapsed: false });
    expect(JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY) ?? "")).toEqual({
      left_collapsed: true,
      right_collapsed: false,
    });
    expect(initialLayout(1100)).toMatchObject({ leftCollapsed: true, rightCollapsed: false });
    expect(initialLayout(1440)).toMatchObject({ leftCollapsed: true, rightCollapsed: false });
  });

  it("falls back to defaults for invalid stored JSON", () => {
    localStorage.setItem(LAYOUT_STORAGE_KEY, "{not json");
    expect(initialLayout(1440)).toMatchObject({ leftCollapsed: false, rightCollapsed: false });
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ left_collapsed: "yes" }));
    expect(initialLayout(1100)).toMatchObject({ leftCollapsed: false, rightCollapsed: true });
  });
});
