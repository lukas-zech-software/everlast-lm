-- Everlast LM v4.5 baseline schema (FR-PL-03, DEV-08, D26). Replaces the pre-release migrations 0001-0017.
-- A new database starts from this file; databases built by the old chain are recreated, never upgraded.

CREATE EXTENSION IF NOT EXISTS vector;

-- Private chart artifacts, delivered only through the authorized route (NFR-SEC-02).
CREATE TABLE chart_artifacts (
    id uuid NOT NULL,
    execution_id uuid,
    attempt_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    message_id uuid,
    object_key text NOT NULL,
    object_generation text NOT NULL,
    mime_type text NOT NULL,
    digest text NOT NULL,
    byte_size integer NOT NULL,
    source_snapshot jsonb NOT NULL,
    citation_chunk_ids jsonb NOT NULL,
    state text NOT NULL,
    object_deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chart_artifacts_byte_size_check CHECK ((byte_size > 0)),
    CONSTRAINT chart_artifacts_digest_check CHECK ((digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT chart_artifacts_mime_type_check CHECK ((mime_type = ANY (ARRAY['image/png'::text, 'image/svg+xml'::text]))),
    CONSTRAINT chart_artifacts_object_generation_check CHECK (((char_length(object_generation) >= 1) AND (char_length(object_generation) <= 64))),
    CONSTRAINT chart_artifacts_object_key_check CHECK (((char_length(object_key) >= 1) AND (char_length(object_key) <= 512))),
    CONSTRAINT chart_artifacts_state_check CHECK ((state = ANY (ARRAY['candidate'::text, 'published'::text, 'invalidated'::text])))
);

-- Chat configuration per notebook and user (FR-GC-07).
CREATE TABLE chat_configurations (
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    style text DEFAULT 'default'::text NOT NULL,
    custom_instructions text,
    response_length text DEFAULT 'default'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chat_configurations_custom_check CHECK (((style = 'custom'::text) = (custom_instructions IS NOT NULL))),
    CONSTRAINT chat_configurations_response_length_check CHECK ((response_length = ANY (ARRAY['default'::text, 'longer'::text, 'shorter'::text]))),
    CONSTRAINT chat_configurations_style_check CHECK ((style = ANY (ARRAY['default'::text, 'learning_guide'::text, 'analyst'::text, 'custom'::text])))
);

-- provenance: the (source_id, revision) set in the prompt. citations: ids only; text is read from
-- authorized current chunks, so a deleted or revoked source never leaks through history (FR-GC-06, NFR-EVAL-04).
CREATE TABLE chat_messages (
    id uuid NOT NULL,
    seq bigint NOT NULL,
    thread_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    turn_id uuid NOT NULL,
    request_id uuid NOT NULL,
    role text NOT NULL,
    kind text NOT NULL,
    content text NOT NULL,
    provenance jsonb DEFAULT '[]'::jsonb NOT NULL,
    citations jsonb DEFAULT '[]'::jsonb NOT NULL,
    generation_epoch integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    code_execution_trace jsonb,
    CONSTRAINT chat_messages_kind_check CHECK ((kind = ANY (ARRAY['question'::text, 'answer'::text, 'refusal'::text, 'clarification'::text]))),
    CONSTRAINT chat_messages_role_check CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text]))),
    CONSTRAINT chat_messages_role_kind CHECK ((((role = 'user'::text) AND (kind = 'question'::text)) OR ((role = 'assistant'::text) AND (kind = ANY (ARRAY['answer'::text, 'refusal'::text, 'clarification'::text]))))),
    CONSTRAINT chat_messages_trace_shape CHECK (((code_execution_trace IS NULL) OR ((role = 'assistant'::text) AND (jsonb_typeof(code_execution_trace) = 'object'::text) AND ((code_execution_trace ->> 'schema_version'::text) = '1'::text))))
);

CREATE SEQUENCE chat_messages_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE chat_messages_seq_seq OWNED BY chat_messages.seq;

-- Grounded chat (FR-GC-01, FR-GC-02, C-02).
CREATE TABLE chat_threads (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    generation_epoch integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chat_threads_generation_epoch_check CHECK ((generation_epoch >= 0))
);

-- C-01 projection plus database-only columns (notebook_id, sequence, embedding, tsv, anchor_page), D1.
CREATE TABLE chunks (
    chunk_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    sequence integer NOT NULL,
    text text NOT NULL,
    token_count integer NOT NULL,
    locator jsonb NOT NULL,
    embedding vector(768) NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, text)) STORED,
    anchor_page integer,
    CONSTRAINT chunks_anchor_page_check CHECK ((anchor_page > 0)),
    CONSTRAINT chunks_revision_check CHECK ((revision > 0)),
    CONSTRAINT chunks_sequence_check CHECK ((sequence >= 0)),
    CONSTRAINT chunks_text_check CHECK ((char_length(text) > 0)),
    CONSTRAINT chunks_token_count_check CHECK ((token_count >= 0))
);

-- Payload-free deletion record (FR-WM-07, NFR-SEC-01).
CREATE TABLE cleanup_operations (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    object_prefix text NOT NULL,
    status text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error_code text,
    quiescent_after timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    purged_at timestamp with time zone,
    CONSTRAINT cleanup_operations_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT cleanup_operations_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Running'::text, 'Purged'::text]))),
    CONSTRAINT cleanup_purged_has_timestamp CHECK (((status <> 'Purged'::text) OR (purged_at IS NOT NULL)))
);

-- Payload-free provider cleanup ledger; deliberately survives notebook deletion (FR-GC-08).
CREATE TABLE code_execution_sandboxes (
    attempt_id uuid NOT NULL,
    execution_id uuid,
    notebook_id uuid NOT NULL,
    provider_handle text,
    state text NOT NULL,
    destroy_attempts integer DEFAULT 0 NOT NULL,
    last_error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    destroyed_at timestamp with time zone,
    CONSTRAINT code_execution_sandboxes_destroy_attempts_check CHECK ((destroy_attempts >= 0)),
    CONSTRAINT code_execution_sandboxes_last_error_code_check CHECK ((char_length(last_error_code) <= 64)),
    CONSTRAINT code_execution_sandboxes_provider_handle_check CHECK ((char_length(provider_handle) <= 512)),
    CONSTRAINT code_execution_sandboxes_state_check CHECK ((state = ANY (ARRAY['Creating'::text, 'Active'::text, 'DestroyPending'::text, 'Destroyed'::text])))
);

-- Sandbox admission with lease/epoch fence; deleted by Clear chat (FR-GC-08, NFR-SEC-02).
CREATE TABLE code_executions (
    id uuid NOT NULL,
    thread_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    request_id uuid NOT NULL,
    generation_epoch integer NOT NULL,
    state text NOT NULL,
    failure_code text,
    attempt_ordinal smallint DEFAULT 0 NOT NULL,
    source_snapshot jsonb NOT NULL,
    trace jsonb DEFAULT '{}'::jsonb NOT NULL,
    runtime_metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    lease_token uuid NOT NULL,
    lease_expires_at timestamp with time zone NOT NULL,
    message_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT code_executions_attempt_ordinal_check CHECK (((attempt_ordinal >= 0) AND (attempt_ordinal <= 2))),
    CONSTRAINT code_executions_failure_code_check CHECK ((failure_code = ANY (ARRAY['PythonException'::text, 'ExecutionTimeout'::text, 'MemoryLimitExceeded'::text, 'TemporaryStorageLimit'::text, 'SecurityViolation'::text, 'ProviderUnavailable'::text, 'ExecutionOutcomeUnknown'::text, 'ScopeChanged'::text, 'AccessRevoked'::text, 'GenerationCancelled'::text, 'CitationInvalid'::text, 'InvalidOutput'::text]))),
    CONSTRAINT code_executions_generation_epoch_check CHECK ((generation_epoch >= 0)),
    CONSTRAINT code_executions_state_check CHECK ((state = ANY (ARRAY['CodeGenerating'::text, 'SandboxRunning'::text, 'Succeeded'::text, 'TimedOut'::text, 'Failed'::text]))),
    CONSTRAINT code_executions_terminal_failure CHECK ((((state = 'Succeeded'::text) AND (failure_code IS NULL)) OR ((state = ANY (ARRAY['TimedOut'::text, 'Failed'::text])) AND (failure_code IS NOT NULL)) OR ((state = ANY (ARRAY['CodeGenerating'::text, 'SandboxRunning'::text])) AND (failure_code IS NULL))))
);

-- Delegated Drive access; only an opaque Secret Manager reference, never a token (D11).
CREATE TABLE delegated_connections (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    secret_ref text NOT NULL,
    scopes text[] NOT NULL,
    account_label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT delegated_connections_provider_check CHECK ((provider = 'google'::text)),
    CONSTRAINT delegated_connections_secret_ref_check CHECK ((char_length(secret_ref) > 0))
);

-- Metadata-only rolling-hour guide starts; source deletion keeps them (FR-SI-02, NFR-SEC-02).
CREATE TABLE guide_admissions (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    output_language text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT guide_admissions_revision_check CHECK ((revision >= 1))
);

-- Primary language frozen per Ready revision (FR-SI-02, FR-ST-11).
CREATE TABLE guide_primary_languages (
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    notebook_id uuid NOT NULL,
    output_language text NOT NULL,
    CONSTRAINT guide_primary_languages_revision_check CHECK ((revision >= 1))
);

-- Durable job outbox for ingest, cleanup, sync and studio work; payloads hold identifiers only (D16).
CREATE TABLE jobs (
    id uuid NOT NULL,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    status text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    last_error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT jobs_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT jobs_kind_check CHECK ((kind = ANY (ARRAY['ingest'::text, 'cleanup'::text, 'sync'::text, 'studio'::text]))),
    CONSTRAINT jobs_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Running'::text, 'Done'::text, 'Dead'::text])))
);

-- Per-user learning progress for flashcards and quizzes (FR-ST-15).
CREATE TABLE learning_progress (
    user_id uuid NOT NULL,
    artifact_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    item_states_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Feedback per user and assistant message; the service validates message_id (FR-GC-09).
CREATE TABLE message_feedback (
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    message_id uuid NOT NULL,
    rating text NOT NULL,
    category text,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_feedback_category_check CHECK ((category = ANY (ARRAY['hallucination'::text, 'wrong_citation'::text, 'incomplete'::text, 'other'::text]))),
    CONSTRAINT message_feedback_rating_category_check CHECK (((rating = 'down'::text) = (category IS NOT NULL))),
    CONSTRAINT message_feedback_rating_check CHECK ((rating = ANY (ARRAY['up'::text, 'down'::text])))
);

-- Follow-up chips per assistant message and output language (FR-GC-05).
CREATE TABLE message_followups (
    notebook_id uuid NOT NULL,
    user_id uuid NOT NULL,
    message_id uuid NOT NULL,
    output_language text NOT NULL,
    source_revisions jsonb NOT NULL,
    followups jsonb NOT NULL,
    generated_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Provenance of a note-source (FR-NM-03, FR-NM-04). Answers cite the note-source's own chunks.
CREATE TABLE note_source_provenance (
    source_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    origin_key text NOT NULL,
    origin_notes jsonb NOT NULL,
    origin_citations jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT note_source_provenance_origin_citations_check CHECK ((jsonb_typeof(origin_citations) = 'array'::text)),
    CONSTRAINT note_source_provenance_origin_key_check CHECK ((char_length(origin_key) > 0)),
    CONSTRAINT note_source_provenance_origin_notes_check CHECK (((jsonb_typeof(origin_notes) = 'array'::text) AND (jsonb_array_length(origin_notes) > 0)))
);

-- Idempotent create requests survive notebook deletion, so a replay never resurrects one (FR-WM-07).
CREATE TABLE notebook_create_requests (
    owner_id uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    notebook_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Notebook overviews per cache identity (FR-GC-04).
CREATE TABLE notebook_overviews (
    cache_key text NOT NULL,
    notebook_id uuid NOT NULL,
    authorization_key text NOT NULL,
    output_language text NOT NULL,
    source_revisions jsonb NOT NULL,
    generation_parameters jsonb DEFAULT '{}'::jsonb NOT NULL,
    overview_md text NOT NULL,
    starter_prompts jsonb NOT NULL,
    supporting_chunk_ids jsonb NOT NULL,
    generated_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Owner per-notebook pin, last opened and notebook language (FR-WM-03, FR-UI-02).
CREATE TABLE notebook_user_preferences (
    user_id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    is_pinned boolean DEFAULT false NOT NULL,
    last_opened_at timestamp with time zone,
    input_language text,
    output_language text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Per-notebook icon state and note order counter; no row means defaults (FR-WM-02).
CREATE TABLE notebook_v2_metadata (
    notebook_id uuid NOT NULL,
    icon_emoji text DEFAULT '📓'::text NOT NULL,
    icon_source text DEFAULT 'default'::text NOT NULL,
    topic_selection_attempted boolean DEFAULT false NOT NULL,
    note_order_counter integer DEFAULT 0 NOT NULL,
    CONSTRAINT notebook_v2_metadata_icon_source_check CHECK ((icon_source = ANY (ARRAY['default'::text, 'topic'::text, 'custom'::text]))),
    CONSTRAINT notebook_v2_metadata_note_order_counter_check CHECK ((note_order_counter >= 0))
);

-- Notebooks (FR-WM-01, FR-WM-02). Source occupancy is derived under this row's lock, never a counter.
CREATE TABLE notebooks (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    title text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notebooks_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 100))),
    CONSTRAINT notebooks_updated_after_created CHECK ((updated_at >= created_at))
);

-- Notes (FR-NM-01, FR-NM-02, FR-GC-09). No FK on source_message_id/origin_note_id: notes outlive both.
CREATE TABLE notes (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    title text NOT NULL,
    content_md text DEFAULT ''::text NOT NULL,
    origin_type text DEFAULT 'manual'::text NOT NULL,
    source_message_id uuid,
    citations_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    origin_note_id uuid,
    revision integer DEFAULT 1 NOT NULL,
    display_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notes_display_order_check CHECK ((display_order >= 0)),
    CONSTRAINT notes_origin_type_check CHECK ((origin_type = ANY (ARRAY['manual'::text, 'saved_response'::text]))),
    CONSTRAINT notes_revision_check CHECK ((revision >= 1)),
    CONSTRAINT notes_title_check CHECK ((char_length(title) >= 1))
);

-- Single-use 5-minute tickets for the first-party OAuth start redirect (FR-SI-01, D11, FR-PL-01).
CREATE TABLE oauth_start_tickets (
    ticket_hash text NOT NULL,
    user_id uuid NOT NULL,
    return_to text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT oauth_start_tickets_return_to_check CHECK (((char_length(return_to) >= 1) AND (char_length(return_to) <= 2048)))
);

-- Pending delegated authorizations: single-use, browser-bound, expiring (D11).
CREATE TABLE oauth_states (
    nonce_hash text NOT NULL,
    user_id uuid NOT NULL,
    code_verifier text NOT NULL,
    return_to text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Source Guides per (source, revision, output language) (FR-SI-02).
CREATE TABLE source_guides (
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    output_language text NOT NULL,
    notebook_id uuid NOT NULL,
    status text NOT NULL,
    summary_md text,
    key_topics jsonb DEFAULT '[]'::jsonb NOT NULL,
    supporting_chunk_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_word_count integer DEFAULT 0 NOT NULL,
    ready_at timestamp with time zone,
    generated_at timestamp with time zone,
    failure_code text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT source_guides_ready_check CHECK (((status <> 'GuideReady'::text) OR (summary_md IS NOT NULL))),
    CONSTRAINT source_guides_revision_check CHECK ((revision >= 1)),
    CONSTRAINT source_guides_source_word_count_check CHECK ((source_word_count >= 0)),
    CONSTRAINT source_guides_status_check CHECK ((status = ANY (ARRAY['GuidePending'::text, 'GuideReady'::text, 'GuideFailed'::text])))
);

-- Durable source operations with lease and fencing token (FR-SI-05).
CREATE TABLE source_operations (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    kind text NOT NULL,
    trigger text NOT NULL,
    initiator_id uuid,
    idempotency_key text,
    request_hash text,
    state text NOT NULL,
    progress text,
    expected_revision integer,
    committed_revision integer,
    fencing_token bigint DEFAULT 0 NOT NULL,
    lease_expires_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    provider_operation text,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT source_operations_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT source_operations_committed_revision_check CHECK ((committed_revision > 0)),
    CONSTRAINT source_operations_expected_revision_check CHECK ((expected_revision > 0)),
    CONSTRAINT source_operations_kind_check CHECK ((kind = ANY (ARRAY['import'::text, 'sync'::text]))),
    CONSTRAINT source_operations_progress_check CHECK ((progress = ANY (ARRAY['Fetching'::text, 'Transcribing'::text, 'Parsing'::text, 'Syncing'::text]))),
    CONSTRAINT source_operations_state_check CHECK ((state = ANY (ARRAY['Queued'::text, 'Running'::text, 'Succeeded'::text, 'Failed'::text, 'Cancelled'::text]))),
    CONSTRAINT source_operations_trigger_check CHECK ((trigger = ANY (ARRAY['import'::text, 'manual'::text, 'webhook'::text])))
);

-- Canonical viewer text per page with its anchors; chunk locators index these code points (C-01, D15).
CREATE TABLE source_pages (
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    page_number integer NOT NULL,
    physical_page integer,
    text text NOT NULL,
    dom_selector text,
    start_ms integer,
    end_ms integer,
    CONSTRAINT source_pages_end_ms_check CHECK ((end_ms >= 0)),
    CONSTRAINT source_pages_page_number_check CHECK ((page_number > 0)),
    CONSTRAINT source_pages_physical_page_check CHECK ((physical_page > 0)),
    CONSTRAINT source_pages_start_ms_check CHECK ((start_ms >= 0)),
    CONSTRAINT source_pages_time_order CHECK (((end_ms IS NULL) OR (start_ms IS NULL) OR (end_ms >= start_ms)))
);

-- Publication events that schedule Source Guide work for an exact revision (FR-SI-02, D16).
CREATE TABLE source_publication_events (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    status text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    CONSTRAINT source_publication_events_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT source_publication_events_revision_check CHECK ((revision > 0)),
    CONSTRAINT source_publication_events_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Done'::text])))
);

-- Immutable revision manifest (FR-SI-04, FR-SI-05).
CREATE TABLE source_revisions (
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    revision integer NOT NULL,
    byte_size bigint NOT NULL,
    word_count integer NOT NULL,
    page_count integer,
    embedding_model text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    content_hash text,
    viewer_kind text,
    media_duration_ms integer,
    media_object_name text,
    media_object_generation text,
    player jsonb,
    canonical_url text,
    upstream_version text,
    CONSTRAINT source_revisions_byte_size_check CHECK (((byte_size >= 0) AND (byte_size <= 200000000))),
    CONSTRAINT source_revisions_media_duration_ms_check CHECK ((media_duration_ms >= 0)),
    CONSTRAINT source_revisions_page_count_check CHECK ((page_count >= 0)),
    CONSTRAINT source_revisions_revision_check CHECK ((revision > 0)),
    CONSTRAINT source_revisions_viewer_kind_check CHECK ((viewer_kind = ANY (ARRAY['pages'::text, 'article'::text, 'transcript'::text]))),
    CONSTRAINT source_revisions_word_count_check CHECK (((word_count >= 0) AND (word_count <= 500000)))
);

-- Provider push channels; only the channel token hash is stored (FR-SI-05).
CREATE TABLE source_sync_channels (
    channel_id text NOT NULL,
    notebook_id uuid NOT NULL,
    source_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT source_sync_channels_channel_id_check CHECK (((char_length(channel_id) >= 1) AND (char_length(channel_id) <= 64)))
);

-- Source admission ledger; Uploading/Processing/Ready occupy a slot, Failed is a dismissible error row
-- (FR-SI-01, FR-SI-05, FR-NM-03, C-01).
CREATE TABLE sources (
    id uuid NOT NULL,
    notebook_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    title text NOT NULL,
    media_type text NOT NULL,
    status text NOT NULL,
    declared_bytes bigint NOT NULL,
    actual_bytes bigint,
    word_count integer,
    active_revision integer,
    object_name text,
    object_generation text,
    upload_expires_at timestamp with time zone,
    failure_code text,
    failure_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    link_kind text,
    external_url text,
    canonical_url text,
    external_document_id text,
    delegated_connection_id uuid,
    content_hash text,
    last_synced_at timestamp with time zone,
    progress text,
    CONSTRAINT sources_active_revision_check CHECK ((active_revision > 0)),
    CONSTRAINT sources_actual_bytes_check CHECK ((actual_bytes >= 0)),
    CONSTRAINT sources_actual_within_limit CHECK (((status = 'Failed'::text) OR (actual_bytes IS NULL) OR (actual_bytes <= 200000000))),
    CONSTRAINT sources_canonical_url_check CHECK ((char_length(canonical_url) <= 2048)),
    CONSTRAINT sources_declared_bytes_check CHECK (((declared_bytes >= 0) AND (declared_bytes <= 200000000))),
    CONSTRAINT sources_external_document_id_check CHECK ((char_length(external_document_id) <= 256)),
    CONSTRAINT sources_external_url_check CHECK ((char_length(external_url) <= 2048)),
    CONSTRAINT sources_link_identity CHECK (((link_kind IS NULL) OR ((link_kind = ANY (ARRAY['web'::text, 'video'::text])) AND (external_url IS NOT NULL)) OR ((link_kind = 'drive'::text) AND (external_document_id IS NOT NULL)))),
    CONSTRAINT sources_link_kind_check CHECK ((link_kind = ANY (ARRAY['web'::text, 'video'::text, 'drive'::text]))),
    CONSTRAINT sources_media_type_check CHECK ((media_type = ANY (ARRAY['application/pdf'::text, 'text/plain'::text, 'text/markdown'::text, 'copied_text'::text, 'note_markdown'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'application/vnd.openxmlformats-officedocument.presentationml.presentation'::text, 'audio/mpeg'::text, 'audio/wav'::text, 'audio/mp4'::text, 'text/html'::text, 'video_url'::text]))),
    CONSTRAINT sources_progress_check CHECK ((progress = ANY (ARRAY['Fetching'::text, 'Transcribing'::text, 'Parsing'::text, 'Syncing'::text]))),
    CONSTRAINT sources_ready_has_revision CHECK (((status <> 'Ready'::text) OR ((active_revision IS NOT NULL) AND (word_count IS NOT NULL) AND (actual_bytes IS NOT NULL)))),
    CONSTRAINT sources_status_check CHECK ((status = ANY (ARRAY['Uploading'::text, 'Processing'::text, 'Ready'::text, 'Failed'::text]))),
    CONSTRAINT sources_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200))),
    CONSTRAINT sources_word_count_check CHECK ((word_count >= 0)),
    CONSTRAINT sources_words_within_limit CHECK (((status = 'Failed'::text) OR (word_count IS NULL) OR (word_count <= 500000)))
);

-- Studio artifacts (C-03, FR-ST-08..18). Queued -> Running -> Completed | Failed | Cancelled.
CREATE TABLE studio_artifacts (
    id uuid NOT NULL,
    seq bigint NOT NULL,
    notebook_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    plugin_type text NOT NULL,
    subtype text NOT NULL,
    status text NOT NULL,
    title text NOT NULL,
    params_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    payload_json jsonb,
    source_revisions_snapshot jsonb NOT NULL,
    output_language text,
    progress_json jsonb,
    failure_json jsonb,
    attempt integer DEFAULT 1 NOT NULL,
    retry_of uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    lease_token uuid,
    lease_expires_at timestamp with time zone,
    request_id uuid,
    CONSTRAINT studio_artifacts_attempt_check CHECK ((attempt >= 1)),
    CONSTRAINT studio_artifacts_kind_subtype_check CHECK ((((plugin_type = 'report'::text) AND (subtype = ANY (ARRAY['briefing_doc'::text, 'study_guide'::text, 'faq'::text, 'timeline'::text, 'dynamic'::text, 'custom'::text]))) OR ((plugin_type = ANY (ARRAY['mindmap'::text, 'data_table'::text, 'flashcards'::text, 'quiz'::text, 'learning_overview'::text, 'slide_deck'::text, 'infographic'::text])) AND (subtype = 'default'::text)))),
    CONSTRAINT studio_artifacts_payload_iff_completed CHECK (((status = 'Completed'::text) = (payload_json IS NOT NULL))),
    CONSTRAINT studio_artifacts_plugin_type_check CHECK ((plugin_type = ANY (ARRAY['report'::text, 'mindmap'::text, 'data_table'::text, 'flashcards'::text, 'quiz'::text, 'learning_overview'::text, 'slide_deck'::text, 'infographic'::text]))),
    CONSTRAINT studio_artifacts_snapshot_nonempty CHECK ((jsonb_array_length(source_revisions_snapshot) >= 1)),
    CONSTRAINT studio_artifacts_status_check CHECK ((status = ANY (ARRAY['Queued'::text, 'Running'::text, 'Completed'::text, 'Failed'::text, 'Cancelled'::text]))),
    CONSTRAINT studio_artifacts_subtype_check CHECK ((subtype = ANY (ARRAY['briefing_doc'::text, 'study_guide'::text, 'faq'::text, 'timeline'::text, 'dynamic'::text, 'custom'::text, 'default'::text]))),
    CONSTRAINT studio_artifacts_title_check CHECK ((char_length(title) >= 1)),
    CONSTRAINT studio_artifacts_version_check CHECK ((version >= 1))
);

ALTER TABLE studio_artifacts ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME studio_artifacts_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- Owner display preferences (FR-UI-02).
CREATE TABLE user_preferences (
    user_id uuid NOT NULL,
    theme text DEFAULT 'system'::text NOT NULL,
    input_language text DEFAULT 'auto'::text NOT NULL,
    output_language text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_preferences_theme_check CHECK ((theme = ANY (ARRAY['light'::text, 'dark'::text, 'system'::text])))
);

-- Workspace foundation (FR-WM-01, FR-WM-04, NFR-SEC-01). Lock order: owner -> notebook -> source.
CREATE TABLE users (
    id uuid NOT NULL,
    issuer text NOT NULL,
    subject text NOT NULL,
    email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT users_issuer_check CHECK ((char_length(issuer) > 0)),
    CONSTRAINT users_subject_check CHECK ((char_length(subject) > 0))
);

ALTER TABLE ONLY chat_messages ALTER COLUMN seq SET DEFAULT nextval('chat_messages_seq_seq'::regclass);

ALTER TABLE ONLY chart_artifacts
    ADD CONSTRAINT chart_artifacts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY chat_configurations
    ADD CONSTRAINT chat_configurations_pkey PRIMARY KEY (notebook_id, user_id);

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_request_role_key UNIQUE (thread_id, request_id, role);

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_seq_key UNIQUE (seq);

ALTER TABLE ONLY chat_threads
    ADD CONSTRAINT chat_threads_notebook_user_key UNIQUE (notebook_id, user_id);

ALTER TABLE ONLY chat_threads
    ADD CONSTRAINT chat_threads_pkey PRIMARY KEY (id);

ALTER TABLE ONLY chunks
    ADD CONSTRAINT chunks_pkey PRIMARY KEY (chunk_id);

ALTER TABLE ONLY chunks
    ADD CONSTRAINT chunks_sequence_unique UNIQUE (notebook_id, source_id, revision, sequence);

ALTER TABLE ONLY cleanup_operations
    ADD CONSTRAINT cleanup_operations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY code_execution_sandboxes
    ADD CONSTRAINT code_execution_sandboxes_pkey PRIMARY KEY (attempt_id);

ALTER TABLE ONLY code_executions
    ADD CONSTRAINT code_executions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY code_executions
    ADD CONSTRAINT code_executions_thread_request_key UNIQUE (thread_id, request_id);

ALTER TABLE ONLY delegated_connections
    ADD CONSTRAINT delegated_connections_pkey PRIMARY KEY (id);

ALTER TABLE ONLY guide_admissions
    ADD CONSTRAINT guide_admissions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY guide_primary_languages
    ADD CONSTRAINT guide_primary_languages_pkey PRIMARY KEY (source_id, revision);

ALTER TABLE ONLY jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY learning_progress
    ADD CONSTRAINT learning_progress_pkey PRIMARY KEY (user_id, artifact_id);

ALTER TABLE ONLY message_feedback
    ADD CONSTRAINT message_feedback_pkey PRIMARY KEY (notebook_id, user_id, message_id);

ALTER TABLE ONLY message_followups
    ADD CONSTRAINT message_followups_pkey PRIMARY KEY (notebook_id, user_id, message_id, output_language);

ALTER TABLE ONLY note_source_provenance
    ADD CONSTRAINT note_source_provenance_pkey PRIMARY KEY (source_id);

ALTER TABLE ONLY notebook_create_requests
    ADD CONSTRAINT notebook_create_requests_pkey PRIMARY KEY (owner_id, idempotency_key);

ALTER TABLE ONLY notebook_overviews
    ADD CONSTRAINT notebook_overviews_pkey PRIMARY KEY (cache_key);

ALTER TABLE ONLY notebook_user_preferences
    ADD CONSTRAINT notebook_user_preferences_pkey PRIMARY KEY (user_id, notebook_id);

ALTER TABLE ONLY notebook_v2_metadata
    ADD CONSTRAINT notebook_v2_metadata_pkey PRIMARY KEY (notebook_id);

ALTER TABLE ONLY notebooks
    ADD CONSTRAINT notebooks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY notes
    ADD CONSTRAINT notes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY notes
    ADD CONSTRAINT notes_saved_response_key UNIQUE (notebook_id, owner_id, source_message_id);

ALTER TABLE ONLY oauth_start_tickets
    ADD CONSTRAINT oauth_start_tickets_pkey PRIMARY KEY (ticket_hash);

ALTER TABLE ONLY oauth_states
    ADD CONSTRAINT oauth_states_pkey PRIMARY KEY (nonce_hash);

ALTER TABLE ONLY source_guides
    ADD CONSTRAINT source_guides_pkey PRIMARY KEY (source_id, revision, output_language);

ALTER TABLE ONLY source_operations
    ADD CONSTRAINT source_operations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY source_pages
    ADD CONSTRAINT source_pages_pkey PRIMARY KEY (notebook_id, source_id, revision, page_number);

ALTER TABLE ONLY source_publication_events
    ADD CONSTRAINT source_publication_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY source_revisions
    ADD CONSTRAINT source_revisions_pkey PRIMARY KEY (notebook_id, source_id, revision);

ALTER TABLE ONLY source_sync_channels
    ADD CONSTRAINT source_sync_channels_pkey PRIMARY KEY (channel_id);

ALTER TABLE ONLY sources
    ADD CONSTRAINT sources_attempt_id_key UNIQUE (attempt_id);

ALTER TABLE ONLY sources
    ADD CONSTRAINT sources_id_key UNIQUE (id);

ALTER TABLE ONLY sources
    ADD CONSTRAINT sources_pkey PRIMARY KEY (notebook_id, id);

ALTER TABLE ONLY studio_artifacts
    ADD CONSTRAINT studio_artifacts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY user_preferences
    ADD CONSTRAINT user_preferences_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_issuer_subject_key UNIQUE (issuer, subject);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX chart_artifacts_message_idx ON chart_artifacts USING btree (message_id);

CREATE INDEX chart_artifacts_purge_idx ON chart_artifacts USING btree (updated_at) WHERE ((state <> 'published'::text) AND (object_deleted_at IS NULL));

CREATE INDEX chat_messages_thread_seq_idx ON chat_messages USING btree (thread_id, seq);

CREATE INDEX chunks_embedding_hnsw_idx ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX chunks_tsv_idx ON chunks USING gin (tsv);

CREATE INDEX cleanup_operations_notebook_idx ON cleanup_operations USING btree (notebook_id);

CREATE INDEX code_execution_sandboxes_open_idx ON code_execution_sandboxes USING btree (updated_at) WHERE (state <> 'Destroyed'::text);

CREATE UNIQUE INDEX code_executions_active_fence ON code_executions USING btree (user_id, notebook_id) WHERE (state = ANY (ARRAY['CodeGenerating'::text, 'SandboxRunning'::text]));

CREATE INDEX code_executions_lease_idx ON code_executions USING btree (lease_expires_at) WHERE (state = ANY (ARRAY['CodeGenerating'::text, 'SandboxRunning'::text]));

CREATE INDEX delegated_connections_user_idx ON delegated_connections USING btree (user_id);

CREATE UNIQUE INDEX guide_admissions_active_identity ON guide_admissions USING btree (notebook_id, source_id, revision, output_language) WHERE (finished_at IS NULL);

CREATE INDEX guide_admissions_window ON guide_admissions USING btree (notebook_id, started_at);

CREATE INDEX jobs_due_idx ON jobs USING btree (status, next_attempt_at);

CREATE INDEX learning_progress_notebook_idx ON learning_progress USING btree (notebook_id, user_id);

CREATE INDEX note_source_provenance_origin_idx ON note_source_provenance USING btree (notebook_id, origin_key);

CREATE INDEX notebook_overviews_notebook_idx ON notebook_overviews USING btree (notebook_id);

CREATE INDEX notebook_user_preferences_notebook_idx ON notebook_user_preferences USING btree (notebook_id);

CREATE INDEX notebooks_owner_idx ON notebooks USING btree (owner_id, created_at);

CREATE INDEX notes_notebook_order_idx ON notes USING btree (notebook_id, owner_id, display_order);

CREATE INDEX oauth_start_tickets_expiry_idx ON oauth_start_tickets USING btree (expires_at);

CREATE INDEX oauth_states_expiry_idx ON oauth_states USING btree (expires_at);

CREATE INDEX source_guides_notebook_idx ON source_guides USING btree (notebook_id);

CREATE INDEX source_guides_pending_idx ON source_guides USING btree (updated_at) WHERE (status = 'GuidePending'::text);

CREATE UNIQUE INDEX source_operations_idempotency_idx ON source_operations USING btree (source_id, idempotency_key) WHERE (idempotency_key IS NOT NULL);

CREATE UNIQUE INDEX source_operations_one_active_idx ON source_operations USING btree (source_id) WHERE (state = ANY (ARRAY['Queued'::text, 'Running'::text]));

CREATE INDEX source_publication_events_pending_idx ON source_publication_events USING btree (created_at) WHERE (status = 'Pending'::text);

CREATE INDEX sources_notebook_status_idx ON sources USING btree (notebook_id, status);

CREATE INDEX studio_artifacts_lease_idx ON studio_artifacts USING btree (lease_expires_at) WHERE (status = ANY (ARRAY['Queued'::text, 'Running'::text]));

CREATE INDEX studio_artifacts_notebook_seq_idx ON studio_artifacts USING btree (notebook_id, owner_id, seq);

CREATE INDEX studio_artifacts_open_idx ON studio_artifacts USING btree (updated_at) WHERE (status = ANY (ARRAY['Queued'::text, 'Running'::text]));

CREATE UNIQUE INDEX studio_artifacts_request_key ON studio_artifacts USING btree (owner_id, notebook_id, request_id) WHERE (request_id IS NOT NULL);

ALTER TABLE ONLY chart_artifacts
    ADD CONSTRAINT chart_artifacts_execution_id_fkey FOREIGN KEY (execution_id) REFERENCES code_executions(id) ON DELETE SET NULL;

ALTER TABLE ONLY chart_artifacts
    ADD CONSTRAINT chart_artifacts_message_id_fkey FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE SET NULL;

ALTER TABLE ONLY chart_artifacts
    ADD CONSTRAINT chart_artifacts_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY chart_artifacts
    ADD CONSTRAINT chart_artifacts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_configurations
    ADD CONSTRAINT chat_configurations_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_configurations
    ADD CONSTRAINT chat_configurations_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_threads
    ADD CONSTRAINT chat_threads_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_threads
    ADD CONSTRAINT chat_threads_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY chunks
    ADD CONSTRAINT chunks_notebook_id_source_id_revision_fkey FOREIGN KEY (notebook_id, source_id, revision) REFERENCES source_revisions(notebook_id, source_id, revision) ON DELETE CASCADE;

ALTER TABLE ONLY cleanup_operations
    ADD CONSTRAINT cleanup_operations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY code_executions
    ADD CONSTRAINT code_executions_message_id_fkey FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE SET NULL;

ALTER TABLE ONLY code_executions
    ADD CONSTRAINT code_executions_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY code_executions
    ADD CONSTRAINT code_executions_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE;

ALTER TABLE ONLY code_executions
    ADD CONSTRAINT code_executions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY delegated_connections
    ADD CONSTRAINT delegated_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY guide_admissions
    ADD CONSTRAINT guide_admissions_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY guide_primary_languages
    ADD CONSTRAINT guide_primary_languages_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY guide_primary_languages
    ADD CONSTRAINT guide_primary_languages_source_id_fkey FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE;

ALTER TABLE ONLY learning_progress
    ADD CONSTRAINT learning_progress_artifact_id_fkey FOREIGN KEY (artifact_id) REFERENCES studio_artifacts(id) ON DELETE CASCADE;

ALTER TABLE ONLY learning_progress
    ADD CONSTRAINT learning_progress_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY learning_progress
    ADD CONSTRAINT learning_progress_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY message_feedback
    ADD CONSTRAINT message_feedback_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY message_feedback
    ADD CONSTRAINT message_feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY message_followups
    ADD CONSTRAINT message_followups_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY message_followups
    ADD CONSTRAINT message_followups_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY note_source_provenance
    ADD CONSTRAINT note_source_provenance_notebook_id_source_id_fkey FOREIGN KEY (notebook_id, source_id) REFERENCES sources(notebook_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY notebook_create_requests
    ADD CONSTRAINT notebook_create_requests_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY notebook_overviews
    ADD CONSTRAINT notebook_overviews_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY notebook_user_preferences
    ADD CONSTRAINT notebook_user_preferences_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY notebook_user_preferences
    ADD CONSTRAINT notebook_user_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY notebook_v2_metadata
    ADD CONSTRAINT notebook_v2_metadata_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY notebooks
    ADD CONSTRAINT notebooks_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY notes
    ADD CONSTRAINT notes_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY notes
    ADD CONSTRAINT notes_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY oauth_start_tickets
    ADD CONSTRAINT oauth_start_tickets_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY oauth_states
    ADD CONSTRAINT oauth_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY source_guides
    ADD CONSTRAINT source_guides_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY source_guides
    ADD CONSTRAINT source_guides_source_id_fkey FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE;

ALTER TABLE ONLY source_operations
    ADD CONSTRAINT source_operations_initiator_id_fkey FOREIGN KEY (initiator_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY source_operations
    ADD CONSTRAINT source_operations_notebook_id_source_id_fkey FOREIGN KEY (notebook_id, source_id) REFERENCES sources(notebook_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY source_pages
    ADD CONSTRAINT source_pages_notebook_id_source_id_revision_fkey FOREIGN KEY (notebook_id, source_id, revision) REFERENCES source_revisions(notebook_id, source_id, revision) ON DELETE CASCADE;

ALTER TABLE ONLY source_publication_events
    ADD CONSTRAINT source_publication_events_notebook_id_source_id_fkey FOREIGN KEY (notebook_id, source_id) REFERENCES sources(notebook_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY source_revisions
    ADD CONSTRAINT source_revisions_notebook_id_source_id_fkey FOREIGN KEY (notebook_id, source_id) REFERENCES sources(notebook_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY source_sync_channels
    ADD CONSTRAINT source_sync_channels_notebook_id_source_id_fkey FOREIGN KEY (notebook_id, source_id) REFERENCES sources(notebook_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY sources
    ADD CONSTRAINT sources_delegated_connection_id_fkey FOREIGN KEY (delegated_connection_id) REFERENCES delegated_connections(id) ON DELETE SET NULL;

ALTER TABLE ONLY sources
    ADD CONSTRAINT sources_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY studio_artifacts
    ADD CONSTRAINT studio_artifacts_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES notebooks(id) ON DELETE CASCADE;

ALTER TABLE ONLY studio_artifacts
    ADD CONSTRAINT studio_artifacts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY studio_artifacts
    ADD CONSTRAINT studio_artifacts_retry_of_fkey FOREIGN KEY (retry_of) REFERENCES studio_artifacts(id) ON DELETE SET NULL;

ALTER TABLE ONLY user_preferences
    ADD CONSTRAINT user_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
