import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const coreDist = path.join(repoRoot, "packages/core/dist");
const publicDir = path.join(repoRoot, "apps/web/public");
const contentDir = path.join(repoRoot, "content");
const docsDir = path.join(repoRoot, "apps/web/src/content/docs");

fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(docsDir, { recursive: true });

// 1. Copy static agent assets (llms.txt, llms-full.txt, kb-bundle.json, research-brief.md)
for (const file of ["llms.txt", "llms-full.txt", "kb-bundle.json", "research-brief.md"]) {
  const src = path.join(coreDist, file);
  const dst = path.join(publicDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
  }
}

// 2. Sync canonical prose pages from /content -> apps/web/src/content/docs
// Injects live React interactive dashboards into the 4 core pillar pages without polluting /content for MCP/llms.txt
const WIDGET_INJECTIONS = {
  models: {
    importLine: 'import ModelExplorerTool from "../../components/ModelExplorerTool.tsx";',
    tag: "<ModelExplorerTool client:load />",
  },
  quantization: {
    importLine: 'import QuantVramTool from "../../components/QuantVramTool.tsx";',
    tag: "<QuantVramTool client:load />",
  },
  hardware: {
    importLine: 'import HardwareFrontierTool from "../../components/HardwareFrontierTool.tsx";',
    tag: "<HardwareFrontierTool client:load />",
  },
  engines: {
    importLine: 'import StackBuilderTool from "../../components/StackBuilderTool.tsx";',
    tag: "<StackBuilderTool client:load />",
  },
};

const CANONICAL_PAGES = [
  { src: "overview.mdx", dst: "overview.mdx", key: "overview" },
  { src: "models/index.mdx", dst: "models.mdx", key: "models" },
  { src: "quantization/index.mdx", dst: "quantization.mdx", key: "quantization" },
  { src: "hardware/index.mdx", dst: "hardware.mdx", key: "hardware" },
  { src: "engines/index.mdx", dst: "engines.mdx", key: "engines" },
  { src: "playbooks/index.mdx", dst: "playbooks.mdx", key: "playbooks" },
  { src: "cloud-vs-local/index.mdx", dst: "cloud-vs-local.mdx", key: "cloud-vs-local" },
  { src: "glossary/index.mdx", dst: "glossary.mdx", key: "glossary" },
  { src: "changelog/index.mdx", dst: "changelog.mdx", key: "changelog" },
];

for (const page of CANONICAL_PAGES) {
  const srcPath = path.join(contentDir, page.src);
  if (!fs.existsSync(srcPath)) continue;
  let raw = fs.readFileSync(srcPath, "utf-8");

  // Strip custom frontmatter keys Starlight doesn't use, keeping title & description
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!fmMatch) continue;
  const fmLines = fmMatch[1]
    .split("\n")
    .filter((l) => /^(title|description):/.test(l.trim()));
  let body = fmMatch[2].trim();

  // Remove leading H1 because Starlight renders frontmatter title as H1
  body = body.replace(/^#\s+.+\n+/, "");

  const widget = WIDGET_INJECTIONS[page.key];
  const composed = widget
    ? `---\n${fmLines.join("\n")}\n---\n\n${widget.importLine}\n\n${widget.tag}\n\n${body}\n`
    : `---\n${fmLines.join("\n")}\n---\n\n${body}\n`;

  fs.writeFileSync(path.join(docsDir, page.dst), composed, "utf-8");
}

console.log("Synced agent assets & 9 canonical wiki pages into apps/web/");
