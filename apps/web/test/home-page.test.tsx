import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomePage } from "../src/features/home/home-page.tsx";
import { ApiError, ApiUnavailableError } from "../src/lib/api/errors.ts";
import { formatCount, formatDateTime } from "../src/lib/format/format.ts";
import { fakeApi, notebook, renderSignedIn, router } from "./support.tsx";

vi.mock("next/navigation", async () => {
  const support = await import("./support.tsx");
  return { useRouter: () => support.router };
});

/** specs/016 T057 — the notebook home (FR-041, FR-023, FR-025, FR-030). */

const A = notebook("0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e", "Alpha", "2026-12-09T08:30:00.000Z");
const B = notebook("1b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e", "Beta");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("FR-041: notebook grid", () => {
  it("renders cards in the returned order with titles and formatted update times", async () => {
    const { api } = fakeApi({
      listNotebooks: () => ({ notebooks: [B, A], notebooks_used: 2, notebook_limit: 100 }),
    });
    renderSignedIn(<HomePage />, api);
    await screen.findByTestId("notebook-grid");
    expect(screen.getAllByTestId("card-title").map((el) => el.textContent)).toEqual([
      "Beta",
      "Alpha",
    ]);
    expect(screen.getAllByTestId("card-updated")[1]?.textContent).toContain(
      formatDateTime(A.updated_at),
    );
    expect(screen.getByTestId("notebook-counter").textContent).toBe(
      `${formatCount(2)} / ${formatCount(100)} notebooks`,
    );
  });

  it("opens a notebook by client navigation", async () => {
    const { api } = fakeApi({
      listNotebooks: () => ({ notebooks: [A], notebooks_used: 1, notebook_limit: 100 }),
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("notebook-card"));
    expect(router.push).toHaveBeenCalledWith(`/notebook/${A.id}`);
  });
});

describe("FR-023 / FR-025: failures are visible, never blank or raw", () => {
  it("shows error-state with a working retry when the backend is unreachable", async () => {
    let attempts = 0;
    const { api } = fakeApi({
      listNotebooks: () => {
        attempts += 1;
        if (attempts === 1) throw new ApiUnavailableError();
        return { notebooks: [A], notebooks_used: 1, notebook_limit: 100 };
      },
    });
    renderSignedIn(<HomePage />, api);
    fireEvent.click(await screen.findByTestId("error-retry"));
    await screen.findByTestId("notebook-grid");
    expect(screen.queryByTestId("error-state")).toBeNull();
  });

  it("shows an error envelope's message, never raw JSON", async () => {
    const { api } = fakeApi({
      listNotebooks: () => {
        throw new ApiError(500, "InternalError", "Internal server error", "req-1");
      },
    });
    renderSignedIn(<HomePage />, api);
    const state = await screen.findByTestId("error-state");
    expect(state.textContent).toContain("Internal server error");
    expect(document.body.textContent).not.toContain("{");
  });
});
