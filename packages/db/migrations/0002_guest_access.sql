-- Package 4.5.8: Guest invitation & time-limited demo access (FR-GA-01..06, D31).
-- Additive migration on top of 0001_baseline.sql; existing owner rows default to account_type = 'owner'.

ALTER TABLE users
    ADD COLUMN account_type text DEFAULT 'owner'::text NOT NULL,
    ADD COLUMN guest_status text,
    ADD COLUMN guest_label text,
    ADD COLUMN guest_activated_at timestamp with time zone,
    ADD COLUMN guest_expires_at timestamp with time zone,
    ADD COLUMN guest_locked_at timestamp with time zone,
    ADD COLUMN disclaimer_accepted boolean DEFAULT false NOT NULL,
    ADD COLUMN disclaimer_accepted_at timestamp with time zone,
    ADD COLUMN disclaimer_version text,
    ADD CONSTRAINT users_account_type_check CHECK (account_type IN ('owner', 'guest')),
    ADD CONSTRAINT users_guest_status_check CHECK (
        (account_type = 'owner' AND guest_status IS NULL)
        OR (account_type = 'guest' AND guest_status IN ('provisioned', 'active', 'locked'))
    ),
    ADD CONSTRAINT users_guest_label_check CHECK (
        guest_label IS NULL OR (char_length(guest_label) >= 1 AND char_length(guest_label) <= 120)
    ),
    ADD CONSTRAINT users_disclaimer_check CHECK (
        disclaimer_accepted = false OR (disclaimer_accepted_at IS NOT NULL AND disclaimer_version IS NOT NULL)
    ),
    ADD CONSTRAINT users_disclaimer_version_check CHECK (
        disclaimer_version IS NULL OR (char_length(disclaimer_version) >= 1 AND char_length(disclaimer_version) <= 32)
    ),
    ADD CONSTRAINT users_guest_active_check CHECK (
        guest_status <> 'active' OR (guest_activated_at IS NOT NULL AND guest_expires_at IS NOT NULL)
    ),
    ADD CONSTRAINT users_guest_locked_check CHECK (
        guest_status <> 'locked' OR guest_locked_at IS NOT NULL
    );

CREATE TABLE guest_invitations (
    id uuid PRIMARY KEY,
    guest_user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    code_hash text NOT NULL UNIQUE,
    session_duration_hours integer DEFAULT 24 NOT NULL,
    invite_expires_at timestamp with time zone NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    redeemed_at timestamp with time zone,
    invalidated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT guest_invitations_code_hash_check CHECK (code_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT guest_invitations_duration_check CHECK (session_duration_hours BETWEEN 1 AND 168),
    CONSTRAINT guest_invitations_status_check CHECK (
        status IN ('pending', 'redeemed', 'expired', 'revoked', 'invalidated')
    )
);

CREATE TABLE guest_sessions (
    id uuid PRIMARY KEY,
    guest_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    invitation_id uuid NOT NULL REFERENCES guest_invitations(id) ON DELETE RESTRICT,
    issued_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX guest_sessions_active_idx
    ON guest_sessions (guest_user_id)
    WHERE revoked_at IS NULL;

CREATE TABLE guest_quota_ledgers (
    guest_user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
    max_ai_requests integer DEFAULT 30 NOT NULL,
    max_total_tokens integer DEFAULT 200000 NOT NULL,
    max_output_tokens_per_call integer DEFAULT 2048 NOT NULL,
    max_prompt_chars integer DEFAULT 2000 NOT NULL,
    max_notebooks integer DEFAULT 3 NOT NULL,
    max_sources_per_notebook integer DEFAULT 5 NOT NULL,
    max_source_bytes bigint DEFAULT 10000000 NOT NULL,
    max_source_words integer DEFAULT 50000 NOT NULL,
    requests_used integer DEFAULT 0 NOT NULL,
    tokens_used bigint DEFAULT 0 NOT NULL,
    active_reservations integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT guest_quota_max_ai_requests_check CHECK (max_ai_requests > 0),
    CONSTRAINT guest_quota_max_total_tokens_check CHECK (max_total_tokens > 0),
    CONSTRAINT guest_quota_max_output_tokens_check CHECK (max_output_tokens_per_call BETWEEN 64 AND 8192),
    CONSTRAINT guest_quota_max_prompt_chars_check CHECK (max_prompt_chars BETWEEN 100 AND 20000),
    CONSTRAINT guest_quota_max_notebooks_check CHECK (max_notebooks BETWEEN 1 AND 100),
    CONSTRAINT guest_quota_max_sources_check CHECK (max_sources_per_notebook BETWEEN 1 AND 50),
    CONSTRAINT guest_quota_max_source_bytes_check CHECK (max_source_bytes BETWEEN 1024 AND 200000000),
    CONSTRAINT guest_quota_max_source_words_check CHECK (max_source_words BETWEEN 100 AND 500000),
    CONSTRAINT guest_quota_requests_used_check CHECK (requests_used >= 0),
    CONSTRAINT guest_quota_tokens_used_check CHECK (tokens_used >= 0),
    CONSTRAINT guest_quota_active_reservations_check CHECK (active_reservations >= 0)
);

CREATE TABLE guest_quota_reservations (
    id uuid PRIMARY KEY,
    guest_user_id uuid NOT NULL REFERENCES guest_quota_ledgers(guest_user_id) ON DELETE RESTRICT,
    feature text NOT NULL,
    status text DEFAULT 'reserved'::text NOT NULL,
    input_tokens integer DEFAULT 0 NOT NULL,
    output_tokens integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    CONSTRAINT guest_quota_reservations_feature_check CHECK (char_length(feature) BETWEEN 1 AND 64),
    CONSTRAINT guest_quota_reservations_status_check CHECK (status IN ('reserved', 'settled', 'released')),
    CONSTRAINT guest_quota_reservations_input_tokens_check CHECK (input_tokens >= 0),
    CONSTRAINT guest_quota_reservations_output_tokens_check CHECK (output_tokens >= 0)
);

CREATE INDEX guest_quota_reservations_open_idx
    ON guest_quota_reservations (guest_user_id, created_at)
    WHERE status = 'reserved';
