"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import type {
  DelegatedConnectionDto,
  DrivePickerConfigDto,
  EndpointResponse,
  HydratedCitationDto,
  NoteAssistantFinalEvent,
  InspectorContentDto,
  NotebookQuota,
  SourceDto,
  SourceStatus,
  VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { ErrorState } from "../../components/error-state.tsx";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { ApiError } from "../../lib/api/errors.ts";
import { isNotFound, messageOf } from "../../lib/errors/messages.ts";
import {
  consumePendingAddSources,
  hasPendingAddSources,
} from "../../lib/navigation/pending-add-sources.ts";
import { ChatPanel, type StreamingPhase } from "../chat/chat-panel.tsx";
import { NotesPanel } from "../notes/notes-panel.tsx";
import { StudioPanel } from "../studio/studio-panel.tsx";
import { ResponseToolbar } from "../chat/response-toolbar.tsx";
import { NotebookOverview } from "../chat/notebook-overview.tsx";
import { FollowUpChips } from "../chat/follow-up-chips.tsx";
import { ChatConfigControl } from "../chat/chat-config-dialog.tsx";
import { ChatSearch } from "../chat/chat-search.tsx";
import { ClearChatDialog } from "../chat/clear-chat-dialog.tsx";
import { AddSourcesDialog, type ImportSourcePayload } from "../sources/add-sources-dialog.tsx";
import { openDrivePicker } from "../sources/drive-picker.ts";
import { SourceGuideCard } from "../sources/source-guide-card.tsx";
import { SourceInspector } from "../sources/source-inspector.tsx";
import { SourcesPanel } from "../sources/sources-panel.tsx";
import {
  initialLayout,
  layoutModeFor,
  saveLayoutPreference,
  type LayoutState,
  type PanelTab,
} from "./layout-state.ts";
import { WorkspaceHeader } from "./workspace-header.tsx";
import {
  pruneInspectorCache,
  reconcileActiveSources,
  resolveCachedInspectorContent,
  saveSessionSelection,
  uploadFilesBatch,
} from "./workspace-hooks.ts";
import { WorkspaceShell } from "./workspace-shell.tsx";
import styles from "./workspace-page.module.css";

/**
 * Notebook workspace (FR-UI-01, FR-SI-01/03/04, FR-GC-01..03/06, FR-WM-07).
 * Coordinates Sources Panel, C-02 Source Inspector, Grounded Chat Panel, ChatSearch, and ClearChat
 * while keeping the Studio placeholder intact for packages 4.5.3/4.5.4.
 */

const RETURN_HOME_MS = 1500;
const SOURCE_POLL_MS = 1000;
const EMPTY_QUOTA: NotebookQuota = {
  notebooks_used: 0,
  notebook_limit: 100,
  sources_used: 0,
  source_limit: 50,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};

type PageState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; data: EndpointResponse<"getNotebook"> };

/** No Picker identifiers, no "Choose from Google Drive" button (D11). */
function drivePickerProps(config: DrivePickerConfigDto | null, toast: (message: string) => void) {
  if (!config) return {};
  return {
    onPickDriveFile: async (): Promise<{ id: string } | null> => {
      try {
        return await openDrivePicker(config);
      } catch (err) {
        toast(messageOf(err));
        return null;
      }
    },
  };
}

export function WorkspacePage({ notebookId }: { notebookId: string }): ReactElement {
  const { api } = useSignedInSession();
  const fetchChart = useCallback((path: string) => api.fetchBlob(path), [api]);
  const router = useRouter();
  const toast = useToast();

  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [addSources, setAddSources] = useState(() => hasPendingAddSources(notebookId));
  const [driveConnections, setDriveConnections] = useState<DelegatedConnectionDto[]>([]);
  const [drivePicker, setDrivePicker] = useState<DrivePickerConfigDto | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const activeSyncOpsRef = useRef<Map<string, string>>(new Map());

  const [layout, setLayout] = useState<LayoutState>(() => initialLayout(globalThis.innerWidth));
  const [sources, setSources] = useState<SourceDto[]>([]);
  const [quota, setQuota] = useState<NotebookQuota>(EMPTY_QUOTA);
  const [sourcesLoaded, setSourcesLoaded] = useState(false);
  const [sourcesError, setSourcesError] = useState<string | null>(null);
  const [activeSourceIds, setActiveSourceIds] = useState<string[]>([]);
  const selectionInitRef = useRef(false);
  const knownStatusesRef = useRef<Map<string, SourceStatus>>(new Map());
  const activeIdsRef = useRef<string[]>([]);
  activeIdsRef.current = activeSourceIds;

  const [inspectorContent, setInspectorContent] = useState<InspectorContentDto | null>(null);
  const [inspectorLoadingMore, setInspectorLoadingMore] = useState(false);
  const inspectorCacheRef = useRef<Map<string, InspectorContentDto>>(new Map());
  const inspectSeqRef = useRef(0);

  const [openedNote, setOpenedNote] = useState<{ id: string; sequence: number } | null>(null);
  const [messages, setMessages] = useState<VisibleChatMessageDto[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [streamingPhase, setStreamingPhase] = useState<StreamingPhase>(null);
  const [mindmapRequest, setMindmapRequest] = useState(0);
  const handledMindmapRequest = useRef(0);
  const claimMindmapRequest = useCallback((request: number) => {
    if (request <= handledMindmapRequest.current) return false;
    handledMindmapRequest.current = request;
    return true;
  }, []);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    consumePendingAddSources(notebookId);
    selectionInitRef.current = false;
    knownStatusesRef.current = new Map();
    inspectorCacheRef.current.clear();
    setSourcesLoaded(false);
    setHistoryLoaded(false);
    setInspectorContent(null);
  }, [notebookId]);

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

  const inspectorSourceRef = useRef<{ id: string; revision: number } | null>(null);
  inspectorSourceRef.current = inspectorContent
    ? { id: inspectorContent.source.id, revision: inspectorContent.source.revision }
    : null;

  const nextSourcesRequest = useRef(0);
  const appliedSourcesRequest = useRef(0);
  const refreshSourcesAndQuota = useCallback(async () => {
    const request = ++nextSourcesRequest.current;
    const sourceRes = await api.call("listSources", { params: { notebookId } });
    // Observe quota after the source list so a terminal row cannot stop polling with stale usage.
    const quotaRes = await api.call("getNotebookQuota", { params: { notebookId } });
    if (request <= appliedSourcesRequest.current) return;
    appliedSourcesRequest.current = request;
    const nextActive = reconcileActiveSources({
      notebookId,
      sources: sourceRes.sources,
      initialized: selectionInitRef.current,
      knownStatuses: knownStatusesRef.current,
      currentActiveIds: activeIdsRef.current,
    });
    selectionInitRef.current = true;
    pruneInspectorCache(inspectorCacheRef.current, sourceRes.sources);
    setSources(sourceRes.sources);
    setQuota(quotaRes);
    activeIdsRef.current = nextActive;
    setActiveSourceIds(nextActive);
    setSourcesLoaded(true);
    setSourcesError(null);

    // Check completed sync operations (FR-SI-05)
    for (const [sourceId, operationId] of activeSyncOpsRef.current) {
      const current = sourceRes.sources.find((s) => s.id === sourceId);
      if (current?.sync?.operation_id === operationId) continue;
      activeSyncOpsRef.current.delete(sourceId);
      api
        .call("getSourceOperation", { params: { notebookId, sourceId, operationId } })
        .then((op) => {
          if (op.state === "Failed") {
            toast(op.error?.message ? `Sync failed: ${op.error.message}` : "Sync failed");
          } else if (op.state === "Succeeded") {
            void api
              .call("getChatHistory", { params: { notebookId } })
              .then((res) => {
                setMessages(res.messages);
              })
              .catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }

    // Refresh open Inspector if its source revision advanced or title changed
    const open = inspectorSourceRef.current;
    if (open) {
      const updated = sourceRes.sources.find((s) => s.id === open.id);
      if (!updated) {
        setInspectorContent(null);
      } else if (updated.revision !== null && updated.revision !== open.revision) {
        api
          .call("getSourceContent", { params: { notebookId, sourceId: open.id } })
          .then((content) => {
            inspectorCacheRef.current.set(
              `${content.source.id}:${String(content.source.revision)}`,
              content,
            );
            setInspectorContent(content);
          })
          .catch(() => undefined);
      }
    }
  }, [api, notebookId, toast]);

  /** First load (and its retry): a failure shows a retry instead of leaving Send disabled forever. */
  const loadSources = useCallback(() => {
    setSourcesError(null);
    refreshSourcesAndQuota().catch((err: unknown) => {
      setSourcesError(messageOf(err));
    });
  }, [refreshSourcesAndQuota]);

  useEffect(() => {
    let cancelled = false;
    api.call("getNotebook", { params: { notebookId } }).then(
      (data) => {
        if (!cancelled) {
          setQuota(data.quota);
          setState({ kind: "ready", data });
          // FR-WM-03: the `recent` sort key; best effort, never blocks the workspace.
          api.call("recordNotebookOpened", { params: { notebookId } }).catch(() => undefined);
        }
      },
      (err: unknown) => {
        if (cancelled) return;
        setState(
          isNotFound(err) ? { kind: "missing" } : { kind: "failed", message: messageOf(err) },
        );
      },
    );
    loadSources();
    api.call("getChatHistory", { params: { notebookId } }).then(
      (res) => {
        if (!cancelled) {
          setMessages(res.messages);
          setHistoryLoaded(true);
        }
      },
      () => {
        if (!cancelled) setHistoryLoaded(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, notebookId, attempt, loadSources]);

  const hasPendingSource = sources.some(
    (s) =>
      s.status === "Uploading" ||
      s.status === "Processing" ||
      Boolean(s.sync) ||
      s.progress === "Syncing",
  );
  useEffect(() => {
    if (!hasPendingSource) return undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = () => {
      timer = setTimeout(() => {
        void refreshSourcesAndQuota()
          .catch(() => undefined)
          .finally(() => {
            if (!stopped) poll();
          });
      }, SOURCE_POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [hasPendingSource, refreshSourcesAndQuota]);

  useEffect(() => {
    if (state.kind !== "missing") return undefined;
    const timer = setTimeout(() => {
      router.push("/");
    }, RETURN_HOME_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [state.kind, router]);

  useEffect(
    () => () => {
      chatAbortRef.current?.abort();
    },
    [],
  );

  const handleSetCollapsed = (side: "left" | "right", collapsed: boolean) => {
    setLayout((current) => {
      const next =
        side === "left"
          ? { ...current, leftCollapsed: collapsed }
          : { ...current, rightCollapsed: collapsed };
      saveLayoutPreference(next);
      return next;
    });
  };

  const revealSourcesPanel = () => {
    setLayout((current) => {
      if (current.mode === "tabs") {
        return { ...current, tab: "sources" };
      }
      if (!current.leftCollapsed) return current;
      const next = { ...current, leftCollapsed: false };
      saveLayoutPreference(next);
      return next;
    });
  };

  const handleToggleSource = (sourceId: string) => {
    setActiveSourceIds((prev) => {
      const next = prev.includes(sourceId)
        ? prev.filter((id) => id !== sourceId)
        : [...prev, sourceId];
      saveSessionSelection(notebookId, next);
      return next;
    });
  };

  const handleToggleAllSources = () => {
    const readyIds = sources.filter((s) => s.status === "Ready").map((s) => s.id);
    const allSelected = readyIds.length > 0 && readyIds.every((id) => activeSourceIds.includes(id));
    const next = allSelected ? [] : readyIds;
    saveSessionSelection(notebookId, next);
    setActiveSourceIds(next);
  };

  const handleUploadFiles = async (files: File[]) => {
    setUploadBusy(true);
    try {
      await uploadFilesBatch({
        api,
        notebookId,
        files,
        onRejected: (msg) => {
          toast(msg);
        },
        onAfterAdmit: async () => {
          setAddSources(false);
          await refreshSourcesAndQuota();
        },
        onError: (err) => {
          toast(messageOf(err));
        },
      });
      await refreshSourcesAndQuota();
    } catch (err) {
      toast(messageOf(err));
    } finally {
      setUploadBusy(false);
    }
  };

  const handleSubmitCopiedText = async (text: string): Promise<boolean> => {
    setUploadBusy(true);
    try {
      await api.call("createCopiedTextSource", {
        params: { notebookId },
        body: { attempt_id: globalThis.crypto.randomUUID(), text },
      });
    } catch (err) {
      toast(messageOf(err));
      return false;
    } finally {
      setUploadBusy(false);
    }
    setAddSources(false);
    await refreshSourcesAndQuota().catch(() => undefined);
    return true;
  };

  useEffect(() => {
    if (!addSources) return undefined;
    let cancelled = false;
    api
      .call("listDriveConnections", {})
      .then((res) => {
        if (cancelled) return;
        setDriveConnections(res.connections);
        setDrivePicker(res.picker);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [addSources, api]);

  const handleImportSource = async (input: ImportSourcePayload): Promise<boolean> => {
    setUploadBusy(true);
    try {
      await api.call("importSource", {
        params: { notebookId },
        body: { attempt_id: globalThis.crypto.randomUUID(), ...input },
      });
    } catch (err) {
      toast(messageOf(err));
      return false;
    } finally {
      setUploadBusy(false);
    }
    setAddSources(false);
    await refreshSourcesAndQuota().catch(() => undefined);
    return true;
  };

  const handleAuthorizeDrive = async () => {
    try {
      const returnTo = `/notebook/${notebookId}`;
      const { start_url, start_ticket } = await api.call("authorizeGoogleDrive", {
        body: { return_to: returnTo },
      });
      const form = document.createElement("form");
      form.method = "POST";
      form.action = start_url;
      const ticket = document.createElement("input");
      ticket.type = "hidden";
      ticket.name = "ticket";
      ticket.value = start_ticket;
      form.append(ticket);
      document.body.append(form);
      try {
        form.submit();
      } finally {
        form.remove();
      }
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const handleDisconnectDrive = async (connectionId: string) => {
    try {
      await api.call("revokeGoogleDrive", { params: { connectionId } });
      setDriveConnections((prev) => prev.filter((c) => c.id !== connectionId));
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const handleRenameSource = async (sourceId: string, title: string) => {
    try {
      const { source } = await api.call("renameSource", {
        params: { notebookId, sourceId },
        body: { title },
      });
      setSources((prev) => prev.map((s) => (s.id === sourceId ? source : s)));
      setInspectorContent((prev) =>
        prev?.source.id === sourceId
          ? { ...prev, source: { ...prev.source, title: source.title } }
          : prev,
      );
      void api
        .call("getChatHistory", { params: { notebookId } })
        .then((res) => {
          setMessages(res.messages);
        })
        .catch(() => undefined);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const handleRemoveSource = async (sourceId: string) => {
    try {
      await api.call("deleteSource", { params: { notebookId, sourceId } });
      if (inspectorContent?.source.id === sourceId) {
        setInspectorContent(null);
      }
      await refreshSourcesAndQuota();
      void api
        .call("getChatHistory", { params: { notebookId } })
        .then((res) => {
          setMessages(res.messages);
        })
        .catch(() => undefined);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const handleResyncSource = async (sourceId: string) => {
    try {
      const res = await api.call("syncSource", {
        params: { notebookId, sourceId },
        body: { attempt_id: globalThis.crypto.randomUUID() },
      });
      activeSyncOpsRef.current.set(sourceId, res.operation_id);
      await refreshSourcesAndQuota();
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const handleDismissError = async (sourceId: string) => {
    try {
      await api.call("dismissFailedSource", { params: { notebookId, sourceId } });
      await refreshSourcesAndQuota();
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const openInspector = async (sourceId: string, chunkId?: string) => {
    const seq = ++inspectSeqRef.current;
    revealSourcesPanel();
    const cached = resolveCachedInspectorContent(
      inspectorCacheRef.current,
      sources,
      sourceId,
      chunkId,
    );
    if (cached) {
      setInspectorContent(cached);
      return;
    }
    try {
      const content = await api.call("getSourceContent", {
        params: { notebookId, sourceId },
        ...(chunkId ? { query: { chunk_id: chunkId } } : {}),
      });
      if (inspectSeqRef.current !== seq) return;
      inspectorCacheRef.current.set(
        `${content.source.id}:${String(content.source.revision)}`,
        content,
      );
      setInspectorContent(content);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  /** Appends the next page batch of the open source (FR-SI-04); a stale revision reopens the current one. */
  const loadMoreInspectorPages = async (cursor: string) => {
    const current = inspectorContent;
    if (!current || inspectorLoadingMore) return;
    const seq = inspectSeqRef.current;
    setInspectorLoadingMore(true);
    try {
      const more = await api.call("getSourceContent", {
        params: { notebookId, sourceId: current.source.id },
        query: { cursor },
      });
      if (inspectSeqRef.current !== seq) return;
      if (more.source.revision !== current.source.revision) {
        setInspectorContent(more);
        return;
      }
      const merged: InspectorContentDto = {
        ...current,
        pages: [...current.pages, ...more.pages],
        chunks: [...current.chunks, ...more.chunks],
        next_cursor: more.next_cursor,
      };
      inspectorCacheRef.current.set(
        `${merged.source.id}:${String(merged.source.revision)}`,
        merged,
      );
      setInspectorContent(merged);
    } catch (err) {
      if (err instanceof ApiError && err.code === "SourceSnapshotInvalid") {
        inspectorCacheRef.current.clear();
        void openInspector(current.source.id);
        return;
      }
      toast(messageOf(err));
    } finally {
      setInspectorLoadingMore(false);
    }
  };

  /** A converted note or report joins this browser's selection (FR-NM-03, FR-ST-10). */
  const handleConvertedSource = (source: SourceDto) => {
    const next = [...new Set([...activeIdsRef.current, source.id])];
    activeIdsRef.current = next;
    setActiveSourceIds(next);
    saveSessionSelection(notebookId, next);
    setSources((prev) => [...prev.filter((s) => s.id !== source.id), source]);
    void refreshSourcesAndQuota().catch(() => undefined);
  };

  /**
   * FR-NM-04: the validated Note Assistant turn joins the chat; the note-source was selected for that request only,
   * so the browser selection stays unchanged and only the source list and quota refresh.
   */
  const appendChatMessages = (added: NoteAssistantFinalEvent["messages"]) => {
    setMessages((prev) => [...prev.filter((m) => !added.some((a) => a.id === m.id)), ...added]);
  };

  const handleAssistantResult = (result: NoteAssistantFinalEvent) => {
    appendChatMessages(result.messages);
    void refreshSourcesAndQuota().catch(() => undefined);
  };

  /** The overview's Mind Map chip: show the Studio and let it start one job (FR-ST-08). */
  const generateMindmap = () => {
    setMindmapRequest((n) => n + 1);
    showStudio();
  };

  const showStudio = () => {
    setLayout((current) => ({
      ...current,
      rightCollapsed: false,
      tab: current.mode === "tabs" ? "studio" : current.tab,
    }));
  };

  const sourceTitles = Object.fromEntries(sources.map((s) => [s.id, s.title]));

  const handleSelectCitation = (citation: HydratedCitationDto) => {
    if (citation.status === "deleted") return;
    void openInspector(citation.source_id, citation.chunk_id);
  };

  /**
   * Sends one grounded turn over the current selection. A typed question clears the draft and gets it back on
   * failure; a generated question (topic chip, FR-SI-02) leaves the user's draft untouched.
   */
  const sendTurn = (message: string, fromDraft: boolean) => {
    const trimmed = message.trim();
    if (!trimmed || !sourcesLoaded || !historyLoaded || activeSourceIds.length === 0) return;
    const controller = new AbortController();
    chatAbortRef.current?.abort();
    chatAbortRef.current = controller;
    if (fromDraft) setDraft("");
    setStreamError(null);
    setHighlightedMessageId(null);
    setStreamingPhase("retrieving");

    void api
      .streamChatTurn(
        notebookId,
        {
          message: trimmed,
          active_source_ids: activeSourceIds,
          request_id: globalThis.crypto.randomUUID(),
        },
        {
          signal: controller.signal,
          onStatus: (ev) => {
            if (
              ev.phase === "retrieving" ||
              ev.phase === "generating" ||
              ev.phase === "verifying" ||
              ev.phase === "running_code"
            ) {
              setStreamingPhase(ev.phase);
            }
          },
        },
      )
      .then((res) => {
        if (chatAbortRef.current !== controller) return;
        setMessages((prev) => [...prev, ...res.messages]);
        setStreamingPhase(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setStreamingPhase(null);
        if (err instanceof ApiError && err.code === "SourceSnapshotInvalid") {
          void refreshSourcesAndQuota().catch(() => undefined);
        }
        // Give the unsent question back unless the user already started a new one.
        if (fromDraft) setDraft((current) => (current === "" ? trimmed : current));
        setStreamError(messageOf(err));
      });
  };

  const last = messages.at(-1);
  const lastAnswer = last?.role === "assistant" && last.kind === "answer" ? last : null;

  const handleSend = () => {
    sendTurn(draft, true);
  };

  const handleTopic = (topic: string) => {
    sendTurn(
      `Explain “${topic}” using only the selected sources and cite supporting passages.`,
      false,
    );
  };

  const handleSelectSource = (sourceId: string) => {
    setActiveSourceIds((prev) => {
      if (prev.includes(sourceId)) return prev;
      const next = [...prev, sourceId];
      saveSessionSelection(notebookId, next);
      return next;
    });
  };

  const handleClearChat = async () => {
    chatAbortRef.current?.abort();
    setStreamingPhase(null);
    setStreamError(null);
    setHighlightedMessageId(null);
    try {
      await api.call("clearChatHistory", { params: { notebookId } });
      setMessages([]);
    } catch (err) {
      toast(messageOf(err));
    }
  };

  const handleSearchChat = async (query: string) => {
    const res = await api.call("searchChatHistory", {
      params: { notebookId },
      query: { q: query },
    });
    return res.results;
  };

  const handleJumpToMessage = (messageId: string) => {
    setHighlightedMessageId(messageId);
    const container = chatScrollRef.current;
    const el = container?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (el && typeof Reflect.get(el, "scrollIntoView") === "function") {
      el.scrollIntoView({ block: "center" });
    }
  };

  const removeNotebook = async () => {
    setConfirmingDelete(false);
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
    case "ready": {
      const sourcesView =
        !sourcesLoaded && sourcesError ? (
          <ErrorState message={sourcesError} onRetry={loadSources} />
        ) : (
          <SourcesPanel
            sources={sources}
            quota={quota}
            activeSourceIds={activeSourceIds}
            onToggleSource={handleToggleSource}
            onToggleAll={handleToggleAllSources}
            onOpenAddSources={() => {
              setAddSources(true);
            }}
            onInspectSource={(id) => {
              void openInspector(id);
            }}
            onDismissError={handleDismissError}
            onRenameSource={handleRenameSource}
            onRemoveSource={handleRemoveSource}
            onResyncSource={handleResyncSource}
          />
        );
      const inspectedSource = inspectorContent
        ? sources.find((s) => s.id === inspectorContent.source.id)
        : undefined;
      const leftContent = inspectorContent ? (
        <SourceInspector
          content={inspectorContent}
          mediaBaseUrl={api.baseUrl}
          syncing={Boolean(inspectedSource?.sync) || inspectedSource?.progress === "Syncing"}
          onResync={() => {
            void handleResyncSource(inspectorContent.source.id);
          }}
          guide={
            <SourceGuideCard
              key={`${inspectorContent.source.id}:${String(inspectorContent.source.revision)}`}
              notebookId={notebookId}
              sourceId={inspectorContent.source.id}
              revision={inspectorContent.source.revision}
              selected={activeSourceIds.includes(inspectorContent.source.id)}
              onTopic={handleTopic}
              onSelectSource={() => {
                handleSelectSource(inspectorContent.source.id);
              }}
            />
          }
          loadingMore={inspectorLoadingMore}
          onLoadMore={(cursor) => void loadMoreInspectorPages(cursor)}
          onClose={() => {
            setInspectorContent(null);
          }}
        />
      ) : (
        sourcesView
      );

      return (
        <div className={styles.page}>
          <WorkspaceHeader
            notebook={state.data.notebook}
            onDelete={() => {
              setConfirmingDelete(true);
            }}
            onMissing={() => {
              setState({ kind: "missing" });
            }}
          />
          <WorkspaceShell
            layout={layout}
            leftWide={inspectorContent !== null}
            onSetCollapsed={handleSetCollapsed}
            onSelectTab={(tab: PanelTab) => {
              setLayout((current) => ({ ...current, tab }));
            }}
            sourcesContent={leftContent}
            studioContent={
              <>
                <StudioPanel
                  key={`studio-${notebookId}`}
                  notebookId={notebookId}
                  activeSourceIds={activeSourceIds}
                  sourceTitles={sourceTitles}
                  onSelectCitation={handleSelectCitation}
                  onConverted={handleConvertedSource}
                  onChatMessages={appendChatMessages}
                  mindmapRequest={mindmapRequest}
                  claimMindmapRequest={claimMindmapRequest}
                />
                <NotesPanel
                  key={notebookId}
                  notebookId={notebookId}
                  openedNote={openedNote}
                  slots={{ used: quota.sources_used, limit: quota.source_limit }}
                  activeSourceIds={activeSourceIds}
                  onSelectCitation={handleSelectCitation}
                  onConverted={handleConvertedSource}
                  onAssistantResult={handleAssistantResult}
                />
              </>
            }
            chatActions={
              <>
                <ChatConfigControl notebookId={notebookId} />
                <ChatSearch onSearch={handleSearchChat} onJumpToMessage={handleJumpToMessage} />
                <ClearChatDialog
                  hasMessages={messages.length > 0}
                  busy={streamingPhase !== null}
                  onConfirmClear={handleClearChat}
                />
              </>
            }
            chatContent={
              <ChatPanel
                messages={messages}
                hero={
                  <NotebookOverview
                    notebookId={notebookId}
                    activeSourceIds={activeSourceIds}
                    onPrompt={(prompt) => {
                      sendTurn(prompt, false);
                    }}
                    onGenerateMindmap={generateMindmap}
                  />
                }
                followUps={
                  lastAnswer ? (
                    <FollowUpChips
                      notebookId={notebookId}
                      messageId={lastAnswer.id}
                      activeSourceIds={activeSourceIds}
                      streaming={streamingPhase !== null}
                      onPick={(text) => {
                        sendTurn(text, false);
                      }}
                    />
                  ) : null
                }
                renderResponseActions={(message) => (
                  <ResponseToolbar
                    notebookId={notebookId}
                    messageId={message.id}
                    content={message.content ?? ""}
                    citations={message.citations}
                    feedback={message.feedback}
                    onSaved={(id) => {
                      setOpenedNote((previous) => ({
                        id,
                        sequence: (previous?.sequence ?? 0) + 1,
                      }));
                      showStudio();
                    }}
                  />
                )}
                activeSourceCount={activeSourceIds.length}
                readyToSend={sourcesLoaded && historyLoaded}
                streamingPhase={streamingPhase}
                streamError={streamError}
                highlightedMessageId={highlightedMessageId}
                draft={draft}
                onDraftChange={setDraft}
                onSend={handleSend}
                onSelectCitation={handleSelectCitation}
                fetchChart={fetchChart}
                scrollRef={(el) => {
                  chatScrollRef.current = el;
                }}
              />
            }
          />
          <AddSourcesDialog
            open={addSources}
            quota={quota}
            busy={uploadBusy}
            onClose={() => {
              setAddSources(false);
            }}
            onUploadFiles={handleUploadFiles}
            onSubmitCopiedText={handleSubmitCopiedText}
            onImportSource={handleImportSource}
            driveConnections={driveConnections}
            onAuthorizeDrive={handleAuthorizeDrive}
            onDisconnectDrive={handleDisconnectDrive}
            {...drivePickerProps(drivePicker, toast)}
          />
          {confirmingDelete ? (
            <ConfirmDialog
              title="Delete notebook?"
              message={`"${state.data.notebook.title}" and everything in it will be deleted.`}
              confirmLabel="Delete"
              onConfirm={() => void removeNotebook()}
              onCancel={() => {
                setConfirmingDelete(false);
              }}
            />
          ) : null}
        </div>
      );
    }
    default:
      return state satisfies never;
  }
}
