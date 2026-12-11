import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import { StudioPanel } from "../src/features/studio/studio-panel.tsx";
import { fakeApi, renderSignedIn, type Handler } from "./support.tsx";
import { COMPLETED_PAYLOAD, detail, NB, SRC_A, SRC_B, summary } from "./studio-fixtures.ts";

/**
 * [018-curation-text-studio] T050 — ported from v4.0-legacy apps/web/test/studio-panel.test.ts (FR-ST-10, C-02):
 * report tiles disabled with an empty selection, a submitted template lists a "Generating <title>..." row that is
 * polled until it settles, Failed rows explain and retry with the current selection, and the report viewer renders
 * escaped Markdown with citation badges plus Copy, Delete (confirmation) and Convert to source. Ported changes
 * (DEV-08): React components over the typed client; the Create-report modal and suggestions follow in US6.
 */

const TEMPLATES = ["briefing_doc", "study_guide", "faq", "timeline"] as const;

interface Call {
  params: Record<string, string>;
  body: Record<string, unknown>;
}

/** The options of the last call to `name`, typed for field assertions. */
function lastCall(call: { mock: { calls: unknown[][] } }, name: string): Call | undefined {
  const calls = call.mock.calls.filter(([n]) => n === name);
  return calls.at(-1)?.[1] as Call | undefined;
}

afterEach(() => {
  vi.useRealTimers();
});

function renderPanel(
  handlers: Record<string, Handler>,
  props: Partial<Parameters<typeof StudioPanel>[0]> = {},
) {
  const { api, call } = fakeApi(handlers);
  const onSelectCitation = vi.fn();
  const onConverted = vi.fn();
  const utils = renderSignedIn(
    <StudioPanel
      notebookId={NB}
      activeSourceIds={[SRC_A, SRC_B]}
      sourceTitles={{ [SRC_A]: "Treaties.pdf", [SRC_B]: "Quotes.pdf" }}
      onSelectCitation={onSelectCitation}
      onConverted={onConverted}
      pollMs={10}
      {...props}
    />,
    api,
  );
  return { call, onSelectCitation, onConverted, ...utils };
}

describe("FR-ST-10: report tiles", () => {
  it("with an empty selection every template tile is disabled and nothing is sent", async () => {
    const { call } = renderPanel(
      { listStudioArtifacts: () => ({ artifacts: [] }) },
      {
        activeSourceIds: [],
      },
    );
    for (const subtype of TEMPLATES) {
      const tile = await screen.findByTestId(`report-${subtype}`);
      expect(tile).toHaveProperty("disabled", true);
      fireEvent.click(tile);
    }
    expect(call.mock.calls.filter(([name]) => name === "createStudioArtifact")).toEqual([]);
  });

  it("a template sends its subtype with the current selection and lists a generating row until Completed", async () => {
    const rows: StudioArtifactSummaryDto[] = [];
    let reads = 0;
    const { call } = renderPanel({
      listStudioArtifacts: () => {
        reads += 1;
        if (reads > 3 && rows[0]) rows[0] = { ...rows[0], status: "Completed" };
        return { artifacts: rows };
      },
      createStudioArtifact: (options) => {
        const row = summary("Queued");
        rows.push(row);
        expect((options as { body: { subtype: string } }).body.subtype).toBe("briefing_doc");
        return { artifact: detail(row) };
      },
    });
    fireEvent.click(await screen.findByTestId("report-briefing_doc"));
    const created = lastCall(call, "createStudioArtifact");
    expect(created?.params).toEqual({ notebookId: NB });
    expect(created?.body).toMatchObject({
      plugin_type: "report",
      subtype: "briefing_doc",
      active_source_ids: [SRC_A, SRC_B],
    });
    expect(typeof created?.body.request_id).toBe("string");
    expect(await screen.findByText("Generating Briefing doc...")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Generating Briefing doc...")).toBeNull());
    expect(screen.getByTestId("artifact-status-badge").textContent).toBe("Ready");
  });
});

describe("FR-ST-10, C-03: failed rows and retry", () => {
  it("shows the failure explanation and Retry sends the current selection", async () => {
    const failed = summary("Failed");
    const { call } = renderPanel({
      listStudioArtifacts: () => ({ artifacts: [failed] }),
      retryStudioArtifact: () => ({ artifact: detail(summary("Queued", { attempt: 2 })) }),
    });
    expect(await screen.findByText("The selected sources do not support it.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("report-retry"));
    await waitFor(() => expect(lastCall(call, "retryStudioArtifact")).toBeDefined());
    const retried = lastCall(call, "retryStudioArtifact");
    expect(retried?.params).toEqual({ notebookId: NB, artifactId: failed.id });
    expect(retried?.body.active_source_ids).toEqual([SRC_A, SRC_B]);
  });

  it("Retry is disabled while the selection is empty", async () => {
    renderPanel(
      { listStudioArtifacts: () => ({ artifacts: [summary("Failed")] }) },
      { activeSourceIds: [] },
    );
    expect(await screen.findByTestId("report-retry")).toHaveProperty("disabled", true);
  });
});

describe("FR-ST-10: report viewer", () => {
  async function openViewer(handlers: Record<string, Handler> = {}) {
    const done = summary("Completed");
    const rendered = renderPanel({
      listStudioArtifacts: () => ({ artifacts: [done] }),
      getStudioArtifact: () => ({ artifact: detail(done) }),
      ...handlers,
    });
    fireEvent.click(await screen.findByTestId("studio-artifact-open"));
    const viewer = await screen.findByTestId("report-viewer");
    return { done, viewer, ...rendered };
  }

  it("renders headings and escaped Markdown with badges that open the Source Inspector", async () => {
    const { viewer, onSelectCitation } = await openViewer();
    expect(within(viewer).getByRole("heading", { name: "Executive summary" })).toBeTruthy();
    expect(viewer.textContent).toContain("<script>alert(1)</script>");
    expect(viewer.querySelector("script")).toBeNull();
    const badges = within(viewer).getAllByTestId("citation-badge");
    expect(badges).toHaveLength(2);
    fireEvent.click(badges[0]!);
    expect(onSelectCitation).toHaveBeenCalledWith(
      expect.objectContaining({ badge_number: 1, source_id: SRC_A, source_title: "Treaties.pdf" }),
    );
  });

  it("Copy writes the report Markdown to the clipboard and confirms", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await openViewer();
    await act(async () => {
      fireEvent.click(screen.getByTestId("report-copy"));
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(COMPLETED_PAYLOAD.content_md);
    expect(await screen.findByText("Copied to clipboard")).toBeTruthy();
  });

  it("Delete asks for confirmation: cancel keeps the report, confirm deletes it", async () => {
    const { call, done } = await openViewer({ deleteStudioArtifact: () => undefined });
    fireEvent.click(screen.getByTestId("report-delete"));
    fireEvent.click(within(screen.getByTestId("confirm-dialog")).getByText("Cancel"));
    expect(call.mock.calls.filter(([name]) => name === "deleteStudioArtifact")).toEqual([]);
    fireEvent.click(screen.getByTestId("report-delete"));
    fireEvent.click(within(screen.getByTestId("confirm-dialog")).getByText("Delete"));
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith("deleteStudioArtifact", {
        params: { notebookId: NB, artifactId: done.id },
      }),
    );
    await waitFor(() => expect(screen.queryByTestId("report-viewer")).toBeNull());
  });

  it("Convert to source hands the new source to the workspace selection", async () => {
    const source = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Briefing doc" };
    const { onConverted, done, call } = await openViewer({
      convertArtifactToSource: () => ({ note: {}, source }),
    });
    fireEvent.click(screen.getByTestId("report-convert-to-source"));
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith(source));
    const converted = lastCall(call, "convertArtifactToSource");
    expect(converted?.params).toEqual({ notebookId: NB, artifactId: done.id });
    expect(Object.keys(converted?.body ?? {})).toEqual(["request_id"]);
  });
});
