"use client";

import type { KeyboardEvent, ReactElement, ReactNode } from "react";
import type { HydratedCitationDto, VisibleChatMessageDto } from "@everlast-lm/contracts";
import { useSession } from "../../lib/auth/session.tsx";
import { GuestQuotaBanner } from "../guest/guest-quota-banner.tsx";
import { CitationBadges } from "./citation-badges.tsx";
import { CodeExecution, type FetchChart } from "./code-execution.tsx";
import styles from "./chat-panel.module.css";

/**
 * Grounded Chat middle panel (FR-GC-01..03, FR-GC-06, FR-UI-01).
 * Gates submission on initial load & non-empty source selection (`GC-E08`), shows live phase status,
 * renders verified `[n]` citations, and highlights search targets without raw `fetch`.
 */

export type StreamingPhase = "retrieving" | "generating" | "verifying" | "running_code" | null;

const PHASE_LABEL: Record<Exclude<StreamingPhase, null>, string> = {
  retrieving: "Retrieving",
  generating: "Generating",
  verifying: "Verifying",
  running_code: "Running code",
};

export interface ChatPanelProps {
  messages: readonly VisibleChatMessageDto[];
  renderResponseActions?: ((message: VisibleChatMessageDto) => ReactNode) | undefined;
  /** Overview hero for an empty chat (FR-GC-04). */
  hero?: ReactNode;
  /** Follow-up chips above the input (FR-GC-05). */
  followUps?: ReactNode;
  activeSourceCount: number;
  readyToSend: boolean;
  streamingPhase: StreamingPhase;
  streamError?: string | null;
  highlightedMessageId?: string | null;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  /** Authorized chart download through the API client (FR-GC-08, FR-PL-01). */
  fetchChart: FetchChart;
  scrollRef?: ((el: HTMLDivElement | null) => void) | undefined;
}

function renderMessageBody(
  msg: VisibleChatMessageDto,
  onSelectCitation: (citation: HydratedCitationDto) => void,
  fetchChart: FetchChart,
): ReactElement {
  if (msg.unavailable_reason === "source_deleted" || msg.content === null) {
    return (
      <p className={styles.deletedMessage}>
        Answer unavailable: Source deleted.{" "}
        {msg.citations.length > 0 ? (
          <CitationBadges
            content=""
            citations={msg.citations}
            onSelectCitation={onSelectCitation}
          />
        ) : null}
      </p>
    );
  }
  if (msg.role === "user") {
    return <p className={styles.messageText}>{msg.content}</p>;
  }
  return (
    <div className={styles.messageText}>
      <CitationBadges
        content={msg.content}
        citations={msg.citations}
        onSelectCitation={onSelectCitation}
        computed={msg.code_execution_trace?.state === "Succeeded"}
      />
      <CodeExecution message={msg} fetchChart={fetchChart} />
    </div>
  );
}

export function ChatPanel({
  messages,
  renderResponseActions,
  hero,
  followUps,
  activeSourceCount,
  readyToSend,
  streamingPhase,
  streamError,
  highlightedMessageId,
  draft,
  onDraftChange,
  onSend,
  onSelectCitation,
  fetchChart,
  scrollRef,
}: ChatPanelProps): ReactElement {
  const session = useSession();
  const guestExhausted =
    session.status === "signed-in" &&
    session.accountKind === "guest" &&
    session.guest?.quota.exhausted === true;
  const guestContactEmail =
    session.status === "signed-in" && session.guest ? session.guest.contactEmail : "";
  const sendDisabled =
    guestExhausted ||
    !readyToSend ||
    activeSourceCount === 0 ||
    streamingPhase !== null ||
    draft.trim().length === 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!sendDisabled) {
        onSend();
      }
    }
  };

  return (
    <div className={styles.panel}>
      <div ref={scrollRef} className={styles.messages} data-testid="chat-messages">
        {messages.length === 0
          ? (hero ?? (
              <p className={styles.emptyState}>Ask a question grounded in your selected sources.</p>
            ))
          : messages.map((msg) => {
              const highlighted = highlightedMessageId === msg.id;
              const roleClass = msg.role === "user" ? styles.userMessage : styles.assistantMessage;
              const testId = msg.role === "user" ? "message-user" : "message-assistant";
              const cls = [
                "message",
                `kind-${msg.kind}`,
                styles.message,
                roleClass,
                highlighted ? `search-highlight ${styles.searchHighlight}` : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <article key={msg.id} className={cls} data-testid={testId} data-message-id={msg.id}>
                  <header className={styles.messageRole}>
                    {msg.role === "user" ? "You" : "Assistant"}
                  </header>
                  {renderMessageBody(msg, onSelectCitation, fetchChart)}
                  {msg.role === "assistant" && msg.content !== null
                    ? renderResponseActions?.(msg)
                    : null}
                </article>
              );
            })}
      </div>

      {followUps}

      {streamingPhase ? (
        <div className={styles.statusBar} data-testid="chat-status" aria-live="polite">
          {PHASE_LABEL[streamingPhase]}…
        </div>
      ) : null}

      {guestExhausted ? <GuestQuotaBanner contactEmail={guestContactEmail} /> : null}

      {streamError ? (
        <div className={styles.errorBanner} role="alert">
          {streamError}
        </div>
      ) : null}

      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          if (!sendDisabled) {
            onSend();
          }
        }}
      >
        <div className={styles.composerMeta}>
          <span className={styles.sourcesPill} data-testid="sources-pill">
            {activeSourceCount} {activeSourceCount === 1 ? "source" : "sources"}
          </span>
          {activeSourceCount === 0 ? (
            <span className={styles.selectPrompt} data-testid="select-sources-prompt">
              Select at least one source
            </span>
          ) : null}
        </div>
        <div className={styles.inputRow}>
          <textarea
            className={styles.textarea}
            data-testid="chat-input"
            aria-label="Ask a question about selected sources"
            rows={2}
            value={draft}
            placeholder="Ask a question about your selected sources…"
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button type="submit" data-variant="primary" data-testid="send" disabled={sendDisabled}>
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
