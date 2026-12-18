"use client";
import type { ReactElement } from "react";
import { useState } from "react";
import { isSingleEmojiGrapheme } from "@everlast-lm/contracts";
import styles from "./preferences.module.css";

/** A small curated set; any single emoji can be typed below (FR-WM-02). */
const EMOJIS = [
  "📓",
  "📚",
  "🧪",
  "🧬",
  "🔬",
  "🧠",
  "💡",
  "📈",
  "💼",
  "⚖️",
  "🏛️",
  "🌍",
  "🎵",
  "🎨",
  "🍳",
  "🏃",
  "💻",
  "🛠️",
  "🚀",
  "🌱",
  "🩺",
  "📜",
  "🧭",
  "⭐",
];

/** Emoji picker (FR-WM-02; [018-curation-text-studio] T082): exactly one emoji grapheme cluster. */
export function EmojiPicker({
  onPick,
  onClose,
}: {
  onPick: (emoji: string) => void;
  onClose: () => void;
}): ReactElement {
  const [custom, setCustom] = useState("");
  const trimmed = custom.trim();
  const valid = isSingleEmojiGrapheme(trimmed);
  return (
    <div
      className={styles.picker}
      data-testid="emoji-picker"
      role="dialog"
      aria-label="Choose an icon"
    >
      <div className={styles.emojiGrid}>
        {EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={styles.emoji}
            aria-label={emoji}
            onClick={() => onPick(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        <input
          data-testid="emoji-input"
          aria-label="Custom emoji"
          placeholder="Any emoji"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
        />
        <button
          type="button"
          data-testid="emoji-apply"
          disabled={!valid}
          onClick={() => onPick(trimmed)}
        >
          Use
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
