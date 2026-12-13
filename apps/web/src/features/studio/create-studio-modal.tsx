"use client";

import { useState, type ReactElement } from "react";
import {
  countCodePoints,
  FlashcardCountPresetSchema,
  InfographicStyleSchema,
  LEARNING_OVERVIEW_DEFAULT_SECTIONS,
  LEARNING_OVERVIEW_MAX_SECTIONS,
  LEARNING_OVERVIEW_MIN_SECTIONS,
  PEDAGOGY_FOCUS_PROMPT_MAX,
  PedagogyDifficultySchema,
  QUIZ_DEFAULT_QUESTIONS,
  QUIZ_MAX_QUESTIONS,
  QUIZ_MIN_QUESTIONS,
  SLIDE_COUNT_DEFAULT,
  SLIDE_COUNT_MAX,
  SLIDE_COUNT_MIN,
  SLIDE_FOCUS_PROMPT_MAX,
  INFOGRAPHIC_FOCUS_PROMPT_MAX,
  type InfographicStyle,
} from "@everlast-lm/contracts";
import type { StudioRequest } from "./use-studio-artifacts.ts";
import styles from "./studio.module.css";

/** Setup dialog of the pedagogy and visual generators (FR-ST-12..17); limits come from the contracts. */

export type ConfigurableKind =
  "flashcards" | "quiz" | "learning_overview" | "slide_deck" | "infographic";

interface Choice {
  value: string;
  text: string;
}

const choices = (values: readonly string[]): Choice[] =>
  values.map((value) => ({
    value,
    text: value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()),
  }));

interface NumberField {
  name: "question_count" | "section_count" | "slide_count";
  id: string;
  label: string;
  min: number;
  max: number;
  initial: number;
}

interface SelectField {
  name: "difficulty" | "card_count" | "style";
  id: string;
  label: string;
  options: Choice[];
  initial: string;
}

interface Setup {
  title: string;
  focusMax: number;
  fields: Array<NumberField | SelectField>;
}

const difficulty: SelectField = {
  name: "difficulty",
  id: "difficulty-select",
  label: "Difficulty",
  options: choices(PedagogyDifficultySchema.options),
  initial: "medium",
};

export const STUDIO_SETUPS: Record<ConfigurableKind, Setup> = {
  flashcards: {
    title: "Flashcards",
    focusMax: PEDAGOGY_FOCUS_PROMPT_MAX,
    fields: [
      difficulty,
      {
        name: "card_count",
        id: "count-select",
        label: "Number of cards",
        options: choices(FlashcardCountPresetSchema.options),
        initial: "standard",
      },
    ],
  },
  quiz: {
    title: "Quiz",
    focusMax: PEDAGOGY_FOCUS_PROMPT_MAX,
    fields: [
      difficulty,
      {
        name: "question_count",
        id: "count-input",
        label: "Number of questions",
        min: QUIZ_MIN_QUESTIONS,
        max: QUIZ_MAX_QUESTIONS,
        initial: QUIZ_DEFAULT_QUESTIONS,
      },
    ],
  },
  learning_overview: {
    title: "Learning Overview",
    focusMax: PEDAGOGY_FOCUS_PROMPT_MAX,
    fields: [
      {
        name: "section_count",
        id: "sections-input",
        label: "Number of sections",
        min: LEARNING_OVERVIEW_MIN_SECTIONS,
        max: LEARNING_OVERVIEW_MAX_SECTIONS,
        initial: LEARNING_OVERVIEW_DEFAULT_SECTIONS,
      },
    ],
  },
  slide_deck: {
    title: "Slide Deck",
    focusMax: SLIDE_FOCUS_PROMPT_MAX,
    fields: [
      {
        name: "slide_count",
        id: "count-input",
        label: "Number of slides",
        min: SLIDE_COUNT_MIN,
        max: SLIDE_COUNT_MAX,
        initial: SLIDE_COUNT_DEFAULT,
      },
    ],
  },
  infographic: {
    title: "Infographic",
    focusMax: INFOGRAPHIC_FOCUS_PROMPT_MAX,
    fields: [
      {
        name: "style",
        id: "style-select",
        label: "Style",
        options: choices(InfographicStyleSchema.options satisfies readonly InfographicStyle[]),
        initial: "auto",
      },
    ],
  },
};

export function CreateStudioModal({
  kind,
  onSubmit,
  onClose,
}: {
  kind: ConfigurableKind;
  onSubmit: (request: StudioRequest) => void;
  onClose: () => void;
}): ReactElement {
  const setup = STUDIO_SETUPS[kind];
  const prefix = kind.replaceAll("_", "-");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(setup.fields.map((field) => [field.name, String(field.initial)])),
  );
  const [focus, setFocus] = useState("");
  const length = countCodePoints(focus.trim());
  const invalid = setup.fields.filter((field) => {
    if (!("min" in field)) return false;
    const value = Number(values[field.name]);
    return !Number.isInteger(value) || value < field.min || value > field.max;
  });
  const tooLong = length > setup.focusMax;

  function submit() {
    const options = Object.fromEntries(
      setup.fields.map((field) => [
        field.name,
        "min" in field ? Number(values[field.name]) : values[field.name],
      ]),
    );
    const focusPrompt = focus.trim();
    // The field names per kind are the contract's; the server validates the request.
    onSubmit({
      plugin_type: kind,
      subtype: "default",
      ...options,
      ...(focusPrompt ? { focus_prompt: focusPrompt } : {}),
    });
  }

  return (
    <div
      className={styles.viewer}
      role="dialog"
      aria-label={setup.title}
      data-testid={`${prefix}-modal`}
    >
      <h3>{setup.title}</h3>
      {setup.fields.map((field) => {
        const change = (value: string) => setValues({ ...values, [field.name]: value });
        return (
          <label key={field.name}>
            {field.label}
            {"min" in field ? (
              <input
                type="number"
                data-testid={`${prefix}-${field.id}`}
                min={field.min}
                max={field.max}
                value={values[field.name]}
                onChange={(e) => change(e.target.value)}
              />
            ) : (
              <select
                data-testid={`${prefix}-${field.id}`}
                value={values[field.name]}
                onChange={(e) => change(e.target.value)}
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.text}
                  </option>
                ))}
              </select>
            )}
          </label>
        );
      })}
      <label>
        Focus (optional)
        <textarea
          rows={3}
          data-testid={`${prefix}-focus-prompt`}
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
        />
      </label>
      {tooLong ? (
        <p role="alert">
          {length} of at most {setup.focusMax} characters.
        </p>
      ) : null}
      {invalid.map((field) =>
        "min" in field ? (
          <p key={field.name} role="alert">
            {field.label}: choose {field.min} to {field.max}.
          </p>
        ) : null,
      )}
      <div className={styles.viewerActions}>
        <button
          type="button"
          data-testid={`${prefix}-generate`}
          disabled={tooLong || invalid.length > 0}
          onClick={submit}
        >
          Generate
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
