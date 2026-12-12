-- Migration 0016: Package 4.5.3 Studio report requests (FR-ST-10, FR-ST-11, C-03). specs/018-curation-text-studio T052.
-- `POST .../studio/artifacts` and `.../retry` carry a client `request_id`; a replay returns the artifact it created
-- instead of queuing a second job (contracts/http-api.md). Additive only: existing rows keep `request_id = NULL`.

ALTER TABLE studio_artifacts ADD COLUMN IF NOT EXISTS request_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS studio_artifacts_request_key
    ON studio_artifacts (owner_id, notebook_id, request_id)
    WHERE request_id IS NOT NULL;
