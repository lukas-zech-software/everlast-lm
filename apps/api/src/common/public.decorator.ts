import { SetMetadata } from "@nestjs/common";

/** Marks a route as reachable without a token (FR-003): health probes and the sign-in endpoints only. */
export const IS_PUBLIC = "everlast:isPublic";

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
