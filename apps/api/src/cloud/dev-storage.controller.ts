import { Controller, HttpCode, Inject, Param, Put, Req } from "@nestjs/common";
import type { Request } from "express";
import { LocalObjectStorage, type ObjectStorage } from "@everlast-lm/cloud";
import { AppError } from "@everlast-lm/contracts";
import { Public } from "../common/public.decorator.ts";
import { OBJECT_STORAGE } from "./tokens.ts";

/**
 * Local development signed-upload endpoint (FR-SI-01, FR-PL-01): serves `PUT /dev-storage/upload/:token`
 * ONLY when `LocalObjectStorage` is active; returns `404 NotFound` when Cloud Storage is configured.
 */

async function readStreamBounded(req: Request, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const raw of req as AsyncIterable<Buffer | Uint8Array | string>) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    total += chunk.length;
    if (total > maxBytes) {
      throw new AppError("PayloadTooLarge", 413, "Upload body exceeds capability limit");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

@Controller("dev-storage/upload")
export class DevStorageController {
  constructor(@Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage) {}

  @Put(":token")
  @Public()
  @HttpCode(204)
  async upload(@Param("token") token: string, @Req() req: Request): Promise<void> {
    if (!(this.storage instanceof LocalObjectStorage)) {
      throw new AppError("NotFound", 404, "Resource not found");
    }
    const claims = this.storage.verifyUploadToken(token);
    if (!claims) {
      throw new AppError("Forbidden", 403, "Invalid or expired upload capability");
    }
    const contentType = ((req.headers["content-type"] ?? "").split(";")[0] ?? "").trim();
    if (contentType !== claims.contentType) {
      throw new AppError("ValidationFailed", 400, "Content-Type does not match the capability");
    }
    const body = await readStreamBounded(req, claims.maxBytes);
    await this.storage.write(claims.name, body, claims.contentType);
  }
}
