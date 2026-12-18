import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DATA_TABLE_MISSING_MARKER, DataTableSchemaIdSchema } from "@everlast-lm/contracts";
import { DATA_TABLE_SCHEMA_OPTIONS } from "../src/features/studio/data-table-modal.tsx";
import { StudioPanel } from "../src/features/studio/studio-panel.tsx";
import { fakeApi, renderSignedIn } from "./support.tsx";
import { detail, NB, SRC_A, SRC_B, summary } from "./studio-fixtures.ts";
import { tableData } from "./studio-structure-fixtures.ts";

/**
 * [019-multimodal-analytics] T051 — ported from v4.0-legacy apps/web/test/studio-table.test.ts (FR-ST-18,
 * FR-PL-02): modal, focus prompt + schema, sortable cited/missing/conflict cells and exports in the shown order.
 */

afterEach(cleanup);

interface Call {
  body: Record<string, unknown>;
}

describe("T051 Studio data tables", () => {
  it("offers exactly the contract's schema IDs", () => {
    expect(DATA_TABLE_SCHEMA_OPTIONS.map((o) => o.value)).toEqual(DataTableSchemaIdSchema.options);
  });

  it("submits prompt and schema, renders cells and exports the sorted rows", async () => {
    const row = summary("Completed", {
      plugin_type: "data_table",
      subtype: "default",
      title: "Data table",
    });
    const { api, call } = fakeApi({
      listStudioArtifacts: () => ({ artifacts: [row] }),
      createStudioArtifact: () => ({ artifact: detail({ ...row, status: "Queued" }) }),
      getStudioArtifact: () => ({ artifact: { ...detail(row), payload_json: tableData() } }),
    });
    const fetchBlob = vi.fn((_path: string, _body?: unknown) =>
      Promise.resolve(new Blob(["x"], { type: "text/csv" })),
    );
    Object.assign(api, { fetchBlob });
    URL.createObjectURL = vi.fn(() => "blob:table");
    URL.revokeObjectURL = vi.fn();
    const onSelectCitation = vi.fn();
    renderSignedIn(
      <StudioPanel
        notebookId={NB}
        activeSourceIds={[SRC_A, SRC_B]}
        sourceTitles={{ [SRC_A]: "A.pdf" }}
        onSelectCitation={onSelectCitation}
        onConverted={() => undefined}
        pollMs={10}
      />,
      api,
    );

    fireEvent.click(screen.getByTestId("studio-tile-data_table"));
    fireEvent.change(screen.getByTestId("data-table-prompt"), {
      target: { value: "x".repeat(2001) },
    });
    expect(screen.getByTestId<HTMLButtonElement>("data-table-generate").disabled).toBe(true);
    fireEvent.change(screen.getByTestId("data-table-prompt"), {
      target: { value: "Compare pricing and SLA" },
    });
    fireEvent.change(screen.getByTestId("data-table-schema-select"), {
      target: { value: "vendor_comparison" },
    });
    fireEvent.click(screen.getByTestId("data-table-generate"));
    await waitFor(() => {
      const create = call.mock.calls.find(([n]) => n === "createStudioArtifact")?.[1] as
        Call | undefined;
      expect(create?.body).toMatchObject({
        plugin_type: "data_table",
        subtype: "default",
        active_source_ids: [SRC_A, SRC_B],
        focus_prompt: "Compare pricing and SLA",
        schema_id: "vendor_comparison",
      });
    });

    fireEvent.click(await screen.findByTestId("studio-artifact-open"));
    const viewer = await screen.findByTestId("studio-table-viewer");
    expect(screen.getAllByTestId("table-cell-conflict")).toHaveLength(1);
    expect(screen.getAllByTestId("table-conflict-value")).toHaveLength(2);
    expect(screen.getByTestId("table-cell-missing").textContent).toBe(DATA_TABLE_MISSING_MARKER);
    expect(viewer.textContent).toContain("AI-generated");
    fireEvent.click(screen.getAllByTestId("table-citation-badge")[0]!);
    expect(onSelectCitation).toHaveBeenCalledWith(
      expect.objectContaining({ source_id: SRC_A, badge_number: 1 }),
    );

    fireEvent.click(screen.getAllByTestId("table-sort-column")[0]!);
    expect(screen.getAllByTestId("table-row").map((r) => r.getAttribute("data-row-id"))).toEqual([
      "row_2",
      "row_1",
    ]);
    fireEvent.click(screen.getByTestId("table-export-csv"));
    await waitFor(() =>
      expect(fetchBlob).toHaveBeenCalledWith(
        `/api/notebooks/${NB}/studio/artifacts/${row.id}/export-table`,
        { format: "csv", ordered_row_ids: ["row_2", "row_1"] },
      ),
    );
  });
});
