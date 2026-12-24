import { defineConfig } from "astro/config";
import { crawlFiles } from "./src/crawlFiles";

export default defineConfig({
  output: "static",
  server: { port: 4323 },
  // One URL form, the same as html_handling in wrangler.jsonc.
  trailingSlash: "never",
  build: { format: "file" },
  integrations: [crawlFiles()],
});
