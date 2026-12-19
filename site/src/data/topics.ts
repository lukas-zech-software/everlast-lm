export const topics = {
  architecture: {
    title: "Architecture",
    question: "What changed when the API and UI moved apart?",
    summary:
      "The v4.5 rebuild gave the browser, API and worker different deployment boundaries while preserving the contracts behind a notebook.",
    decision: "D26",
  },
  ai: {
    title: "Grounded AI",
    question: "Can a deselected source affect the next answer?",
    summary:
      "Selected source revisions define what retrieval, conversation history and the final citation check may use.",
    decision: "C-02 · D13",
  },
  evaluation: {
    title: "Evaluation",
    question: "Does a valid citation support the claim?",
    summary:
      "A citation can point to a real passage and still fail to support its sentence. The evaluation separates those checks.",
    decision: "NFR-EVAL-01–04",
  },
  "agentic-development": {
    title: "Agentic development",
    question: "How did the owner steer and verify agent-written code?",
    summary:
      "Product goals, explicit contracts and failure criteria made the work reviewable across the release.",
    decision: "CC-01 · CC-09",
  },
  observability: {
    title: "Observability",
    question: "Why did the telemetry check miss a bad attribute?",
    summary:
      "A privacy filter worked as designed and hid the fault from Weaver. The check needed to observe an earlier stage.",
    decision: "D28 · D29",
  },
};
