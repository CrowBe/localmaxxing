import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "localmaxxing",
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/cloudflare-entry.ts",
    assets: {
      notFoundHandling: "404-page",
      runWorkerFirst: ["/mcp", "/mcp/"],
    },
    domains: ["localai.smartlikeacrow.com"],
    observability: {
      enabled: true,
    },
  },
});
