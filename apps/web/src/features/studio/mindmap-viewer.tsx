"use client";

import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  assertNever,
  MindmapExportFormatSchema,
  toCodePoints,
  type MindmapExportFormat,
  type MindmapNode,
  type StudioMindmapPayload,
} from "@everlast-lm/contracts";
import {
  computeMindmapLayout,
  defaultExpandedNodeIds,
  type PositionedMindmapNode,
} from "./mindmap-layout.ts";
import styles from "./mindmap-viewer.module.css";

/**
 * Interactive SVG mindmap (FR-ST-08/09, FR-PL-02; [019-multimodal-analytics] T044): pan, zoom, fit and branch
 * toggles. Positions are SVG attributes (no inline styles, strict CSP); labels are text nodes, never HTML.
 */

const MAX_LABEL_CHARS = 24;
const MIN_SCALE = 0.4;
const MAX_SCALE = 3;
const HOME = { x: 0, y: 0, scale: 1 };

const shorten = (label: string) => {
  const chars = toCodePoints(label);
  return chars.length <= MAX_LABEL_CHARS
    ? label
    : `${chars
        .slice(0, MAX_LABEL_CHARS - 1)
        .join("")
        .trimEnd()}…`;
};

const activateOnKey = (action: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  action();
};

/** Pan from the canvas background only: dragging a node must not create a chat turn (FR-ST-09). */
function usePanZoom() {
  const [view, setView] = useState(HOME);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const zoom = (delta: number) =>
    setView((v) => ({ ...v, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale + delta)) }));
  const end = (event: PointerEvent) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };
  const handlers = {
    onPointerDown: (event: PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0 || (event.target as Element).closest("[role=button]")) return;
      drag.current = {
        pointerId: event.pointerId,
        x: event.clientX - view.x,
        y: event.clientY - view.y,
      };
      if ("setPointerCapture" in event.currentTarget) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
    },
    onPointerMove: (event: PointerEvent) => {
      const start = drag.current;
      if (start?.pointerId !== event.pointerId) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      setView((v) => ({ ...v, x, y }));
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
  return { view, zoom, fit: () => setView(HOME), handlers };
}

/** A new export format fails type-checking here (proof P11). */
function exportLabel(format: MindmapExportFormat): string {
  switch (format) {
    case "svg": {
      return "Export SVG";
    }
    case "png": {
      return "Export PNG";
    }
    default: {
      return assertNever(format);
    }
  }
}

function descendantIds(node: MindmapNode): string[] {
  return node.children.flatMap((child) => [child.id, ...descendantIds(child)]);
}

function MapNode({
  positioned,
  onSelect,
  onToggle,
}: {
  positioned: PositionedMindmapNode;
  onSelect: () => void;
  onToggle: () => void;
}): ReactElement {
  const { node, depth, x, y, width, height, expanded, hasChildren } = positioned;
  return (
    <g
      data-testid="mindmap-node"
      data-node-id={node.id}
      data-depth={depth}
      transform={`translate(${x} ${y})`}
    >
      <g
        role="button"
        tabIndex={0}
        className={depth < 2 ? styles.primary : styles.node}
        data-testid="mindmap-node-body"
        aria-label={node.label}
        onClick={onSelect}
        onKeyDown={activateOnKey(onSelect)}
      >
        <title>{node.summary || node.label}</title>
        <rect width={width} height={height} rx={8} />
        <text x={14} y={29} data-testid="mindmap-node-label">
          {shorten(node.label)}
        </text>
      </g>
      {hasChildren ? (
        <g
          role="button"
          tabIndex={0}
          className={styles.toggle}
          data-testid="mindmap-node-toggle"
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${node.label}`}
          transform={`translate(${width} ${height / 2})`}
          onClick={onToggle}
          onKeyDown={activateOnKey(onToggle)}
        >
          <circle r={11} />
          <text textAnchor="middle" y={4}>
            {expanded ? "<" : ">"}
          </text>
        </g>
      ) : null}
    </g>
  );
}

export function MindmapViewer({
  title,
  payload,
  onDrilldown,
  onExport,
  onClose,
  children,
}: {
  title: string;
  payload: StudioMindmapPayload;
  onDrilldown: (nodeId: string) => void;
  onExport: (format: MindmapExportFormat, expandedNodeIds: string[]) => void;
  onClose: () => void;
  /** Messages and actions shown above the canvas. */
  children?: ReactNode;
}): ReactElement {
  const [visible, setVisible] = useState<ReadonlySet<string>>(
    () => new Set(defaultExpandedNodeIds(payload.root_node, payload.initial_expanded_depth)),
  );
  const { view, zoom, fit, handlers } = usePanZoom();
  const layout = useMemo(
    () => computeMindmapLayout(payload.root_node, visible),
    [payload, visible],
  );

  const toggle = (node: MindmapNode) =>
    setVisible((current) => {
      const next = new Set(current);
      if (node.children.some((c) => next.has(c.id))) {
        for (const id of descendantIds(node)) next.delete(id);
      } else {
        for (const child of node.children) next.add(child.id);
      }
      return next;
    });

  return (
    <article
      className={styles.viewer}
      data-testid="studio-mindmap-viewer"
      data-node-count={payload.node_count}
      aria-label={title}
    >
      <header className={styles.toolbar} data-testid="mindmap-toolbar">
        <button type="button" data-testid="studio-viewer-close" onClick={onClose}>
          Back
        </button>
        <button type="button" data-testid="mindmap-zoom-in" onClick={() => zoom(0.25)}>
          Zoom in
        </button>
        <button type="button" data-testid="mindmap-zoom-out" onClick={() => zoom(-0.25)}>
          Zoom out
        </button>
        <button type="button" data-testid="mindmap-fit" onClick={fit}>
          Fit
        </button>
        {MindmapExportFormatSchema.options.map((format) => (
          <button
            key={format}
            type="button"
            data-testid={`mindmap-export-${format}`}
            onClick={() => onExport(format, [...visible])}
          >
            {exportLabel(format)}
          </button>
        ))}
      </header>
      <h3>{title}</h3>
      <p className={styles.muted} data-testid="studio-ai-generated-badge" role="note">
        AI-generated from selected sources · Structural edges are illustrative
      </p>
      {payload.insufficient_evidence_note ? (
        <p className={styles.muted} data-testid="mindmap-insufficient-evidence-note">
          {payload.insufficient_evidence_note}
        </p>
      ) : null}
      {children}
      {/* The diagram keeps its natural size and scrolls, so every node stays reachable. */}
      <div className={styles.canvas}>
        <svg
          className={styles.diagram}
          data-testid="mindmap-canvas"
          data-transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}
          width={layout.width * view.scale}
          height={layout.height * view.scale}
          aria-label={`${title} diagram`}
          {...handlers}
        >
          <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            {layout.edges.map((edge) => (
              <path key={`${edge.fromId}:${edge.toId}`} className={styles.edge} d={edge.path} />
            ))}
            {layout.nodes.map((positioned) => (
              <MapNode
                key={positioned.id}
                positioned={positioned}
                onSelect={() => onDrilldown(positioned.id)}
                onToggle={() => toggle(positioned.node)}
              />
            ))}
          </g>
        </svg>
      </div>
    </article>
  );
}
