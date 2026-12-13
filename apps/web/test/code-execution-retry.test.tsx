import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VisibleChatMessageDto } from "@everlast-lm/contracts";
import { CodeExecution } from "../src/features/chat/code-execution.tsx";
import { A1, A2, ART, attempt, chartUrl, message, trace } from "./code-execution-fixtures.ts";

/**
 * [019-multimodal-analytics] T031 — ported from v4.0-legacy apps/web/test/code-execution-retry.test.ts (FR-GC-08):
 * both attempts in order with final/published markers; terminal errors without charts or downloads.
 */

afterEach(cleanup);

type Failure = NonNullable<
  NonNullable<VisibleChatMessageDto["code_execution_trace"]>["failure_code"]
>;

const blob = () => Promise.resolve(new Blob([], { type: "image/png" }));

describe("T031 retry drawer and terminal errors", () => {
  it("WEB-RTY-01: after a correction only the final attempt is marked final and published", () => {
    const fetchChart = vi.fn(() => new Promise<Blob>(() => undefined));
    render(
      <CodeExecution
        locale="en"
        fetchChart={fetchChart}
        message={{
          ...message,
          code_execution_trace: trace(
            [
              attempt(A1, 1, {
                exit_code: 1,
                stderr: "ZeroDivisionError: division by zero",
                terminal_reason: "PythonException",
              }),
              attempt(A2, 2, { artifacts: [chartUrl(ART)] }),
            ],
            { published_artifact_ids: [ART] },
          ),
        }}
      />,
    );
    const attempts = screen.getAllByTestId("code-attempt");
    expect(attempts.map((a) => a.getAttribute("data-ordinal"))).toEqual(["1", "2"]);
    expect(attempts.map((a) => a.getAttribute("data-final"))).toEqual(["false", "true"]);
    expect(attempts[0]!.textContent).toContain("ZeroDivisionError");
    expect(attempts[0]!.textContent).toContain("not published");
    expect(attempts[1]!.textContent).toContain("Final attempt");
    expect(screen.getAllByTestId("code-published")).toHaveLength(1);
    expect(fetchChart).toHaveBeenCalledExactlyOnceWith(chartUrl(ART));
  });

  it.each<["TimedOut" | "Failed", Failure, number]>([
    ["TimedOut", "ExecutionTimeout", 1],
    ["Failed", "MemoryLimitExceeded", 1],
    ["Failed", "PythonException", 2],
  ])("WEB-RTY-02 (%s/%s): no chart, download or published marker", (state, failure, count) => {
    const attempts = [A1, A2]
      .slice(0, count)
      .map((id, i) => attempt(id, i === 0 ? 1 : 2, { exit_code: null, terminal_reason: failure }));
    const fetchChart = vi.fn(blob);
    const { container } = render(
      <CodeExecution
        locale="en"
        fetchChart={fetchChart}
        message={{
          ...message,
          kind: "refusal",
          content: "The calculation could not be completed.",
          code_execution_trace: trace(attempts, { state, failure_code: failure }),
        }}
      />,
    );
    expect(fetchChart).not.toHaveBeenCalled();
    expect(screen.queryByTestId("chart-download")).toBeNull();
    expect(screen.queryByTestId("code-published")).toBeNull();
    expect(screen.getAllByTestId("code-attempt")).toHaveLength(count);
    expect(container.textContent).toContain("Exit code: none");
  });

  it("WEB-RTY-03: stderr and code containing markup stay text", () => {
    const { container } = render(
      <CodeExecution
        locale="en"
        fetchChart={blob}
        message={{
          ...message,
          kind: "refusal",
          code_execution_trace: trace(
            [
              attempt(A1, 1, {
                code: "<script>alert(1)</script>",
                stderr: "<img src=x onerror=alert(2)>",
                terminal_reason: "PythonException",
              }),
            ],
            { state: "Failed", failure_code: "PythonException" },
          ),
        }}
      />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(2)>");
  });
});
