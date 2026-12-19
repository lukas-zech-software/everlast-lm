import { execFileSync } from "node:child_process";
import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const capturedOn = "2026-12-19";
const applicationVersion = null;

const stills = [
  [
    "S01",
    "workspace",
    "Notebook workspace",
    "Home, Product and engineering portfolio",
    "Two selected documents, a cited chat answer and the Learning Overview share one workspace.",
  ],
  [
    "S02",
    "answer",
    "Grounded chat answer",
    "Product and Engineering AI",
    "Everlast LM gives the Thursday study-room hours and cites the Opening hours PDF.",
  ],
  [
    "S03",
    "citation",
    "Citation and original passage",
    "Product and Engineering Evaluation",
    "The Source Inspector highlights the opening-hours passage beside the original cited answer.",
  ],
  [
    "S04",
    "scope",
    "Same question after source deselection",
    "Product and Engineering AI",
    "Opening hours is unchecked. The latest response says the selected sources do not contain the days and hours.",
  ],
  [
    "S05",
    "sources",
    "Imported documents",
    "Product source setup",
    "Pilot brief and Opening hours are both marked Ready and selected in the source list.",
  ],
  [
    "S06",
    "mind-map",
    "Partially expanded mind map",
    "Product visual learning",
    "Studio shows a mind map of the library pilot with Operating Hours expanded.",
  ],
  [
    "S07",
    "quiz",
    "Learning Overview quiz after checking a choice",
    "Product active learning",
    "A selected quiz answer is marked Right, followed by the supporting text and its citation.",
  ],
  [
    "S09",
    "source-guide",
    "Opening hours Source Guide",
    "Product source inspection",
    "The Source Guide summarises Opening hours above the source text.",
  ],
  [
    "S10",
    "learning-overview",
    "Learning Overview",
    "Product learning tools",
    "Learning Overview shows cited bullet points and the first study module on the library pilot.",
  ],
  [
    "S11",
    "flashcards",
    "Flipped Learning Overview flashcard",
    "Product active recall",
    "The back of a flashcard explains the pilot's purpose and links to the supporting source.",
  ],
  [
    "S12",
    "notes",
    "Saved cited answer",
    "Product note workflow",
    "The Notes pane contains a saved study-hours response with its citation.",
  ],
  [
    "S13",
    "notebook-list",
    "Notebook list",
    "Product tour opening",
    "The notebook list shows Harbour Library pilot with two sources.",
  ],
];

function measure(file) {
  const cmd = [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=codec_name,width,height,r_frame_rate:format=duration",
    "-of",
    "json",
    join(root, file),
  ];
  const data = JSON.parse(execFileSync("ffprobe", cmd, { encoding: "utf8" }));
  const { width, height, codec_name: codec, r_frame_rate: frameRate } = data.streams[0];
  const durationSeconds = data.format.duration ? Number(data.format.duration) : undefined;
  return {
    resolution: { width, height },
    codec,
    durationSeconds,
    frameRate: durationSeconds ? frameRate : undefined,
  };
}

const visual = (assetId, file, description, intendedUse, altText) => ({
  assetId,
  file,
  description,
  intendedUse,
  altText,
  capturedOn,
  applicationVersion,
  qaStatus: "reviewed",
  ...measure(file),
});

const assets = stills.map(([id, name, title, use, alt]) => ({
  ...visual(id, `screenshots/original/${name}.png`, title, use, alt),
  webFile: `screenshots/web/${name}.webp`,
}));
assets.splice(7, 0, {
  assetId: "S08",
  file: null,
  plannedFilename: "trace.png",
  description: "Optional OpenTelemetry trace",
  intendedUse: "Engineering Observability",
  altText: null,
  resolution: null,
  capturedOn: null,
  applicationVersion,
  qaStatus: "unavailable",
  reason: "No separately authorised, privacy-reviewed test trace was available for this capture.",
});

assets.push(
  visual(
    "V01",
    "exports/everlast-lm-walkthrough.mp4",
    "Everlast LM product walkthrough master",
    "Local delivery master",
    "A guided library-pilot workflow from imported sources to a cited answer, changed scope and interactive learning.",
  ),
  visual(
    "V01-WEB",
    "exports/everlast-lm-walkthrough-web.mp4",
    "Web-optimised walkthrough",
    "Astro Product video player",
    "Product walkthrough showing a cited answer, the effect of source deselection, a mind map and learning tools.",
  ),
  visual(
    "V02",
    "exports/everlast-lm-teaser.mp4",
    "Silent product teaser",
    "Optional portfolio hero motion",
    "A short preview of Everlast LM's workspace, citation inspector, source selection and mind map.",
  ),
  visual(
    "P01",
    "exports/poster.png",
    "Walkthrough poster",
    "Astro video poster",
    "Everlast LM. From sources to understanding, beside a real product workspace.",
  ),
);

const clipNames = {
  "ask-question": "Typing the original study-room question",
  "citation-open": "Opening the answer's citation",
  flashcards: "Flipping an embedded flashcard",
  "follow-up-question": "Repeating the question with Opening hours deselected",
  "grounded-answer": "Reading the cited schedule in the original answer",
  "learning-overview": "Opening the prepared Learning Overview",
  "mind-map": "Expanding the Operating Hours branch",
  "notebook-open": "Opening the existing Harbour Library pilot notebook",
  "original-passage": "Reading the highlighted passage in the opening-hours PDF",
  quiz: "Selecting and checking a Learning Overview quiz choice",
  "source-scope": "Deselecting the schedule source and asking again",
  "source-selection": "Changing the selected source set",
};
const clips = (await readdir(join(root, "recordings")))
  .filter((file) => file.endsWith(".mp4"))
  .sort();
for (const [index, filename] of clips.entries()) {
  const description = clipNames[filename.slice(0, -4)];
  if (!description) throw new Error(`Provide a description for ${filename}.`);
  assets.push(
    visual(
      `C${String(index + 1).padStart(2, "0")}`,
      `recordings/${filename}`,
      description,
      "Reusable local footage",
      `${description}.`,
    ),
  );
}

for (const [id, file, description] of [
  ["A01", "captions-en.vtt", "Timed English descriptive captions for the walkthrough"],
  ["A02", "transcript-en.md", "English visual transcript of the walkthrough"],
  ["A03", "voiceover-en.md", "English walkthrough narration script"],
  [
    "A04",
    "everlast-lm-narration-en.wav",
    "Synced English narration master (48 kHz, 24-bit mono WAV)",
  ],
]) {
  assets.push({
    assetId: id,
    file: `exports/${file}`,
    description,
    intendedUse: "Accessible walkthrough handoff",
    altText: null,
    capturedOn,
    applicationVersion,
    resolution: null,
    qaStatus: "reviewed",
  });
}

await writeFile(
  join(root, "media-manifest.json"),
  `${JSON.stringify(
    {
      capturedOn,
      environment: "Everlast LM Dev",
      demo: "Harbour Library pilot",
      applicationVersion,
      applicationVersionNote:
        "The running application did not expose a build ID in the captured workspace.",
      walkthrough: {
        durationSeconds: 105,
        captions: "A01",
        transcript: "A02",
        poster: "P01",
        audio: "A04",
      },
      assets,
    },
    null,
    2,
  )}\n`,
);
