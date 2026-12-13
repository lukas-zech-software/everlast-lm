import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StudioJobStatusSchema, type StudioJobStatus } from "@everlast-lm/contracts";
import { ArtifactList } from "../src/features/studio/artifact-list.tsx";
import { ArtifactStatusBadge } from "../src/features/studio/artifact-status-badge.tsx";
import { summary } from "./studio-fixtures.ts";

/**
 * [018-curation-text-studio] T050 — ported from v4.0-legacy apps/web/test/studio-artifact-list.test.ts (FR-ST-10,
 * C-03): the status badge covers every lifecycle state (exhaustive `assertNever`, proof P9), Queued/Running rows
 * read "Generating <title>...", Failed rows carry their explanation and report rows offer no cancel action.
 */

const LABELS: Record<StudioJobStatus, string> = {
  Queued: "Queued",
  Running: "Generating",
  Completed: "Ready",
  Failed: "Failed",
  Cancelled: "Cancelled",
};

describe("artifact-status-badge (C-03)", () => {
  it("labels every lifecycle status", () => {
    for (const status of StudioJobStatusSchema.options) {
      const { unmount } = render(<ArtifactStatusBadge status={status} />);
      expect(screen.getByTestId("artifact-status-badge").textContent).toBe(LABELS[status]);
      expect(screen.getByTestId("artifact-status-badge").dataset.status).toBe(status);
      unmount();
    }
  });
});

describe("artifact list rows (FR-ST-10)", () => {
  it("labels Queued/Running rows 'Generating <title>...' and Failed rows with the explanation", () => {
    const rows = [
      summary("Queued", { title: "Briefing doc" }),
      summary("Running", { title: "FAQ" }),
      summary("Completed", { title: "Timeline" }),
      summary("Failed", { title: "Study guide" }),
    ];
    render(
      <ArtifactList
        artifacts={rows}
        canRetry
        onOpen={vi.fn()}
        onRetry={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const items = screen.getAllByTestId("studio-artifact");
    expect(items).toHaveLength(4);
    expect(items[0]!.textContent).toContain("Generating Briefing doc...");
    expect(items[1]!.textContent).toContain("Generating FAQ...");
    expect(items[2]!.textContent).toContain("Timeline");
    expect(items[3]!.textContent).toContain("The selected sources do not support it.");
    expect(screen.queryByText(/cancel/i)).toBeNull();
    expect(screen.getAllByTestId("studio-artifact-open")).toHaveLength(1);
    expect(screen.getAllByTestId("report-retry")).toHaveLength(1);
  });
});
