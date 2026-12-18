import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomePage } from "../src/features/home/home-page.tsx";
import { ApiError } from "../src/lib/api/errors.ts";
import { fakeApi, notebook, renderSignedIn } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/** specs/016 T079 — notebook quota in the home (FR-044, FR-025). */

describe("FR-044: notebook limit", () => {
  it("disables + New notebook at 100 / 100", async () => {
    const { api } = fakeApi({
      listNotebooks: () => ({
        notebooks: [notebook("0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e", "A")],
        notebooks_used: 100,
        notebook_limit: 100,
      }),
    });
    renderSignedIn(<HomePage />, api);
    expect((await screen.findByTestId<HTMLButtonElement>("create-notebook")).disabled).toBe(true);
    expect(screen.getByTestId("notebook-counter").textContent).toBe("100 / 100 notebooks");
  });

  it("shows a 409 envelope message in a toast", async () => {
    const { api } = fakeApi({
      listNotebooks: () => ({ notebooks: [], notebooks_used: 5, notebook_limit: 100 }),
      createNotebook: () => {
        throw new ApiError(409, "NotebookQuotaExceeded", "Notebook limit of 100 reached", "r");
      },
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("create-notebook"));
    expect((await screen.findByTestId("toast")).textContent).toBe("Notebook limit of 100 reached");
  });
});
