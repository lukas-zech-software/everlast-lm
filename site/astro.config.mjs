import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  site: "https://lukas-zech-software.github.io",
  base: "/everlast-lm",
  trailingSlash: "always",
  build: { format: "directory" },
});
