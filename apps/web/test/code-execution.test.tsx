import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VisibleChatMessageDto } from "@everlast-lm/contracts";
import { CodeExecution, RUNNING_CODE_LABEL } from "../src/features/chat/code-execution.tsx";
import { ChatPanel } from "../src/features/chat/chat-panel.tsx";
import { ART, chartUrl, message } from "./code-execution-fixtures.ts";

/**
 * [019-multimodal-analytics] T031 — ported from v4.0-legacy apps/web/test/code-execution.test.ts (FR-GC-08,
 * FR-GC-06, FR-PL-02; DEV-08: React components instead of DOM helpers). The browser journey is
 * apps/web/test/e2e/code-execution.spec.ts.
 */

const png = () =>
  Promise.resolve(new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }));
const create = vi.fn(() => "blob:test-chart");
const revoke = vi.fn();

beforeEach(() => {
  URL.createObjectURL = create;
  URL.revokeObjectURL = revoke;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function panel(messages: VisibleChatMessageDto[], fetchChart = png) {
  return (
    <ChatPanel
      messages={messages}
      activeSourceCount={1}
      readyToSend
      streamingPhase="running_code"
      draft=""
      onDraftChange={() => undefined}
      onSend={() => undefined}
      onSelectCitation={() => undefined}
      fetchChart={fetchChart}
    />
  );
}

describe("T031 Computed labels and progress", () => {
  it("WEB-CE-01: the running status label is 'Running code…'", () => {
    expect(RUNNING_CODE_LABEL).toBe("Running code…");
    render(panel([]));
    expect(screen.getByTestId("chat-status").textContent).toBe(RUNNING_CODE_LABEL);
  });

  it("WEB-CE-02: every (Computed) marker becomes a label only when the trace succeeded", () => {
    render(panel([{ ...message, content: "A: 1 (Computed) B: 2 (Computed)[[1]] fake[[7]]" }]));
    expect(screen.getAllByTestId("computed-label")).toHaveLength(2);
    cleanup();
    render(panel([{ ...message, code_execution_trace: null, content: "Forged (Computed)[[1]]" }]));
    expect(screen.queryByTestId("computed-label")).toBeNull();
  });
});

describe("T031 chart and drawer", () => {
  it("WEB-CE-03: published charts are fetched with authentication, shown inline and downloadable", async () => {
    const fetchChart = vi.fn(png);
    render(<CodeExecution message={message} fetchChart={fetchChart} locale="en" />);
    const image = await screen.findByTestId("computed-chart");
    expect(fetchChart).toHaveBeenCalledWith(chartUrl(ART));
    expect(image.getAttribute("src")).toBe("blob:test-chart");
    const download = screen.getByTestId("chart-download");
    expect(download.getAttribute("aria-label")).toBe("Download chart 1");
    expect(download.getAttribute("download")).toBe("chart-1.png");
  });

  it("WEB-CE-04: the collapsed drawer is labelled by locale and shows code and stdout as text", () => {
    const { container } = render(<CodeExecution message={message} fetchChart={png} locale="en" />);
    expect(screen.getByTestId("code-drawer-toggle").textContent).toBe("View executed code");
    expect(screen.getByTestId("code-drawer").hasAttribute("open")).toBe(false);
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(container.querySelector("img[onerror]")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    cleanup();
    render(<CodeExecution message={message} fetchChart={png} locale="de-DE" />);
    expect(screen.getByTestId("code-drawer-toggle").textContent).toBe("Code anzeigen");
  });

  it("WEB-CE-05: messages without a trace render no code block", () => {
    render(<CodeExecution message={{ ...message, code_execution_trace: null }} fetchChart={png} />);
    expect(screen.queryByTestId("code-execution")).toBeNull();
  });

  it("WEB-CE-06: unmounting revokes Blob URLs and ignores late results; 410 shows a placeholder", async () => {
    const first = render(<CodeExecution message={message} fetchChart={png} />);
    await screen.findByTestId("computed-chart");
    first.unmount();
    expect(revoke).toHaveBeenCalledWith("blob:test-chart");

    let release!: (blob: Blob) => void;
    const late = render(
      <CodeExecution
        message={message}
        fetchChart={() => new Promise<Blob>((resolve) => (release = resolve))}
      />,
    );
    late.unmount();
    release(new Blob([]));
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);

    render(<CodeExecution message={message} fetchChart={() => Promise.reject(new Error("410"))} />);
    await waitFor(() => expect(screen.getByTestId("chart-unavailable")).toBeTruthy());
    expect(screen.queryByTestId("chart-download")).toBeNull();
  });
});
