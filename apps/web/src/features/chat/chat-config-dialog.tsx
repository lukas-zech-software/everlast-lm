"use client";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import {
  countCodePoints,
  type ChatConfigurationDto,
  type ChatStyle,
  type ResponseLength,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import styles from "./chat-control.module.css";

/**
 * Configure chat (FR-GC-07; [018-curation-text-studio] T069): style, response length and Custom instructions
 * (`1–5,000` characters, counter) per notebook and user. Non-default settings show an indicator next to the button;
 * a rejected save keeps the dialog and the stored configuration.
 */

const STYLES: ReadonlyArray<{ value: ChatStyle; label: string }> = [
  { value: "default", label: "Default" },
  { value: "learning_guide", label: "Learning guide" },
  { value: "analyst", label: "Analyst" },
  { value: "custom", label: "Custom" },
];
const LENGTHS: ReadonlyArray<{ value: ResponseLength; label: string }> = [
  { value: "default", label: "Default" },
  { value: "longer", label: "Longer" },
  { value: "shorter", label: "Shorter" },
];
export const CUSTOM_INSTRUCTIONS_LIMIT = 5000;

const labelOf = <T extends string>(list: ReadonlyArray<{ value: T; label: string }>, value: T) =>
  list.find((item) => item.value === value)?.label ?? value;

function indicatorText(config: ChatConfigurationDto): string | null {
  if (config.style === "default" && config.response_length === "default") return null;
  return `${labelOf(STYLES, config.style)} · ${labelOf(LENGTHS, config.response_length)}`;
}

export function ChatConfigControl({ notebookId }: { notebookId: string }): ReactElement {
  const { api } = useSignedInSession();
  const [stored, setStored] = useState<ChatConfigurationDto | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .call("getChatConfiguration", { params: { notebookId } })
      .then(({ configuration }) => {
        if (live) setStored(configuration);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, notebookId]);

  const indicator = stored ? indicatorText(stored) : null;
  return (
    <>
      <button type="button" data-testid="configure-chat" onClick={() => setOpen(true)}>
        Configure chat
      </button>
      {indicator ? (
        <span className={styles.indicator} data-testid="chat-config-indicator">
          {indicator}
        </span>
      ) : null}
      {open ? (
        <ChatConfigDialog
          notebookId={notebookId}
          initial={
            stored ?? { style: "default", custom_instructions: null, response_length: "default" }
          }
          onClose={() => setOpen(false)}
          onSaved={(configuration) => {
            setStored(configuration);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function ChatConfigDialog({
  notebookId,
  initial,
  onClose,
  onSaved,
}: {
  notebookId: string;
  initial: ChatConfigurationDto;
  onClose: () => void;
  onSaved: (configuration: ChatConfigurationDto) => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const [style, setStyle] = useState<ChatStyle>(initial.style);
  const [length, setLength] = useState<ResponseLength>(initial.response_length);
  const [custom, setCustom] = useState(initial.custom_instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = countCodePoints(custom);
  const customInvalid =
    style === "custom" && (custom.trim() === "" || count > CUSTOM_INSTRUCTIONS_LIMIT);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const { configuration } = await api.call("patchChatConfiguration", {
        params: { notebookId },
        body: {
          style,
          ...(style === "custom" ? { custom_instructions: custom } : {}),
          response_length: length,
        },
      });
      onSaved(configuration);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.backdrop}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Configure chat"
        data-testid="chat-config-dialog"
      >
        <h2>Configure chat</h2>
        <fieldset className={styles.fieldset}>
          <legend>Conversational style</legend>
          {STYLES.map((s) => (
            <label key={s.value} className={styles.option}>
              <input
                type="radio"
                name="chat-style"
                data-testid={`style-${s.value}`}
                checked={style === s.value}
                onChange={() => setStyle(s.value)}
              />
              {s.label}
            </label>
          ))}
        </fieldset>
        {style === "custom" ? (
          <label className={styles.field}>
            Custom instructions
            <textarea
              data-testid="custom-instructions"
              rows={5}
              value={custom}
              aria-invalid={customInvalid}
              onChange={(event) => setCustom(event.target.value)}
            />
            <span
              className={count > CUSTOM_INSTRUCTIONS_LIMIT ? styles.counterOver : styles.counter}
              data-testid="custom-instructions-counter"
            >
              {count} / {CUSTOM_INSTRUCTIONS_LIMIT}
            </span>
          </label>
        ) : null}
        <fieldset className={styles.fieldset}>
          <legend>Response length</legend>
          {LENGTHS.map((l) => (
            <label key={l.value} className={styles.option}>
              <input
                type="radio"
                name="chat-length"
                data-testid={`length-${l.value}`}
                checked={length === l.value}
                onChange={() => setLength(l.value)}
              />
              {l.label}
            </label>
          ))}
        </fieldset>
        {error ? <p role="alert">{error}</p> : null}
        <div className={styles.actions}>
          <button type="button" data-testid="chat-config-cancel" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            data-testid="chat-config-save"
            disabled={busy || customInvalid}
            onClick={() => void save()}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
