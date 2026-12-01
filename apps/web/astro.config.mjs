import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import react from "@astrojs/react";
import { unified } from "@astrojs/markdown-remark";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";

const siteUrl =
  process.env.LOCALMAXXING_SITE_URL ?? "https://localai.smartlikeacrow.com";

export default defineConfig({
  site: siteUrl,
  markdown: {
    processor: unified({
      remarkPlugins: [[remarkMath, { singleDollarTextMath: false }]],
      rehypePlugins: [rehypeKatex],
    }),
  },
  integrations: [
    starlight({
      title: "LocalMaxxing",
      description:
        "Local AI inference reference wiki, hardware and cloud break-even decision engine, and Streamable HTTP MCP server.",
      head: [
        { tag: "meta", attrs: { name: "theme-color", content: "#0B1020" } },
        { tag: "link", attrs: { rel: "icon", href: "/favicon.ico", sizes: "48x48" } },
        { tag: "link", attrs: { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" } },
        { tag: "link", attrs: { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32x32.png" } },
        { tag: "link", attrs: { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16x16.png" } },
        { tag: "link", attrs: { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" } },
        { tag: "link", attrs: { rel: "manifest", href: "/site.webmanifest" } },
        {
          tag: "link",
          attrs: {
            rel: "preconnect",
            href: "https://fonts.googleapis.com",
          },
        },
        {
          tag: "link",
          attrs: {
            rel: "preconnect",
            href: "https://fonts.gstatic.com",
            crossorigin: "",
          },
        },
        {
          tag: "link",
          attrs: {
            rel: "stylesheet",
            href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap",
          },
        },
      ],
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/CrowBe/localmaxxing",
        },
      ],
      customCss: [
        "katex/dist/katex.min.css",
        "./src/styles/custom.css",
      ],
      components: {
        Footer: "./src/components/StarlightFooter.astro",
      },
      sidebar: [
        {
          label: "Start Here",
          items: [
            { label: "Rig Auditor & Cloud Check", slug: "tools/rig-auditor" },
            { label: "Overview & Evidence Tiers", slug: "overview" },
            { label: "Connect via MCP", slug: "mcp-guide" },
          ],
        },
        {
          label: "Core Knowledge Base",
          items: [
            { label: "Open-Weight Models", slug: "models" },
            { label: "Quantization & KV Cache", slug: "quantization" },
            { label: "Hardware & Full Builds", slug: "hardware" },
            { label: "Engines & Kernels", slug: "engines" },
          ],
        },
        {
          label: "Decisions & Recipes",
          items: [
            { label: "Local vs. Cloud Subscriptions", slug: "cloud-vs-local" },
            { label: "Playbooks & Launch Recipes", slug: "playbooks" },
            { label: "Glossary", slug: "glossary" },
            { label: "Changelog & Open Debates", slug: "changelog" },
          ],
        },
      ],
    }),
    react(),
  ],
});
