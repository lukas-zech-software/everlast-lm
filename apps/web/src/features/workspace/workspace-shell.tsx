"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  initialLayout,
  layoutModeFor,
  saveLayoutPreference,
  type LayoutState,
  type PanelTab,
} from "./layout-state.ts";
import styles from "./workspace-shell.module.css";

/**
 * The empty three-panel workspace (FR-047, FR-048, FR-UI-01): Sources, Chat and Studio with empty states; side
 * panels collapse independently to rails and the choice persists; below 1024 px the panels become tabs.
 * Panel contents arrive with 4.5.2 and later packages.
 */

const PANELS: Record<PanelTab, { title: string; empty: string }> = {
  sources: { title: "Sources", empty: "Sources you add will appear here." },
  chat: { title: "Chat", empty: "Add sources to start asking questions." },
  studio: { title: "Studio", empty: "Notes and Studio tools will appear here." },
};

function Panel({ tab, actions }: { tab: PanelTab; actions?: ReactNode }) {
  const { title, empty } = PANELS[tab];
  return (
    <section className={styles.panel} data-testid={`panel-${tab}`} aria-label={title}>
      <header className={styles.panelHeader}>
        <h2>{title}</h2>
        {actions}
      </header>
      <p className={styles.empty}>{empty}</p>
    </section>
  );
}

function Rail({
  side,
  label,
  onExpand,
}: {
  side: "left" | "right";
  label: string;
  onExpand: () => void;
}) {
  return (
    <aside className={styles.rail}>
      <button
        type="button"
        data-testid={`expand-${side}`}
        aria-label={`Expand ${label}`}
        onClick={onExpand}
      >
        {side === "left" ? "»" : "«"}
      </button>
    </aside>
  );
}

export function WorkspaceShell(): ReactNode {
  const [layout, setLayout] = useState<LayoutState>(() => initialLayout(globalThis.innerWidth));

  useEffect(() => {
    const onResize = () => {
      setLayout((current) => {
        const mode = layoutModeFor(globalThis.innerWidth);
        return mode === current.mode
          ? current
          : { ...initialLayout(globalThis.innerWidth), tab: current.tab };
      });
    };
    globalThis.addEventListener("resize", onResize);
    return () => {
      globalThis.removeEventListener("resize", onResize);
    };
  }, []);

  const setCollapsed = (side: "left" | "right", collapsed: boolean) => {
    setLayout((current) => {
      const next =
        side === "left"
          ? { ...current, leftCollapsed: collapsed }
          : { ...current, rightCollapsed: collapsed };
      saveLayoutPreference(next);
      return next;
    });
  };

  if (layout.mode === "tabs") {
    return (
      <div className={styles.tabsLayout} data-testid="workspace" data-layout="tabs">
        <div className={styles.tabs} role="tablist" data-testid="workspace-tabs">
          {(Object.keys(PANELS) as PanelTab[]).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              data-testid={`tab-${tab}`}
              aria-selected={layout.tab === tab}
              onClick={() => {
                setLayout((current) => ({ ...current, tab }));
              }}
            >
              {PANELS[tab].title}
            </button>
          ))}
        </div>
        <Panel tab={layout.tab} />
      </div>
    );
  }

  return (
    <div
      className={styles.columns}
      data-testid="workspace"
      data-layout="columns"
      data-left-collapsed={layout.leftCollapsed ? "" : undefined}
      data-right-collapsed={layout.rightCollapsed ? "" : undefined}
    >
      {layout.leftCollapsed ? (
        <Rail
          side="left"
          label="Sources"
          onExpand={() => {
            setCollapsed("left", false);
          }}
        />
      ) : (
        <Panel
          tab="sources"
          actions={
            <button
              type="button"
              data-testid="collapse-left"
              aria-label="Collapse Sources"
              onClick={() => {
                setCollapsed("left", true);
              }}
            >
              «
            </button>
          }
        />
      )}
      <Panel tab="chat" />
      {layout.rightCollapsed ? (
        <Rail
          side="right"
          label="Studio"
          onExpand={() => {
            setCollapsed("right", false);
          }}
        />
      ) : (
        <Panel
          tab="studio"
          actions={
            <button
              type="button"
              data-testid="collapse-right"
              aria-label="Collapse Studio"
              onClick={() => {
                setCollapsed("right", true);
              }}
            >
              »
            </button>
          }
        />
      )}
    </div>
  );
}
