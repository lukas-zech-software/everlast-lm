import { countCodePoints } from "@everlast-lm/contracts";
import type { ReportSuggestionInput } from "@everlast-lm/cloud";
import type { StructuredModel, StructuredSourceMaterial } from "../cloud/tokens.ts";

/**
 * TEST-ONLY structured-generation double ([018-curation-text-studio] T024, NFR-EVAL-02): deterministic outputs that
 * stay inside the contract limits and cite only chunks of the given scope, so pipelines and routes are testable
 * without Vertex AI. Not wired in production (D23: production uses ADC-only adapters).
 */

const firstWords = (text: string, count: number) =>
  text.split(/\s+/).filter(Boolean).slice(0, count).join(" ");

function chunkIds(sources: readonly StructuredSourceMaterial[]): string[] {
  return sources.flatMap((s) => s.chunks.map((c) => c.chunk_id)).slice(0, 3);
}

export class DeterministicStructuredModel implements StructuredModel {
  generateSourceGuide(input: {
    source: StructuredSourceMaterial;
    output_language: string;
  }): ReturnType<StructuredModel["generateSourceGuide"]> {
    const { source } = input;
    const text = source.chunks.map((c) => c.text).join(" ");
    const topics = [
      source.title.slice(0, 60) || "Topic",
      ...source.chunks.map((c) => firstWords(c.text, 3)),
    ]
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && countCodePoints(t) <= 60);
    const unique = [...new Set(topics)].slice(0, source.word_count < 50 ? 3 : 10);
    // Sources under 50 words need exactly one sentence (FR-SI-02): no inner sentence punctuation.
    const summary =
      source.word_count < 50
        ? `This short source covers ${firstWords(text, 6).replace(/[.!?…:;]/gu, "") || "one topic"}.`
        : `${firstWords(text, 40) || source.title}.`;
    return Promise.resolve({
      summary_md: summary,
      key_topics: unique.length > 0 ? unique : ["Topic"],
      supporting_chunk_ids: source.chunks.slice(0, 3).map((c) => c.chunk_id),
    });
  }

  generateOverview(input: {
    sources: StructuredSourceMaterial[];
    output_language: string;
  }): ReturnType<StructuredModel["generateOverview"]> {
    const titles = input.sources.map((s) => s.title);
    return Promise.resolve({
      overview_md: `These sources cover ${titles.join(", ")}.`,
      starter_prompts: [
        `Summarize ${titles[0] ?? "the sources"}`,
        "What are the key points?",
        "Which details stand out?",
      ],
      supporting_chunk_ids: chunkIds(input.sources),
    });
  }

  generateFollowUps(input: {
    answer: string;
    sources: StructuredSourceMaterial[];
    output_language: string;
  }): ReturnType<StructuredModel["generateFollowUps"]> {
    const ids = chunkIds(input.sources);
    return Promise.resolve({
      suggested_followups: ids.map((id, i) => ({
        text:
          ["What else does the source say?", "Can you give an example?", "Why does it matter?"][
            i
          ] ?? "Tell me more",
        supporting_chunk_ids: [id],
      })),
    });
  }

  generateReportSuggestions(
    input: ReportSuggestionInput,
  ): ReturnType<StructuredModel["generateReportSuggestions"]> {
    const topic = input.guides[0]?.key_topics[0] ?? "the sources";
    return Promise.resolve({
      suggestions: ["Briefing", "Study notes", "Glossary"].map((title) => ({
        title: `${title}: ${topic}`.slice(0, 80),
        description: `A ${title.toLowerCase()} about ${topic}.`,
        prompt_template: `Write a ${title.toLowerCase()} about ${topic} for a general audience.`,
      })),
    });
  }
}
