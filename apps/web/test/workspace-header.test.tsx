import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspacePage } from "../src/features/workspace/workspace-page.tsx";
import { ApiError, ApiUnavailableError } from "../src/lib/api/errors.ts";
import { authClient, fakeApi, notebook, QUOTA, renderSignedIn, router } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/** specs/016 T064 — workspace header (FR-035, FR-036, FR-037, FR-038, FR-040). */

const ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";

function setup(rename: (title: string) => unknown) {
  let current = notebook(ID, "Original");
  const { api, call } = fakeApi({
    getNotebook: () => ({ notebook: current, quota: QUOTA }),
    renameNotebook: (options) => {
      const result = rename((options.body as { title: string }).title);
      current = (result as { notebook: typeof current }).notebook;
      return result;
    },
    deleteNotebook: () => ({ deletion_id: ID, status: "Pending" }),
  });
  renderSignedIn(<WorkspacePage notebookId={ID} />, api);
  return { call };
}

const ok = (title: string) => ({ notebook: notebook(ID, title) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("FR-035: title editing", () => {
  it("saves the trimmed title on Enter and on blur", async () => {
    const { call } = setup(ok);
    const title = await screen.findByTestId<HTMLInputElement>("notebook-title");
    fireEvent.change(title, { target: { value: "  Renamed 🔬 " } });
    fireEvent.keyDown(title, { key: "Enter" });
    await waitFor(() => {
      expect(title.value).toBe("Renamed 🔬");
    });
    fireEvent.change(title, { target: { value: "Blurred" } });
    fireEvent.blur(title);
    await waitFor(() => {
      expect(call.mock.calls.filter(([name]) => name === "renameNotebook")).toHaveLength(2);
    });
  });

  it("discards edits on Escape without renaming", async () => {
    const { call } = setup(ok);
    const title = await screen.findByTestId<HTMLInputElement>("notebook-title");
    title.focus();
    fireEvent.change(title, { target: { value: "Cancelled" } });
    fireEvent.keyDown(title, { key: "Escape" });
    expect(title.value).toBe("Original");
    await Promise.resolve();
    expect(call.mock.calls.some(([name]) => name === "renameNotebook")).toBe(false);
  });

  it("rejects whitespace with a toast and restores the saved title", async () => {
    const { call } = setup(ok);
    const title = await screen.findByTestId<HTMLInputElement>("notebook-title");
    fireEvent.change(title, { target: { value: "   " } });
    fireEvent.blur(title);
    expect((await screen.findByTestId("toast")).textContent).toContain("Title cannot be empty");
    expect(title.value).toBe("Original");
    expect(call.mock.calls.some(([name]) => name === "renameNotebook")).toBe(false);
  });

  it("rejects 101 code points without truncation", async () => {
    const { call } = setup(ok);
    const title = await screen.findByTestId<HTMLInputElement>("notebook-title");
    fireEvent.change(title, { target: { value: "é".repeat(101) } });
    fireEvent.keyDown(title, { key: "Enter" });
    await screen.findByTestId("toast");
    expect(title.value).toBe("Original");
    expect(call.mock.calls.some(([name]) => name === "renameNotebook")).toBe(false);
  });

  it("reverts and explains when the network fails", async () => {
    setup(() => {
      throw new ApiUnavailableError();
    });
    const title = await screen.findByTestId<HTMLInputElement>("notebook-title");
    fireEvent.change(title, { target: { value: "Will fail" } });
    fireEvent.keyDown(title, { key: "Enter" });
    expect((await screen.findByTestId("toast")).textContent).toContain(
      "previous title was restored",
    );
    expect(title.value).toBe("Original");
  });

  it("shows notebook-missing when the notebook was deleted elsewhere", async () => {
    setup(() => {
      throw new ApiError(404, "NotebookNotFound", "Notebook no longer exists", "r");
    });
    const title = await screen.findByTestId("notebook-title");
    fireEvent.change(title, { target: { value: "Edit after delete" } });
    fireEvent.keyDown(title, { key: "Enter" });
    expect((await screen.findByTestId("notebook-missing")).textContent).toContain(
      "Notebook no longer exists",
    );
  });
});

describe("FR-036 / FR-040: delete and profile", () => {
  it("deletes after confirmation and returns home", async () => {
    setup(ok);
    fireEvent.click(await screen.findByTestId("delete-notebook"));
    fireEvent.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", { name: "Delete" }),
    );
    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith("/");
    });
  });

  it("shows the signed-in user and signs out", async () => {
    setup(ok);
    const profile = await screen.findByTestId("user-profile");
    expect(profile.textContent).toContain("dev@example.test");
    fireEvent.click(within(profile).getByRole("button", { name: "Sign out" }));
    expect(authClient.signOut).toHaveBeenCalled();
  });
});
