"use client";
import type { ReactElement } from "react";
import { useState } from "react";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
/** Shared save-note response action (FR-GC-09, FR-NM-02; T035). */
export function ResponseToolbar({
  notebookId,
  messageId,
  onSaved,
}: {
  notebookId: string;
  messageId: string;
  onSaved: (noteId: string) => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const { note } = await api.call("saveMessageAsNote", {
        params: { notebookId, messageId },
        body: { notebook_id: notebookId, message_id: messageId },
      });
      onSaved(note.id);
      toast("Saved to notes");
    } catch (error) {
      toast(messageOf(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" data-testid="save-to-note" disabled={busy} onClick={() => void save()}>
        Save to note
      </button>
    </div>
  );
}
