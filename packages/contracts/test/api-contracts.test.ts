import { describe, expect, it } from "vitest";
import {
  AppErrorCodeSchema,
  AuthConfigResponseSchema,
  CreateNotebookBodySchema,
  DEFAULT_NOTEBOOK_TITLE,
  ENDPOINTS,
  ErrorEnvelopeSchema,
  LocalLoginBodySchema,
  NotebookDeletionSchema,
  NotebookListResponseSchema,
  NotebookQuotaSchema,
  RenameNotebookBodySchema,
  SignInMethodSchema,
  assertNever,
} from "../src/index.ts";

/**
 * specs/016 T014 — shared API contracts of package 4.5.1 (FR-PL-01, FR-PL-03, FR-WM-01, FR-WM-04, FR-WM-07, FR-016).
 * Backend controllers and the frontend API client are typed from these schemas and the ENDPOINTS manifest.
 */

const NOTEBOOK = {
  id: "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e",
  title: "Research",
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
};
const FIREBASE = { api_key: "public-key", auth_domain: "project.firebaseapp.com" };

describe("FR-016: one error-code enum and the shared envelope", () => {
  it("accepts every code the 4.5.1 backend emits, including the new ServiceUnavailable", () => {
    for (const code of [
      "Unauthenticated",
      "Forbidden",
      "NotFound",
      "NotebookNotFound",
      "DeletionNotFound",
      "ValidationFailed",
      "NotebookQuotaExceeded",
      "PayloadTooLarge",
      "ServiceUnavailable",
      "InternalError",
    ]) {
      expect(AppErrorCodeSchema.parse(code)).toBe(code);
    }
    expect(AppErrorCodeSchema.safeParse("Teapot").success).toBe(false);
  });

  it("validates { error: { code, message, details? }, request_id }", () => {
    const envelope = {
      error: {
        code: "ValidationFailed",
        message: "Request validation failed",
        details: { issues: [{ path: ["title"], message: "Too long" }] },
      },
      request_id: "req-1",
    };
    expect(ErrorEnvelopeSchema.parse(envelope)).toEqual(envelope);
    expect(
      ErrorEnvelopeSchema.safeParse({ error: { code: "NotFound", message: "x" } }).success,
    ).toBe(false);
  });
});

describe("FR-WM-01: notebook request schemas are strict and trim titles (1–100 code points)", () => {
  it("create: missing or whitespace-only title becomes the default; unknown fields fail", () => {
    expect(CreateNotebookBodySchema.parse({})).toEqual({ title: DEFAULT_NOTEBOOK_TITLE });
    expect(CreateNotebookBodySchema.parse({ title: "   " })).toEqual({
      title: DEFAULT_NOTEBOOK_TITLE,
    });
    expect(CreateNotebookBodySchema.parse({ title: "  Plan  " })).toEqual({ title: "Plan" });
    expect(CreateNotebookBodySchema.safeParse({ owner_id: "x" }).success).toBe(false);
    expect(CreateNotebookBodySchema.safeParse({ title: "x".repeat(101) }).success).toBe(false);
  });

  it("rename: trims, counts code points, rejects without truncation", () => {
    expect(RenameNotebookBodySchema.parse({ title: "  Renamed 🔬 " })).toEqual({
      title: "Renamed 🔬",
    });
    expect(RenameNotebookBodySchema.parse({ title: "é".repeat(100) }).title).toHaveLength(100);
    expect(RenameNotebookBodySchema.parse({ title: "🔬".repeat(100) }).title).toBe(
      "🔬".repeat(100),
    );
    for (const bad of [
      { title: "   " },
      { title: "x".repeat(101) },
      { title: "ok", extra: true },
      {},
    ]) {
      expect(RenameNotebookBodySchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("FR-WM-04 / D22: sign-in configuration", () => {
  it("SignInMethod is a union discriminated by kind", () => {
    expect(SignInMethodSchema.parse({ kind: "local" })).toEqual({ kind: "local" });
    expect(SignInMethodSchema.parse({ kind: "password", firebase: FIREBASE }).kind).toBe(
      "password",
    );
    expect(
      SignInMethodSchema.parse({
        kind: "oidc",
        provider_id: "oidc.corporate",
        firebase: { ...FIREBASE, tenant_id: "tenant-1" },
      }).kind,
    ).toBe("oidc");
    expect(
      SignInMethodSchema.parse({ kind: "saml", provider_id: "saml.idp", firebase: FIREBASE }).kind,
    ).toBe("saml");
    expect(SignInMethodSchema.safeParse({ kind: "passkey" }).success).toBe(false);
    expect(SignInMethodSchema.safeParse({ kind: "oidc", firebase: FIREBASE }).success).toBe(false);
    expect(AuthConfigResponseSchema.parse({ method: { kind: "local" } })).toEqual({
      method: { kind: "local" },
    });
  });

  it("local sign-in email is trimmed, 3–320 chars and contains @", () => {
    expect(LocalLoginBodySchema.parse({ email: "  a@b  " })).toEqual({ email: "a@b" });
    expect(LocalLoginBodySchema.safeParse({ email: "ab" }).success).toBe(false);
    expect(LocalLoginBodySchema.safeParse({ email: "abc" }).success).toBe(false);
    expect(LocalLoginBodySchema.safeParse({ email: `${"a".repeat(317)}@b.c` }).success).toBe(false);
    expect(LocalLoginBodySchema.safeParse({ email: "a@b", extra: 1 }).success).toBe(false);
  });
});

describe("FR-WM-01 / FR-WM-07: response schemas", () => {
  it("lists notebooks with notebook counts and no owner identity", () => {
    const list = { notebooks: [NOTEBOOK], notebooks_used: 1, notebook_limit: 100 };
    expect(NotebookListResponseSchema.parse(list)).toEqual(list);
    expect(
      NotebookListResponseSchema.safeParse({
        ...list,
        notebooks: [{ ...NOTEBOOK, owner_id: "u" }],
      }).success,
    ).toBe(false);
  });

  it("reports the authoritative quota", () => {
    const quota = {
      notebooks_used: 1,
      notebook_limit: 100,
      sources_used: 0,
      source_limit: 50,
      max_source_bytes: 200_000_000,
      max_source_words: 500_000,
    };
    expect(NotebookQuotaSchema.parse(quota)).toEqual(quota);
    expect(NotebookQuotaSchema.safeParse({ ...quota, notebooks_used: "1" }).success).toBe(false);
  });

  it("deletion status is Pending, Running or Purged", () => {
    for (const status of ["Pending", "Running", "Purged"]) {
      expect(NotebookDeletionSchema.parse({ deletion_id: NOTEBOOK.id, status }).status).toBe(
        status,
      );
    }
    expect(
      NotebookDeletionSchema.safeParse({ deletion_id: NOTEBOOK.id, status: "Done" }).success,
    ).toBe(false);
  });
});

describe("FR-029: the endpoint manifest matches contracts/http-api.md", () => {
  it("names every 4.5.1 endpoint with its method, path, visibility and success status", () => {
    const table = Object.entries(ENDPOINTS).map(([name, e]) => [
      name,
      e.method,
      e.path,
      e.public,
      e.successStatus,
    ]);
    expect(table).toEqual([
      ["health", "GET", "/healthz", true, 200],
      ["readiness", "GET", "/readyz", true, 200],
      ["authConfig", "GET", "/auth/config", true, 200],
      ["localLogin", "POST", "/auth/local/login", true, 200],
      ["listNotebooks", "GET", "/api/notebooks", false, 200],
      ["createNotebook", "POST", "/api/notebooks", false, 201],
      ["getNotebook", "GET", "/api/notebooks/:notebookId", false, 200],
      ["renameNotebook", "PATCH", "/api/notebooks/:notebookId", false, 200],
      ["deleteNotebook", "DELETE", "/api/notebooks/:notebookId", false, 202],
      ["getNotebookQuota", "GET", "/api/notebooks/:notebookId/quota", false, 200],
      ["getNotebookDeletion", "GET", "/api/notebook-deletions/:deletionId", false, 200],
    ]);
  });
});

describe("FR-030: assertNever", () => {
  it("throws when reached at runtime", () => {
    expect(() => assertNever("unexpected" as never)).toThrow(/Unexpected value/);
  });
});
