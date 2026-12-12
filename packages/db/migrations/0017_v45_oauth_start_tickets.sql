-- Migration 0017: First-party start-ticket redirect for delegated Google Drive OAuth (FR-SI-01, D11, FR-PL-01).
-- Single-use, short-lived (5 min) opaque start tickets replace cross-origin nonce cookies on POST authorize.
CREATE TABLE IF NOT EXISTS oauth_start_tickets (
    ticket_hash TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    return_to TEXT NOT NULL CHECK (char_length(return_to) BETWEEN 1 AND 2048),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_start_tickets_expiry_idx ON oauth_start_tickets (expires_at);
