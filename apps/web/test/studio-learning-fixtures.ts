import { vi } from "vitest";
import type { EndpointName, LearningProgressDto, StudioPluginType } from "@everlast-lm/contracts";
import { fakeApi, type Handler } from "./support.tsx";
import { detail, NB, SRC_A, summary } from "./studio-fixtures.ts";

/** TEST-ONLY payloads and scripted API of the pedagogy and visual viewers (FR-ST-12..17). */

export const CHUNK = "0190f410-0000-7000-8000-000000000001";
export const CARD_1 = "41000000-bbbb-4000-8000-000000000001";
export const CARD_2 = "41000000-bbbb-4000-8000-000000000002";
export const QUESTION_1 = "41000000-cccc-4000-8000-000000000001";
export const QUESTION_2 = "41000000-cccc-4000-8000-000000000002";

export const cite = {
  badge_number: 1,
  chunk_id: CHUNK,
  source_id: SRC_A,
  revision: 1,
  snippet: "Maximum payload size is 200 megabytes.",
};
const cited = { source_chunk_ids: [CHUNK], citations: [cite] };

const card = (id: string, n: number) => ({
  id,
  front_text: `Card ${n} front`,
  back_text: `Card ${n} back`,
  ...cited,
});

export const flashcards = {
  cards: [card(CARD_1, 1), card(CARD_2, 2)],
  difficulty: "medium",
  target_count: 10,
  insufficient_evidence_note: "Brief source yielded 2 cards.",
  citations: [cite],
};

export const choiceQuestion = {
  id: QUESTION_1,
  type: "multiple_choice",
  prompt: "Which region hosts the database?",
  hint: "A European region.",
  options: [
    { id: "a", text: "europe-west4" },
    { id: "b", text: "us-east1" },
  ],
  correct_answer: "a",
  rubric: "europe-west4",
  explanation: "The database runs in europe-west4.",
  ...cited,
};

export const textQuestion = {
  id: QUESTION_2,
  type: "short_answer",
  prompt: "What is the maximum payload size?",
  correct_answer: "200 MB",
  rubric: "200 megabytes",
  explanation: "The maximum payload size is 200 megabytes.",
  ...cited,
};

export const quiz = {
  questions: [choiceQuestion, textQuestion],
  target_count: 10,
  difficulty: "medium",
  insufficient_evidence_note: "Brief source yielded 2 questions.",
  citations: [cite],
};

export const diagram =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100" role="img" aria-label="Flow"><rect x="10" y="10" width="80" height="40" fill="#eef"/><text x="20" y="35" font-size="12">Detection</text><text x="20" y="90" font-size="8">AI-generated illustration</text></svg>';

const overviewModule = (n: number) => ({
  id: `41000000-dddd-4000-8000-00000000000${n}`,
  title: `Module ${n}`,
  summary_md: "Cloud Run is stateless [1].",
  diagram_svg: diagram,
  flashcards: [card(`41000000-bbbb-4000-8000-00000000001${n}`, n)],
  checkpoint_quiz: [{ ...textQuestion, id: `41000000-cccc-4000-8000-00000000001${n}` }],
  citations: [cite],
});

export const overview = {
  modules: [overviewModule(1), overviewModule(2), overviewModule(3)],
  target_section_count: 3,
  insufficient_evidence_note: null,
  citations: [cite],
};

const slide = (n: number) => ({
  slide_number: n,
  layout: "key_metric_callout",
  title: `Slide ${n} title`,
  bullets: ["Availability improved"],
  visual_spec: {
    layout: "key_metric_callout",
    callout: { value: "99.95%", label: "availability" },
  },
  speaker_notes: `Notes of slide ${n}`,
  ...cited,
});

export const slideDeck = {
  slides: [1, 2, 3, 4, 5].map(slide),
  target_count: 5,
  insufficient_evidence_note: null,
  citations: [cite],
};

export const infographic = {
  style: "process_flow",
  title: "Incident response",
  structured_blocks: [{ id: "b1", heading: "Detection", body: "Alerts", badge_numbers: [1] }],
  rendered_svg: diagram,
  citations: [cite],
  source_chunk_ids: [CHUNK],
};

export const progress = (states: LearningProgressDto["item_states_json"] = {}) => ({
  progress: {
    user_id: "41000000-0000-4000-8000-000000000002",
    artifact_id: "41000000-aaaa-4000-8000-000000000001",
    notebook_id: NB,
    item_states_json: states,
    updated_at: "2026-12-13T10:00:00.000Z",
  },
});

export const itemState = (status: "mastered" | "needs_review") => ({
  status,
  attempts: 1,
  last_reviewed_at: "2026-12-13T10:00:00.000Z",
});

/** One completed artifact of `plugin_type` with its payload, plus the given handlers. */
export function artifactApi(
  plugin_type: StudioPluginType,
  payload: unknown,
  handlers: Partial<Record<EndpointName, Handler>> = {},
) {
  const row = summary("Completed", { plugin_type, subtype: "default", title: "Output" });
  const fake = fakeApi({
    listStudioArtifacts: () => ({ artifacts: [row] }),
    getStudioArtifact: () => ({ artifact: { ...detail(row), payload_json: payload } }),
    getLearningProgress: () => progress(),
    ...handlers,
  });
  const fetchBlob = vi.fn((_path: string, _body?: unknown) => Promise.resolve(new Blob(["x"])));
  Object.assign(fake.api, { fetchBlob });
  return { ...fake, fetchBlob };
}
