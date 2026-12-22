import { SetMetadata, type CustomDecorator } from "@nestjs/common";

/** Marks guest routes accessible before disclaimer acceptance (GET /guest/session, POST /guest/disclaimer/accept). */
export const ALLOW_BEFORE_DISCLAIMER = "everlast:allow_before_disclaimer";
export const AllowBeforeDisclaimer = (): CustomDecorator =>
  SetMetadata(ALLOW_BEFORE_DISCLAIMER, true);

/** Marks owner-only routes rejected with 403 GuestAccountRestricted for guest sessions (FR-GA-06). */
export const OWNER_ONLY = "everlast:owner_only";
export const OwnerOnly = (): CustomDecorator => SetMetadata(OWNER_ONLY, true);
