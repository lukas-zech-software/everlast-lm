import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

/** The verified caller, provisioned by `AuthGuard` (FR-009, FR-WM-04, FR-GA-01). Identity is `(issuer, subject)`. */
export interface AuthenticatedUser {
  userId: string;
  issuer: string;
  subject: string;
  accountType?: "owner" | "guest" | undefined;
  guestSessionId?: string | undefined;
  guestExpiresAt?: Date | undefined;
  disclaimerAccepted?: boolean | undefined;
}

const users = new WeakMap<Request, AuthenticatedUser>();

export function attachUser(req: Request, user: AuthenticatedUser): void {
  users.set(req, user);
}

export function userOf(req: Request): AuthenticatedUser | undefined {
  return users.get(req);
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const user = userOf(ctx.switchToHttp().getRequest<Request>());
  if (!user) throw new Error("CurrentUser used on a route without AuthGuard");
  return user;
});
