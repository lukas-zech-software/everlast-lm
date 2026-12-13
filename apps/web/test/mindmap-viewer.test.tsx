import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeMindmapLayout,
  defaultExpandedNodeIds,
} from "../src/features/studio/mindmap-layout.ts";
import { MindmapViewer } from "../src/features/studio/mindmap-viewer.tsx";
import { tree120 } from "./studio-structure-fixtures.ts";

/**
 * [019-multimodal-analytics] T041 — ported from v4.0-legacy apps/web/test/mindmap-viewer.test.ts (FR-ST-08/09).
 * DEV-08: React component with an SVG canvas instead of the DOM factory.
 */

afterEach(cleanup);

const nodes = () => screen.getAllByTestId("mindmap-node");
const node = (id: string) => nodes().find((n) => n.getAttribute("data-node-id") === id)!;
const within = (id: string, testId: string) =>
  node(id).querySelector<SVGElement>(`[data-testid=${testId}]`)!;
const transform = () => screen.getByTestId("mindmap-canvas").getAttribute("data-transform");

function renderViewer() {
  const onDrilldown = vi.fn();
  const onExport = vi.fn();
  render(
    <MindmapViewer
      title="Enterprise System Map"
      payload={tree120()}
      onDrilldown={onDrilldown}
      onExport={onExport}
      onClose={() => undefined}
    />,
  );
  return { onDrilldown, onExport };
}

describe("T041 native SVG mindmap viewer", () => {
  it("lays out the depth-2 tree deterministically, independent of the viewport", () => {
    const payload = tree120();
    const expanded = defaultExpandedNodeIds(payload.root_node, 2);
    expect(expanded).toContain("sub_1_1");
    expect(expanded).not.toContain("leaf_1_1_1");
    const layout = computeMindmapLayout(payload.root_node, expanded);
    expect(layout).toEqual(computeMindmapLayout(payload.root_node, expanded));
    expect(layout.nodes).toHaveLength(36);
    expect(layout.width).toBeGreaterThan(200);
    expect(layout.height).toBeGreaterThan(200);
  });

  it("separates the branch toggle from the node drilldown; zoom and fit keep the nodes", () => {
    const { onDrilldown, onExport } = renderViewer();
    expect(nodes()).toHaveLength(36);
    fireEvent.click(within("sub_1_1", "mindmap-node-toggle"));
    expect(onDrilldown).not.toHaveBeenCalled();
    expect(nodes()).toHaveLength(39);
    fireEvent.click(within("sub_1_1", "mindmap-node-toggle"));
    expect(nodes()).toHaveLength(36);

    fireEvent.click(within("branch_1", "mindmap-node-body"));
    fireEvent.keyDown(within("branch_2", "mindmap-node-body"), { key: "Enter" });
    expect(onDrilldown.mock.calls).toEqual([["branch_1"], ["branch_2"]]);

    fireEvent.click(screen.getByTestId("mindmap-zoom-in"));
    expect(transform()).toBe("translate(0 0) scale(1.25)");
    fireEvent.click(screen.getByTestId("mindmap-zoom-out"));
    fireEvent.click(screen.getByTestId("mindmap-zoom-out"));
    fireEvent.click(screen.getByTestId("mindmap-fit"));
    expect(transform()).toBe("translate(0 0) scale(1)");
    expect(nodes()).toHaveLength(36);

    fireEvent.click(screen.getByTestId("mindmap-export-svg"));
    fireEvent.click(screen.getByTestId("mindmap-export-png"));
    expect(onExport.mock.calls).toEqual([
      ["svg", expect.objectContaining({ length: 36 })],
      ["png", expect.objectContaining({ length: 36 })],
    ]);
    expect(screen.getByTestId("studio-ai-generated-badge").textContent).toContain("AI-generated");
  });

  it("pans on background drag, stops on pointer cancel and ignores drags that start on a node", () => {
    renderViewer();
    const canvas = screen.getByTestId("mindmap-canvas");
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 10, clientY: 20 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 60, clientY: 50 });
    expect(transform()).toBe("translate(50 30) scale(1)");
    fireEvent.pointerCancel(canvas, { pointerId: 1 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 90, clientY: 90 });
    expect(transform()).toBe("translate(50 30) scale(1)");
    fireEvent.pointerDown(within("root", "mindmap-node-body"), {
      pointerId: 2,
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 100, clientY: 100 });
    expect(transform()).toBe("translate(50 30) scale(1)");
  });
});
