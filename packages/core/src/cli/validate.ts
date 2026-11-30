import { loadKnowledgeBase, validateKnowledgeBase } from "../loader.js";

function main(): void {
  const kb = loadKnowledgeBase();
  const issues = validateKnowledgeBase(kb);

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  console.log(
    `LocalMaxxing KB v${kb.meta.kb_version} (updated ${kb.meta.last_updated})`,
  );
  console.log(
    `Loaded: ${kb.models.length} models, ${kb.quantFormats.length} quant formats, ${kb.kvCacheModes.length} KV modes, ${kb.hardware.length} hardware targets, ${kb.engines.length} engines, ${kb.stacks.length} stack rules, ${kb.upgradePaths.length} upgrade paths, ${kb.cloudBaselines.length} cloud baselines, ${kb.sources.length} sources, ${kb.articles.length} wiki articles.`,
  );

  for (const w of warnings) {
    console.warn(`[WARN] ${w.code} (${w.file ?? "kb"}): ${w.message}`);
  }
  for (const e of errors) {
    console.error(`[ERROR] ${e.code} (${e.file ?? "kb"}): ${e.message}`);
  }

  if (errors.length > 0) {
    console.error(`Validation failed with ${errors.length} error(s).`);
    process.exit(1);
  }

  console.log(
    `Validation passed (${errors.length} errors, ${warnings.length} warnings).`,
  );
}

main();
