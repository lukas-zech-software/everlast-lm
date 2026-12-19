import type { ImageMetadata } from "astro";

interface MediaDescription {
  label: string;
  caption: string;
  aspect: "16 / 9";
}

export interface Still extends MediaDescription {
  kind: "still";
  filename: string;
  alt: string;
  state: "pending" | "ready";
  release?: string;
  approved?: boolean;
}

export interface Video extends MediaDescription {
  kind: "video";
  state: "pending" | "ready";
  poster: string;
  release?: string;
  approved?: boolean;
  url?: string;
  captions?: string;
  descriptions?: string;
  transcript?: string;
  duration?: string;
  fallback?: string;
}

export type Media = Still | Video;

export function resolveMedia(
  registry: Partial<Record<string, Media>>,
  id: string,
  assets: Partial<Record<string, ImageMetadata>>,
): Media | (Still & { image: ImageMetadata }) {
  const entry = registry[id];
  if (!Object.hasOwn(registry, id) || !entry) {
    throw new Error(`Unknown media key: ${id}`);
  }
  if (entry.state === "pending") {
    return entry;
  }
  if (!entry.approved || !entry.release?.trim()) {
    throw new Error(`${id}: ready media requires approval and release`);
  }
  if (!entry.caption.trim() || !entry.label.trim()) {
    throw new Error(`${id}: ready media needs an actual description`);
  }
  if (entry.kind === "video") {
    validateVideo(entry, registry, id);
    return entry;
  }
  if (!entry.alt.trim()) {
    throw new Error(`${id}: ready media needs an actual description`);
  }
  const image = assets[entry.filename];
  if (!image) {
    throw new Error(`${id}: missing ready asset ${entry.filename}`);
  }
  if (image.width < 1 || image.height < 1) {
    throw new Error(`${id}: invalid ready asset dimensions`);
  }
  return { ...entry, image };
}

function validateVideo(entry: Video, registry: Partial<Record<string, Media>>, id: string) {
  const poster = registry[entry.poster];
  if (poster?.kind !== "still" || poster.state !== "ready") {
    throw new Error(`${id}: expected a ready still as the video poster`);
  }
  if (
    !entry.url ||
    !entry.captions ||
    !entry.transcript?.trim() ||
    !entry.duration?.trim() ||
    !entry.fallback
  ) {
    throw new Error(
      `${id}: ready video requires a source, English captions, transcript, duration and fallback`,
    );
  }
  if (!/^[\w-]+\.(?:mp4|webm)$/.test(entry.url) || !/^[\w-]+\.vtt$/.test(entry.captions)) {
    throw new Error(`${id}: expected local MP4 or WebM and WebVTT filenames`);
  }
  if (!entry.fallback.startsWith("https://")) {
    throw new Error(`${id}: external fallback must use HTTPS`);
  }
}
