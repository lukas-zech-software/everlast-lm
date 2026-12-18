import type { NoteDto } from "@everlast-lm/contracts";
/** T031 fixtures ported from v4.0-legacy saved-response-note.test.ts (FR-NM-02). */
export const savedNote: NoteDto = {
  id: "33333333-3333-4333-8333-333333333333",
  notebook_id: "11111111-1111-4111-8111-111111111111",
  source_message_id: "44444444-4444-4444-8444-444444444444",
  title: "Policy answer",
  content_md: "Claim [[1]] and see [7]",
  citations: [
    {
      badge_number: 1,
      source_id: "22222222-2222-4222-8222-222222222222",
      source_title: "Brief",
      chunk_id: "018f6b40-0001-7000-8000-000000000001",
      snippet: "Claim",
      locator: { page_number: 4, start_offset: 2, end_offset: 7 },
      status: "available",
      source_media_type: "application/pdf",
    },
  ],
  origin_type: "saved_response",
  read_only: true,
  display_order: 1,
  revision: 1,
  created_at: "2026-10-19T00:00:00.000Z",
  updated_at: "2026-10-19T00:00:00.000Z",
};
