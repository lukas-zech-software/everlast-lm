import { z } from "zod";

/**
 * Sign-in configuration contracts (FR-WM-04, NFR-SEC-02, D6, D22; specs/016 research R5).
 * Accounts are created by an administrator; the frontend only signs existing accounts in.
 */

/** Public Firebase web configuration of Identity Platform (no secrets). */
export const FirebaseWebConfigSchema = z
  .object({
    api_key: z.string().min(1),
    auth_domain: z.string().min(1),
    tenant_id: z.string().min(1).optional(),
  })
  .strict();

export type FirebaseWebConfig = z.infer<typeof FirebaseWebConfigSchema>;

/** The configured sign-in method; views switch over `kind` exhaustively (FR-PL-03 proof P4). */
export const SignInMethodSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("local") }).strict(),
  z.object({ kind: z.literal("password"), firebase: FirebaseWebConfigSchema }).strict(),
  z
    .object({
      kind: z.literal("oidc"),
      provider_id: z.string().min(1),
      firebase: FirebaseWebConfigSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("saml"),
      provider_id: z.string().min(1),
      firebase: FirebaseWebConfigSchema,
    })
    .strict(),
]);

export type SignInMethod = z.infer<typeof SignInMethodSchema>;

export const AuthConfigResponseSchema = z.object({ method: SignInMethodSchema }).strict();

export type AuthConfigResponse = z.infer<typeof AuthConfigResponseSchema>;

/** `POST /auth/local/login` (development and tests only, FR-013). */
export const LocalLoginBodySchema = z
  .object({
    email: z
      .string()
      .trim()
      .min(3)
      .max(320)
      .refine((email) => email.includes("@"), { error: "Email must contain @" }),
  })
  .strict();

export type LocalLoginBody = z.input<typeof LocalLoginBodySchema>;

/** Local token response, as in v4.0: `{ id_token, expires_in }` (seconds). */
export const LocalLoginResponseSchema = z
  .object({ id_token: z.string().min(1), expires_in: z.number().int().positive() })
  .strict();

export type LocalLoginResponse = z.infer<typeof LocalLoginResponseSchema>;
