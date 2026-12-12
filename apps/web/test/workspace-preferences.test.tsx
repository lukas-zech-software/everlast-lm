import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotebookDto } from "@everlast-lm/contracts";
import { HomePage } from "../src/features/home/home-page.tsx";
import { resolveTheme, THEME_STORAGE_KEY } from "../src/features/preferences/theme.ts";
import { OUTPUT_LANGUAGE_EVENT } from "../src/features/preferences/language-events.ts";
import { fakeApi, notebook, renderSignedIn, type Handler } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/**
 * [018-curation-text-studio] T078 — ported from v4.0-legacy apps/web/test/workspace-preferences.test.ts (FR-WM-02,
 * FR-WM-03, FR-UI-02, SC-004): grid/list view and sort persisted in localStorage, pinned notebooks first regardless
 * of sort, the empty state without sort, the emoji picker, and the settings menu applying the theme at once.
 */

const id = (n: number) => `${String(n).padStart(8, "0")}-8d5f-4c3a-9b2e-1f2a3b4c5d6e`;

function nb(n: number, title: string, fields: Partial<NotebookDto> = {}): NotebookDto {
  return notebook(id(n), title, "2026-12-10T10:00:00.000Z", fields);
}

function renderHome(notebooks: NotebookDto[], handlers: Record<string, Handler> = {}) {
  const { api, call } = fakeApi({
    listNotebooks: () => ({ notebooks, notebooks_used: notebooks.length, notebook_limit: 100 }),
    ...handlers,
  });
  const view = renderSignedIn(<HomePage />, api);
  return { call, ...view };
}

const titles = () => screen.getAllByTestId("card-title").map((el) => el.textContent);

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(() => {
  cleanup();
});

describe("FR-WM-03: view and sort", () => {
  const list = [
    nb(1, "Beta", {
      created_at: "2026-12-01T00:00:00.000Z",
      last_opened_at: "2026-12-11T09:00:00.000Z",
    }),
    nb(2, "alpha", { created_at: "2026-12-03T00:00:00.000Z" }),
    nb(3, "Alpha", { created_at: "2026-12-05T00:00:00.000Z" }),
  ];

  it("switches grid/list at once and keeps the choice after a reload", async () => {
    const first = renderHome(list);
    await screen.findByTestId("notebook-grid");
    expect(screen.getAllByTestId("notebook-card")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("view-list"));
    expect(screen.getAllByTestId("notebook-row")).toHaveLength(3);
    expect(screen.queryAllByTestId("notebook-card")).toHaveLength(0);
    expect(localStorage.getItem("everlast.home.view")).toBe("list");
    first.unmount();
    renderHome(list);
    expect(await screen.findAllByTestId("notebook-row")).toHaveLength(3);
  });

  it("sorts recent / title_asc (ties by created_at desc) / created_desc and persists the sort", async () => {
    renderHome(list);
    await screen.findByTestId("notebook-grid");
    expect(titles()).toEqual(["Beta", "Alpha", "alpha"]);
    fireEvent.change(screen.getByTestId("home-sort"), { target: { value: "title_asc" } });
    expect(titles()).toEqual(["Alpha", "alpha", "Beta"]);
    expect(localStorage.getItem("everlast.home.sort")).toBe("title_asc");
    fireEvent.change(screen.getByTestId("home-sort"), { target: { value: "created_desc" } });
    expect(titles()).toEqual(["Alpha", "alpha", "Beta"]);
  });

  it("recent ignores updated_at: last_opened_at first, then created_at; labels match the spec", async () => {
    renderHome([
      nb(4, "Edited", {
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-12T00:00:00.000Z",
      }),
      nb(5, "Newer", { created_at: "2026-12-02T00:00:00.000Z" }),
    ]);
    await screen.findByTestId("notebook-grid");
    expect(titles()).toEqual(["Newer", "Edited"]);
    const options = [...screen.getByTestId("home-sort").querySelectorAll("option")];
    expect(options.map((o) => o.textContent)).toEqual([
      "Most recently opened",
      "Title",
      "Created date",
    ]);
  });

  it("lists pinned notebooks first regardless of sort; the pin toggle persists per user", async () => {
    const { call } = renderHome(list, {
      patchNotebookPreferences: () => ({
        preferences: {
          is_pinned: true,
          input_language: null,
          output_language: null,
          effective_output_language: "en-US",
        },
      }),
    });
    await screen.findByTestId("notebook-grid");
    fireEvent.change(screen.getByTestId("home-sort"), { target: { value: "title_asc" } });
    const beta = screen.getAllByTestId("notebook-pin")[2]!;
    fireEvent.click(beta);
    await waitFor(() => {
      expect(titles()).toEqual(["Beta", "Alpha", "alpha"]);
    });
    expect(call).toHaveBeenCalledWith("patchNotebookPreferences", {
      params: { notebookId: id(1) },
      body: { is_pinned: true },
    });
    expect(screen.getAllByTestId("notebook-pin")[0]?.getAttribute("aria-pressed")).toBe("true");
  });

  it('shows "Create your first notebook" without the sort control when there are no notebooks', async () => {
    renderHome([]);
    expect((await screen.findByTestId("home-empty")).textContent).toContain(
      "Create your first notebook",
    );
    expect(screen.queryByTestId("home-sort")).toBeNull();
  });

  it("switches sort and view of 100 notebooks within 100 ms; metadata renders within 200 ms", async () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      nb(i + 10, `Notebook ${i}`, { ready_source_count: i % 7, icon_emoji: "🧪" }),
    );
    const started = performance.now();
    renderHome(many);
    await screen.findAllByTestId("card-sources");
    expect(performance.now() - started).toBeLessThan(200);
    expect(screen.getAllByTestId("card-sources")[0]?.textContent).toMatch(/^\d+ sources?$/);
    let t = performance.now();
    fireEvent.change(screen.getByTestId("home-sort"), { target: { value: "title_asc" } });
    expect(performance.now() - t).toBeLessThan(100);
    t = performance.now();
    fireEvent.click(screen.getByTestId("view-list"));
    expect(performance.now() - t).toBeLessThan(100);
  });
});

describe("FR-WM-02: icons", () => {
  it("shows the icon and source count; the emoji picker sets a custom icon", async () => {
    const { call } = renderHome([nb(1, "Biology", { ready_source_count: 1 })], {
      setNotebookIcon: (o) => ({
        notebook: nb(1, "Biology", {
          ready_source_count: 1,
          icon_emoji: (o.body as { icon_emoji: string }).icon_emoji,
          icon_source: "custom",
        }),
      }),
    });
    expect((await screen.findByTestId("card-sources")).textContent).toBe("1 source");
    fireEvent.click(screen.getByTestId("notebook-icon"));
    const picker = screen.getByTestId("emoji-picker");
    fireEvent.click(within(picker).getByRole("button", { name: "🧪" }));
    await waitFor(() => {
      expect(screen.getByTestId("notebook-icon").textContent).toBe("🧪");
    });
    expect(call).toHaveBeenCalledWith("setNotebookIcon", {
      params: { notebookId: id(1) },
      body: { icon_emoji: "🧪" },
    });
    expect(screen.queryByTestId("emoji-picker")).toBeNull();
  });
});

describe("FR-UI-02: settings menu and theme", () => {
  it("resolves system from prefers-color-scheme", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("applies the theme within 50 ms without reload and stores it locally and on the server", async () => {
    const { call } = renderHome([nb(1, "A")], {
      patchUserPreferences: (o) => ({
        preferences: {
          theme: "system",
          input_language: "auto",
          output_language: null,
          supported_output_languages: [{ tag: "de-DE", name: "German" }],
          ...(o.body as Record<string, unknown>),
        },
      }),
    });
    await screen.findByTestId("notebook-grid");
    fireEvent.click(screen.getByTestId("settings-menu"));
    const started = performance.now();
    act(() => {
      fireEvent.click(screen.getByTestId("theme-dark"));
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(performance.now() - started).toBeLessThan(50);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    await waitFor(() => {
      expect(call).toHaveBeenCalledWith("patchUserPreferences", { body: { theme: "dark" } });
    });
    const changed = vi.fn();
    window.addEventListener(OUTPUT_LANGUAGE_EVENT, changed);
    fireEvent.change(await screen.findByTestId("output-language"), {
      target: { value: "de-DE" },
    });
    await waitFor(() => {
      expect(call).toHaveBeenCalledWith("patchUserPreferences", {
        body: { output_language: "de-DE" },
      });
    });
    // T092: generated views (overview, follow-ups) refetch in the new language.
    await waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
    });
    window.removeEventListener(OUTPUT_LANGUAGE_EVENT, changed);
  });
});
