import { render, type RenderResult } from "@testing-library/react";
import { vi } from "vitest";
import type { ReactNode } from "react";
import type { EndpointName, NotebookDto } from "@everlast-lm/contracts";
import type { ApiClient } from "../src/lib/api/client.ts";
import type { AuthClient } from "../src/lib/auth/auth-client.ts";
import { SessionContext, type Session } from "../src/lib/auth/session.tsx";
import { ToastProvider } from "../src/components/toast.tsx";

/** TEST-ONLY helpers for the web project: a signed-in session with a scripted API client. */

export type Handler = (options: Record<string, unknown>) => unknown;

export const router = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};

const DEFAULT_WORKSPACE_HANDLERS: Partial<Record<EndpointName, Handler>> = {
  listSources: () => ({ sources: [] }),
  listNotes: () => ({ notes: [], source_slots: { used: 0, limit: 50 } }),
  listStudioArtifacts: () => ({ artifacts: [] }),
  getNotebookQuota: () => QUOTA,
  getChatHistory: () => ({ messages: [] }),
  searchChatHistory: () => ({ results: [] }),
  clearChatHistory: () => ({ cleared: true, generation_epoch: 1 }),
  getSourceGuide: () => ({ guide: { status: "GuidePending", language: "en-US", revision: 1 } }),
  getNotebookOverview: () => new Promise(() => undefined),
  getChatConfiguration: () => ({
    configuration: { style: "default", custom_instructions: null, response_length: "default" },
  }),
  getMessageFollowUps: () => ({ follow_ups: [] }),
  recordNotebookOpened: () => undefined,
  getUserPreferences: () => ({
    preferences: {
      theme: "system",
      input_language: "auto",
      output_language: null,
      supported_output_languages: [
        { tag: "en-US", name: "English (US)" },
        { tag: "de-DE", name: "German" },
      ],
    },
  }),
  getNotebookPreferences: () => ({
    preferences: {
      is_pinned: false,
      input_language: null,
      output_language: null,
      effective_output_language: "en-US",
    },
  }),
};

export function fakeApi(handlers: Partial<Record<EndpointName, Handler>>) {
  const call = vi.fn((name: EndpointName, options: Record<string, unknown>) => {
    const handler = handlers[name] ?? DEFAULT_WORKSPACE_HANDLERS[name];
    if (handler === undefined) return Promise.reject(new Error(`unexpected call ${name}`));
    try {
      return Promise.resolve(handler(options));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
  const fetchBlob = vi.fn(() => new Promise<Blob>(() => undefined));
  return { api: { call, fetchBlob } as unknown as ApiClient, call };
}

export const authClient: AuthClient = {
  init: () => Promise.resolve(null),
  signIn: () => Promise.resolve(),
  signInWithProvider: () => Promise.resolve(),
  signOut: vi.fn(() => Promise.resolve()),
  getToken: () => Promise.resolve("t"),
  subscribe: () => () => undefined,
};

function signedIn(ui: ReactNode, session: Session): ReactNode {
  return (
    <ToastProvider>
      <SessionContext value={session}>{ui}</SessionContext>
    </ToastProvider>
  );
}

/** Renders `ui` signed in; `rerender` keeps the session and toast providers (props-change tests). */
export function renderSignedIn(
  ui: ReactNode,
  api: ApiClient,
): RenderResult & { rerenderSignedIn: (next: ReactNode) => void } {
  const session: Session = {
    status: "signed-in",
    user: { email: "dev@example.test", displayName: null },
    api,
    authClient,
    signOut: () => authClient.signOut(),
  };
  const view = render(signedIn(ui, session));
  return {
    ...view,
    rerenderSignedIn: (next) => {
      view.rerender(signedIn(next, session));
    },
  };
}

export const notebook = (
  id: string,
  title: string,
  updated = "2026-12-10T10:00:00.000Z",
  meta: Partial<NotebookDto> = {},
): NotebookDto => ({
  id,
  title,
  created_at: "2026-12-10T09:00:00.000Z",
  updated_at: updated,
  icon_emoji: "📓",
  icon_source: "default",
  ready_source_count: 0,
  is_pinned: false,
  last_opened_at: null,
  ...meta,
});

export const QUOTA = {
  notebooks_used: 1,
  notebook_limit: 100,
  sources_used: 0,
  source_limit: 50,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};
