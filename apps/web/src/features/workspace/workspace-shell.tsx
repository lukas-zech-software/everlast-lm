"use client";

import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  initialLayout,
  layoutModeFor,
  saveLayoutPreference,
  type LayoutState,
  type PanelTab,
} from "./layout-state.ts";
import styles from "./workspace-shell.module.css";

/**
 * Adaptive three-panel workspace shell (FR-047, FR-048, FR-UI-01): Sources, Chat, and Studio.
 * Side panels collapse independently to persistent rails; below 1024 px panels render as tabs while
 * keeping all three tab bodies mounted so chat drafts and scroll state survive tab switches.
 */

const PANELS: Record<PanelTab, { title: string; empty: string }> = {
  sources: { title: "Sources", empty: "Sources you add will appear here." },
  chat: { title: "Chat", empty: "Add sources to start asking questions." },
  studio: { title: "Studio", empty: "Notes and Studio tools will appear here." },
};

export interface WorkspaceShellProps {
  layout?: LayoutState | undefined;
  onSetCollapsed?: ((side: "left" | "right", collapsed: boolean) => void) | undefined;
  onSelectTab?: ((tab: PanelTab) => void) | undefined;
  sourcesContent?: ReactNode | undefined;
  chatActions?: ReactNode | undefined;
  chatContent?: ReactNode | undefined;
  studioContent?: ReactNode | undefined;
  leftWide?: boolean | undefined;
}

function Panel({
  tab,
  actions,
  children,
  hidden = false,
}: {
  tab: PanelTab;
  actions?: ReactNode;
  children?: ReactNode;
  hidden?: boolean;
}): ReactElement {
  const { title, empty } = PANELS[tab];
  const className = hidden ? `${styles.panel} ${styles.panelHidden}` : styles.panel;
  return (
    <section
      className={className}
      data-testid={`panel-${tab}`}
      data-pane={tab}
      aria-label={title}
      aria-hidden={hidden || undefined}
    >
      <header className={styles.panelHeader}>
        <h2>{title}</h2>
        {actions ? <div className={styles.panelHeaderActions}>{actions}</div> : null}
      </header>
      {children ? (
        <div className={styles.panelBody}>{children}</div>
      ) : (
        <p
          className={styles.empty}
          data-testid={tab === "studio" ? "studio-placeholder" : undefined}
        >
          {empty}
        </p>
      )}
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
}): ReactElement {
  return (
    <aside className={styles.rail}>
      <button
        type="button"
        className={styles.panelToggle}
        data-testid={`expand-${side}`}
        aria-label={`Expand ${label}`}
        onClick={onExpand}
      >
        {side === "left" ? "›" : "‹"}
      </button>
    </aside>
  );
}

export function WorkspaceShell(props: WorkspaceShellProps = {}): ReactElement {
  const [internalLayout, setInternalLayout] = useState<LayoutState>(() =>
    initialLayout(globalThis.innerWidth),
  );
  const layout = props.layout ?? internalLayout;

  useEffect(() => {
    if (props.layout) return undefined;
    const onResize = () => {
      setInternalLayout((current) => {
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
  }, [props.layout]);

  const setCollapsed = (side: "left" | "right", collapsed: boolean) => {
    if (props.onSetCollapsed) {
      props.onSetCollapsed(side, collapsed);
      return;
    }
    setInternalLayout((current) => {
      const next =
        side === "left"
          ? { ...current, leftCollapsed: collapsed }
          : { ...current, rightCollapsed: collapsed };
      saveLayoutPreference(next);
      return next;
    });
  };

  const selectTab = (tab: PanelTab) => {
    if (props.onSelectTab) {
      props.onSelectTab(tab);
      return;
    }
    setInternalLayout((current) => ({ ...current, tab }));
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
                selectTab(tab);
              }}
            >
              {PANELS[tab].title}
            </button>
          ))}
        </div>
        {/* Inactive tabs stay mounted (hidden) so chat scroll, search and draft survive (FR-UI-01, web-ui.md). */}
        <Panel tab="sources" hidden={layout.tab !== "sources"}>
          {props.sourcesContent}
        </Panel>
        <Panel tab="chat" actions={props.chatActions} hidden={layout.tab !== "chat"}>
          {props.chatContent}
        </Panel>
        <Panel tab="studio" hidden={layout.tab !== "studio"}>
          {props.studioContent}
        </Panel>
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
      data-left-wide={props.leftWide && !layout.leftCollapsed ? "" : undefined}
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
              className={styles.panelToggle}
              data-testid="collapse-left"
              aria-label="Collapse Sources"
              onClick={() => {
                setCollapsed("left", true);
              }}
            >
              ‹
            </button>
          }
        >
          {props.sourcesContent}
        </Panel>
      )}
      <Panel tab="chat" actions={props.chatActions}>
        {props.chatContent}
      </Panel>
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
              className={styles.panelToggle}
              data-testid="collapse-right"
              aria-label="Collapse Studio"
              onClick={() => {
                setCollapsed("right", true);
              }}
            >
              ›
            </button>
          }
        >
          {props.studioContent}
        </Panel>
      )}
    </div>
  );
}
