"use client";

import { useRef, useState, type ReactElement } from "react";
import type { ChatSearchHit } from "@everlast-lm/contracts";
import styles from "./chat-panel.module.css";

/**
 * Chat thread search input & result list (FR-GC-06). Emits jumps by `message_id` and displays
 * `"No messages found"` on empty matches.
 */

export interface ChatSearchProps {
  onSearch: (query: string) => Promise<ChatSearchHit[]>;
  onJumpToMessage: (messageId: string) => void;
}

export function ChatSearch({ onSearch, onJumpToMessage }: ChatSearchProps): ReactElement {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ChatSearchHit[] | null>(null);
  const seqRef = useRef(0);

  const handleChange = (next: string) => {
    setQuery(next);
    const trimmed = next.trim();
    const requestSeq = ++seqRef.current;
    if (!trimmed) {
      setHits(null);
      return;
    }
    void onSearch(trimmed).then(
      (results) => {
        if (seqRef.current === requestSeq) {
          setHits(results);
        }
      },
      () => {
        if (seqRef.current === requestSeq) {
          setHits([]);
        }
      },
    );
  };

  return (
    <div className={styles.searchWrap}>
      <input
        type="search"
        className={styles.searchInput}
        data-testid="chat-search"
        aria-label="Search chat messages"
        placeholder="Search chat…"
        value={query}
        onChange={(e) => {
          handleChange(e.target.value);
        }}
      />
      {hits !== null && query.trim().length > 0 ? (
        <div className={styles.searchDropdown}>
          {hits.length === 0 ? (
            <p className={styles.noSearchResults} data-testid="no-search-results">
              No messages found
            </p>
          ) : (
            <ul className={styles.searchResults}>
              {hits.map((hit) => (
                <li key={hit.message_id}>
                  <button
                    type="button"
                    className={styles.searchHit}
                    data-testid="search-hit"
                    onClick={() => {
                      onJumpToMessage(hit.message_id);
                    }}
                  >
                    <span className={styles.searchHitRole}>{hit.role}</span>
                    <span className={styles.searchHitExcerpt}>{hit.excerpt}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
