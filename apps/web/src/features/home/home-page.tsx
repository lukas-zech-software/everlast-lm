"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { EndpointResponse, NotebookDto } from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { ErrorState } from "../../components/error-state.tsx";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import { markPendingAddSources } from "../../lib/navigation/pending-add-sources.ts";
import { validateTitle } from "../../lib/text/title.ts";
import { NotebookCard } from "./notebook-card.tsx";
import { NotebookCounter } from "./notebook-counter.tsx";
import styles from "./home-page.module.css";

/**
 * Notebook home (FR-041, FR-033, FR-034, FR-036, FR-044, FR-023, FR-025): the caller's notebooks with the
 * server-reported counter; create opens the new notebook with Add sources; failures are visible with a retry.
 */

type ListState =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; data: EndpointResponse<"listNotebooks"> };

export function HomePage(): ReactNode {
  const { api } = useSignedInSession();
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<ListState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<NotebookDto | null>(null);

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
      update((data) => ({
        ...data,
        notebooks: data.notebooks.map((n) => (n.id === renamed.id ? renamed : n)),
      }));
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
  return (
    <main className={styles.home}>
      <header className={styles.header}>
        <h1>Notebooks</h1>
        <NotebookCounter list={state.data} />
        <button
          type="button"
          className={styles.create}
          data-testid="create-notebook"
          disabled={creating || atLimit}
          title={atLimit ? "Notebook limit reached" : undefined}
          onClick={() => void create()}
        >
          + New notebook
        </button>
      </header>
      <section aria-label="Notebooks" data-testid="notebook-grid">
        <ul className={styles.grid}>
          {notebooks.map((notebook) => (
            <NotebookCard
              key={notebook.id}
              notebook={notebook}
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
          <p className={styles.empty}>No notebooks yet. Create one to get started.</p>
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
