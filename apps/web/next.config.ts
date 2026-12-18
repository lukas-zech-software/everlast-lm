import type { NextConfig } from "next";

/**
 * Next.js frontend service (FR-PL-02, D26): standalone Node server, scaled to zero on Cloud Run.
 * The backend URL is read at runtime (API_BASE_URL), never baked into the build.
 */
const repositoryRoot = new URL("../..", import.meta.url).pathname;

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: repositoryRoot,
  transpilePackages: ["@everlast-lm/contracts"],
  poweredByHeader: false,
  reactStrictMode: true,
  // Agent instructions come from the repository's AGENTS.md (constitution, CC-09); `next dev` must not write its own.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
