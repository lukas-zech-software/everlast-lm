import type { VisibleChatMessageDto } from "@everlast-lm/contracts";

/** TEST-ONLY computed-message fixtures for the web code-execution suites. */

export const NB = "11111111-1111-4111-8111-111111111111";
export const MSG = "44444444-4444-4444-8444-444444444444";
export const ART = "55555555-5555-4555-8555-555555555555";
export const A1 = "66666666-6666-4666-8666-666666666661";
export const A2 = "66666666-6666-4666-8666-666666666662";
const CHUNK = "018f6b40-0001-7000-8000-000000000001";

export const chartUrl = (artifact: string) =>
  `/api/notebooks/${NB}/chat/messages/${MSG}/charts/${artifact}`;

type Trace = NonNullable<VisibleChatMessageDto["code_execution_trace"]>;
export type TraceAttempt = Trace["attempts"][number];

export const attempt = (
  id: string,
  ordinal: 1 | 2,
  extra: Partial<TraceAttempt> = {},
): TraceAttempt => ({
  attempt_id: id,
  ordinal,
  code: `# attempt ${ordinal}`,
  stdout: "",
  stderr: "",
  exit_code: 0,
  started_at: "2026-10-23T10:00:00.000Z",
  ended_at: "2026-10-23T10:00:01.000Z",
  terminal_reason: "Succeeded",
  artifacts: [],
  ...extra,
});

export const trace = (attempts: TraceAttempt[], extra: Partial<Trace> = {}): Trace => ({
  schema_version: 1,
  execution_id: "77777777-7777-4777-8777-777777777777",
  state: "Succeeded",
  attempts,
  final_attempt_id: attempts.at(-1)!.attempt_id,
  published_artifact_ids: [],
  failure_code: null,
  computed_results: [],
  ...extra,
});

export const message: VisibleChatMessageDto = {
  id: MSG,
  turn_id: "88888888-8888-4888-8888-888888888888",
  role: "assistant",
  kind: "answer",
  content: "Population standard deviation: 3.4520525295346633 ms (Computed)[[1]]",
  unavailable_reason: null,
  citations: [
    {
      badge_number: 1,
      source_id: "22222222-2222-4222-8222-222222222222",
      chunk_id: CHUNK,
      status: "available",
      source_title: "Latency.pdf",
      source_media_type: "application/pdf",
      snippet: "Jan 2025: 1 ms",
      locator: { page_number: 1, start_offset: 0, end_offset: 5 },
    },
  ],
  code_execution_trace: trace(
    [
      attempt(A1, 1, {
        code: "import statistics\n# <img src=x onerror=alert(1)>\nemit('sd', 1)",
        stdout: "done <script>alert(1)</script>\n",
        artifacts: [chartUrl(ART)],
      }),
    ],
    {
      published_artifact_ids: [ART],
      computed_results: [
        {
          label: "Population standard deviation",
          value: "3.4520525295346633",
          unit: "ms",
          citations: [CHUNK],
        },
      ],
    },
  ),
  created_at: "2026-10-23T10:00:01.000Z",
};
