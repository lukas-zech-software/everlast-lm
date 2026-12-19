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

const capture = {
  state: "ready",
  approved: true,
  release: "Everlast LM Dev · 19 Dec 2026",
} as const;

const readyStill = (...description: Parameters<typeof still>): Still => ({
  ...still(...description),
  ...capture,
});

export const media: Record<string, Media> = {
  S01: readyStill(
    "workspace.webp",
    "Notebook workspace",
    "Two selected documents, a cited chat answer and the Learning Overview share one workspace.",
    "The workspace brings sources, chat and Studio into one notebook.",
  ),
  S02: readyStill(
    "answer.webp",
    "Cited answer",
    "Everlast LM gives the Thursday study-room hours and cites the Opening hours PDF.",
    "The citation identifies the source behind the schedule.",
  ),
  S03: readyStill(
    "citation.webp",
    "Source inspector",
    "The Source Inspector highlights the opening-hours passage beside the original cited answer.",
    "The source inspector opens the passage used by the answer.",
  ),
  S04: readyStill(
    "scope.webp",
    "Changed source selection",
    "Opening hours is unchecked. The latest response says the selected sources do not contain the days and hours.",
    "With the schedule out of scope, the pilot brief alone cannot support the hours.",
  ),
  S05: readyStill(
    "sources.webp",
    "Imported documents",
    "Pilot brief and Opening hours are both marked Ready and selected in the source list.",
    "The pilot brief and opening-hours document serve different roles.",
  ),
  S06: readyStill(
    "mind-map.webp",
    "Mind map",
    "Studio shows a mind map of the library pilot with Operating Hours expanded.",
    "The mind map groups related ideas from the selected sources.",
  ),
  S07: readyStill(
    "quiz.webp",
    "Quiz explanation",
    "A selected quiz answer is marked Right, followed by the supporting text and its citation.",
    "The quiz in Learning Overview checks the answer and shows a cited explanation.",
  ),
  S08: still(
    "trace.png",
    "Request trace",
    "A trace separates request duration from individual inference calls.",
    "Request and inference spans describe different parts of the same operation.",
  ),
  P01: readyStill(
    "poster.png",
    "Walkthrough poster",
    "Everlast LM. From sources to understanding, beside the Harbour Library workspace.",
    "The Harbour Library pilot workspace introduces the walkthrough.",
  ),
  V01: {
    kind: "video",
    ...capture,
    aspect: "16 / 9",
    label: "Guided walkthrough",
    caption: "Follow one notebook from imported documents to a cited answer and then into Studio.",
    poster: "P01",
    url: "everlast-lm-walkthrough-web.mp4",
    captions: "narration-en.vtt",
    descriptions: "captions-en.vtt",
    duration: "1:45",
    fallback:
      "https://github.com/lukas-zech-software/everlast-lm/blob/c05692bad4e5d1905e5bbb2d1362f142bf63d5ac/media/exports/everlast-lm-walkthrough-web.mp4",
    transcript: [
      "00:00–00:05. Everlast LM. From sources to understanding. The Harbour Library pilot notebook appears with its source list, chat, and Studio.\nEverlast LM. From sources to understanding.",
      "00:05–00:16. Bring your sources together. The notebook opens. Pilot brief and Opening hours are both imported and ready. Only Opening hours contains a weekly schedule.\nThis fictional library pilot lives in one notebook. The brief explains the trial. A second PDF gives the opening hours.",
      "00:16–00:33. Ask a question about your sources. The user types “When can students use the evening study room?” With both sources selected, the assistant answers Thursdays from 18:00 to 21:00 and cites Opening hours.\nI ask when students can use the study room. With both sources selected, the answer says Thursdays, from six to nine in the evening, and cites Opening hours.",
      "00:33–00:47. Read the original passage. The citation opens the original PDF in the inspector beside the answer. Its first section gives the same schedule.\nI open the citation. The inspector lets me read the original schedule alongside the answer.",
      "00:47–01:07. Ask again with one source selected. Opening hours is deselected and the same question is sent in the same conversation. The earlier cited answer stays visible. The new response says the selected sources do not give the specific days or hours.\nI deselect Opening hours and ask the same question in the same conversation. The earlier answer remains in history. This time, Everlast says the selected sources do not contain the days and hours.",
      "01:07–01:20. Explore the pilot as a mind map. Both sources are available again. The prepared map groups topics including the study setup, scheduling and volunteer roles. Operating Hours expands.\nWith both sources available, the prepared mind map organizes the pilot into topics. I expand Operating Hours to inspect that branch.",
      "01:20–01:36. Turn the material into practice. The prepared Learning Overview contains cited modules, an interactive quiz and flashcards. A quiz choice is selected and checked. A flashcard flips to show the answer.\nLearning Overview brings the sources into a study session. I check a quiz answer, then flip a flashcard to review the key point.",
      "01:36–01:45. Built through agentic software engineering. Product goals and verification criteria by Lukas Zech. Implementation and tests by coding agents. Explore the engineering behind Everlast LM.\nLukas Zech defined goals and verification criteria. Coding agents wrote the implementation and tests. Explore the engineering behind Everlast LM.",
    ].join("\n\n"),
  },
};
