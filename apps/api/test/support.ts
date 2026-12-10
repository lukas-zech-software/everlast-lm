import { createTestDatabase, type TestDatabase } from "@everlast-lm/db/testing";
import { createTestApp, type TestApp, type TestAppOptions } from "../src/testing/index.ts";

/**
 * TEST-ONLY (ported from v4.0-legacy apps/api/test/support.ts, DEV-08): the real backend on an ephemeral port, a
 * fresh isolated PostgreSQL database and locally signed tokens. Test databases are created here, never by
 * `createTestApp` (specs/016 analyze decision 4).
 */

export interface TestApi {
  baseUrl: string;
  db: TestDatabase;
  app: TestApp;
  token: (user: string) => string;
  fetch: (
    path: string,
    init?: RequestInit & { as?: string | undefined; json?: unknown },
  ) => Promise<Response>;
  close: () => Promise<void>;
}

/** Parses a `Response` JSON body with an explicit expected type instead of `any`. */
export async function readJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** `options.db` reuses an existing test database; a borrowed database is not dropped on close. */
export async function startTestApi(
  options: Omit<TestAppOptions, "databaseUrl"> & { db?: TestDatabase } = {},
): Promise<TestApi> {
  const { db: borrowed, ...appOptions } = options;
  const db = borrowed ?? (await createTestDatabase());
  const app = await createTestApp({ ...appOptions, databaseUrl: db.url });
  const token = (user: string) => app.token(`local:${user}`, { email: `${user}@example.test` });
  return {
    baseUrl: app.baseUrl,
    db,
    app,
    token,
    fetch(path, init = {}) {
      const { as, json, ...rest } = init;
      const headers = new Headers(rest.headers);
      if (as !== undefined) headers.set("authorization", `Bearer ${token(as)}`);
      let body = rest.body;
      if (json !== undefined) {
        headers.set("content-type", "application/json");
        body = JSON.stringify(json);
      }
      return fetch(`${app.baseUrl}${path}`, { ...rest, headers, body: body ?? null });
    },
    async close() {
      await app.close();
      if (!borrowed) await db.drop();
    },
  };
}
