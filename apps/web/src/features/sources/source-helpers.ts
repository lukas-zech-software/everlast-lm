import {
  formatDisplayTime,
  isSyncEligible,
  parseGoogleDocumentLink,
  SourceRenameInputSchema,
  UPLOADABLE_MEDIA_TYPES,
} from "@everlast-lm/contracts";

/**
 * Pure source display, accept-list, link parsing, and rename helpers (FR-SI-01, FR-SI-04, FR-SI-05).
 */

export type SourceKind =
  "pdf" | "text" | "markdown" | "pasted" | "note" | "docx" | "pptx" | "audio" | "web" | "video";

const DOCUMENT_EXTENSIONS = [".pdf", ".txt", ".md", ".markdown", ".docx", ".pptx"];

export const UPLOAD_ACCEPT = [
  ...DOCUMENT_EXTENSIONS,
  ".mp3",
  ".wav",
  ".m4a",
  ...UPLOADABLE_MEDIA_TYPES,
].join(",");

/** Guests cannot add recordings (FR-GA-05). */
export const GUEST_UPLOAD_ACCEPT = [
  ...DOCUMENT_EXTENSIONS,
  ...UPLOADABLE_MEDIA_TYPES.filter((type) => !type.startsWith("audio/")),
].join(",");

export function sourceKind(source: {
  media_type: string;
  link_kind?: string | null | undefined;
}): SourceKind {
  if (source.link_kind === "web") return "web";
  if (source.link_kind === "video" || source.media_type === "video_url") return "video";
  switch (source.media_type) {
    case "application/pdf":
      return "pdf";
    case "text/markdown":
      return "markdown";
    case "copied_text":
      return "pasted";
    case "note_markdown":
      return "note";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "docx";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return "pptx";
    case "audio/mpeg":
    case "audio/wav":
    case "audio/mp4":
      return "audio";
    case "text/html":
      return "web";
    default:
      return "text";
  }
}

export const KIND_ICONS: Record<SourceKind, string> = {
  pdf: "📄",
  text: "📝",
  markdown: "📝",
  pasted: "📋",
  note: "🗒️",
  docx: "📘",
  pptx: "📙",
  audio: "🎧",
  web: "🌐",
  video: "▶️",
};

export function validRenameTitle(title: string): boolean {
  return SourceRenameInputSchema.safeParse({ title }).success;
}

export { formatDisplayTime, isSyncEligible, parseGoogleDocumentLink };
