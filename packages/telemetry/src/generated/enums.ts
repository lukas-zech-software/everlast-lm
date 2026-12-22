// generated — do not edit. Source: telemetry/registry (Weaver); regenerate with `pnpm telemetry:generate`.
// [021-observability-telemetry] T014 (NFR-OBS-05, FR-027): closed value sets of the `everlast.*` attributes.

export const EVERLAST_ACTION_VALUES = [
  "notebook.created",
  "notebook.opened",
  "notebook.deleted",
  "source.added",
  "source.removed",
  "chat.turn",
  "note.saved",
  "studio.requested",
  "studio.finished",
] as const;
export type EverlastAction = (typeof EVERLAST_ACTION_VALUES)[number];

export const EVERLAST_FEATURE_VALUES = [
  "chat",
  "code_execution",
  "source_guide",
  "topic_emoji",
  "overview",
  "follow_ups",
  "report_suggestions",
  "quiz_grading",
  "notes_assistant",
  "ingestion",
  "report",
  "mindmap",
  "data_table",
  "flashcards",
  "quiz",
  "learning_overview",
  "slide_deck",
  "infographic",
] as const;
export type EverlastFeature = (typeof EVERLAST_FEATURE_VALUES)[number];

export const EVERLAST_GCP_OPERATION_VALUES = [
  "generate_content",
  "count_tokens",
  "embed_content",
  "sandbox_create",
  "sandbox_execute",
  "sandbox_delete",
  "sanitize_user_prompt",
  "sanitize_model_response",
  "process",
  "recognize",
  "batch_recognize",
  "upload",
  "download",
  "delete",
  "get_metadata",
  "sign_blob",
  "create_task",
  "run_job",
  "get_operation",
  "accounts_lookup",
  "accounts_update",
  "config",
  "public_keys",
  "access_version",
  "add_version",
  "create_secret",
  "files_get",
  "files_export",
  "token",
  "query",
  "get_instance",
  "patch_instance",
  "other",
] as const;
export type EverlastGcpOperation = (typeof EVERLAST_GCP_OPERATION_VALUES)[number];

export const EVERLAST_JOB_KIND_VALUES = ["ingest", "sync", "cleanup", "studio"] as const;
export type EverlastJobKind = (typeof EVERLAST_JOB_KIND_VALUES)[number];

export const EVERLAST_OUTCOME_VALUES = [
  "none",
  "answered",
  "refused",
  "failed",
  "completed",
  "cancelled",
] as const;
export type EverlastOutcome = (typeof EVERLAST_OUTCOME_VALUES)[number];

export const EVERLAST_STUDIO_ARTIFACT_TYPE_VALUES = [
  "report",
  "mindmap",
  "data_table",
  "flashcards",
  "quiz",
  "learning_overview",
  "slide_deck",
  "infographic",
] as const;
export type EverlastStudioArtifactType = (typeof EVERLAST_STUDIO_ARTIFACT_TYPE_VALUES)[number];

export const EVERLAST_TELEMETRY_CONTENT_MODE_VALUES = ["redacted", "full"] as const;
export type EverlastTelemetryContentMode = (typeof EVERLAST_TELEMETRY_CONTENT_MODE_VALUES)[number];

export const EVERLAST_TOKEN_KIND_VALUES = [
  "input",
  "output",
  "cache_read_input",
  "reasoning_output",
] as const;
export type EverlastTokenKind = (typeof EVERLAST_TOKEN_KIND_VALUES)[number];

/** `gcp.client.service` values of the Google host classifier (research R9). */
export const GCP_CLIENT_SERVICE_VALUES = [
  "aiplatform",
  "cloudsql",
  "cloudtasks",
  "documentai",
  "drive",
  "iamcredentials",
  "identitytoolkit",
  "metadata",
  "modelarmor",
  "oauth2",
  "other",
  "run",
  "secretmanager",
  "securetoken",
  "speech",
  "sqladmin",
  "storage",
] as const;
export type GcpClientService = (typeof GCP_CLIENT_SERVICE_VALUES)[number];
