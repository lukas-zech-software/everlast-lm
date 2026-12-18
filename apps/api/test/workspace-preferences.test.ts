import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import { SUPPORTED_OUTPUT_LANGUAGES } from "@everlast-lm/contracts";
import { seedReadySource } from "@everlast-lm/db/testing";
import { readJson, startTestApi, type TestApi } from "./support.ts";

/**
 * [018-curation-text-studio] T076 — ported from v4.0-legacy apps/api/test/workspace-preferences.test.ts and the
 * metadata cases of workspace.test.ts (FR-WM-02, FR-WM-03, FR-WM-04, FR-UI-02) on PostgreSQL through the HTTP
 * routes. Ported changes (DEV-08): typed tables replace the in-memory v2 stores; every notebook response carries the
 * workspace metadata; invalid icons answer `422 InvalidEmoji`, invalid preferences `422 InvalidPreference`.
 */

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
let api: TestApi;

beforeAll(async () => {
  api = await startTestApi({
    overrides: { embedder, curationLimits: { readyWatcherIntervalMs: 3_600_000 } },
  });
});
afterAll(async () => {
  await api.close();
});

interface NotebookDto {
  id: string;
  title: string;
  updated_at: string;
  icon_emoji: string;
  icon_source: string;
  ready_source_count: number;
  is_pinned: boolean;
  last_opened_at: string | null;
}

async function call(as: string, method: string, path: string, json?: unknown) {
  const res = await api.fetch(path, {
    method,
    as,
    ...(json === undefined ? {} : { json }),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text ? JSON.parse(text) : null) as Record<string, unknown> & {
      error?: { code: string };
    },
  };
}

async function notebook(as: string): Promise<NotebookDto> {
  return (await call(as, "POST", "/api/notebooks", {})).body.notebook as NotebookDto;
}

async function listed(as: string, id: string): Promise<NotebookDto | undefined> {
  const r = await call(as, "GET", "/api/notebooks");
  return (r.body.notebooks as NotebookDto[]).find((n) => n.id === id);
}

async function userId(as: string): Promise<string> {
  return (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
}

describe("FR-WM-02: notebook icons and source counts", () => {
  it("a new notebook carries the default 📓 icon and empty metadata in every notebook response", async () => {
    const created = await notebook("ws-default");
    expect(created).toMatchObject({
      icon_emoji: "📓",
      icon_source: "default",
      ready_source_count: 0,
      is_pinned: false,
      last_opened_at: null,
    });
    expect(await listed("ws-default", created.id)).toMatchObject({ icon_emoji: "📓" });
    const single = await call("ws-default", "GET", `/api/notebooks/${created.id}`);
    expect(single.body.notebook).toMatchObject({ icon_source: "default", is_pinned: false });
  });

  it("PATCH icon accepts exactly one emoji grapheme cluster and keeps updated_at", async () => {
    const created = await notebook("ws-icon");
    for (const emoji of ["🧪", "👩‍🔬", "👍🏽", "🇩🇪", "1️⃣"]) {
      const r = await call("ws-icon", "PATCH", `/api/notebooks/${created.id}/icon`, {
        icon_emoji: emoji,
      });
      expect(r.status).toBe(200);
      expect(r.body.notebook).toMatchObject({
        id: created.id,
        icon_emoji: emoji,
        icon_source: "custom",
        updated_at: created.updated_at,
      });
    }
    for (const bad of ["ab", "🧪🧪", "", " 🧪", "📓x"]) {
      const r = await call("ws-icon", "PATCH", `/api/notebooks/${created.id}/icon`, {
        icon_emoji: bad,
      });
      expect(r.status).toBe(422);
      expect(r.body.error?.code).toBe("InvalidEmoji");
    }
    expect(await listed("ws-icon", created.id)).toMatchObject({ icon_emoji: "1️⃣" });
  });

  it("ready_source_count counts Ready sources, ignores Failed ones; Ready advances updated_at", async () => {
    const created = await notebook("ws-count");
    const owner = await userId("ws-count");
    for (const title of ["A", "B"]) {
      await seedReadySource(api.db.pool, owner, created.id, {
        title,
        pages: [`Text ${title}`],
        embed: (t) => embedder.embed(t),
      });
    }
    const failed = await seedReadySource(api.db.pool, owner, created.id, {
      title: "C",
      pages: ["Text C"],
      embed: (t) => embedder.embed(t),
    });
    await api.db.pool.query(
      "UPDATE sources SET status = 'Failed', failure_code = 'ExtractionFailed' WHERE id = $1",
      [failed.sourceId],
    );
    const after = await listed("ws-count", created.id);
    expect(after?.ready_source_count).toBe(2);
    // FR-WM-03: a source becoming Ready is a content change of the notebook.
    expect(Date.parse(after?.updated_at ?? "")).toBeGreaterThan(Date.parse(created.updated_at));
  });

  it("answers 403 for a foreign notebook before validating the body", async () => {
    const created = await notebook("ws-owner");
    for (const [method, path, json] of [
      ["PATCH", `/api/notebooks/${created.id}/icon`, { icon_emoji: "nope" }],
      ["POST", `/api/notebooks/${created.id}/opened`, undefined],
      ["GET", `/api/notebooks/${created.id}/preferences`, undefined],
      ["PATCH", `/api/notebooks/${created.id}/preferences`, { is_pinned: true }],
    ] as const) {
      expect((await call("ws-intruder", method, path, json)).status).toBe(403);
    }
  });
});

describe("FR-WM-03: opened and pinned", () => {
  it("POST opened sets only last_opened_at", async () => {
    const created = await notebook("ws-open");
    const r = await call("ws-open", "POST", `/api/notebooks/${created.id}/opened`);
    expect(r.status).toBe(204);
    const after = await listed("ws-open", created.id);
    expect(after?.last_opened_at).not.toBeNull();
    expect(after?.updated_at).toBe(created.updated_at);
  });

  it("pins are stored per user and returned with the notebook; updated_at is unchanged", async () => {
    const created = await notebook("ws-pin");
    const r = await call("ws-pin", "PATCH", `/api/notebooks/${created.id}/preferences`, {
      is_pinned: true,
    });
    expect(r.status).toBe(200);
    expect(r.body.preferences).toMatchObject({ is_pinned: true });
    expect(await listed("ws-pin", created.id)).toMatchObject({
      is_pinned: true,
      updated_at: created.updated_at,
    });
  });
});

describe("FR-UI-02: preferences", () => {
  it("user preferences default, update and reject invalid values with 422 InvalidPreference", async () => {
    const initial = await call("ws-prefs", "GET", "/api/preferences");
    expect(initial.status).toBe(200);
    expect(initial.body.preferences).toMatchObject({
      theme: "system",
      input_language: "auto",
      output_language: null,
    });
    expect(
      (initial.body.preferences as { supported_output_languages: unknown[] })
        .supported_output_languages,
    ).toHaveLength(SUPPORTED_OUTPUT_LANGUAGES.length);
    const patched = await call("ws-prefs", "PATCH", "/api/preferences", {
      theme: "dark",
      output_language: "de-DE",
    });
    expect(patched.body.preferences).toMatchObject({ theme: "dark", output_language: "de-DE" });
    for (const bad of [{ theme: "neon" }, { output_language: "xx-XX" }, {}, { sort: "recent" }]) {
      const r = await call("ws-prefs", "PATCH", "/api/preferences", bad);
      expect(r.status).toBe(422);
      expect(r.body.error?.code).toBe("InvalidPreference");
    }
    expect((await call("ws-prefs", "GET", "/api/preferences")).body.preferences).toMatchObject({
      theme: "dark",
      output_language: "de-DE",
    });
  });

  it("notebook preferences resolve the effective output language", async () => {
    const created = await notebook("ws-nb-lang");
    const res = await api.fetch(`/api/notebooks/${created.id}/preferences`, {
      as: "ws-nb-lang",
      headers: { "accept-language": "fr-FR,fr;q=0.9" },
    });
    expect((await readJson<{ preferences: unknown }>(res)).preferences).toEqual({
      is_pinned: false,
      input_language: null,
      output_language: null,
      effective_output_language: "fr-FR",
    });
    const patched = await call("ws-nb-lang", "PATCH", `/api/notebooks/${created.id}/preferences`, {
      output_language: "de-DE",
    });
    expect(patched.body.preferences).toMatchObject({
      output_language: "de-DE",
      effective_output_language: "de-DE",
    });
    const bad = await call("ws-nb-lang", "PATCH", `/api/notebooks/${created.id}/preferences`, {
      output_language: "tlh",
    });
    expect(bad.status).toBe(422);
    expect(bad.body.error?.code).toBe("InvalidPreference");
  });
});
