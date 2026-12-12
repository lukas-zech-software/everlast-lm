-- Migration 0015: Package 4.5.3 Knowledge Curation & Text Studio (FR-PL-03, FR-WM-03, FR-UI-02, FR-SI-02,
-- FR-GC-04, FR-GC-05, FR-GC-07, FR-GC-09). specs/018-curation-text-studio T014, research R5.
-- The v2 tables below stored their contract object in one JSON `record` column, so a renamed field was invisible to
-- the generated-type chain. They are recreated with typed columns. No data is kept (D26/DEV-08: the `dev` database
-- is recreated from the v4.5 baseline in package 4.5.5). Tables that are already column-typed stay unchanged.

DROP TABLE IF EXISTS user_preferences;
DROP TABLE IF EXISTS notebook_user_preferences;
DROP TABLE IF EXISTS chat_configurations;
DROP TABLE IF EXISTS message_feedback;
DROP TABLE IF EXISTS message_followups;
DROP TABLE IF EXISTS source_guides;
DROP TABLE IF EXISTS notebook_overviews;

-- Owner display preferences (FR-UI-02). View mode and sort order live only in the browser (FR-WM-03).
CREATE TABLE user_preferences (
    user_id UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    input_language TEXT NOT NULL DEFAULT 'auto',
    output_language TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner per-notebook state: pin, last opened and the notebook language set by the Owner (FR-WM-03, FR-UI-02).
CREATE TABLE notebook_user_preferences (
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    notebook_id UUID NOT NULL REFERENCES notebooks (id) ON DELETE CASCADE,
    is_pinned BOOLEAN NOT NULL DEFAULT false,
    last_opened_at TIMESTAMPTZ,
    input_language TEXT,
    output_language TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, notebook_id)
);
CREATE INDEX notebook_user_preferences_notebook_idx ON notebook_user_preferences (notebook_id);

-- Chat configuration per notebook and user (FR-GC-07): custom instructions exist exactly for the custom style.
CREATE TABLE chat_configurations (
    notebook_id UUID NOT NULL REFERENCES notebooks (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    style TEXT NOT NULL DEFAULT 'default' CHECK (style IN ('default', 'learning_guide', 'analyst', 'custom')),
    custom_instructions TEXT,
    response_length TEXT NOT NULL DEFAULT 'default' CHECK (response_length IN ('default', 'longer', 'shorter')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notebook_id, user_id),
    CONSTRAINT chat_configurations_custom_check CHECK ((style = 'custom') = (custom_instructions IS NOT NULL))
);

-- One feedback record per user and assistant message (FR-GC-09). message_id has no foreign key: the service checks
-- the message against the caller's visible chat before every write; clearing the chat deletes the thread's feedback.
CREATE TABLE message_feedback (
    notebook_id UUID NOT NULL REFERENCES notebooks (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    message_id UUID NOT NULL,
    rating TEXT NOT NULL CHECK (rating IN ('up', 'down')),
    category TEXT CHECK (category IN ('hallucination', 'wrong_citation', 'incomplete', 'other')),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notebook_id, user_id, message_id),
    CONSTRAINT message_feedback_rating_category_check CHECK ((rating = 'down') = (category IS NOT NULL))
);

-- Follow-up chips per assistant message and output language (FR-GC-05). `source_revisions` is the scope they were
-- generated for; `followups` holds `{ text, supporting_chunk_ids[] }[]` (0–3), parsed by the contract schema.
CREATE TABLE message_followups (
    notebook_id UUID NOT NULL REFERENCES notebooks (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    message_id UUID NOT NULL,
    output_language TEXT NOT NULL,
    source_revisions JSONB NOT NULL,
    followups JSONB NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notebook_id, user_id, message_id, output_language)
);

-- Source Guides per (source, revision, output language) (FR-SI-02, D24/DEV-07 limits enforced by the pipeline).
CREATE TABLE source_guides (
    source_id UUID NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    output_language TEXT NOT NULL,
    notebook_id UUID NOT NULL REFERENCES notebooks (id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('GuidePending', 'GuideReady', 'GuideFailed')),
    summary_md TEXT,
    key_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
    supporting_chunk_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_word_count INTEGER NOT NULL DEFAULT 0 CHECK (source_word_count >= 0),
    ready_at TIMESTAMPTZ,
    generated_at TIMESTAMPTZ,
    failure_code TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source_id, revision, output_language),
    CONSTRAINT source_guides_ready_check CHECK (status <> 'GuideReady' OR summary_md IS NOT NULL)
);
CREATE INDEX source_guides_notebook_idx ON source_guides (notebook_id);
CREATE INDEX source_guides_pending_idx ON source_guides (updated_at) WHERE status = 'GuidePending';

-- Notebook overviews per cache identity (notebook, sorted revisions, authorization, output language) (FR-GC-04).
CREATE TABLE notebook_overviews (
    cache_key TEXT PRIMARY KEY,
    notebook_id UUID NOT NULL REFERENCES notebooks (id) ON DELETE CASCADE,
    authorization_key TEXT NOT NULL,
    output_language TEXT NOT NULL,
    source_revisions JSONB NOT NULL,
    generation_parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
    overview_md TEXT NOT NULL,
    starter_prompts JSONB NOT NULL,
    supporting_chunk_ids JSONB NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notebook_overviews_notebook_idx ON notebook_overviews (notebook_id);
