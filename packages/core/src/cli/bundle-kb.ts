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

function generateResearchBrief(kb: KnowledgeBase, siteUrl: string): string {
  const activeDebates = kb.meta.active_debates.filter((d) => d.status !== "resolved");
  const modelsNoBench = kb.models
    .filter((m) => (m.role ?? "chat") === "chat" && m.benchmarks.length === 0)
    .map((m) => m.id);
  const modelsNoIndep = kb.models
    .filter(
      (m) =>
        (m.role ?? "chat") === "chat" &&
        m.benchmarks.length > 0 &&
        !m.benchmarks.some((b) => b.evidence_tier === "independent"),
    )
    .map((m) => m.id);
  const hwNoBench = kb.hardware
    .filter((h) => h.reported_benchmarks.length === 0)
    .map((h) => h.id);
  const hwNoPrefill = kb.hardware
    .filter(
      (h) =>
        h.category !== "legacy_trap" &&
        !h.reported_benchmarks.some((b) => b.prefill_seconds_133k !== undefined),
    )
    .map((h) => h.id);

  const engineWatchlist = kb.engines.map((e) => `\`${e.id}\` (${e.name})`).join(", ");

  const lines: string[] = [
    `# LocalMaxxing — Live Daily Research Brief`,
    ``,
    `> Auto-generated from canonical \`data/*.yaml\` on every build/deploy.`,
    `> **Current KB:** \`v${kb.meta.kb_version}\` (last updated \`${kb.meta.last_updated}\`)`,
    `> **Canonical URL:** ${siteUrl}/research-brief.md`,
    `> **Full KB Reference:** ${siteUrl}/llms-full.txt`,
    ``,
    `## Objective`,
    `Run a daily sweep covering the **past 24–72 hours** (using today's ISO date \`YYYY-MM-DD\`) for material, verifiable updates to the local AI inference ecosystem. Produce **one Google Doc** in the Drive folder \`LocalMaxxing Daily Reports\` titled:`,
    `\`LocalMaxxing Daily Signal — YYYY-MM-DD\``,
    ``,
    `**Retention rule:** Keep only the **7 most recent daily reports** in \`LocalMaxxing Daily Reports\`. Delete or trash any \`LocalMaxxing Daily Signal — *\` doc older than 7 days, or list expired titles in \`cleanup_candidates\` so the downstream listener prunes them. (Never delete \`LocalMaxxing Research Brief (Live)\`.)`,
    ``,
    `---`,
    ``,
    `## 1. Live Priority Targets (Auto-Synced from KB v${kb.meta.kb_version})`,
    ``,
    `### A. Undisclosed Fields Backlog (${kb.meta.unknown_fields_backlog.length} open)`,
    ...(kb.meta.unknown_fields_backlog.length > 0
      ? kb.meta.unknown_fields_backlog.map(
          (u) =>
            `- \`${u.entity_type}:${u.entity_id}\` — missing \`${u.missing_field}\`: ${u.note}`,
        )
      : [`- None currently open.`]),
    ``,
    `### B. Active / Monitoring Community Debates (${activeDebates.length} open)`,
    `_Note: Do not force-resolve disputed claims. If a claim remains contested or vendor-only without independent reproduction, explicitly mark its \`evidence_tier\` as \`disputed\`._`,
    ...activeDebates.map(
      (d) => `- **\`${d.id}\`** (\`${d.status}\`) — **${d.title}:** ${d.summary}`,
    ),
    ``,
    `### C. Coverage & Evidence Gaps to Close Opportunistically`,
    `When credible primary benchmarks or specs surface in the 24–72h window (or when verifying a related release), prioritize closing these gaps:`,
    `- **Models with 0 structured benchmarks (${modelsNoBench.length}):** ${modelsNoBench.map((id) => `\`${id}\``).join(", ") || "none"}`,
    `- **Models lacking independent benchmarks (${modelsNoIndep.length}):** ${modelsNoIndep.map((id) => `\`${id}\``).join(", ") || "none"}`,
    `- **Hardware SKUs with 0 reported benchmarks (${hwNoBench.length}):** ${hwNoBench.map((id) => `\`${id}\``).join(", ") || "none"}`,
    `- **Hardware SKUs lacking 133K prefill timings (${hwNoPrefill.length}):** ${hwNoPrefill.map((id) => `\`${id}\``).join(", ") || "none"}`,
    `- **Adjacent local-AI pillars to track:** local embeddings/rerankers (\`role: embedding | reranker\`, \`architecture: encoder\`, \`kv_attention_type: none\`), local STT/TTS audio models (\`role: audio\`), and coding-agent tool-call / KV prefix-cache reliability.`,
    ``,
    `### D. Tracked Engine Watchlist (${kb.engines.length} engines)`,
    engineWatchlist,
    ``,
    `---`,
    ``,
    `## 2. Sources to Check (in priority order)`,
    `Prefer primary, linkable sources (GitHub Releases/PRs, Hugging Face model cards, official engineering blogs, reproducible benchmark repos) over rumors or aggregator blogs:`,
    `1. **Engine & Runtime Releases / Changelogs:** Emerging & tiered-MoE engines (**Basalt**, **SGLang Paged Experts**, **Strata** / **RustingStrata**, **Magnitude**, **TensorFold**, **Hallogen**, **oMLX**, **DGPP**, **ik_llama.cpp**, **KTransformers**, **LMCache**, **mistral.rs**, **LlamaWeb**) plus core engines (\`llama.cpp\`, \`vLLM\`, \`ExLlamaV3\`, \`TensorRT-LLM\`, \`mlx-lm\`, \`Ollama\`, LM Studio / \`llmster\`, \`koboldcpp\`).`,
    `2. **Open-Weight Models (Chat, VLM, Embeddings, Audio):** New HF cards, vendor releases (Qwen, DeepSeek, GLM, Gemma, Llama, Mistral, Nemotron, Phi, Hunyuan, Inkling, Amazon Ergo, Ai2 Olmicro, IBM Granite, etc.), and independent leaderboards (Artificial Analysis, LiveCodeBench, SWE-bench Verified, DeepSWE, AIME, BFCL/tool-calling).`,
    `3. **Quantization & KV-Cache Research:** Unsloth Dynamic GGUF, ISTA-DASLab GSQ-RCO, EXL3/QTIP, IQK/BitNet, NVFP4/MXFP4/FP8 kernels, KV-cache compression (\`K8V4\`, \`K8V5\`, \`TurboQuant\`, \`--kv nvfp4\`, Hadamard 4-bit KV).`,
    `4. **Hardware Pricing & Benchmarks:** Material (>10%) street-price shifts or new SKU launches (RTX 50/40/30 series, RTX PRO 6000, DGX Spark GB10 / RTX Spark N1X, AMD Radeon / Strix Halo, Apple M4/M5 desktop & MacBook Pro, Intel Arc Pro) plus controlled tok/s & 133K prefill runs.`,
    `5. **Cloud Subscriptions & Hosted Open-Weight APIs:** Pricing, context, or quota shifts across frontier subscriptions (Claude, ChatGPT, Gemini) AND budget hosted open-weight APIs (DeepSeek API, OpenRouter, Together, Fireworks, Cerebras/Groq).`,
    ``,
    `---`,
    ``,
    `## 3. Strict Verification & Evidence Rules`,
    `- **Delta-only, high-signal:** Only report concrete, verifiable changes with user-facing impact. If nothing material changed, still create today's doc with \`status: "no_changes"\` and a 2-sentence summary of what was checked.`,
    `- **Every numeric claim MUST include:** \`evidence_tier\` (\`independent\` | \`vendor\` | \`community\` | \`disputed\`), \`observed_at\` (\`YYYY-MM-DD\`), and a direct working \`url\`.`,
    `- **Mark disputed claims explicitly:** Never treat contested vendor claims as settled fact — tag them \`evidence_tier: "disputed"\` and cite the opposing evidence or math.`,
    `- **Never fabricate missing fields:** Leave undisclosed specs as \`null\` and log them to \`unknown_fields_backlog\`.`,
    `- **Non-chat models (embeddings / rerankers / audio):** Use \`role: "embedding" | "reranker" | "audio"\`, \`architecture: "encoder"\` (for dual-encoders), \`kv_attention_type: "none"\`, and \`kv_gb_per_32k_fp16: 0\`.`,
    `- **Separate benchmark harnesses:** Label \`moe_offload_benchmarks\` with \`harness_type: "controlled_ram" | "vendor_ssd" | "naive_baseline"\`.`,
    ``,
    `---`,
    ``,
    `## 4. Required Output Structure (Google Doc)`,
    `Format the entire document in clean Markdown with this exact YAML block at the very top:`,
    ``,
    "```yaml",
    `report_date: "YYYY-MM-DD"`,
    `window_checked: "YYYY-MM-DD to YYYY-MM-DD"`,
    `status: "changes_detected" # or "no_changes"`,
    `change_count: 0`,
    `target_files: [] # subset of: data/models.yaml, data/engines.yaml, data/stacks.yaml, data/quantization.yaml, data/hardware.yaml, data/cloud-baselines.yaml, data/upgrade-paths.yaml, data/kb-meta.yaml, data/sources.yaml`,
    `pr_title_suggestion: "chore(kb): daily signal update YYYY-MM-DD — <short summary>"`,
    `cleanup_candidates: [] # expired doc titles older than 7 days if not auto-deleted`,
    "```",
    ``,
    `Then include:`,
    `- **Executive Summary:** 3–6 high-signal bullets.`,
    `- **Proposed Data Changes (grouped by target file):** Only files with changes; each entry specifies \`action: add | update\`, kebab-case \`id\`, 1-line rationale, and schema-aligned YAML snippet with \`evidence_tier\`, \`observed_at\`, and \`source_refs\`.`,
    `- **Content / Wiki Prose Notes:** Which \`content/*.mdx\` pages need matching prose updates.`,
    `- **Sources (for \`data/sources.yaml\`):** Numbered \`new_sources\` YAML list matching every \`source_refs\` (\`new-1\`, \`new-2\`, ...) with \`title\`, \`url\`, \`publisher\`, and \`accessed_at\`.`,
  ];

  return lines.join("\n") + "\n";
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
  fs.writeFileSync(
    path.join(distDir, "research-brief.md"),
    generateResearchBrief(portableKb, siteUrl),
    "utf-8",
  );

  const kbSizeKb = Math.round(fs.statSync(bundlePath).size / 1024);
  console.log(
    `Bundled KB snapshot (${kbSizeKb} KB) + llms.txt + llms-full.txt + research-brief.md -> ${distDir}`,
  );
}

main();
