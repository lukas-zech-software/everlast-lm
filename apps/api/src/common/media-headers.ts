import type { Response } from "express";

/**
 * Headers for owner-only media the frontend embeds from another origin (FR-006): never cached by shared caches,
 * loadable cross-origin, and varying by `Origin`. Authentication and ownership are re-checked per request.
 */
export function applyEmbeddableMediaHeaders(res: Response): void {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.vary("Origin");
}
