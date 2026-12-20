import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const journal = defineCollection({
  loader: glob({
    pattern: "*.md",
    base: "./src/content/journal",
    generateId: ({ entry }) => {
      const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/.exec(entry);
      if (!match?.[1]) {
        throw new Error(`Journal filenames must be kebab-case Markdown slugs: ${entry}`);
      }
      return match[1];
    },
  }),
  schema: ({ image }) =>
    z
      .object({
        title: z.string().min(1),
        summary: z.string().min(1),
        published: z.coerce.date(),
        updated: z.coerce.date().optional(),
        correction: z.string().min(1).optional(),
        tags: z.array(z.string().min(1)).min(1),
        evidence: z
          .array(z.object({ label: z.string().min(1), url: z.url({ protocol: /^https$/ }) }))
          .min(1),
        cover: z.object({ image: image(), share: image(), alt: z.string().min(1) }).optional(),
        theme: z.enum(["advent"]).optional(),
        draft: z.boolean().default(true),
      })
      .refine(
        ({ published, updated, correction }) =>
          updated ? updated >= published && Boolean(correction) : !correction,
        "Material corrections require an updated date and a correction note.",
      ),
});

export const collections = { journal };
