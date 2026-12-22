import { z } from "zod";

/**
 * Responsive workspace view state (Package 1.4, FR-UI-01).
 */

export const ViewportBreakpointSchema = z.enum([
  "desktop_wide",
  "desktop_compact",
  "tablet_mobile",
]);
export type ViewportBreakpoint = z.infer<typeof ViewportBreakpointSchema>;

/**
 * Resolves viewport width in pixels to standard responsive breakpoint per FR-UI-01:
 * - Desktop wide: >= 1280px (3 columns side-by-side, both side panels expanded)
 * - Desktop compact: 1024–1279px (3 columns, right Studio panel collapsed by default)
 * - Tablet/Mobile: < 1024px (tabbed navigation Sources | Chat | Studio)
 */
export function getViewportBreakpoint(width: number): ViewportBreakpoint {
  if (typeof width !== "number" || Number.isNaN(width) || width < 0 || !Number.isFinite(width)) {
    throw new Error(
      `Invalid viewport width: ${width}. Width must be a non-negative finite number.`,
    );
  }
  if (width >= 1280) {
    return "desktop_wide";
  }
  if (width >= 1024) {
    return "desktop_compact";
  }
  return "tablet_mobile";
}

export const WorkspaceViewStateSchema = z
  .object({
    active_notebook_id: z.uuid().nullable(),
    active_tab: z.enum(["sources", "chat", "studio"]).default("chat"),
    left_collapsed: z.boolean().default(false),
    right_collapsed: z.boolean().default(false),
    inspector_open: z.boolean().default(false),
    inspector_source_id: z.uuid().nullable().optional().default(null),
    highlight_chunk_id: z.uuid().nullable().optional().default(null),
  })
  .strict();
export type WorkspaceViewState = z.infer<typeof WorkspaceViewStateSchema>;
