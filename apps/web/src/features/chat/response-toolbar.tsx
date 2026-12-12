"use client";
import type { ReactElement } from "react";
import { useState } from "react";
import type {
  FeedbackCategory,
  FeedbackRating,
  HydratedCitationDto,
  MessageFeedbackSummary,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { copyText } from "./copy-response.ts";
import { FeedbackPopover } from "./feedback-popover.tsx";
import styles from "./chat-control.module.css";

/**
 * Response toolbar (FR-GC-09, FR-NM-02; T035, [018-curation-text-studio] T069): save to note, copy with citations
 * (default) or without, and thumbs up/down. The active thumb stays highlighted; clicking it again clears the rating;
 * thumbs-down asks for a category first.
 */
export function ResponseToolbar({
  notebookId,
  messageId,
  content,
  citations,
  feedback,
  onSaved,
}: {
  notebookId: string;
  messageId: string;
  content: string;
  citations: readonly HydratedCitationDto[];
  feedback: MessageFeedbackSummary | null | undefined;
  onSaved: (noteId: string) => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [rating, setRating] = useState<FeedbackRating | null>(feedback?.rating ?? null);
  const [rateBusy, setRateBusy] = useState(false);
  const [popover, setPopover] = useState(false);
  const params = { notebookId, messageId };

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const { note } = await api.call("saveMessageAsNote", {
        params,
        body: { notebook_id: notebookId, message_id: messageId },
      });
      onSaved(note.id);
      toast("Saved to notes");
    } catch (error) {
      toast(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  async function copy(withCitations: boolean) {
    try {
      await navigator.clipboard.writeText(copyText(content, citations, withCitations));
      toast("Copied to clipboard");
    } catch {
      toast("Copy failed");
    }
  }

  async function rate(next: FeedbackRating | null, category?: FeedbackCategory, comment = "") {
    setRateBusy(true);
    try {
      if (next === null) {
        await api.call("clearMessageRating", { params });
      } else {
        const body =
          next === "down"
            ? { rating: next, category, ...(comment === "" ? {} : { comment }) }
            : { rating: next };
        await api.call("rateMessage", { params, body });
      }
      setRating(next);
      setPopover(false);
    } catch (error) {
      toast(messageOf(error));
    } finally {
      setRateBusy(false);
    }
  }

  return (
    <div className={styles.toolbar}>
      <button
        type="button"
        data-testid="save-to-note"
        disabled={saving}
        onClick={() => void save()}
      >
        Save to note
      </button>
      <span className={styles.copyGroup} data-testid="copy-answer">
        <button type="button" data-testid="copy-with-citations" onClick={() => void copy(true)}>
          Copy
        </button>
        <button type="button" data-testid="copy-without-citations" onClick={() => void copy(false)}>
          Copy without citations
        </button>
      </span>
      <button
        type="button"
        data-testid="rate-up"
        aria-label="Helpful"
        aria-pressed={rating === "up"}
        className={rating === "up" ? styles.activeThumb : undefined}
        disabled={rateBusy}
        onClick={() => void rate(rating === "up" ? null : "up")}
      >
        👍
      </button>
      <button
        type="button"
        data-testid="rate-down"
        aria-label="Not helpful"
        aria-pressed={rating === "down"}
        className={rating === "down" ? styles.activeThumb : undefined}
        disabled={rateBusy}
        onClick={() => {
          if (rating === "down") void rate(null);
          else setPopover((open) => !open);
        }}
      >
        👎
      </button>
      {popover ? (
        <FeedbackPopover
          busy={rateBusy}
          onCancel={() => {
            setPopover(false);
          }}
          onSubmit={(category, comment) => void rate("down", category, comment)}
        />
      ) : null}
    </div>
  );
}
