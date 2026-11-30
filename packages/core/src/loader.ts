import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { parse as parseYaml } from "yaml";
import {
  CloudBaselinesFileSchema,
  EnginesFileSchema,
  HardwareFileSchema,
  KbMetaSchema,
  ModelsFileSchema,
  QuantizationFileSchema,
  SourcesFileSchema,
  StacksFileSchema,
  UpgradePathsFileSchema,
  type KnowledgeBase,
  type WikiArticle,
} from "./schema.js";

export interface ValidationIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  file?: string;
}

export interface LoadResult {
  kb: KnowledgeBase;
  issues: ValidationIssue[];
}

export function resolveRepoRoot(startDir = process.cwd()): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 6; i++) {
    if (
      fs.existsSync(path.join(current, "data", "models.yaml")) &&
      fs.existsSync(path.join(current, "data", "sources.yaml"))
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(startDir);
}

function readYamlFile(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, "utf-8");
  return parseYaml(raw);
}

function collectMarkdownFiles(dir: string, baseDir = dir): WikiArticle[] {
  if (!fs.existsSync(dir)) return [];
  const results: WikiArticle[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(fullPath, baseDir));
    } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name)) {
      const raw = fs.readFileSync(fullPath, "utf-8");
      const parsed = matter(raw);
      const rel = path
        .relative(baseDir, fullPath)
        .replace(/\\/g, "/")
        .replace(/\.(md|mdx)$/i, "");
      const slug = rel.endsWith("/index") ? rel.slice(0, -"/index".length) : rel;
      const section =
        typeof parsed.data.section === "string"
          ? parsed.data.section
          : slug.split("/")[0] || "general";
      results.push({
        slug,
        title:
          typeof parsed.data.title === "string"
            ? parsed.data.title
            : path.basename(slug),
        description:
          typeof parsed.data.description === "string"
            ? parsed.data.description
            : "",
        section,
        last_verified:
          typeof parsed.data.last_verified === "string"
            ? parsed.data.last_verified
            : "2026-11-30",
        body: parsed.content.trim(),
        filePath: fullPath,
      });
    }
  }
  return results.sort((a, b) => a.slug.localeCompare(b.slug));
}

export function loadKnowledgeBase(rootDir?: string): KnowledgeBase {
  const root = resolveRepoRoot(rootDir);
  const dataDir = path.join(root, "data");
  const contentDir = path.join(root, "content");

  const meta = KbMetaSchema.parse(readYamlFile(path.join(dataDir, "kb-meta.yaml")));
  const { sources } = SourcesFileSchema.parse(
    readYamlFile(path.join(dataDir, "sources.yaml")),
  );
  const { models } = ModelsFileSchema.parse(
    readYamlFile(path.join(dataDir, "models.yaml")),
  );
  const quantFile = QuantizationFileSchema.parse(
    readYamlFile(path.join(dataDir, "quantization.yaml")),
  );
  const { hardware } = HardwareFileSchema.parse(
    readYamlFile(path.join(dataDir, "hardware.yaml")),
  );
  const enginesFile = EnginesFileSchema.parse(
    readYamlFile(path.join(dataDir, "engines.yaml")),
  );
  const { stacks } = StacksFileSchema.parse(
    readYamlFile(path.join(dataDir, "stacks.yaml")),
  );
  const { upgrade_paths: upgradePaths } = UpgradePathsFileSchema.parse(
    readYamlFile(path.join(dataDir, "upgrade-paths.yaml")),
  );
  const { cloud_baselines: cloudBaselines } = CloudBaselinesFileSchema.parse(
    readYamlFile(path.join(dataDir, "cloud-baselines.yaml")),
  );
  const articles = collectMarkdownFiles(contentDir);

  return {
    meta,
    sources,
    models,
    quantFormats: quantFile.quant_formats,
    kvCacheModes: quantFile.kv_cache_modes,
    hardware,
    engines: enginesFile.engines,
    moeOffloadBenchmarks: enginesFile.moe_offload_benchmarks,
    stacks,
    upgradePaths,
    cloudBaselines,
    articles,
  };
}

export function validateKnowledgeBase(
  kb: KnowledgeBase,
  options?: { staleThresholdDays?: number; referenceDate?: Date },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const staleDays = options?.staleThresholdDays ?? 90;
  const now = options?.referenceDate ?? new Date();

  const sourceIds = new Set<string>();
  for (const s of kb.sources) {
    if (sourceIds.has(s.id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_SOURCE_ID",
        message: `Duplicate source id: ${s.id}`,
        file: "data/sources.yaml",
      });
    }
    sourceIds.add(s.id);
  }

  const quantIds = new Set<string>();
  for (const q of kb.quantFormats) {
    if (quantIds.has(q.id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_QUANT_ID",
        message: `Duplicate quant id: ${q.id}`,
        file: "data/quantization.yaml",
      });
    }
    quantIds.add(q.id);
  }

  const engineIds = new Set<string>();
  for (const e of kb.engines) {
    if (engineIds.has(e.id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_ENGINE_ID",
        message: `Duplicate engine id: ${e.id}`,
        file: "data/engines.yaml",
      });
    }
    engineIds.add(e.id);
  }

  const checkSources = (ids: string[], context: string, file: string) => {
    for (const id of ids) {
      if (!sourceIds.has(id)) {
        issues.push({
          severity: "error",
          code: "MISSING_SOURCE_REF",
          message: `${context} references unknown source_id "${id}"`,
          file,
        });
      }
    }
  };

  const checkFreshness = (isoDate: string, context: string, file: string) => {
    const dt = new Date(`${isoDate}T00:00:00Z`);
    const ageDays = Math.floor((now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24));
    if (ageDays > staleDays) {
      issues.push({
        severity: "warning",
        code: "STALE_ENTRY",
        message: `${context} was last verified ${ageDays} days ago (${isoDate})`,
        file,
      });
    }
  };

  // Validate models
  const modelIds = new Set<string>();
  for (const m of kb.models) {
    if (modelIds.has(m.id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_MODEL_ID",
        message: `Duplicate model id: ${m.id}`,
        file: "data/models.yaml",
      });
    }
    modelIds.add(m.id);
    if (!quantIds.has(m.default_recommended_quant)) {
      issues.push({
        severity: "error",
        code: "MISSING_QUANT_REF",
        message: `Model "${m.id}" references unknown default_recommended_quant "${m.default_recommended_quant}"`,
        file: "data/models.yaml",
      });
    }
    checkSources(m.source_ids, `Model "${m.id}"`, "data/models.yaml");
    for (const b of m.benchmarks) {
      checkSources(
        b.source_ids,
        `Model "${m.id}" benchmark "${b.metric}"`,
        "data/models.yaml",
      );
    }
    checkFreshness(m.observed_at, `Model "${m.id}"`, "data/models.yaml");
  }

  // Validate quantization
  for (const q of kb.quantFormats) {
    checkSources(q.source_ids, `Quant "${q.id}"`, "data/quantization.yaml");
    checkFreshness(q.observed_at, `Quant "${q.id}"`, "data/quantization.yaml");
  }
  for (const kv of kb.kvCacheModes) {
    checkSources(kv.source_ids, `KV mode "${kv.id}"`, "data/quantization.yaml");
  }

  // Validate hardware
  const hwIds = new Set<string>();
  for (const h of kb.hardware) {
    if (hwIds.has(h.id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_HARDWARE_ID",
        message: `Duplicate hardware id: ${h.id}`,
        file: "data/hardware.yaml",
      });
    }
    hwIds.add(h.id);
    checkSources(h.source_ids, `Hardware "${h.id}"`, "data/hardware.yaml");
    for (const b of h.reported_benchmarks) {
      checkSources(
        b.source_ids,
        `Hardware "${h.id}" benchmark "${b.model_name}"`,
        "data/hardware.yaml",
      );
    }
    checkFreshness(h.observed_at, `Hardware "${h.id}"`, "data/hardware.yaml");
  }

  // Validate engines & MoE offload benchmarks
  for (const e of kb.engines) {
    checkSources(e.source_ids, `Engine "${e.id}"`, "data/engines.yaml");
    checkFreshness(e.observed_at, `Engine "${e.id}"`, "data/engines.yaml");
  }
  for (const b of kb.moeOffloadBenchmarks) {
    if (!engineIds.has(b.engine_id)) {
      issues.push({
        severity: "error",
        code: "MISSING_ENGINE_REF",
        message: `MoE offload benchmark "${b.label}" references unknown engine_id "${b.engine_id}"`,
        file: "data/engines.yaml",
      });
    }
    checkSources(b.source_ids, `MoE offload benchmark "${b.label}"`, "data/engines.yaml");
  }

  // Validate stacks, upgrade paths, cloud baselines, kb-meta debates
  for (const s of kb.stacks) {
    checkSources(s.source_ids, `Stack "${s.id}"`, "data/stacks.yaml");
  }
  for (const u of kb.upgradePaths) {
    checkSources(u.source_ids, `Upgrade path "${u.id}"`, "data/upgrade-paths.yaml");
  }
  for (const c of kb.cloudBaselines) {
    checkSources(c.source_ids, `Cloud baseline "${c.id}"`, "data/cloud-baselines.yaml");
    checkFreshness(c.observed_at, `Cloud baseline "${c.id}"`, "data/cloud-baselines.yaml");
  }
  for (const d of kb.meta.active_debates) {
    checkSources(d.source_ids, `Debate "${d.id}"`, "data/kb-meta.yaml");
  }

  return issues;
}
