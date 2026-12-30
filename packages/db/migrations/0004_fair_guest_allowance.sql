-- [027-fair-guest-allowance] D36, FR-GA-05, FR-GA-07: an attempt holds a request and counts it only when its result is
-- published. Every AI call reserves its tokens before it is sent. All columns have defaults, so the running version
-- keeps working while this migration is deployed.

ALTER TABLE guest_quota_ledgers
    ADD COLUMN tokens_reserved bigint DEFAULT 0 NOT NULL,
    ADD CONSTRAINT guest_quota_tokens_reserved_check CHECK (tokens_reserved >= 0);

ALTER TABLE guest_quota_reservations
    ADD COLUMN holds_request boolean DEFAULT true NOT NULL,
    ADD COLUMN counted boolean DEFAULT false NOT NULL,
    ADD COLUMN process text DEFAULT 'api'::text NOT NULL,
    ADD COLUMN tokens_reserved bigint DEFAULT 0 NOT NULL,
    ADD CONSTRAINT guest_quota_reservations_process_check CHECK (process IN ('api', 'worker')),
    ADD CONSTRAINT guest_quota_reservations_tokens_reserved_check CHECK (tokens_reserved >= 0);

-- Until now, every settled reservation counted as a request.
UPDATE guest_quota_reservations SET counted = true WHERE status = 'settled';
