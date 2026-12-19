import type { Media, Still } from "../lib/media-policy";

const still = (filename: string, label: string, alt: string, caption: string): Still => ({
  kind: "still",
  state: "pending",
  aspect: "16 / 9",
  filename,
  label,
  alt,
  caption,
});

export const media: Record<string, Media> = {
  S01: still(
    "workspace.png",
    "Notebook workspace",
    "The library notebook shows two selected sources, a cited answer and Studio tools.",
    "The workspace brings sources, chat and Studio into one notebook.",
  ),
  S02: still(
    "answer.png",
    "Cited answer",
    "The answer gives the study room hours and cites Opening hours.",
    "The citation identifies the source behind the schedule.",
  ),
  S03: still(
    "citation.png",
    "Source inspector",
    "The source inspector highlights the schedule beside the answer.",
    "The source inspector opens the passage used by the answer.",
  ),
  S04: still(
    "scope.png",
    "Changed source selection",
    "With only the pilot brief selected, the schedule is no longer supported.",
    "With the schedule out of scope, the pilot brief alone cannot support the hours.",
  ),
  S05: still(
    "sources.png",
    "Imported documents",
    "Two documents are ready in the Harbour Library notebook.",
    "The pilot brief and opening-hours document serve different roles.",
  ),
  S06: still(
    "mind-map.png",
    "Mind map",
    "A mind map groups the pilot goals, activities and staffing.",
    "The mind map groups related ideas from the selected sources.",
  ),
  S07: still(
    "quiz.png",
    "Quiz explanation",
    "A quiz explains the answer to a question about the pilot.",
    "A quiz turns the selected material into questions and explanations.",
  ),
  S08: still(
    "trace.png",
    "Request trace",
    "A trace separates request duration from individual inference calls.",
    "Request and inference spans describe different parts of the same operation.",
  ),
  V01: {
    kind: "video",
    state: "pending",
    aspect: "16 / 9",
    label: "Guided walkthrough",
    caption: "Follow one notebook from imported documents to a cited answer and then into Studio.",
    poster: "S01",
  },
};
