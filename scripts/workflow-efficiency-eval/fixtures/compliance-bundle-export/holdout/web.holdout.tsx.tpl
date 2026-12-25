import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { EndpointName } from "@everlast-lm/contracts";
import { ComplianceExportButton } from "../src/features/sources/compliance-export-button.tsx";
import { fakeApi, renderSignedIn } from "./support.tsx";

/**
 * Author-blind holdout verification for FR-WM-09 frontend behavior:
 * Verifies empty-scope button disabling (CC-03), typed ENDPOINTS.exportComplianceBundle call,
 * and summary rendering without raw fetch usage.
 */

const NOTEBOOK_ID = "01900000-0000-7000-8000-000000000001";
const S1 = "01900000-0000-7000-8000-000000000011";
const S2 = "01900000-0000-7000-8000-000000000012";

describe("Holdout FR-WM-09: ComplianceExportButton", () => {
  it("disables export on empty scope and invokes exportComplianceBundle with explicit Ready IDs", async () => {
    const handlers = {
      exportComplianceBundle: (opts: Record<string, unknown>) => ({
        bundle: {
          schema_version: "1.0",
          notebook_id: (opts.params as { notebookId: string }).notebookId,
          notebook_title: "Audit Notebook",
          generated_at: "2026-12-25T10:00:00.000Z",
          archive_bucket: "proj-everlast-dev-compliance-archive",
          retention_days: 30,
          scoped_sources: [
            {
              source_id: S1,
              revision: 1,
              title: "Alpha.pdf",
              media_type: "application/pdf",
              word_count: 120,
              chunk_count: 2,
            },
            {
              source_id: S2,
              revision: 1,
              title: "Beta.md",
              media_type: "text/markdown",
              word_count: 30,
              chunk_count: 1,
            },
          ],
          totals: {
            source_count: 2,
            total_words: 150,
            total_chunks: 3,
          },
        },
      }),
    } as unknown as Partial<Record<EndpointName, (options: Record<string, unknown>) => unknown>>;

    const { api, call } = fakeApi(handlers);
    const view = renderSignedIn(
      <ComplianceExportButton notebookId={NOTEBOOK_ID} activeSourceIds={[]} />,
      api,
    );

    const button = screen.getByTestId("export-compliance-bundle") as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    view.rerenderSignedIn(
      <ComplianceExportButton notebookId={NOTEBOOK_ID} activeSourceIds={[S1, S2]} />,
    );
    expect((screen.getByTestId("export-compliance-bundle") as HTMLButtonElement).disabled).toBe(
      false,
    );

    fireEvent.click(screen.getByTestId("export-compliance-bundle"));

    await waitFor(() => {
      expect(call).toHaveBeenCalledWith("exportComplianceBundle", {
        params: { notebookId: NOTEBOOK_ID },
        body: { active_source_ids: [S1, S2] },
      });
    });

    await waitFor(() => {
      const summary = screen.getByTestId("compliance-bundle-summary");
      expect(summary.textContent).toContain("2");
      expect(summary.textContent).toContain("150");
    });
  });
});
