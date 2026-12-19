import type { ImageMetadata } from "astro";
import { media } from "../data/media";
import { resolveMedia, type Media, type Still } from "./media-policy";

const modules = import.meta.glob<ImageMetadata>("../assets/tour/*.{png,webp}", {
  eager: true,
  import: "default",
});
const images: Partial<Record<string, ImageMetadata>> = {};
for (const [path, image] of Object.entries(modules)) {
  const name = path.split("/").at(-1);
  if (name) {
    images[name] = image;
  }
}
const videoAssets = import.meta.glob("../assets/tour/*.{mp4,webm,vtt}", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});

export function getMedia(id: string): Media | (Still & { image: ImageMetadata }) {
  return resolveMedia(media, id, images);
}

export function videoAsset(filename: string): string {
  const url = videoAssets[`../assets/tour/${filename}`];
  if (typeof url !== "string") {
    throw new TypeError(`Missing V01 asset: ${filename}`);
  }
  return url;
}
