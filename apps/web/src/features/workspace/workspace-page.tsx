"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { EndpointResponse } from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { ErrorState } from "../../components/error-state.tsx";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { isNotFound, messageOf } from "../../lib/errors/messages.ts";
import {
  consumePendingAddSources,
  hasPendingAddSources,
} from "../../lib/navigation/pending-add-sources.ts";
import { AddSourcesDialog } from "./add-sources-dialog.tsx";
import { WorkspaceHeader } from "./workspace-header.tsx";
import { WorkspaceShell } from "./workspace-shell.tsx";
import styles from "./workspace-page.module.css";

/**
 * Notebook workspace (FR-033, FR-036..FR-039, FR-047, FR-018): loads the notebook, opens Add sources only right after
 * creation, and on `404` shows "Notebook no longer exists" without cached content before returning home.
 */

const RETURN_HOME_MS = 1500;

type PageState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; data: EndpointResponse<"getNotebook"> };

export function WorkspacePage({ notebookId }: { notebookId: string }): ReactNode {
  const { api } = useSignedInSession();
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [addSources, setAddSources] = useState(() => hasPendingAddSources(notebookId));
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    consumePendingAddSources(notebookId);
  }, [notebookId]);

  useEffect(() => {
    let cancelled = false;
    api.call("getNotebook", { params: { notebookId } }).then(
      (data) => {
        if (!cancelled) setState({ kind: "ready", data });
      },
      (err: unknown) => {
        if (cancelled) return;
        setState(
          isNotFound(err) ? { kind: "missing" } : { kind: "failed", message: messageOf(err) },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, notebookId, attempt]);

  useEffect(() => {
    if (state.kind !== "missing") return undefined;
    const timer = setTimeout(() => {
      router.push("/");
    }, RETURN_HOME_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [state.kind, router]);

  const remove = async () => {
    setConfirming(false);
    try {
      await api.call("deleteNotebook", { params: { notebookId } });
      router.push("/");
    } catch (err) {
      if (isNotFound(err)) setState({ kind: "missing" });
      else toast(messageOf(err));
    }
  };

  switch (state.kind) {
    case "loading":
      return <p className={styles.loading}>Loading notebook…</p>;
    case "missing":
      return (
        <main className={styles.missing} data-testid="notebook-missing">
          <h1>Notebook no longer exists</h1>
          <p>Returning to your notebooks…</p>
        </main>
      );
    case "failed":
      return (
        <ErrorState
          message={state.message}
          onRetry={() => {
            setState({ kind: "loading" });
            setAttempt((n) => n + 1);
          }}
        />
      );
    case "ready":
      return (
        <div className={styles.page}>
          <WorkspaceHeader
            notebook={state.data.notebook}
            onDelete={() => {
              setConfirming(true);
            }}
            onMissing={() => {
              setState({ kind: "missing" });
            }}
          />
          <WorkspaceShell />
          {addSources && (
            <AddSourcesDialog
              onClose={() => {
                setAddSources(false);
              }}
            />
          )}
          {confirming && (
            <ConfirmDialog
              title="Delete notebook?"
              message={`"${state.data.notebook.title}" and everything in it will be deleted.`}
              confirmLabel="Delete"
              onConfirm={() => void remove()}
              onCancel={() => {
                setConfirming(false);
              }}
            />
          )}
        </div>
      );
    default:
      return state satisfies never;
  }
}
