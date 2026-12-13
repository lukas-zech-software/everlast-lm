import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspacePage } from "../src/features/workspace/workspace-page.tsx";
import { ApiError, ApiUnavailableError } from "../src/lib/api/errors.ts";
import { markPendingAddSources } from "../src/lib/navigation/pending-add-sources.ts";
import { fakeApi, notebook, QUOTA, renderSignedIn, router } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/** specs/016 T066, T103 — workspace page (FR-033, FR-039, FR-023). */

const ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("FR-033: Add sources frame", () => {
  it("opens right after creation and closes", async () => {
    markPendingAddSources(ID);
    const { api } = fakeApi({
      getNotebook: () => ({ notebook: notebook(ID, "New"), quota: QUOTA }),
    });
    renderSignedIn(<WorkspacePage notebookId={ID} />, api);
    const dialog = await screen.findByTestId("add-sources-modal");
    expect(dialog.textContent).toContain("Add sources");
    expect(dialog.querySelector('input[type="file"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId("close-add-sources"));
    expect(screen.queryByTestId("add-sources-modal")).toBeNull();
  });

  it("does not open on a direct load", async () => {
    const { api } = fakeApi({
      getNotebook: () => ({ notebook: notebook(ID, "Old"), quota: QUOTA }),
    });
    renderSignedIn(<WorkspacePage notebookId={ID} />, api);
    await screen.findByTestId("notebook-title");
    expect(screen.queryByTestId("add-sources-modal")).toBeNull();
  });
});

describe("FR-039: deleted or unknown notebooks", () => {
  it("shows Notebook no longer exists without content and returns home", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { api } = fakeApi({
      getNotebook: () => {
        throw new ApiError(404, "NotebookNotFound", "Notebook no longer exists", "r");
      },
    });
    renderSignedIn(<WorkspacePage notebookId={ID} />, api);
    expect((await screen.findByTestId("notebook-missing")).textContent).toContain(
      "Notebook no longer exists",
    );
    expect(screen.queryByTestId("notebook-title")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(router.push).toHaveBeenCalledWith("/");
  });
});

describe("FR-023 / US4-AC2: backend unreachable", () => {
  it("shows error-state with a working retry instead of a blank page", async () => {
    let attempts = 0;
    const { api } = fakeApi({
      getNotebook: () => {
        attempts += 1;
        if (attempts === 1) throw new ApiUnavailableError();
        return { notebook: notebook(ID, "Back again"), quota: QUOTA };
      },
    });
    renderSignedIn(<WorkspacePage notebookId={ID} />, api);
    expect(await screen.findByTestId("error-state")).toBeTruthy();
    expect(screen.queryByTestId("notebook-title")).toBeNull();
    fireEvent.click(screen.getByTestId("error-retry"));
    const title = await screen.findByTestId("notebook-title");
    expect((title as HTMLInputElement).value).toBe("Back again");
    expect(screen.queryByTestId("error-state")).toBeNull();
    expect(attempts).toBe(2);
  });
});

describe("FR-SI-01 / D11: Google Picker entry", () => {
  const connection = {
    id: "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6f",
    provider: "google",
    account_label: "owner@example.test",
    scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    created_at: "2026-12-10T09:00:00.000Z",
  };
  const picker = {
    developer_key: "public-browser-key",
    app_id: "123456789",
    client_id: "client.apps.example.test",
    scope: "https://www.googleapis.com/auth/drive.file",
  };

  it.each([
    ["without", null, 0],
    ["with", picker, 1],
  ])("offers it only when configured (%s Picker identifiers)", async (_name, config, buttons) => {
    markPendingAddSources(ID);
    const { api } = fakeApi({
      getNotebook: () => ({ notebook: notebook(ID, "Drive"), quota: QUOTA }),
      listDriveConnections: () => ({ connections: [connection], picker: config }),
    });
    renderSignedIn(<WorkspacePage notebookId={ID} />, api);
    fireEvent.click(await screen.findByTestId("add-drive"));
    await screen.findByTestId("drive-account");
    expect(screen.queryAllByTestId("drive-picker")).toHaveLength(buttons);
  });
});
