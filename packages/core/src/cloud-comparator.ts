import type { CloudBaseline, KnowledgeBase } from "./schema.js";
import {
  auditMachine,
  type MachineProfileInput,
  type RigAuditResult,
} from "./rig-auditor.js";

export interface CloudComparisonInput {
  /** Target cloud plan ID (e.g. "claude-pro", "claude-max", "claude-ultra", "chatgpt-pro-200", "heavy-coding-api") */
  cloudPlanId: string;
  /** Either an existing/prospective machine profile... */
  machine?: MachineProfileInput;
  /** ...or an explicit upfront hardware spend in USD (overrides hardware estimate) */
  hardwareCostUsd?: number;
  /** True if you already own this machine ($0 marginal upfront capex) */
  alreadyOwned?: boolean;
  /** Average active AI inference hours per day (default 3) */
  activeHoursPerDay?: number;
  /** Electricity rate in USD/kWh (default 0.18) */
  kwhRateUsd?: number;
  /** Optional $20/mo cloud fallback plan cost for hybrid economics */
  hybridCloudFallbackMonthlyUsd?: number;
}

export interface CloudComparisonResult {
  cloudPlan: CloudBaseline;
  rigAudit: RigAuditResult;
  upfrontCostUsd: number;
  estimatedMonthlyPowerUsd: number;
  monthlyNetSavingsFullLocalUsd: number;
  breakEvenMonthsFullLocal: number | null;
  monthlyNetSavingsHybridUsd: number;
  breakEvenMonthsHybrid: number | null;
  qualityParityAssessment: string;
  honestRecommendation: string;
}

export function compareToCloud(
  kb: KnowledgeBase,
  input: CloudComparisonInput,
): CloudComparisonResult {
  const cloudPlan = kb.cloudBaselines.find((c) => c.id === input.cloudPlanId);
  if (!cloudPlan) {
    throw new Error(`Unknown cloudPlanId: "${input.cloudPlanId}"`);
  }

  // Pick a sensible default machine if none supplied (based on cloud tier)
  const defaultMachine: MachineProfileInput =
    input.machine ??
    (cloudPlan.monthly_usd >= 150
      ? { hardwareId: "strix-halo-395-128gb" }
      : { hardwareId: "radeon-ai-pro-r9700", ramGb: 64, os: "linux" });

  const rigAudit = auditMachine(kb, defaultMachine);

  const knownHw = defaultMachine.hardwareId
    ? kb.hardware.find((h) => h.id === defaultMachine.hardwareId)
    : undefined;
  const gpuCount = defaultMachine.gpuCount ?? 1;
  const loadWatts = (knownHw?.tdp_watts ?? 250) * gpuCount + 80;
  const activeHoursPerDay = input.activeHoursPerDay ?? 3;
  const kwhRateUsd = input.kwhRateUsd ?? 0.18;
  const estimatedMonthlyPowerUsd =
    Math.round(((loadWatts / 1000) * activeHoursPerDay * 30 * kwhRateUsd) * 100) /
    100;

  let upfrontCostUsd = 0;
  if (!input.alreadyOwned) {
    if (input.hardwareCostUsd !== undefined) {
      upfrontCostUsd = input.hardwareCostUsd;
    } else if (rigAudit.estimatedBuildCostUsd) {
      upfrontCostUsd = Math.round(
        (rigAudit.estimatedBuildCostUsd.low + rigAudit.estimatedBuildCostUsd.high) /
          2,
      );
    } else {
      upfrontCostUsd = 1800;
    }
  }

  const monthlyNetSavingsFullLocalUsd =
    Math.round((cloudPlan.monthly_usd - estimatedMonthlyPowerUsd) * 100) / 100;
  const breakEvenMonthsFullLocal =
    upfrontCostUsd === 0
      ? 0
      : monthlyNetSavingsFullLocalUsd > 0
        ? Math.round((upfrontCostUsd / monthlyNetSavingsFullLocalUsd) * 10) / 10
        : null;

  const hybridFallback =
    input.hybridCloudFallbackMonthlyUsd ?? (cloudPlan.monthly_usd > 25 ? 20 : 0);
  const monthlyNetSavingsHybridUsd =
    Math.round(
      (cloudPlan.monthly_usd - hybridFallback - estimatedMonthlyPowerUsd) * 100,
    ) / 100;
  const breakEvenMonthsHybrid =
    upfrontCostUsd === 0
      ? 0
      : monthlyNetSavingsHybridUsd > 0
        ? Math.round((upfrontCostUsd / monthlyNetSavingsHybridUsd) * 10) / 10
        : null;

  const topModel = rigAudit.topModelRecommendations[0];
  let qualityParityAssessment: string;
  if (
    rigAudit.rigTier === "frontier_workstation" ||
    rigAudit.rigTier === "prosumer_unified"
  ) {
    qualityParityAssessment = `High parity for daily coding & reasoning: ${rigAudit.machineSummary} runs ${topModel?.modelName ?? "120B-320B MoEs"} locally at ~${topModel?.estimatedDecodeTokS ?? 45} tok/s, covering ~85-90% of ${cloudPlan.plan_name} workflows while trailing top cloud frontier models mainly on obscure multi-hop edge cases.`;
  } else if (rigAudit.rigTier === "workstation_gpu") {
    qualityParityAssessment = `Strong coding/daily parity: ${rigAudit.machineSummary} runs ${topModel?.modelName ?? "Qwen3.8-27B / Inkling 2 Mini"} (78-79% SWE-bench Verified class) at ~${topModel?.estimatedDecodeTokS ?? 60} tok/s — close to cloud coding quality on scoped repos, with smaller world-knowledge recall than frontier cloud models.`;
  } else if (rigAudit.rigTier === "entry_gpu") {
    qualityParityAssessment = `Partial parity: ${rigAudit.machineSummary} excels at fast 9B-14B tasks and tight 27B sub-4-bit runs (${topModel?.modelName ?? "Gemma 4 12B"}), great for private drafts and routine coding, but noticeably behind ${cloudPlan.plan_name} on hard multi-file engineering.`;
  } else {
    qualityParityAssessment = `Edge/companion tier only: ${rigAudit.machineSummary} is best for offline <=4B assistants (${topModel?.modelName ?? "Gemma 4 E4B"}) and does not replace ${cloudPlan.plan_name} on complex reasoning or coding.`;
  }

  let honestRecommendation: string;
  if (input.alreadyOwned) {
    honestRecommendation = `Because you already own ${rigAudit.machineSummary}, marginal local cost is just ~$${estimatedMonthlyPowerUsd}/mo in electricity. Use it for daily private work and routine agent loops, and either drop ${cloudPlan.plan_name} or downgrade to a $20/mo cloud fallback.`;
  } else if (breakEvenMonthsFullLocal !== null && breakEvenMonthsFullLocal <= 30) {
    honestRecommendation = `Strong financial & autonomy case: ~$${upfrontCostUsd.toLocaleString()} upfront breaks even in ~${breakEvenMonthsFullLocal} months vs ${cloudPlan.plan_name} ($${cloudPlan.monthly_usd}/mo), or ~${breakEvenMonthsHybrid ?? "N/A"} months in a hybrid local + $${hybridFallback}/mo cloud setup while keeping hardware resale value.`;
  } else {
    honestRecommendation = `Do not buy ~$${upfrontCostUsd.toLocaleString()} of hardware purely to save $${cloudPlan.monthly_usd}/mo (${breakEvenMonthsFullLocal ? `~${breakEvenMonthsFullLocal} months` : "never"} payback on dollars alone). Buy local here if you value privacy, zero rate limits, offline access, or multi-purpose GPU/Mac utility alongside AI.`;
  }

  return {
    cloudPlan,
    rigAudit,
    upfrontCostUsd,
    estimatedMonthlyPowerUsd,
    monthlyNetSavingsFullLocalUsd,
    breakEvenMonthsFullLocal,
    monthlyNetSavingsHybridUsd,
    breakEvenMonthsHybrid,
    qualityParityAssessment,
    honestRecommendation,
  };
}
