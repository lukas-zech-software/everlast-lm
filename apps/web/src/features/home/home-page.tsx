"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type {
  EndpointResponse,
  NotebookDto,
  NotebookSortOrder,
  NotebookViewMode,
} from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { ErrorState } from "../../components/error-state.tsx";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import { markPendingAddSources } from "../../lib/navigation/pending-add-sources.ts";
import { validateTitle } from "../../lib/text/title.ts";
import { GuestCountdownBadge } from "../guest/guest-countdown-badge.tsx";
import { GuestQuotaBanner } from "../guest/guest-quota-banner.tsx";
import { NotebookCard } from "./notebook-card.tsx";
import { NotebookCounter } from "./notebook-counter.tsx";
import { SettingsMenu } from "../preferences/settings-menu.tsx";
import { readSort, readView, saveSort, saveView, sortNotebooks } from "./home-sort.ts";
import styles from "./home-page.module.css";

/**
 * Notebook home (FR-041, FR-033, FR-034, FR-036, FR-044, FR-023, FR-025): the caller's notebooks with the
 * server-reported counter; create opens the new notebook with Add sources; failures are visible with a retry.
 */

const SORTS: ReadonlyArray<{ value: NotebookSortOrder; label: string }> = [
  { value: "recent", label: "Most recently opened" },
  { value: "title_asc", label: "Title" },
  { value: "created_desc", label: "Created date" },
];

type ListState =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; data: EndpointResponse<"listNotebooks"> };

export function HomePage(): ReactNode {
  const { api, accountKind, guest } = useSignedInSession();
  const isGuest = accountKind === "guest" && guest !== undefined;
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<ListState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<NotebookDto | null>(null);
  const [view, setView] = useState<NotebookViewMode>(readView);
  const [sort, setSort] = useState<NotebookSortOrder>(readSort);

  useEffect(() => {
    let cancelled = false;
    api.call("listNotebooks", {}).then(
      (data) => {
        if (!cancelled) setState({ kind: "ready", data });
      },
      (err: unknown) => {
        if (!cancelled) setState({ kind: "failed", message: messageOf(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, attempt]);

  const update = useCallback(
    (change: (data: EndpointResponse<"listNotebooks">) => EndpointResponse<"listNotebooks">) => {
      setState((current) =>
        current.kind === "ready" ? { kind: "ready", data: change(current.data) } : current,
      );
    },
    [],
  );

  const create = async () => {
    setCreating(true);
    try {
      const { notebook } = await api.call("createNotebook", {
        body: {},
        headers: { "Idempotency-Key": crypto.randomUUID() },
      });
      markPendingAddSources(notebook.id);
      router.push(`/notebook/${notebook.id}`);
    } catch (err) {
      toast(messageOf(err));
    } finally {
      setCreating(false);
    }
  };

  const rename = async (notebook: NotebookDto, raw: string) => {
    const result = validateTitle(raw);
    if (!result.ok) {
      toast(result.message);
      return;
    }
    if (result.value === notebook.title) return;
    try {
      const { notebook: renamed } = await api.call("renameNotebook", {
        params: { notebookId: notebook.id },
        body: { title: result.value },
      });
      replace(renamed);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const replace = (next: NotebookDto) => {
    update((data) => ({
      ...data,
      notebooks: data.notebooks.map((n) => (n.id === next.id ? next : n)),
    }));
  };

  const togglePin = async (notebook: NotebookDto) => {
    try {
      const { preferences } = await api.call("patchNotebookPreferences", {
        params: { notebookId: notebook.id },
        body: { is_pinned: !notebook.is_pinned },
      });
      replace({ ...notebook, is_pinned: preferences.is_pinned });
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const setIcon = async (notebook: NotebookDto, emoji: string) => {
    try {
      const { notebook: next } = await api.call("setNotebookIcon", {
        params: { notebookId: notebook.id },
        body: { icon_emoji: emoji },
      });
      replace(next);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const confirmDelete = async (notebook: NotebookDto) => {
    setPendingDelete(null);
    try {
      await api.call("deleteNotebook", { params: { notebookId: notebook.id } });
      update((data) => ({
        ...data,
        notebooks: data.notebooks.filter((n) => n.id !== notebook.id),
        notebooks_used: Math.max(0, data.notebooks_used - 1),
      }));
    } catch (err) {
      toast(messageOf(err));
    }
  };

  if (state.kind === "loading") return <p className={styles.loading}>Loading notebooks…</p>;
  if (state.kind === "failed") {
    return (
      <ErrorState
        message={state.message}
        onRetry={() => {
          setState({ kind: "loading" });
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  const { notebooks, notebooks_used, notebook_limit } = state.data;
  const atLimit = notebooks_used >= notebook_limit;
  const ordered = sortNotebooks(notebooks, sort);
  return (
    <main className={styles.home}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <div className={styles.brand}>
            <span className="brand-mark" aria-hidden="true">
              E
            </span>{" "}
            Everlast LM
          </div>
          <h1>Notebooks</h1>
          <NotebookCounter list={state.data} />
        </div>
        <button
          type="button"
          className={styles.create}
          data-variant="primary"
          data-testid="create-notebook"
          disabled={creating || atLimit}
          title={atLimit ? "Notebook limit reached" : undefined}
          onClick={() => void create()}
        >
          + New notebook
        </button>
        {isGuest ? (
          <GuestCountdownBadge
            serverNow={guest.serverNow}
            expiresAt={guest.expiresAt}
            onExpired={guest.markExpired}
          />
        ) : (
          <SettingsMenu />
        )}
      </header>
      {isGuest && guest.quota.exhausted ? (
        <GuestQuotaBanner contactEmail={guest.contactEmail} />
      ) : null}
      {notebooks.length > 0 ? (
        <div className={styles.toolbar}>
          <div role="group" aria-label="View">
            {(["grid", "list"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`view-${mode}`}
                aria-pressed={view === mode}
                onClick={() => {
                  setView(mode);
                  saveView(mode);
                }}
              >
                {mode === "grid" ? "Grid" : "List"}
              </button>
            ))}
          </div>
          <label>
            Sort{" "}
            <select
              data-testid="home-sort"
              value={sort}
              onChange={(event) => {
                const next = SORTS.find((o) => o.value === event.target.value)?.value ?? "recent";
                setSort(next);
                saveSort(next);
              }}
            >
              {SORTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      <section aria-label="Notebooks" data-testid="notebook-grid">
        <ul className={view === "grid" ? styles.grid : styles.list}>
          {ordered.map((notebook) => (
            <NotebookCard
              key={notebook.id}
              notebook={notebook}
              layout={view}
              onPin={() => void togglePin(notebook)}
              onIcon={(emoji) => void setIcon(notebook, emoji)}
              onOpen={() => {
                router.push(`/notebook/${notebook.id}`);
              }}
              onRename={(title) => void rename(notebook, title)}
              onDelete={() => {
                setPendingDelete(notebook);
              }}
            />
          ))}
        </ul>
        {notebooks.length === 0 && (
          <p className={styles.empty} data-testid="home-empty">
            Create your first notebook
          </p>
        )}
      </section>
      {pendingDelete !== null && (
        <ConfirmDialog
          title="Delete notebook?"
          message={`"${pendingDelete.title}" and everything in it will be deleted.`}
          confirmLabel="Delete"
          onConfirm={() => void confirmDelete(pendingDelete)}
          onCancel={() => {
            setPendingDelete(null);
          }}
        />
      )}
    </main>
  );
}
