"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CreateStudioArtifactBody,
  StudioArtifactDto,
  StudioArtifactSummaryDto,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { isPending } from "./artifact-list.tsx";

/** The notebook's Studio jobs: list, polling and the actions on rows (C-02, C-03). */

/** A create request without the scope and idempotency key, which are added per click. */
export type StudioRequest<Body = CreateStudioArtifactBody> = Body extends unknown
  ? Omit<Body, "active_source_ids" | "request_id">
  : never;

export interface StudioArtifacts {
  artifacts: StudioArtifactSummaryDto[];
  error: string | null;
  load: () => Promise<void>;
  /** Resolves `false` when nothing was created. */
  create: (request: StudioRequest) => Promise<boolean>;
  retry: (row: StudioArtifactSummaryDto) => void;
  cancel: (row: StudioArtifactSummaryDto) => void;
  remove: (artifactId: string) => Promise<boolean>;
  /** Runs one row action and shows its failure; resolves `false` when it failed. */
  attempt: (action: () => Promise<void>) => Promise<boolean>;
}

export function useStudioArtifacts({
  notebookId,
  activeSourceIds,
  pollMs,
}: {
  notebookId: string;
  activeSourceIds: readonly string[];
  pollMs: number;
}): StudioArtifacts {
  const { api, guest } = useSignedInSession();
  const toast = useToast();
  const [artifacts, setArtifacts] = useState<StudioArtifactSummaryDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState(0);
  const generation = useRef(0);
  const scope = useRef(activeSourceIds);
  scope.current = activeSourceIds;

  const load = useCallback(async () => {
    const seq = ++generation.current;
    try {
      const { artifacts: rows } = await api.call("listStudioArtifacts", {
        params: { notebookId },
      });
      if (seq !== generation.current) return;
      setArtifacts(rows);
      setError(null);
    } catch (err) {
      if (seq === generation.current) setError(messageOf(err));
    } finally {
      if (seq === generation.current) setLoads((n) => n + 1);
    }
  }, [api, notebookId]);

  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [load]);

  const pending = artifacts.some(isPending);
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setTimeout(() => void load(), pollMs);
    return () => clearTimeout(timer);
  }, [pending, loads, load, pollMs]);

  const refreshGuest = useRef(guest?.refreshSession);
  refreshGuest.current = guest?.refreshSession;
  const pendingCount = artifacts.filter(isPending).length;
  const lastPending = useRef(0);
  useEffect(() => {
    const finished = pendingCount < lastPending.current;
    lastPending.current = pendingCount;
    // The server counts an item right after it becomes visible, so the number is read one poll later (FR-GA-07).
    if (finished) setTimeout(() => void refreshGuest.current?.(), pollMs);
  }, [pendingCount, pollMs]);

  const upsert = useCallback((artifact: StudioArtifactDto) => {
    setArtifacts((rows) => [artifact, ...rows.filter((r) => r.id !== artifact.id)]);
  }, []);

  const attempt = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      try {
        await action();
        return true;
      } catch (err) {
        toast(messageOf(err));
        return false;
      }
    },
    [toast],
  );

  const create = useCallback(
    (request: StudioRequest): Promise<boolean> => {
      if (scope.current.length === 0) return Promise.resolve(false);
      return attempt(async () => {
        const { artifact } = await api.call("createStudioArtifact", {
          params: { notebookId },
          body: {
            ...request,
            active_source_ids: [...scope.current],
            request_id: globalThis.crypto.randomUUID(),
          },
        });
        upsert(artifact);
      });
    },
    [api, notebookId, attempt, upsert],
  );

  const retry = (row: StudioArtifactSummaryDto) => {
    if (scope.current.length === 0) return;
    void attempt(async () => {
      const { artifact } = await api.call("retryStudioArtifact", {
        params: { notebookId, artifactId: row.id },
        body: {
          active_source_ids: [...scope.current],
          request_id: globalThis.crypto.randomUUID(),
        },
      });
      upsert(artifact);
    });
  };

  const cancel = (row: StudioArtifactSummaryDto) => {
    void attempt(async () => {
      const { artifact } = await api.call("cancelStudioArtifact", {
        params: { notebookId, artifactId: row.id },
      });
      upsert(artifact);
    });
  };

  const remove = (artifactId: string) =>
    attempt(async () => {
      await api.call("deleteStudioArtifact", { params: { notebookId, artifactId } });
      setArtifacts((rows) => rows.filter((r) => r.id !== artifactId));
    });

  return { artifacts, error, load, create, retry, cancel, remove, attempt };
}
