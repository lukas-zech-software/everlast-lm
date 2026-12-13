import { Inject, Injectable } from "@nestjs/common";
import type { ObjectStorage } from "@everlast-lm/cloud";
import { AppError } from "@everlast-lm/contracts";
import { resolveSourceMediaRevision, type Database } from "@everlast-lm/db";
import { OBJECT_STORAGE } from "../cloud/tokens.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE } from "../database/database.module.ts";
import {
  issueMediaToken,
  parseByteRange,
  verifyMediaToken,
  type MediaClaims,
} from "./capability.ts";

/**
 * Authorized source media streaming workflow (FR-SI-01/04/05, NFR-SEC-02, FR-PL-01).
 * Every request — including each byte range — re-checks notebook ownership, source existence, Ready state, and active
 * revision both before and after reading object bytes so deleted or re-synced sources are revoked immediately.
 */

export interface MediaResponsePayload {
  status: 200 | 206 | 416;
  headers: Record<string, string | number>;
  body: Buffer;
}

interface ActiveMedia {
  name: string;
  generation: string;
  mediaType: string;
}

@Injectable()
export class MediaService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  mediaUrlFor(userId: string, notebookId: string, sourceId: string, revision: number): string {
    return `/media/${issueMediaToken(this.config.mediaTokenKey, {
      u: userId,
      n: notebookId,
      s: sourceId,
      r: revision,
    })}`;
  }

  private async authorize(claims: MediaClaims): Promise<ActiveMedia> {
    let resolved;
    try {
      resolved = await resolveSourceMediaRevision(
        this.database,
        claims.u,
        claims.n,
        claims.s,
        claims.r,
      );
    } catch (err) {
      if (err instanceof AppError && err.status === 404) {
        throw new AppError("NotFound", 404, "Media not found");
      }
      throw new AppError("Forbidden", 403, "Media access denied");
    }
    if (resolved.kind === "not_found") {
      throw new AppError("NotFound", 404, "Media not found");
    }
    if (resolved.kind === "gone") {
      throw new AppError("NotFound", 410, "This media version is no longer available");
    }
    return {
      name: resolved.name,
      generation: resolved.generation,
      mediaType: resolved.mediaType,
    };
  }

  private async reauthorize(claims: MediaClaims, expected: ActiveMedia): Promise<void> {
    const current = await resolveSourceMediaRevision(
      this.database,
      claims.u,
      claims.n,
      claims.s,
      claims.r,
    );
    if (
      current.kind !== "ok" ||
      current.name !== expected.name ||
      current.generation !== expected.generation
    ) {
      throw new AppError("NotFound", 410, "This media version is no longer available");
    }
  }

  async resolveMediaStream(
    capability: string,
    rangeHeader: string | undefined,
  ): Promise<MediaResponsePayload> {
    const claims = verifyMediaToken(this.config.mediaTokenKey, capability);
    if (!claims) {
      throw new AppError("Forbidden", 403, "Invalid or expired media link");
    }
    const media = await this.authorize(claims);
    const meta = await this.storage.stat(media.name);
    const size =
      meta?.generation === media.generation
        ? meta.size
        : (await this.storage.read(media.name, media.generation)).length;
    const contentType =
      meta?.contentType && meta.generation === media.generation
        ? meta.contentType
        : media.mediaType;
    const baseHeaders = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
    };

    const parsedRange = parseByteRange(rangeHeader, size);
    if (parsedRange.kind === "invalid") {
      return {
        status: 416,
        headers: { ...baseHeaders, "Content-Range": `bytes */${size}` },
        body: Buffer.alloc(0),
      };
    }

    if (parsedRange.kind === "slice") {
      const { start, end } = parsedRange;
      const body = this.storage.readRange
        ? await this.storage.readRange(media.name, media.generation, start, end)
        : (await this.storage.read(media.name, media.generation)).subarray(start, end + 1);
      await this.reauthorize(claims, media);
      return {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${size}`,
          "Content-Length": body.length,
        },
        body,
      };
    }

    const body = await this.storage.read(media.name, media.generation);
    await this.reauthorize(claims, media);
    return {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": body.length,
      },
      body,
    };
  }
}
