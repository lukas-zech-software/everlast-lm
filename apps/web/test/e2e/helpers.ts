import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { API_URL } from "./ports.ts";

/**
 * TEST-ONLY E2E helpers, ported from v4.0-legacy apps/web/test/helpers.ts (DEV-08: the backend is now a separate
 * origin, so API calls use `API_URL`): sign in through the real UI; seed data through the real authenticated API.
 */

let counter = 0;
export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${counter++}@example.test`;
}

export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/");
  await page.getByTestId("signin-email").fill(email);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("notebook-grid")).toBeVisible();
}

export async function token(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${API_URL}/auth/local/login`, { data: { email } });
  return ((await res.json()) as { id_token: string }).id_token;
}

export async function apiCall<T>(
  request: APIRequestContext,
  email: string,
  method: string,
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await request.fetch(`${API_URL}${path}`, {
    method,
    headers: { authorization: `Bearer ${await token(request, email)}` },
    ...(data === undefined ? {} : { data }),
  });
  expect(res.ok(), `${method} ${path} → ${String(res.status())} ${await res.text()}`).toBe(true);
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

export async function createNotebook(
  request: APIRequestContext,
  email: string,
  title?: string,
): Promise<string> {
  const body = await apiCall<{ notebook: { id: string } }>(
    request,
    email,
    "POST",
    "/api/notebooks",
    title === undefined ? {} : { title },
  );
  return body.notebook.id;
}
