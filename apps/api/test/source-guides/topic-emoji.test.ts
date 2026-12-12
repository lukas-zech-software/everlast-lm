import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import type { TopicEmojiInput, TopicEmojiSelector } from "@everlast-lm/cloud/topic-emoji";
import { seedReadySource } from "@everlast-lm/db/testing";
import { DeterministicStructuredModel } from "../../src/testing/index.ts";
import { ReadyWatcherService } from "../../src/source-guides/ready-watcher.service.ts";
import { readJson, startTestApi, type TestApi } from "../support.ts";

/**
 * [018-curation-text-studio] T077 — ported from v4.0-legacy apps/api/test/source-guides/topic-emoji.test.ts
 * (FR-WM-02, D16, D23): the first `Ready` source of a notebook asks `TOPIC_EMOJI_SELECTOR` once (title and media
 * type only; `topic_selection_attempted` is claimed atomically), a custom icon is never asked about or overwritten,
 * and a failing selector leaves the icon and the Ready source unchanged. Ported changes (DEV-08): the Ready hook runs
 * in the API's `ReadyWatcherService` over PostgreSQL instead of the in-memory v2 bridge.
 */

class ScriptedSelector implements TopicEmojiSelector {
  calls: TopicEmojiInput[] = [];
  next: () => Promise<string | null> = () => Promise.resolve("🧬");
  suggest(input: TopicEmojiInput): Promise<string | null> {
    this.calls.push(input);
    return this.next();
  }
}

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const selector = new ScriptedSelector();
let api: TestApi;
let watcher: ReadyWatcherService;

beforeAll(async () => {
  api = await startTestApi({
    overrides: {
      embedder,
      structuredModel: new DeterministicStructuredModel(),
      topicEmoji: selector,
      curationLimits: { readyWatcherIntervalMs: 3_600_000 },
    },
  });
  watcher = api.app.app.get(ReadyWatcherService);
});
afterAll(async () => {
  await api.close();
});
beforeEach(() => {
  selector.calls = [];
  selector.next = () => Promise.resolve("🧬");
});

async function owned(as: string) {
  const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const nb = (await readJson<{ notebook: { id: string } }>(res)).notebook.id;
  const owner = (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
  return { nb, owner };
}

async function ready(owner: string, nb: string, title: string) {
  await seedReadySource(api.db.pool, owner, nb, {
    title,
    pages: [`About ${title}`],
    embed: (t) => embedder.embed(t),
    mediaType: "application/pdf",
  });
  await watcher.tick();
  await watcher.idle();
}

async function icon(as: string, nb: string) {
  const res = await api.fetch(`/api/notebooks/${nb}`, { as });
  return (await readJson<{ notebook: { icon_emoji: string; icon_source: string } }>(res)).notebook;
}

describe("FR-WM-02 / D23: topic emoji on the first Ready source", () => {
  it("selects a topic emoji once from title and media type only", async () => {
    const { nb, owner } = await owned("topic-once");
    await ready(owner, nb, "Cell Biology.pdf");
    expect(selector.calls).toEqual([{ title: "Cell Biology.pdf", mediaType: "application/pdf" }]);
    expect(await icon("topic-once", nb)).toEqual(
      expect.objectContaining({ icon_emoji: "🧬", icon_source: "topic" }),
    );
    await ready(owner, nb, "Genetics.pdf");
    expect(selector.calls).toHaveLength(1);
    const attempted = await api.db.pool.query<{ topic_selection_attempted: boolean }>(
      "SELECT topic_selection_attempted FROM notebook_v2_metadata WHERE notebook_id = $1",
      [nb],
    );
    expect(attempted.rows[0]?.topic_selection_attempted).toBe(true);
  });

  it("never asks about or overwrites a custom icon", async () => {
    const { nb, owner } = await owned("topic-custom");
    await api.fetch(`/api/notebooks/${nb}/icon`, {
      method: "PATCH",
      as: "topic-custom",
      json: { icon_emoji: "🎻" },
    });
    await ready(owner, nb, "Music.pdf");
    expect(selector.calls).toHaveLength(0);
    expect(await icon("topic-custom", nb)).toEqual(
      expect.objectContaining({ icon_emoji: "🎻", icon_source: "custom" }),
    );
  });

  it("a failing or empty selector leaves the default icon and the source Ready", async () => {
    for (const [as, next] of [
      ["topic-throw", () => Promise.reject(new Error("model unavailable"))],
      ["topic-null", () => Promise.resolve(null)],
    ] as const) {
      selector.next = next;
      const { nb, owner } = await owned(as);
      await ready(owner, nb, "Physics.pdf");
      expect(await icon(as, nb)).toEqual(
        expect.objectContaining({ icon_emoji: "📓", icon_source: "default" }),
      );
      const status = await api.db.pool.query<{ status: string }>(
        "SELECT status FROM sources WHERE notebook_id = $1",
        [nb],
      );
      expect(status.rows.map((r) => r.status)).toEqual(["Ready"]);
    }
  });
});
