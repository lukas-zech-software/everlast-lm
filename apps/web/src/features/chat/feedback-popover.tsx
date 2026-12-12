"use client";
import type { ReactElement } from "react";
import { useState } from "react";
import type { FeedbackCategory } from "@everlast-lm/contracts";
import styles from "./chat-control.module.css";

/** Negative-feedback categories (FR-GC-09; labels from `v4.0-legacy`). */
export const FEEDBACK_CATEGORIES: ReadonlyArray<{ value: FeedbackCategory; label: string }> = [
  { value: "hallucination", label: "Hallucination / Untrue" },
  { value: "wrong_citation", label: "Incorrect citation" },
  { value: "incomplete", label: "Incomplete" },
  { value: "other", label: "Other" },
];

const COMMENT_LIMIT = 1000;

/** Thumbs-down popover: one category (required) and an optional comment of up to 1,000 characters. */
export function FeedbackPopover({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean;
  onSubmit: (category: FeedbackCategory, comment: string) => void;
  onCancel: () => void;
}): ReactElement {
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [comment, setComment] = useState("");
  return (
    <form
      className={styles.popover}
      data-testid="feedback-popover"
      aria-label="Feedback"
      onSubmit={(event) => {
        event.preventDefault();
        if (category) onSubmit(category, comment.trim());
      }}
    >
      <fieldset className={styles.fieldset}>
        <legend>What went wrong?</legend>
        {FEEDBACK_CATEGORIES.map((c) => (
          <label key={c.value} className={styles.option}>
            <input
              type="radio"
              name="feedback-category"
              value={c.value}
              data-testid={`feedback-category-${c.value}`}
              checked={category === c.value}
              onChange={() => {
                setCategory(c.value);
              }}
            />
            {c.label}
          </label>
        ))}
      </fieldset>
      <label className={styles.field}>
        Comment (optional)
        <textarea
          data-testid="feedback-comment"
          maxLength={COMMENT_LIMIT}
          rows={3}
          value={comment}
          onChange={(event) => {
            setComment(event.target.value);
          }}
        />
      </label>
      <div className={styles.actions}>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" data-testid="feedback-submit" disabled={busy || category === null}>
          Submit feedback
        </button>
      </div>
    </form>
  );
}
