import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { NoteDto, NoteSummaryDto } from "@everlast-lm/contracts";
import { startNotesApi, type NotesApi } from "./notes-support.ts";

/**
 * [018-curation-text-studio] T057 — ported from v4.0-legacy apps/api/test/notes.test.ts (FR-NM-01, FR-WM-04,
 * NFR-SEC-01) on real PostgreSQL. Ported changes (DEV-08): the stale-revision field is `revision` (was
 * `base_revision`), delete answers `204` without a `confirm` query (confirmation is a UI step), a saved response
 * answers `409 NoteReadOnly`, a foreign notebook `403` and a note of another notebook `404 NoteNotFound`.
 */

const OWNER = "notes-owner";
const SECRET_TITLE = "Confidential merger plan";
const SECRET_BODY = "Acquire Contoso for 4.2 billion";

let n: NotesApi;
beforeAll(async () => {
  n = await startNotesApi();
});
afterAll(async () => {
  await n.close();
});

const path = (nb: string, rest = "") => `/api/notebooks/${nb}/notes${rest}`;
const codeOf = (json: unknown) => (json as { error: { code: string } }).error.code;
const noteOf = (json: unknown) => (json as { note: NoteDto }).note;

describe("FR-NM-01: notes CRUD", () => {
  it("creates 'New note', auto-saves with a new revision, lists in display order and reopens", async () => {
    const nb = await n.notebook(OWNER);
    const created = await n.call(OWNER, "POST", path(nb), {});
    expect(created.status).toBe(201);
    const note = noteOf(created.json);
    expect(note).toMatchObject({
      title: "New note",
      content_md: "",
      revision: 1,
      read_only: false,
    });

    const patched = await n.call(OWNER, "PATCH", path(nb, `/${note.id}`), {
      title: "Key Audit Findings",
      content_md: "## Risk 1\nMissing mTLS on port 8080",
      revision: 1,
    });
    expect(patched.status).toBe(200);
    expect(noteOf(patched.json).revision).toBe(2);

    await n.call(OWNER, "POST", path(nb), { title: "Second" });
    const list = (await n.call(OWNER, "GET", path(nb))).json as {
      notes: NoteSummaryDto[];
      source_slots: { used: number; limit: number };
    };
    expect(list.notes.map((x) => x.title)).toEqual(["Key Audit Findings", "Second"]);
    expect(list.source_slots).toEqual({ used: 0, limit: 50 });
    const open = await n.call(OWNER, "GET", path(nb, `/${note.id}`));
    expect(noteOf(open.json).content_md).toBe("## Risk 1\nMissing mTLS on port 8080");
  });

  it("accepts titles of 1–200 code points and bodies up to 100,000 words", async () => {
    const nb = await n.notebook(OWNER);
    for (const title of ["", "   ", "x".repeat(201)]) {
      const res = await n.call(OWNER, "POST", path(nb), { title });
      expect(res.status).toBe(422);
    }
    expect((await n.call(OWNER, "POST", path(nb), { title: "😀".repeat(200) })).status).toBe(201);
    const words = (count: number) => Array.from({ length: count }, () => "w").join(" ");
    expect((await n.call(OWNER, "POST", path(nb), { content_md: words(100_000) })).status).toBe(
      201,
    );
    expect((await n.call(OWNER, "POST", path(nb), { content_md: words(100_001) })).status).toBe(
      422,
    );
  });

  it("removes raw HTML and javascript: links on save", async () => {
    const nb = await n.notebook(OWNER);
    const res = await n.call(OWNER, "POST", path(nb), {
      content_md:
        "hi <script>x()</script>[click](javascript:alert(1)) **bold** [ok](https://example.test)",
    });
    const body = noteOf(res.json).content_md;
    expect(body).not.toContain("<script>");
    expect(body).not.toContain("javascript:");
    expect(body).toContain("**bold**");
    expect(body).toContain("[ok](https://example.test)");
    const patched = await n.call(OWNER, "PATCH", path(nb, `/${noteOf(res.json).id}`), {
      content_md: "<img src=x onerror=alert(1)>text",
      revision: 1,
    });
    expect(noteOf(patched.json).content_md).not.toContain("<img");
  });

  it("a stale revision answers 409 RevisionConflict", async () => {
    const nb = await n.notebook(OWNER);
    const id = noteOf((await n.call(OWNER, "POST", path(nb), {})).json).id;
    await n.call(OWNER, "PATCH", path(nb, `/${id}`), { title: "a", revision: 1 });
    const stale = await n.call(OWNER, "PATCH", path(nb, `/${id}`), { title: "b", revision: 1 });
    expect(stale.status).toBe(409);
    expect(codeOf(stale.json)).toBe("RevisionConflict");
  });

  it("a saved response cannot be edited (409 NoteReadOnly)", async () => {
    const nb = await n.notebook(OWNER);
    const src = await n.addText(OWNER, nb, "Project codename is TITAN-77.");
    const turn = await n.turn(OWNER, nb, "What is the project codename?", [src]);
    const answer = turn.messages.find((m) => m.role === "assistant");
    const saved = await n.saveNote(OWNER, nb, answer?.id ?? "");
    const id = noteOf(saved.json).id;
    const res = await n.call(OWNER, "PATCH", path(nb, `/${id}`), { title: "x", revision: 1 });
    expect(res.status).toBe(409);
    expect(codeOf(res.json)).toBe("NoteReadOnly");
  });

  it("deletes a note permanently", async () => {
    const nb = await n.notebook(OWNER);
    const id = noteOf((await n.call(OWNER, "POST", path(nb), {})).json).id;
    expect((await n.call(OWNER, "DELETE", path(nb, `/${id}`))).status).toBe(204);
    const gone = await n.call(OWNER, "GET", path(nb, `/${id}`));
    expect(gone.status).toBe(404);
    expect(codeOf(gone.json)).toBe("NoteNotFound");
  });

  it("a foreign notebook answers 403 and a note of another notebook 404", async () => {
    const nb = await n.notebook(OWNER);
    const other = await n.notebook(OWNER);
    const id = noteOf((await n.call(OWNER, "POST", path(other), {})).json).id;
    expect((await n.call("intruder", "GET", path(nb))).status).toBe(403);
    expect((await n.call("intruder", "POST", path(nb), {})).status).toBe(403);
    const cross = await n.call(OWNER, "GET", path(nb, `/${id}`));
    expect(cross.status).toBe(404);
    expect((await n.call(OWNER, "DELETE", path(nb, `/${randomUUID()}`))).status).toBe(404);
  });

  it("logs and error bodies never contain note titles or bodies (NFR-SEC-01)", async () => {
    const nb = await n.notebook(OWNER);
    const logs: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
    );
    const bodies: string[] = [];
    try {
      const created = await n.call(OWNER, "POST", path(nb), {
        title: SECRET_TITLE,
        content_md: SECRET_BODY,
      });
      const id = noteOf(created.json).id;
      await n.call(OWNER, "PATCH", path(nb, `/${id}`), { title: SECRET_TITLE, revision: 9 });
      bodies.push(
        JSON.stringify(
          (
            await n.call(OWNER, "PATCH", path(nb, `/${id}`), {
              content_md: `${SECRET_BODY} `.repeat(1),
              revision: 9,
            })
          ).json,
        ),
      );
      bodies.push(
        JSON.stringify(
          (await n.call(OWNER, "POST", path(nb), { title: `${SECRET_TITLE}${"x".repeat(200)}` }))
            .json,
        ),
      );
    } finally {
      for (const s of spies) s.mockRestore();
    }
    const captured = [...logs, ...bodies].join("\n");
    expect(captured).not.toContain(SECRET_TITLE);
    expect(captured).not.toContain(SECRET_BODY);
  });
});
