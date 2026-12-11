import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NotebookQuota, SourceDto } from "@everlast-lm/contracts";
import { AddSourcesDialog } from "../src/features/sources/add-sources-dialog.tsx";
import { SourceStatusBadge } from "../src/features/sources/source-status-badge.tsx";
import { SourcesPanel } from "../src/features/sources/sources-panel.tsx";

/**
 * specs/017 T019 — AddSourcesDialog, SourceStatusBadge (assertNever), and SourcesPanel quota/upload tests
 * (FR-SI-01, FR-WM-07, FR-PL-03).
 */

afterEach(() => {
  cleanup();
});

const NOTEBOOK_ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";
const QUOTA_OPEN: NotebookQuota = {
  notebooks_used: 1,
  notebook_limit: 100,
  sources_used: 2,
  source_limit: 50,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};
const QUOTA_FULL: NotebookQuota = { ...QUOTA_OPEN, sources_used: 50 };

function makeSource(overrides: Partial<SourceDto> = {}): SourceDto {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    notebook_id: NOTEBOOK_ID,
    title: "Policy.pdf",
    media_type: "application/pdf",
    status: "Ready",
    byte_size: 100,
    word_count: 25,
    revision: 1,
    error: null,
    created_at: "2026-12-10T10:00:00.000Z",
    updated_at: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("FR-PL-03: SourceStatusBadge renders status exhaustively", () => {
  it("renders Uploading, Processing, Ready, and Failed states", () => {
    const { rerender } = render(
      <SourceStatusBadge status="Uploading" mediaType="application/pdf" />,
    );
    expect(screen.getByText("Uploading")).toBeTruthy();
    rerender(<SourceStatusBadge status="Processing" mediaType="text/markdown" />);
    expect(screen.getByText("Processing")).toBeTruthy();
    rerender(<SourceStatusBadge status="Ready" mediaType="copied_text" />);
    expect(screen.getByText("Ready")).toBeTruthy();
    rerender(<SourceStatusBadge status="Failed" mediaType="text/plain" />);
    expect(screen.getByText("Failed")).toBeTruthy();
  });
});

describe("PR #230 review: AddSourcesDialog keeps pasted text when insertion fails", () => {
  it("restores the pasted text after a failed insert and clears it after a successful one", async () => {
    let succeed = false;
    const onSubmitText = vi.fn(() => Promise.resolve(succeed));
    render(
      <AddSourcesDialog
        open
        quota={QUOTA_OPEN}
        busy={false}
        onClose={vi.fn()}
        onUploadFiles={vi.fn(() => Promise.resolve())}
        onSubmitCopiedText={onSubmitText}
      />,
    );
    fireEvent.click(screen.getByTestId("copied-text"));
    fireEvent.change(screen.getByTestId("paste-text"), { target: { value: "Keep me" } });
    fireEvent.click(screen.getByTestId("insert-text"));
    await waitFor(() => {
      expect(screen.getByTestId<HTMLTextAreaElement>("paste-text").value).toBe("Keep me");
    });
    succeed = true;
    fireEvent.click(screen.getByTestId("insert-text"));
    await waitFor(() => {
      expect(onSubmitText).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId<HTMLTextAreaElement>("paste-text").value).toBe("");
  });
});

describe("FR-SI-01 / FR-WM-07: AddSourcesDialog", () => {
  it("supports file upload dropzone, Copied text insert, and disables dropzone at limit", () => {
    const onUploadFiles = vi.fn(() => Promise.resolve());
    const onSubmitText = vi.fn(() => Promise.resolve(true));
    const onClose = vi.fn();

    const { rerender } = render(
      <AddSourcesDialog
        open
        quota={QUOTA_OPEN}
        busy={false}
        onClose={onClose}
        onUploadFiles={onUploadFiles}
        onSubmitCopiedText={onSubmitText}
      />,
    );
    expect(screen.getByText(/Upload files: PDF, \.txt, Markdown/i)).toBeTruthy();
    fireEvent.click(screen.getByTestId("copied-text"));
    fireEvent.change(screen.getByTestId("paste-text"), {
      target: { value: "Meeting notes" },
    });
    fireEvent.click(screen.getByTestId("insert-text"));
    expect(onSubmitText).toHaveBeenCalledWith("Meeting notes");

    fireEvent.click(screen.getByTestId("upload-tab"));
    rerender(
      <AddSourcesDialog
        open
        quota={QUOTA_FULL}
        busy={false}
        onClose={onClose}
        onUploadFiles={onUploadFiles}
        onSubmitCopiedText={onSubmitText}
      />,
    );
    expect(screen.getByTestId<HTMLInputElement>("file-input").disabled).toBe(true);
  });
});

describe("FR-WM-07: SourcesPanel quota counter and Failed row dismissal", () => {
  it("displays n / N_max, disables + Add source at limit, and dismisses Failed rows", () => {
    const onDismissError = vi.fn(() => Promise.resolve());
    const failed = makeSource({
      status: "Failed",
      error: { code: "EmptyFile", message: "File is empty" },
    });

    const { rerender } = render(
      <SourcesPanel
        sources={[failed]}
        quota={QUOTA_OPEN}
        activeSourceIds={[]}
        onToggleSource={vi.fn()}
        onToggleAll={vi.fn()}
        onOpenAddSources={vi.fn()}
        onInspectSource={vi.fn()}
        onDismissError={onDismissError}
      />,
    );
    expect(screen.getByTestId("source-quota").textContent).toBe("2 / 50 sources");
    expect(screen.getByTestId<HTMLButtonElement>("add-source").disabled).toBe(false);
    expect(screen.getByTestId("source-error").textContent).toBe("File is empty");
    fireEvent.click(screen.getByTestId("dismiss-source-error"));
    expect(onDismissError).toHaveBeenCalledWith(failed.id);

    rerender(
      <SourcesPanel
        sources={[makeSource()]}
        quota={QUOTA_FULL}
        activeSourceIds={[]}
        onToggleSource={vi.fn()}
        onToggleAll={vi.fn()}
        onOpenAddSources={vi.fn()}
        onInspectSource={vi.fn()}
        onDismissError={onDismissError}
      />,
    );
    expect(screen.getByTestId("source-quota").textContent).toBe("50 / 50 sources");
    expect(screen.getByTestId<HTMLButtonElement>("add-source").disabled).toBe(true);
  });
});
