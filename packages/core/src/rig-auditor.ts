import type {
  Hardware,
  HardwarePlatform,
  KnowledgeBase,
  Model,
  RigTier,
  StackRule,
  UpgradePath,
  WorkloadType,
} from "./schema.js";
import { recommendStack } from "./stack-recommender.js";
import { estimateVram, type KvCacheModeId } from "./vram-calculator.js";

export interface MachineProfileInput {
  /** Optional known hardware ID from data/hardware.yaml (e.g. "rtx-5070-ti", "strix-halo-395-128gb") */
  hardwareId?: string;
  /** Custom label for the machine being audited */
  label?: string;
  /** Total GPU VRAM (or unified memory pool if unifiedMemory=true) in GB */
  vramGb?: number;
  /** Host system RAM in GB (for discrete GPU systems) */
  ramGb?: number;
  /** Whether GPU and CPU share unified memory (Apple Silicon, Strix Halo, DGX Spark) */
  unifiedMemory?: boolean;
  /** Memory bandwidth in GB/s */
  bandwidthGbS?: number;
  /** Ecosystem: cuda | rocm | sycl | metal | cpu */
  ecosystem?: "cuda" | "rocm" | "sycl" | "metal" | "cpu";
  /** True if NVIDIA Blackwell (RTX 50xx / RTX PRO Blackwell / DGX Spark) */
  isBlackwell?: boolean;
  /** NVMe PCIe generation (3 | 4 | 5) */
  nvmeGen?: 3 | 4 | 5;
  /** Power supply wattage (for discrete GPU desktops) */
  psuWatts?: number;
  /** Host OS */
  os?: "linux" | "macos" | "windows";
  /** Number of identical GPUs (default 1) */
  gpuCount?: number;
  /** Desired context window in K tokens (default 32) */
  targetContextK?: number;
  /** Primary workload */
  workload?: WorkloadType;
  /** Restrict model picks to Apache 2.0 / MIT / OpenMDW */
  permissiveLicenseOnly?: boolean;
}

export interface ModelFitRecommendation {
  modelId: string;
  modelName: string;
  vendor: string;
  sizeClass: Model["size_class"];
  license: string;
  fitMode: "in_memory" | "tiered_moe_offload";
  recommendedQuantId: string;
  kvCacheMode: KvCacheModeId;
  estimatedMemoryGb: number;
  estimatedDecodeTokS: number;
  whyPick: string;
  caveats: string[];
}

export interface RigAuditResult {
  machineSummary: string;
  rigTier: RigTier;
  rigTierLabel: string;
  effectiveFastMemoryGb: number;
  totalPoolWithRamGb: number;
  estimatedBandwidthGbS: number;
  platform: HardwarePlatform;
  bottlenecks: string[];
  recommendedStack: StackRule;
  topModelRecommendations: ModelFitRecommendation[];
  upgradePaths: UpgradePath[];
  estimatedBuildCostUsd: { low: number; high: number } | null;
}

const RIG_TIER_LABELS: Record<RigTier, string> = {
  edge_cpu: "Edge / CPU-Only or Sub-12 GB Entry",
  entry_gpu: "Entry / Mid-Range Single-GPU (12–16 GB VRAM)",
  workstation_gpu: "Workstation Sweet Spot (24–48 GB Discrete VRAM)",
  prosumer_unified: "Prosumer Unified / Multi-GPU (64–128 GB Pool)",
  frontier_workstation: "Frontier Local Workstation (256 GB+ Pool)",
};

function classifyTier(effectiveMemGb: number, unified: boolean): RigTier {
  if (effectiveMemGb >= 192) return "frontier_workstation";
  if (effectiveMemGb >= 60) return "prosumer_unified";
  if (effectiveMemGb >= 22) return "workstation_gpu";
  if (effectiveMemGb >= 11) return "entry_gpu";
  if (unified && effectiveMemGb >= 24) return "workstation_gpu";
  return "edge_cpu";
}

function resolvePlatform(
  ecosystem: "cuda" | "rocm" | "sycl" | "metal" | "cpu",
  isBlackwell: boolean,
): HardwarePlatform {
  if (ecosystem === "metal") return "apple_silicon";
  if (ecosystem === "rocm") return "amd_rdna4_strix";
  if (ecosystem === "sycl") return "intel_arc_pro";
  if (ecosystem === "cpu") return "cpu_browser";
  return isBlackwell ? "nvidia_blackwell" : "nvidia_ampere_ada";
}

function estimateDecodeSpeed(
  model: Model,
  bytesPerParam: number,
  bandwidthGbS: number,
  fitMode: "in_memory" | "tiered_moe_offload",
  isUnifiedAppleOrHalo: boolean,
): number {
  const activeParams =
    model.effective_params_b ?? model.active_params_b ?? model.total_params_b ?? 30;
  const activeWeightsGb = Math.max(activeParams * bytesPerParam, 0.8);
  // Real-world effective bandwidth utilization for BS=1 decode is ~60-78%
  const utilization = fitMode === "in_memory" ? (isUnifiedAppleOrHalo ? 0.68 : 0.72) : 0.22;
  const rawTokS = (bandwidthGbS * utilization) / activeWeightsGb;
  return Math.max(2, Math.round(rawTokS * 10) / 10);
}

export function auditMachine(
  kb: KnowledgeBase,
  input: MachineProfileInput,
): RigAuditResult {
  const knownHw: Hardware | undefined = input.hardwareId
    ? kb.hardware.find((h) => h.id === input.hardwareId)
    : undefined;
  if (input.hardwareId && !knownHw) {
    throw new Error(`Unknown hardwareId: "${input.hardwareId}"`);
  }

  const gpuCount = input.gpuCount ?? 1;
  const unified =
    input.unifiedMemory ?? knownHw?.category === "unified_desktop";
  const singleMemGb = input.vramGb ?? knownHw?.memory_gb ?? (unified ? 16 : 0);
  const effectiveFastMemoryGb = unified ? singleMemGb : singleMemGb * gpuCount;
  const ramGb =
    input.ramGb ??
    (unified ? effectiveFastMemoryGb : effectiveFastMemoryGb >= 24 ? 64 : 32);
  const totalPoolWithRamGb = unified
    ? effectiveFastMemoryGb
    : effectiveFastMemoryGb + ramGb;

  const ecosystem =
    input.ecosystem ??
    knownHw?.ecosystem ??
    (effectiveFastMemoryGb === 0 ? "cpu" : "cuda");
  const isBlackwell =
    input.isBlackwell ??
    Boolean(
      knownHw &&
        knownHw.ecosystem === "cuda" &&
        knownHw.fp4_native,
    );
  const bandwidthGbS =
    input.bandwidthGbS ??
    knownHw?.measured_bandwidth_gb_s ??
    knownHw?.bandwidth_gb_s ??
    (ecosystem === "cpu" ? 65 : unified ? 240 : 448);

  const rigTier = classifyTier(effectiveFastMemoryGb, unified);
  const platform = resolvePlatform(ecosystem, isBlackwell);
  const targetContextK = input.targetContextK ?? 32;
  const workload: WorkloadType = input.workload ?? "single_user_quality";

  // Diagnose physical and software bottlenecks
  const bottlenecks: string[] = [];

  if (knownHw?.category === "legacy_trap") {
    bottlenecks.push(
      `${knownHw.name} is flagged as a hobbyist trap: ${knownHw.verdict}`,
    );
  }
  if (!unified && effectiveFastMemoryGb > 0 && effectiveFastMemoryGb <= 16) {
    bottlenecks.push(
      `VRAM capacity (${effectiveFastMemoryGb} GB) caps full-speed dense models at 12-14B Q4/Q5 or tight 27B sub-4-bit fits (GSQ-RCO IQ3_S / EXL3).`,
    );
  }
  if (bandwidthGbS < 150) {
    bottlenecks.push(
      `Low memory bandwidth (${bandwidthGbS} GB/s) will cap dense 27B+ models to single-digit tok/s — strongly prefer ultra-sparse MoEs (<=6B active) or <=4B dense models.`,
    );
  }
  if (!unified && ramGb < 64 && effectiveFastMemoryGb >= 12) {
    bottlenecks.push(
      `Host RAM (${ramGb} GB) is too small to stream 120B-180B MoEs (like Qwen3.8-Flash-Next at ~94 GB) comfortably in RAM — upgrading to 64-96 GB DDR5 unlocks tiered MoE offload.`,
    );
  }
  if (gpuCount >= 4 && ecosystem === "cuda") {
    bottlenecks.push(
      `PCIe multi-GPU warning (${gpuCount}x GPUs): cap vLLM Tensor Parallelism at TP=2 without NVLink (TP=4 loses 40-50% time to PCIe AllReduce), or use llama.cpp Pipeline Parallelism.`,
    );
  }
  if (ecosystem === "rocm" && input.os === "windows") {
    bottlenecks.push(
      `Official Windows ROCm omits RX 9000 / Radeon R9700 / Strix Halo — use Vulkan on Windows or switch to Linux ROCm 10.1 (do not use ZLUDA).`,
    );
  }
  if (isBlackwell && knownHw?.id !== "dgx-spark-gb10-128gb") {
    bottlenecks.push(
      `Consumer/Workstation Blackwell (SM120) lacks datacenter TMEM — runs FlashAttention-2 (not FlashAttention-4), and BS=1 NVFP4 decode gains are modest (+2-10%).`,
    );
  }
  if (input.nvmeGen === 4) {
    bottlenecks.push(
      `Gen4 NVMe (~7 GB/s) requires >=97.8% VRAM/RAM cache residency to hold 40 tok/s on SSD-streaming MoEs; topic switches will briefly stall.`,
    );
  }
  if (
    !unified &&
    input.psuWatts !== undefined &&
    knownHw?.recommended_psu_watts !== undefined &&
    input.psuWatts < knownHw.recommended_psu_watts * (gpuCount > 1 ? 1.4 : 1)
  ) {
    bottlenecks.push(
      `PSU (${input.psuWatts} W) is undersized for sustained 24/7 AI inference on ${knownHw.name} (recommended ${knownHw.recommended_psu_watts} W+ ATX 3.1 with native 12V-2x6).`,
    );
  }

  // Pick best stack rule
  const stackRec = recommendStack(kb, platform, workload);

  // Pick top fitting models
  const candidateModels = kb.models.filter((m) => {
    if (input.permissiveLicenseOnly && !m.permissive_license) return false;
    if (m.total_params_b === null) return false;
    return true;
  });

  const preferredQuantForPlatform = (m: Model): string => {
    if (ecosystem === "metal") {
      if (m.native_precision === "MXFP4") return "mxfp4";
      return "mlx-dwq-4bit";
    }
    if (
      !unified &&
      effectiveFastMemoryGb <= 16 &&
      (m.total_params_b ?? 0) >= 24 &&
      (m.total_params_b ?? 0) <= 30
    ) {
      return "gsq-rco-iq3-s";
    }
    if (ecosystem === "cuda" && isBlackwell && m.native_precision === "NVFP4") {
      return "nvfp4";
    }
    if (m.default_recommended_quant === "nvfp4" && !isBlackwell) {
      return "gguf-q4-k-m";
    }
    return m.default_recommended_quant;
  };

  const kvMode: KvCacheModeId =
    ecosystem === "cuda" && isBlackwell && workload === "multi_user_agents"
      ? "fp8"
      : targetContextK > 32
        ? "k8v4"
        : "q8_0";

  const usableFastMem = effectiveFastMemoryGb * (unified ? 0.8 : 0.94);
  const scored: Array<{ score: number; rec: ModelFitRecommendation }> = [];

  for (const m of candidateModels) {
    const qId = preferredQuantForPlatform(m);
    const est = estimateVram(kb, {
      modelId: m.id,
      quantId: qId,
      contextK: targetContextK,
      kvCacheMode: kvMode,
    });
    const quantObj = kb.quantFormats.find((q) => q.id === qId)!;

    let fitMode: "in_memory" | "tiered_moe_offload" | null = null;
    if (est.totalGb <= usableFastMem) {
      fitMode = "in_memory";
    } else if (
      !unified &&
      effectiveFastMemoryGb >= 16 &&
      m.architecture === "moe" &&
      (m.active_params_b ?? 99) <= 18 &&
      est.totalGb <= totalPoolWithRamGb * 0.88
    ) {
      fitMode = "tiered_moe_offload";
    } else if (effectiveFastMemoryGb === 0 && est.totalGb <= ramGb * 0.7) {
      fitMode = "in_memory";
    }

    if (!fitMode) continue;

    const estTokS = estimateDecodeSpeed(
      m,
      quantObj.bytes_per_param,
      bandwidthGbS,
      fitMode,
      unified,
    );

    // Favor larger capable models that fit cleanly in memory and are top-ranked
    const rankBonus = m.rank ? (6 - m.rank) * 8 : 5;
    const classWeight: Record<Model["size_class"], number> = {
      tiny: 10,
      small: 25,
      workstation: 55,
      medium: 75,
      frontier: 95,
    };
    const modePenalty = fitMode === "tiered_moe_offload" ? -18 : 0;
    const speedBonus = Math.min(estTokS / 5, 15);
    const score = classWeight[m.size_class] + rankBonus + modePenalty + speedBonus;

    scored.push({
      score,
      rec: {
        modelId: m.id,
        modelName: m.name,
        vendor: m.vendor,
        sizeClass: m.size_class,
        license: m.license,
        fitMode,
        recommendedQuantId: qId,
        kvCacheMode: kvMode,
        estimatedMemoryGb: est.totalGb,
        estimatedDecodeTokS: estTokS,
        whyPick: m.strengths,
        caveats: m.caveats,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const topModelRecommendations = scored.slice(0, 5).map((s) => s.rec);

  const upgradePaths = kb.upgradePaths.filter((u) =>
    u.applies_to_tiers.includes(rigTier),
  );

  let estimatedBuildCostUsd: { low: number; high: number } | null = null;
  if (knownHw) {
    const low = (knownHw.street_usd_low ?? knownHw.msrp_usd ?? 0) * gpuCount;
    const high = (knownHw.street_usd_high ?? knownHw.msrp_usd ?? low) * gpuCount;
    if (low > 0) {
      // Add rough base desktop cost if evaluating a standalone discrete GPU
      const basePc = knownHw.category === "discrete_gpu" ? 750 : 0;
      estimatedBuildCostUsd = { low: low + basePc, high: high + basePc };
    }
  }

  const machineSummary =
    input.label ??
    (knownHw
      ? `${gpuCount > 1 ? `${gpuCount}x ` : ""}${knownHw.name}${!unified ? ` + ${ramGb} GB RAM` : ""}`
      : `${unified ? `${effectiveFastMemoryGb} GB Unified Memory` : effectiveFastMemoryGb > 0 ? `${gpuCount}x ${singleMemGb} GB ${ecosystem.toUpperCase()} GPU + ${ramGb} GB RAM` : `CPU-only (${ramGb} GB RAM)`}`);

  return {
    machineSummary,
    rigTier,
    rigTierLabel: RIG_TIER_LABELS[rigTier],
    effectiveFastMemoryGb,
    totalPoolWithRamGb,
    estimatedBandwidthGbS: bandwidthGbS,
    platform,
    bottlenecks,
    recommendedStack: stackRec.stack,
    topModelRecommendations,
    upgradePaths,
    estimatedBuildCostUsd,
  };
}
