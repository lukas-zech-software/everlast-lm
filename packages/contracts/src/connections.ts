import { z } from "zod";

/**
 * Delegated Google Drive OAuth & Picker contracts (FR-SI-01 Subset B, FR-SI-05, D11, FR-PL-01/03).
 */

function isSafeRelativePath(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  // The URL parser drops tab, CR and LF, so "/\t/host" would become the off-origin "//host".
  if (value.includes("\\") || /[\t\r\n\0]/.test(value)) return false;
  return true;
}

export const AuthorizeDriveBodySchema = z
  .object({
    return_to: z
      .string()
      .min(1)
      .max(2048)
      .refine(isSafeRelativePath, "return_to must be a relative path on the frontend origin")
      .optional(),
  })
  .strict();
export type AuthorizeDriveBody = z.input<typeof AuthorizeDriveBodySchema>;
export type ParsedAuthorizeDriveBody = z.output<typeof AuthorizeDriveBodySchema>;

export const AuthorizeDriveResponseSchema = z
  .object({
    start_url: z.url(),
    start_ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    expires_at: z.iso.datetime(),
  })
  .strict();
export type AuthorizeDriveResponse = z.infer<typeof AuthorizeDriveResponseSchema>;

export const DelegatedConnectionDtoSchema = z
  .object({
    id: z.uuid(),
    provider: z.literal("google"),
    account_label: z.string().nullable(),
    scopes: z.array(z.string()),
    created_at: z.iso.datetime(),
  })
  .strict();
export type DelegatedConnectionDto = z.infer<typeof DelegatedConnectionDtoSchema>;

/** Public Google Picker identifiers (D11): the browser obtains its own `drive.file` token with them. */
export const DrivePickerConfigSchema = z
  .object({
    developer_key: z.string().min(1),
    app_id: z.string().min(1),
    client_id: z.string().min(1),
    scope: z.literal("https://www.googleapis.com/auth/drive.file"),
  })
  .strict();
export type DrivePickerConfigDto = z.infer<typeof DrivePickerConfigSchema>;

export const DelegatedConnectionListResponseSchema = z
  .object({
    connections: z.array(DelegatedConnectionDtoSchema),
    picker: DrivePickerConfigSchema.nullable(),
  })
  .strict();
export type DelegatedConnectionListResponse = z.infer<typeof DelegatedConnectionListResponseSchema>;
