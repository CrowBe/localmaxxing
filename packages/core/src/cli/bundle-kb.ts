import fs from "node:fs";
import path from "node:path";
import { loadKnowledgeBase, resolveRepoRoot, validateKnowledgeBase } from "../loader.js";
import type { KnowledgeBase } from "../schema.js";

function generateLlmsTxt(kb: KnowledgeBase, siteUrl: string): string {
  const lines: string[] = [
    `# LocalMaxxing — Local AI Inference Knowledge Base`,
    ``,
    `> Data-first local AI inference wiki, hardware/rig decision engine, cloud-vs-local break-even guide, and MCP server.`,
    `> Snapshot v${kb.meta.kb_version} (last updated ${kb.meta.last_updated}).`,
    `> Remote MCP (Streamable HTTP): ${siteUrl}/mcp`,
    ``,
    `## Wiki Pages`,
    ...kb.articles.map(
      (a) => `- [${a.title}](${siteUrl}/${a.slug}/): ${a.description}`,
    ),
    ``,
    `## Canonical Structured Datasets`,
    `- Models: ${kb.models.length} open-weight models across 5 hardware tiers (<=4B to >180B)`,
    `- Quantization: ${kb.quantFormats.length} formats + ${kb.kvCacheModes.length} KV-cache compression modes`,
    `- Hardware: ${kb.hardware.length} GPUs & unified-memory AI desktops (MSRP + late-2026 street prices)`,
    `- Engines: ${kb.engines.length} inference runtimes & MoE offloaders`,
    `- Cloud Baselines: ${kb.cloudBaselines.length} consumer subscriptions & API benchmarks`,
    `- Sources: ${kb.sources.length} cited references`,
    ``,
    `## Full Export`,
    `- [Full Markdown Knowledge Base](${siteUrl}/llms-full.txt)`,
  ];
  return lines.join("\n") + "\n";
}

function generateLlmsFullTxt(kb: KnowledgeBase, siteUrl: string): string {
  const sections: string[] = [
    `# LocalMaxxing — Full Knowledge Base Export (v${kb.meta.kb_version}, ${kb.meta.last_updated})`,
    `Site: ${siteUrl}`,
    `MCP Endpoint: ${siteUrl}/mcp`,
    ``,
  ];

  for (const article of kb.articles) {
    sections.push(`---`);
    sections.push(`## ${article.title} (${article.slug})`);
    sections.push(`Last verified: ${article.last_verified}`);
    sections.push(``);
    sections.push(article.body);
    sections.push(``);
  }

  sections.push(`---`);
  sections.push(`## Sources (${kb.sources.length} References)`);
  for (const s of kb.sources) {
    sections.push(`- [${s.id}] ${s.title}: ${s.url}`);
  }

  return sections.join("\n") + "\n";
}

function main(): void {
  const root = resolveRepoRoot();
  const kb = loadKnowledgeBase(root);
  const issues = validateKnowledgeBase(kb);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length > 0) {
    for (const e of errors) {
      console.error(`[ERROR] ${e.code}: ${e.message}`);
    }
    process.exit(1);
  }

  const distDir = path.join(root, "packages", "core", "dist");
  fs.mkdirSync(distDir, { recursive: true });

  // Strip local absolute filePath from articles before bundling for browser/Worker
  const portableKb: KnowledgeBase = {
    ...kb,
    articles: kb.articles.map((a) => ({
      ...a,
      filePath: `content/${a.slug}.mdx`,
    })),
  };

  const bundlePath = path.join(distDir, "kb-bundle.json");
  fs.writeFileSync(bundlePath, JSON.stringify(portableKb), "utf-8");

  const siteUrl =
    process.env.LOCALMAXXING_SITE_URL ?? "https://localai.smartlikeacrow.com";
  fs.writeFileSync(
    path.join(distDir, "llms.txt"),
    generateLlmsTxt(portableKb, siteUrl),
    "utf-8",
  );
  fs.writeFileSync(
    path.join(distDir, "llms-full.txt"),
    generateLlmsFullTxt(portableKb, siteUrl),
    "utf-8",
  );

  const kbSizeKb = Math.round(fs.statSync(bundlePath).size / 1024);
  console.log(
    `Bundled KB snapshot (${kbSizeKb} KB) + llms.txt + llms-full.txt -> ${distDir}`,
  );
}

main();
