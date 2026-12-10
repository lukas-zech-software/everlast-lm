import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomePage } from "../src/features/home/home-page.tsx";
import { consumePendingAddSources } from "../src/lib/navigation/pending-add-sources.ts";
import { fakeApi, notebook, renderSignedIn, router } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/** specs/016 T065 — home actions (FR-033, FR-034, FR-036, FR-037). */

const A = notebook("0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e", "Alpha");
const NEW = notebook("2b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e", "Untitled notebook");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("FR-033: create", () => {
  it("creates with an idempotency key, navigates and opens Add sources once", async () => {
    const { api, call } = fakeApi({
      listNotebooks: () => ({ notebooks: [], notebooks_used: 0, notebook_limit: 100 }),
      createNotebook: () => ({ notebook: NEW }),
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("create-notebook"));
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith(`/notebook/${NEW.id}`);
    });
    const [, options] = call.mock.calls.find(([name]) => name === "createNotebook") ?? [];
    expect((options as { headers: Record<string, string> }).headers["Idempotency-Key"]).toMatch(
      /^[0-9a-f-]{36}$/,
    );
    expect(consumePendingAddSources(NEW.id)).toBe(true);
    expect(consumePendingAddSources(NEW.id)).toBe(false);
  });

  it("opening an existing card does not mark Add sources", async () => {
    const { api } = fakeApi({
      listNotebooks: () => ({ notebooks: [A], notebooks_used: 1, notebook_limit: 100 }),
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("notebook-card"));
    expect(consumePendingAddSources(A.id)).toBe(false);
  });
});

describe("FR-034 / FR-036: card menu rename and delete", () => {
  it("renames inline on Enter and on blur", async () => {
    const renames: string[] = [];
    const { api } = fakeApi({
      listNotebooks: () => ({ notebooks: [A], notebooks_used: 1, notebook_limit: 100 }),
      renameNotebook: (options) => {
        const title = (options.body as { title: string }).title;
        renames.push(title);
        return { notebook: { ...A, title } };
      },
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("card-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByTestId("card-title-input");
    fireEvent.change(input, { target: { value: "  Renamed  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getByTestId("card-title").textContent).toBe("Renamed");
    });
    fireEvent.click(screen.getByTestId("card-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    fireEvent.change(screen.getByTestId("card-title-input"), { target: { value: "Blurred" } });
    fireEvent.blur(screen.getByTestId("card-title-input"));
    await waitFor(() => {
      expect(renames).toEqual(["Renamed", "Blurred"]);
    });
  });

  it("deletes only after confirmation; Cancel sends no request", async () => {
    const { api, call } = fakeApi({
      listNotebooks: () => ({ notebooks: [A], notebooks_used: 1, notebook_limit: 100 }),
      deleteNotebook: () => ({ deletion_id: A.id, status: "Pending" }),
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("card-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    fireEvent.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", { name: "Cancel" }),
    );
    expect(call.mock.calls.some(([name]) => name === "deleteNotebook")).toBe(false);
    fireEvent.click(screen.getByTestId("card-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    fireEvent.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", { name: "Delete" }),
    );
    await waitFor(() => {
      expect(screen.queryByTestId("notebook-card")).toBeNull();
    });
  });
});
