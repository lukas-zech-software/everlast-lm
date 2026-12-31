export * from "./transaction.ts";
// Package 4.5.1 (specs/016, FR-PL-03): Kysely over the pool, generated table types and the workspace repository.
export {
  createDatabase,
  inTransaction,
  type Database,
  type DatabaseTransaction,
} from "./kysely.ts";
export type { DB } from "./generated/db.ts";
export {
  ensureUser,
  type UserRecord,
  type VerifiedPrincipal,
} from "./workspace/user-repository.ts";
export {
  createNotebook,
  deleteNotebook,
  findNotebookOwner,
  getNotebook,
  getNotebookDeletion,
  listNotebooks,
  readNotebookQuota,
  renameNotebook,
  touchNotebookContentModified,
  type CreateNotebookOptions,
  type CreateNotebookResult,
  type NotebookQuotaLimits,
} from "./workspace/notebook-repository.ts";
export {
  formatTimestamp,
  toNotebookDeletion,
  toNotebookDto,
  toNotebookQuota,
} from "./workspace/notebook-mappers.ts";
export { toSourceDto, type KyselySourceRow } from "./sources/source-mappers.ts";
export {
  getNotebookSource,
  listNotebookSources,
  resolveSourceMediaRevision,
  type ResolvedSourceMedia,
} from "./sources/source-repository.ts";
export {
  formatChatTimestamp,
  toHydratedCitationDto,
  toVisibleChatMessageDto,
  type KyselyChatMessageRow,
} from "./chat/chat-mappers.ts";
export {
  clearNotebookChatThread,
  loadVisibleChatMessages,
  projectVisibleChatMessages,
  searchNotebookChatMessages,
} from "./chat/chat-repository.ts";
export * from "./migrate.ts";
export * from "./jobs.ts";
export * from "./notebooks.ts";
export * from "./quota.ts";
export * from "./scope-guard.ts";
export * from "./cleanup.ts";
export type { Pool, PoolClient, PoolConfig } from "pg";
export * from "./ingestion.ts";
export * from "./scoped-context.ts";
// Release v3 package 3.1 (specs/009): linked imports, durable re-sync operations, rename/removal.
export * from "./source-sync.ts";
export {
  consumeOAuthStartTicket,
  createOAuthStartTicket,
  type ConsumedOAuthStartTicket,
  type CreateOAuthStartTicketInput,
} from "./connections/oauth-ticket-repository.ts";
export {
  listDelegatedConnectionsForUser,
  toDelegatedConnectionDto,
  type KyselyDelegatedConnectionRow,
} from "./connections/connections-repository.ts";
export * from "./chat-history.ts";
// Release v3 package 3.2 (specs/010): durable code-execution admission, sandbox ledger and private charts.
export * from "./code-execution.ts";
// Note-sources are v1 sources with provenance in PostgreSQL (owner decision 2026-10-20, D16).
export * from "./note-sources.ts";
// Release v2 stores (D16): PostgreSQL since specs/013 (DEV-04 closed); in-memory paths remain as test doubles.
export {
  getNotebookPreferences,
  getUserPreferences,
  patchNotebookPreferences,
  patchUserPreferences,
  recordNotebookOpened,
} from "./preferences/preferences-repository.ts";
export {
  DEFAULT_NOTEBOOK_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  type StoredNotebookPreferences,
  type StoredUserPreferences,
} from "./preferences/preferences-mappers.ts";
export {
  copyNoteAsEditable,
  createNoteRecord,
  deleteNoteRecord,
  findSavedResponseNote,
  getNoteRecord,
  getNoteRecords,
  hydrateNoteDto,
  listNoteRecords,
  saveResponseNote,
  savedResponseTitle,
  updateNoteRecord,
} from "./notes/note-repository.ts";
export { toNoteDto, toNoteSummaryDto, type NoteRecord } from "./notes/note-mappers.ts";
export {
  deletePendingSourceGuide,
  deleteSourceGuides,
  getScopedSourceGuides,
  getDatabaseClock,
  getGuideSourceMetadata,
  listReadyGuideSources,
  getSourceGuide,
  saveSourceGuide,
  sweepOrphanedSourceGuides,
  type SaveSourceGuideInput,
  type SourceGuideIdentity,
} from "./guides/guide-repository.ts";
export { toSourceGuideDto, type SourceGuideRecord } from "./guides/guide-mappers.ts";
// [018-curation-text-studio] T084: the in-memory Studio double is TEST-ONLY (`@everlast-lm/db/testing`).
export {
  INTERRUPTED_REPORT_MESSAGE,
  PostgresStudioArtifactRepository,
  StudioLeaseFenceError,
  StudioRequestConflictError,
  StudioRetryNotAllowedError,
  sweepInterruptedStudioArtifacts,
  type CreateQueuedStudioArtifactInput,
  type CreateStudioRetryInput,
  type StudioArtifactRecord,
  type StudioArtifactRepository,
  type StudioArtifactSummary,
  type StudioClaimResult,
} from "./studio-artifacts.ts";
export * from "./chat-control/chat-control-repository.ts";
export * from "./preferences/notebook-metadata-repository.ts";
export {
  DEFAULT_CHAT_CONFIGURATION,
  type StoredFollowUps,
} from "./chat-control/chat-control-mappers.ts";
export { toStudioArtifactDto, toStudioArtifactSummaryDto } from "./studio/studio-mappers.ts";
export {
  extractArtifactLearningItemIds,
  PostgresLearningProgressRepository,
  type LearningProgressRepository,
  type RecordLearningProgressInput,
} from "./learning-progress.ts";
export * from "./scoped-corpus.ts";

export * from "./guide-admission.ts";
// Package 4.5.8 (specs/022): guest invitations, sessions, disclaimer, lockout, and atomic quota ledger.
export {
  listGuestAccounts,
  provisionGuestInvitation,
  redeemGuestInvitation,
  toQuotaSummary,
  type GuestAccountListItem,
  type ProvisionedGuestInvitation,
  type ProvisionGuestInvitationInput,
  type RedeemGuestInvitationResult,
} from "./guest/invitation-repository.ts";
export {
  acceptGuestDisclaimer,
  getGuestSessionState,
  lockExpiredGuests,
  lockGuestAccount,
  type AcceptGuestDisclaimerResult,
  type GuestSessionStateRecord,
  type LockedGuestInfo,
} from "./guest/session-repository.ts";
export {
  getGuestWorkspaceLimits,
  hasActiveOutboxJobs,
  beginGuestAttempt,
  checkGuestAllowance,
  endGuestAttempt,
  endOrphanedGuestAttempts,
  finishGuestTokens,
  reserveGuestTokens,
  type BeginGuestAttemptResult,
  type GuestAllowanceCheck,
  type GuestAllowanceExhausted,
  type GuestProcess,
} from "./guest/quota-repository.ts";
export { createGuestQuotaGate, type GuestQuotaGateOptions } from "./guest/quota-gate.ts";
