import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import { StudioPanel } from "../src/features/studio/studio-panel.tsx";
import { ApiError } from "../src/lib/api/errors.ts";
import { fakeApi, renderSignedIn, type Handler } from "./support.tsx";
import { detail, NB, SRC_A, SRC_B, summary } from "./studio-fixtures.ts";
import { tree120 } from "./studio-structure-fixtures.ts";

/**
 * [019-multimodal-analytics] T041 — ported from v4.0-legacy apps/web/test/studio-mindmap.test.ts (FR-ST-08/09,
 * C-02, C-03): tile gating, create body, cancel on active mindmaps only, depth-2 viewer, unavailable state,
 * drilldown into the chat and the source-selection prompt.
 */

afterEach(cleanup);

interface Call {
  params: Record<string, string>;
  body: Record<string, unknown>;
}

const lastCall = (call: { mock: { calls: unknown[][] } }, name: string) =>
  call.mock.calls.filter(([n]) => n === name).at(-1)?.[1] as Call | undefined;

const mindmap = (status: "Running" | "Completed") =>
  summary(status, { plugin_type: "mindmap", subtype: "default", title: "Project Vortex" });

function renderPanel(
  handlers: Record<string, Handler>,
  props: Partial<Parameters<typeof StudioPanel>[0]> = {},
) {
  const { api, call } = fakeApi({ listStudioArtifacts: () => ({ artifacts: [] }), ...handlers });
  const onChatMessages = vi.fn();
  renderSignedIn(
    <StudioPanel
      notebookId={NB}
      activeSourceIds={[SRC_A, SRC_B]}
      sourceTitles={{ [SRC_A]: "A.pdf", [SRC_B]: "B.pdf" }}
      onSelectCitation={() => undefined}
      onConverted={() => undefined}
      onChatMessages={onChatMessages}
      pollMs={10_000}
      {...props}
    />,
    api,
  );
  return { call, onChatMessages };
}

const completed = (row: StudioArtifactSummaryDto, extra: Record<string, unknown> = {}) => ({
  listStudioArtifacts: () => ({ artifacts: [row] }),
  getStudioArtifact: () => ({
    artifact: { ...detail(row), payload_json: tree120() },
    ...extra,
  }),
});

async function openFirst() {
  fireEvent.click(await screen.findByTestId("studio-artifact-open"));
}

describe("T041 Studio mindmaps", () => {
  it("disables the tile without a selection; creates a default mindmap over the selection", async () => {
    renderPanel({}, { activeSourceIds: [] });
    expect((await screen.findByTestId<HTMLButtonElement>("studio-tile-mindmap")).disabled).toBe(
      true,
    );
    cleanup();
    const { call } = renderPanel({
      createStudioArtifact: () => ({ artifact: detail(mindmap("Running")) }),
    });
    fireEvent.click(screen.getByTestId("studio-tile-mindmap"));
    await waitFor(() =>
      expect(lastCall(call, "createStudioArtifact")?.body).toMatchObject({
        plugin_type: "mindmap",
        subtype: "default",
        active_source_ids: [SRC_A, SRC_B],
      }),
    );
  });

  it("creates a mindmap once for an overview request across Studio remounts", async () => {
    const props = {
      mindmapRequest: 1,
      claimMindmapRequest: vi.fn().mockReturnValueOnce(true).mockReturnValue(false),
    };
    const handlers = { createStudioArtifact: () => ({ artifact: detail(mindmap("Running")) }) };
    const { call } = renderPanel(handlers, props);
    await waitFor(() => expect(lastCall(call, "createStudioArtifact")).toBeDefined());
    cleanup();
    const remount = renderPanel(handlers, props);
    await waitFor(() => expect(props.claimMindmapRequest).toHaveBeenCalledTimes(2));
    expect(lastCall(remount.call, "createStudioArtifact")).toBeUndefined();
  });

  it("offers Cancel for an active mindmap, not for a report", async () => {
    const map = mindmap("Running");
    const report = summary("Running");
    const { call } = renderPanel({
      listStudioArtifacts: () => ({ artifacts: [map, report] }),
      cancelStudioArtifact: () => ({ artifact: detail({ ...map, status: "Cancelled" }) }),
    });
    const rows = await screen.findAllByTestId("studio-artifact");
    expect(within(rows[1]!).queryByTestId("studio-cancel")).toBeNull();
    fireEvent.click(within(rows[0]!).getByTestId("studio-cancel"));
    await waitFor(() =>
      expect(lastCall(call, "cancelStudioArtifact")?.params.artifactId).toBe(map.id),
    );
    await screen.findByTestId("studio-retry");
  });

  it("opens a completed mindmap at depth 2 and sends a node drilldown to the chat", async () => {
    const messages = [{ id: "m1" }];
    const { call, onChatMessages } = renderPanel({
      ...completed(mindmap("Completed")),
      mindmapDrilldown: () => ({
        prompt: "p",
        node_id: "branch_1",
        node_label: "Primary Branch 1",
        parent_label: "Enterprise System Map",
        messages,
      }),
    });
    await openFirst();
    expect(await screen.findAllByTestId("mindmap-node")).toHaveLength(36);
    expect(screen.getByTestId("studio-ai-generated-badge").textContent).toContain("AI-generated");
    expect(screen.queryByTestId("report-convert-to-source")).toBeNull();
    fireEvent.click(screen.getAllByTestId("mindmap-node-body")[0]!);
    await waitFor(() => expect(onChatMessages).toHaveBeenCalledWith(messages));
    expect(lastCall(call, "mindmapDrilldown")?.body).toMatchObject({
      active_source_ids: [SRC_A, SRC_B],
    });
  });

  it("asks to select the supporting sources when the drilldown is refused", async () => {
    renderPanel({
      ...completed(mindmap("Completed")),
      mindmapDrilldown: () => {
        throw new ApiError(
          409,
          "StudioDrilldownUnsupported",
          "Select all supporting sources.",
          "req-1",
        );
      },
    });
    await openFirst();
    fireEvent.click((await screen.findAllByTestId("mindmap-node-body"))[0]!);
    expect((await screen.findByTestId("select-sources-prompt")).textContent).toContain("Select");
  });

  it("shows the unavailable state when a captured source is gone", async () => {
    const row = mindmap("Completed");
    renderPanel({
      listStudioArtifacts: () => ({ artifacts: [row] }),
      getStudioArtifact: () => ({
        artifact: { ...detail(row), payload_json: null },
        unavailable: { code: "SourceChanged", message: "A source used here was deleted." },
      }),
    });
    await openFirst();
    expect((await screen.findByTestId("studio-artifact-unavailable")).textContent).toContain(
      "deleted",
    );
    expect(screen.queryByTestId("studio-mindmap-viewer")).toBeNull();
  });
});
