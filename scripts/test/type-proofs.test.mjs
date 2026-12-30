// FR-PL-03 / FR-032 / SC-006. Each negative control compiles in the consumer's project.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PROOFS, evaluateProof, runProofs, summarize } from "../type-proofs.mjs";
import { createConsumerLoader } from "../type-proofs/compiler.mjs";

test("P0 stops the suite before loading consumers when the baseline fails", () => {
  const results = runProofs(
    () => false,
    () => assert.fail("consumer loaded after failed baseline"),
  );
  assert.deepEqual(
    results.map(({ id }) => id),
    ["P0"],
  );
  assert.equal(summarize(results, 1).ok, false);
});

test("FR-032 requires all proof IDs, every consumer and a total of at most 300 seconds", () => {
  const results = PROOFS.map(({ id }) => ({ id, pass: true }));
  assert.deepEqual(
    results.map(({ id }) => id),
    Array.from({ length: 13 }, (_, i) => `P${i}`),
  );
  assert.equal(summarize(results, 300).ok, true);
  assert.equal(summarize(results, 301).ok, false);
  assert.equal(summarize(results.slice(1), 1).ok, false);
  results[5].pass = false;
  assert.equal(summarize(results, 1).ok, false);
});

test("FR-032 covers the consumers documented in the proof catalogue", () => {
  const catalogue = readFileSync(new URL("../type-proofs.md", import.meta.url), "utf8");
  const rows = catalogue.split("\n").filter((line) => /^\| P\d+ \|/.test(line));
  assert.deepEqual(
    rows.map((line) => line.split("|")[1].trim()),
    PROOFS.map(({ id }) => id),
  );
  for (const [index, proof] of PROOFS.entries()) {
    if (proof.id === "P0") continue;
    const consumers = rows[index].split("|").at(-2);
    const files = Array.from(consumers.matchAll(/\]\(\.\.\/([^)]+)\)/g), (match) => match[1]);
    assert.deepEqual(
      proof.checks.map(({ file }) => file),
      files,
      proof.id,
    );
  }
});

// These are separate modules, so even the controls leave production sources intact.
const fixtures = {
  "packages/db/independent.ts": `
    import type { Selectable } from "kysely";
    import type { Sources, Notes } from "./src/generated/db.ts";
    import type { NotebookDto } from "@everlast-lm/contracts";
    declare const fields: NotebookDto;
    type Independent<T> = Omit<T, "title"> & { title: string };
    type NotebookRow = Parameters<typeof import("./src/workspace/notebook-mappers.ts").toNotebookDto>[0];
    export function toNotebookDto(row: Independent<NotebookRow>): Omit<NotebookDto, "updated_at"> & { updated_at: string } {
      function audit(): NotebookDto { return { ...fields, updated_at: row.updated_at.toISOString() }; }
      void audit;
      return { ...fields, title: row.title, updated_at: row.updated_at.toISOString() };
    }
    export function toSourceDto(row: Independent<Selectable<Sources>>) { return { title: row.title }; }
    export function toNoteRecord(row: Omit<Selectable<Notes>, "content_md"> & { content_md: string }) {
      return { content_md: row.content_md };
    }
  `,
  "packages/db/mixed-origin.ts": `
    import type { NotebookRow } from "./src/workspace/notebook-mappers.ts";
    export function toNotebookDto(row: NotebookRow | { title: string }) {
      return { title: row.title };
    }
  `,
  "packages/db/independent-ticket.ts": `
    import type { Kysely } from "kysely";
    import type { DB, OauthStartTickets } from "./src/generated/db.ts";
    type Tickets = Omit<OauthStartTickets, "ticket_hash"> & { ticket_hash: string };
    type Local = Omit<DB, "oauth_start_tickets"> & { oauth_start_tickets: Tickets };
    export function createOAuthStartTicket(db: Kysely<Local>, row: import("kysely").Insertable<Tickets>) {
      return db.insertInto("oauth_start_tickets").values({ ...row, ticket_hash: "test" });
    }
    export function consumeOAuthStartTicket(db: Kysely<Local>) {
      return db.updateTable("oauth_start_tickets").where("ticket_hash", "=", "test");
    }
  `,
  "packages/db/other-lookup.ts": `
    import type { Kysely, Insertable } from "kysely";
    import type { DB, OauthStartTickets } from "./src/generated/db.ts";
    export function createOAuthStartTicket(db: Kysely<DB>, row: Insertable<OauthStartTickets>) {
      return db.insertInto("oauth_start_tickets").values({ ...row, ticket_hash: "test" });
    }
    export function consumeOAuthStartTicket(db: Kysely<DB>) {
      return db.updateTable("oauth_start_tickets").where("user_id", "=", "test");
    }
  `,
  "apps/web/independent.ts": `
    import { assertNever, type NotebookDto, type NotebookListResponse, type SignInMethod,
      type SourceStatus, type StudioJobStatus } from "@everlast-lm/contracts";
    import { formatDateTime } from "./src/lib/format/format.ts";
    // Real dependencies elsewhere in this file must not rescue the broken consumers.
    import type { LearningProgressDto } from "@everlast-lm/contracts";
    export function audit(row: NotebookDto, progress: LearningProgressDto) {
      return [row.title, formatDateTime(row.updated_at), Object.keys(progress.item_states_json)];
    }
    type Local = Omit<NotebookDto, "title" | "updated_at"> & { title: string; updated_at: string };
    export function NotebookCard({ notebook }: { notebook: Local }) {
      return notebook.title + formatDateTime(notebook.updated_at);
    }
    export function NotebookCounter({ list }: { list: NotebookListResponse }) {
      return String(list.notebooks_used);
    }
    export function SignInScreen({ method }: { method: SignInMethod }) {
      switch (method.kind) { case "local": return "local"; default: return "fallback"; }
    }
    export function formatSourceStatus(status: SourceStatus) {
      switch (status) { case "Ready": return "ok"; default: return assertNever(status as never); }
    }
    export function statusLabel(status: StudioJobStatus) {
      function audit(status: StudioJobStatus) {
        switch (status) {
          case "Queued": case "Running": case "Completed": case "Failed": case "Cancelled": return status;
          default: return assertNever(status);
        }
      }
      void audit;
      switch (status) { case "Queued": return "wait"; default: return "fallback"; }
    }
    export function exportLabel(format: "png" | "svg") {
      switch (format) { case "png": case "svg": return format; default: return assertNever(format); }
    }
    import { useState } from "react";
    export function useLearningProgress(progress: { item_states_json: object }) {
      const [states, setStates] = useState<object>({});
      setStates(progress.item_states_json);
      return { states };
    }
  `,
  "apps/web/decoys.ts": `
    import { assertNever, type NotebookDto, type NotebookListResponse, type SourceStatus } from "@everlast-lm/contracts";
    import { formatCount, formatDateTime } from "./src/lib/format/format.ts";
    declare const other: NotebookDto;
    export function NotebookCard({ notebook }: { notebook: { title: string; updated_at: string } }) {
      void other.title;
      void formatDateTime(other.updated_at);
      function audit(notebook: NotebookDto) { return notebook.title + formatDateTime(notebook.updated_at); }
      void audit;
      return notebook.title + formatDateTime(notebook.updated_at);
    }
    export function NotebookCounter({ list }: { list: NotebookListResponse }) {
      function audit() { return formatCount(list.notebooks_used); }
      void audit;
      return String(list.notebooks_used);
    }
    export function formatSourceStatus(status: SourceStatus) {
      switch (status) {
        case "Ready": return "ok";
        default:
          if (typeof status === "string") return "fallback";
          return assertNever(status);
      }
    }
  `,
  "apps/web/secondary-state.ts": `
    import type { LearningProgressDto } from "@everlast-lm/contracts";
    import { useState } from "react";
    export function useLearningProgress(progress: LearningProgressDto) {
      const [states, update] = useState<object>({});
      const [, setPending] = useState(false);
      update(progress.item_states_json);
      setPending(false);
      return { states };
    }
  `,
  "apps/api/independent.ts": `
    export class LearningService {
      async getProgress(stored?: { item_states_json: object }): Promise<{ progress: { item_states_json: object } }> {
        const progress = stored ?? { item_states_json: {} };
        return { progress };
      }
    }
  `,
};

const load = createConsumerLoader(fixtures);
const reasons = {
  P1: [/Notebooks\.title/],
  P2: [/NotebookCoreDto\.title/],
  P3: [/formatCount/],
  P4: [/SignInMethod/],
  P5: [/produce a string/, /formatDateTime/],
  P6: [/Sources\.title/],
  P7: [/SourceStatus/],
  P8: [/Notes\.content_md/],
  P9: [/StudioJobStatus/],
  P10: [/ticket insert/],
  P11: [/MindmapExportFormat/],
  P12: [/getProgress must return/, /learning hook/],
};

for (const id of ["P2", "P3", "P5", "P7"]) {
  test(`FR-PL-03 ${id} rejects a nested read or a fallback before the guard`, () => {
    const proof = PROOFS.find((entry) => entry.id === id);
    const index = proof.checks.findIndex(({ file }) => file.startsWith("apps/web/"));
    const fixture = load("apps/web/decoys.ts");
    assert.throws(() => proof.checks[index].verify(fixture), reasons[id][index]);
  });
}

test("P1 rejects a second, independent title origin on the mapper parameter", () => {
  const proof = PROOFS.find(({ id }) => id === "P1");
  const fixture = load("packages/db/mixed-origin.ts");
  const result = evaluateProof(proof, () => fixture);
  assert.match(result.errors[0]?.message ?? "", /Notebooks\.title/);
});

test("P12 only checks updates to the state returned by the hook", () => {
  const proof = PROOFS.find(({ id }) => id === "P12");
  const { verify } = proof.checks.find(({ file }) => file.startsWith("apps/web/"));
  verify(load("apps/web/secondary-state.ts"));
});

test("P10 requires a typed lookup even if the ticket insert is correct", () => {
  const proof = PROOFS.find(({ id }) => id === "P10");
  const fixture = load("packages/db/other-lookup.ts");
  const result = evaluateProof(proof, () => fixture);
  assert.match(result.errors[0].message, /ticket lookup/);
});

test("P1–P12 all resolve on the current consumers", () => {
  const results = runProofs(() => true, load);
  assert.deepEqual(
    results.flatMap((result) => result.errors),
    [],
  );
});

for (const proof of PROOFS.slice(1)) {
  test(`${proof.id} rejects a disconnected dependency in each required file`, () => {
    const files = proof.checks.map(({ file }) => file);
    assert.equal(files.length, ["P5", "P12"].includes(proof.id) ? 2 : 1);
    for (const [index, target] of files.entries()) {
      const project = target.split("/").slice(0, 2).join("/");
      const fixture =
        proof.id === "P10" ? "packages/db/independent-ticket.ts" : `${project}/independent.ts`;
      const disconnected = load(fixture);
      const result = evaluateProof(proof, (file) => (file === target ? disconnected : load(file)));
      assert.equal(result.pass, false);
      assert.deepEqual(
        result.errors.map(({ file }) => file),
        [target],
      );
      assert.match(result.errors[0].message, reasons[proof.id][index]);
    }
  });
}
