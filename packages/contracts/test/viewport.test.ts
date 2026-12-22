import { describe, it, expect } from "vitest";
import {
  ViewportBreakpointSchema,
  WorkspaceViewStateSchema,
  getViewportBreakpoint,
  type WorkspaceViewState,
} from "../src/index.ts";

describe("Package 1.4 workspace view state (FR-UI-01)", () => {
  const validUuid1 = "11111111-1111-4111-8111-111111111111";

  describe("1. ViewportBreakpoint & getViewportBreakpoint (FR-UI-01)", () => {
    it("accepts all valid breakpoint enum values", () => {
      expect(ViewportBreakpointSchema.parse("desktop_wide")).toBe("desktop_wide");
      expect(ViewportBreakpointSchema.parse("desktop_compact")).toBe("desktop_compact");
      expect(ViewportBreakpointSchema.parse("tablet_mobile")).toBe("tablet_mobile");
    });

    it("rejects invalid breakpoint strings", () => {
      expect(() => ViewportBreakpointSchema.parse("desktop")).toThrow();
      expect(() => ViewportBreakpointSchema.parse("mobile")).toThrow();
      expect(() => ViewportBreakpointSchema.parse("")).toThrow();
    });

    it("correctly resolves viewport width to breakpoints per FR-UI-01", () => {
      // Desktop wide >= 1280px
      expect(getViewportBreakpoint(1920)).toBe("desktop_wide");
      expect(getViewportBreakpoint(1280)).toBe("desktop_wide");

      // Desktop compact 1024 - 1279px
      expect(getViewportBreakpoint(1279)).toBe("desktop_compact");
      expect(getViewportBreakpoint(1024)).toBe("desktop_compact");

      // Tablet/Mobile < 1024px
      expect(getViewportBreakpoint(1023)).toBe("tablet_mobile");
      expect(getViewportBreakpoint(768)).toBe("tablet_mobile");
      expect(getViewportBreakpoint(320)).toBe("tablet_mobile");
    });

    it("rejects invalid viewport widths (negative or non-finite)", () => {
      expect(() => getViewportBreakpoint(-1)).toThrow();
      expect(() => getViewportBreakpoint(NaN)).toThrow();
    });
  });

  describe("2. WorkspaceViewState (FR-UI-01)", () => {
    const validViewState: WorkspaceViewState = {
      active_notebook_id: validUuid1,
      active_tab: "chat",
      left_collapsed: false,
      right_collapsed: false,
      inspector_open: false,
      inspector_source_id: null,
      highlight_chunk_id: null,
    };

    it("accepts a valid workspace view state", () => {
      const parsed = WorkspaceViewStateSchema.parse(validViewState);
      expect(parsed).toEqual(validViewState);
    });

    it("applies source-defined defaults when optional fields omitted", () => {
      const parsed = WorkspaceViewStateSchema.parse({
        active_notebook_id: validUuid1,
      });
      expect(parsed.active_tab).toBe("chat");
      expect(parsed.left_collapsed).toBe(false);
      expect(parsed.right_collapsed).toBe(false);
      expect(parsed.inspector_open).toBe(false);
    });

    it("accepts all valid active tabs", () => {
      expect(
        WorkspaceViewStateSchema.parse({ ...validViewState, active_tab: "sources" }).active_tab,
      ).toBe("sources");
      expect(
        WorkspaceViewStateSchema.parse({ ...validViewState, active_tab: "chat" }).active_tab,
      ).toBe("chat");
      expect(
        WorkspaceViewStateSchema.parse({ ...validViewState, active_tab: "studio" }).active_tab,
      ).toBe("studio");
    });

    it("rejects invalid active tabs", () => {
      expect(() =>
        WorkspaceViewStateSchema.parse({ ...validViewState, active_tab: "settings" }),
      ).toThrow();
      expect(() =>
        WorkspaceViewStateSchema.parse({ ...validViewState, active_tab: "notes" }),
      ).toThrow();
    });

    it("rejects non-UUID strings for notebook, source, and chunk IDs", () => {
      expect(() =>
        WorkspaceViewStateSchema.parse({ ...validViewState, active_notebook_id: "not-a-uuid" }),
      ).toThrow();
      expect(() =>
        WorkspaceViewStateSchema.parse({ ...validViewState, inspector_source_id: "not-a-uuid" }),
      ).toThrow();
      expect(() =>
        WorkspaceViewStateSchema.parse({ ...validViewState, highlight_chunk_id: "not-a-uuid" }),
      ).toThrow();
    });

    it("rejects unknown extra properties (strict schema)", () => {
      const extra = { ...validViewState, unknown_property: "disallowed" };
      expect(() => WorkspaceViewStateSchema.parse(extra)).toThrow();
    });
  });
});
