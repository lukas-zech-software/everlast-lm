"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { NotebookDto } from "@everlast-lm/contracts";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { isNotFound, messageOf } from "../../lib/errors/messages.ts";
import { GuestCountdownBadge } from "../guest/guest-countdown-badge.tsx";
import { EmojiPicker } from "../preferences/emoji-picker.tsx";
import { NotebookLanguage } from "../preferences/notebook-language.tsx";
import { SettingsMenu } from "../preferences/settings-menu.tsx";
import { validateTitle } from "../../lib/text/title.ts";
import styles from "./workspace-page.module.css";

/**
 * Workspace header (FR-034, FR-035, FR-039, FR-040): home link, editable title (Enter or blur saves; invalid input
 * and network failures restore the last persisted title), delete and the signed-in user with sign-out.
 */
export function WorkspaceHeader({
  notebook,
  onDelete,
  onMissing,
}: {
  notebook: NotebookDto;
  onDelete: () => void;
  onMissing: () => void;
}): ReactNode {
  const { api, user, signOut, accountKind, guest } = useSignedInSession();
  const isGuest = accountKind === "guest" && guest !== undefined;
  const toast = useToast();
  const [draft, setDraft] = useState(notebook.title);
  const [icon, setIcon] = useState(notebook.icon_emoji);
  const [picking, setPicking] = useState(false);

  const chooseIcon = async (emoji: string) => {
    setPicking(false);
    try {
      const { notebook: next } = await api.call("setNotebookIcon", {
        params: { notebookId: notebook.id },
        body: { icon_emoji: emoji },
      });
      setIcon(next.icon_emoji);
    } catch (err) {
      toast(messageOf(err));
    }
  };
  const persisted = useRef(notebook.title);
  const cancelBlur = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const showIfUnchanged = (submitted: string, next: string) => {
    setDraft((current) => (current === submitted ? next : current));
  };

  const save = async (submitted: string) => {
    const result = validateTitle(submitted);
    if (!result.ok) {
      toast(result.message);
      showIfUnchanged(submitted, persisted.current);
      return;
    }
    if (result.value === persisted.current) {
      showIfUnchanged(submitted, persisted.current);
      return;
    }
    try {
      const { notebook: renamed } = await api.call("renameNotebook", {
        params: { notebookId: notebook.id },
        body: { title: result.value },
      });
      persisted.current = renamed.title;
      showIfUnchanged(submitted, renamed.title);
    } catch (err) {
      showIfUnchanged(submitted, persisted.current);
      if (isNotFound(err)) onMissing();
      else toast("Could not save the title. The previous title was restored.");
    }
  };

  /** Saves run in order, so a slow save never overwrites a newer edit. */
  const submit = (value: string) => {
    queue.current = queue.current.then(() => save(value));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit(event.currentTarget.value);
      cancelBlur.current = true;
      event.currentTarget.blur();
      cancelBlur.current = false;
    } else if (event.key === "Escape") {
      cancelBlur.current = true;
      setDraft(persisted.current);
      event.currentTarget.blur();
      cancelBlur.current = false;
    }
  };

  return (
    <header className={styles.header}>
      <Link href="/" className={styles.homeLink} data-testid="home-link">
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        Everlast LM
      </Link>
      <div className={styles.identity}>
        <div className={styles.iconAnchor}>
          <button
            type="button"
            className={styles.notebookIcon}
            data-testid="notebook-icon"
            aria-label="Change notebook icon"
            onClick={() => setPicking((v) => !v)}
          >
            {icon}
          </button>
          {picking ? (
            <EmojiPicker
              onPick={(emoji) => void chooseIcon(emoji)}
              onClose={() => setPicking(false)}
            />
          ) : null}
        </div>
        <input
          className={styles.title}
          data-testid="notebook-title"
          aria-label="Notebook title"
          spellCheck={false}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={(event) => {
            if (!cancelBlur.current) submit(event.currentTarget.value);
          }}
        />
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.delete}
          data-testid="delete-notebook"
          onClick={onDelete}
        >
          Delete
        </button>
        <NotebookLanguage notebookId={notebook.id} />
        {isGuest ? (
          <GuestCountdownBadge
            serverNow={guest.serverNow}
            expiresAt={guest.expiresAt}
            onExpired={guest.markExpired}
          />
        ) : (
          <>
            <SettingsMenu />
            <div className={styles.profile} data-testid="user-profile">
              <span title={user.email ?? user.displayName ?? undefined}>
                {user.email ?? user.displayName ?? "Signed in"}
              </span>
              <button type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
