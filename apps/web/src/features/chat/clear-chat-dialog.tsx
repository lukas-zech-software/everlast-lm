"use client";

import { useState, type ReactElement } from "react";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import styles from "./chat-panel.module.css";

/**
 * Confirmation trigger & dialog for clearing chat messages while keeping all sources Ready (FR-GC-06).
 * Stays enabled while a turn streams (`busy`): confirming then aborts the stream (spec US scenario 2).
 */

export interface ClearChatDialogProps {
  hasMessages: boolean;
  busy: boolean;
  onConfirmClear: () => void | Promise<void>;
}

export function ClearChatDialog({
  hasMessages,
  busy,
  onConfirmClear,
}: ClearChatDialogProps): ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={styles.clearChatBtn}
        data-testid="clear-chat"
        disabled={!hasMessages && !busy}
        onClick={() => {
          setOpen(true);
        }}
      >
        Clear chat
      </button>
      {open ? (
        <ConfirmDialog
          title="Clear chat?"
          message="This removes all messages in this chat thread. Your sources stay Ready."
          confirmLabel="Clear chat"
          onCancel={() => {
            setOpen(false);
          }}
          onConfirm={() => {
            setOpen(false);
            void onConfirmClear();
          }}
        />
      ) : null}
    </>
  );
}
