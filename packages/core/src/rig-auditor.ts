import type {
  Engine,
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
  /** Optional quant format override (from data/quantization.yaml); auto-selected if omitted */
  quantId?: string;
  /** Optional KV-cache quantization override; auto-selected if omitted */
  kvCacheMode?: KvCacheModeId;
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

export type ModelFitStatus =
  | "in_memory"
  | "tiered_moe_offload"
  | "tight_quant_needed"
  | "too_large";

export interface ModelCatalogEvaluation {
  modelId: string;
  modelName: string;
  vendor: string;
  sizeClass: Model["size_class"];
  architecture: Model["architecture"];
  totalParamsB: number;
  activeParamsB: number;
  license: string;
  permissiveLicense: boolean;
  fitStatus: ModelFitStatus;
  evaluatedQuantId: string;
  evaluatedQuantName: string;
  kvCacheMode: KvCacheModeId;
  estimatedMemoryGb: number;
  /** Positive = remaining headroom in GB; negative = shortfall in GB */
  memoryHeadroomGb: number;
  /** Null when model cannot fit even with tiered offload */
  estimatedDecodeTokS: number | null;
  fallbackQuantId?: string;
  fallbackQuantName?: string;
  fallbackMemoryGb?: number;
  recommendedEngineHint: string;
  whyPick: string;
  caveats: string[];
}

export type EngineFitTier = "recommended" | "supported" | "caveat" | "unsupported";

export interface EngineCompatibilityItem {
  engineId: string;
  engineName: string;
  domain: Engine["domain"];
  license: string;
  niche: string;
  fitTier: EngineFitTier;
  reason: string;
  formatsSupported: string[];
  launchTemplate?: string;
  caveats: string[];
}

export interface RigAuditResult {
  machineSummary: string;
  rigTier: RigTier;
  rigTierLabel: string;
  effectiveFastMemoryGb: number;
  usableFastMemoryGb: number;
  totalPoolWithRamGb: number;
  estimatedBandwidthGbS: number;
  platform: HardwarePlatform;
  activeQuantOverride: string | null;
  activeKvCacheMode: KvCacheModeId;
  bottlenecks: string[];
  recommendedStack: StackRule;
  topModelRecommendations: ModelFitRecommendation[];
  modelEvaluations: ModelCatalogEvaluation[];
  fitSummary: {
    inMemory: number;
    tieredMoe: number;
    tightQuantNeeded: number;
    tooLarge: number;
    totalEvaluated: number;
  };
  engineCompatibility: EngineCompatibilityItem[];
  upgradePaths: UpgradePath[];
  estimatedBuildCostUsd: { low: number; high: number } | null;
}

export interface ParsedHardwareProbeResult {
  detected: Partial<MachineProfileInput>;
  notes: string[];
}

const RIG_TIER_LABELS: Record<RigTier, string> = {
  edge_cpu: "Edge / CPU-Only or Sub-12 GB Entry",
  entry_gpu: "Entry / Mid-Range Single-GPU (12–16 GB VRAM)",
  workstation_gpu: "Workstation Sweet Spot (24–48 GB Discrete VRAM)",
  prosumer_unified: "Prosumer Unified / Multi-GPU (64–128 GB Pool)",
  frontier_workstation: "Frontier Local Workstation (256 GB+ Pool)",
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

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

function engineHintForModel(
  model: Model,
  fitStatus: ModelFitStatus,
  ecosystem: "cuda" | "rocm" | "sycl" | "metal" | "cpu",
  primaryEngine: string,
): string {
  if (fitStatus === "tiered_moe_offload") {
    if (ecosystem === "cuda") return "Strata / Magnitude / llama.cpp v1.0 (expert offload)";
    return "llama.cpp v1.0 / Magnitude (Vulkan/RAM offload)";
  }
  if (ecosystem === "metal") {
    return model.native_precision === "MXFP4"
      ? "MLX / mlx-lm (MXFP4) or oMLX"
      : "MLX / mlx-lm (DWQ) or LM Studio";
  }
  return primaryEngine;
}

function evaluateEngineCompatibility(
  kb: KnowledgeBase,
  params: {
    ecosystem: "cuda" | "rocm" | "sycl" | "metal" | "cpu";
    os: "linux" | "macos" | "windows";
    isBlackwell: boolean;
    knownHwId?: string;
    workload: WorkloadType;
    effectiveFastMemoryGb: number;
    recommendedPrimaryEngine: string;
  },
): EngineCompatibilityItem[] {
  const {
    ecosystem,
    os,
    isBlackwell,
    knownHwId,
    workload,
    recommendedPrimaryEngine,
  } = params;
  const primaryLower = recommendedPrimaryEngine.toLowerCase();

  const items: EngineCompatibilityItem[] = kb.engines.map((eng) => {
    let fitTier: EngineFitTier = "supported";
    let reason = eng.niche;

    switch (eng.id) {
      case "llama-cpp":
        fitTier =
          primaryLower.includes("llama.cpp") || ecosystem === "cpu" || ecosystem === "sycl"
            ? "recommended"
            : "supported";
        reason =
          ecosystem === "rocm" && os === "windows"
            ? "Best cross-platform option on Windows AMD via Vulkan backend."
            : "Universal GGUF baseline across CUDA, Metal, ROCm, Vulkan, SYCL, and CPU.";
        break;

      case "ollama":
        fitTier =
          workload === "quickstart_coding" || primaryLower.includes("ollama")
            ? "recommended"
            : "supported";
        reason =
          "Fastest zero-friction setup; raise OLLAMA_CONTEXT_LENGTH explicitly above 4K.";
        break;

      case "lm-studio":
        fitTier =
          workload === "quickstart_coding" || primaryLower.includes("lm studio")
            ? "recommended"
            : "supported";
        reason =
          ecosystem === "metal"
            ? "Desktop GUI + headless llmster daemon wrapping both MLX and llama.cpp."
            : "Polished desktop GUI + headless llmster daemon with native MCP support.";
        break;

      case "koboldcpp":
        fitTier = ecosystem === "metal" ? "caveat" : "supported";
        reason =
          ecosystem === "metal"
            ? "Works via Metal/CPU, though MLX and llama.cpp are stronger macOS defaults."
            : "Single-binary GGUF engine well suited for creative writing & SillyTavern.";
        break;

      case "mlx":
        if (ecosystem === "metal") {
          fitTier = "recommended";
          reason =
            workload === "multi_user_agents"
              ? "Use oMLX for multi-agent continuous batching on Apple Silicon unified memory."
              : "Primary Apple Silicon unified-memory engine (prefer DWQ 4-bit or MXFP4).";
        } else {
          fitTier = "unsupported";
          reason = "Apple Silicon (macOS Metal) only.";
        }
        break;

      case "exllamav3":
        if (ecosystem === "cuda") {
          fitTier =
            workload === "single_user_quality" && primaryLower.includes("exllamav3")
              ? "recommended"
              : "supported";
          reason =
            "Top single-user NVIDIA VRAM quality-per-bit (EXL3 trellis) and up to 2.5x faster prefill.";
        } else if (ecosystem === "rocm") {
          fitTier = "caveat";
          reason = "AMD ROCm support is experimental; prefer llama.cpp or vLLM on RDNA 4 / Strix Halo.";
        } else {
          fitTier = "unsupported";
          reason = "Requires NVIDIA CUDA (experimental AMD only).";
        }
        break;

      case "tensorrt-llm":
        if (ecosystem === "cuda") {
          fitTier =
            workload === "multi_user_agents" && isBlackwell ? "recommended" : "supported";
          reason = isBlackwell
            ? "Max-throughput NVIDIA serving with PyTorch backend and NVFP4 / DFlash support."
            : "High-throughput NVIDIA serving engine (strict CUDA lock-in).";
        } else {
          fitTier = "unsupported";
          reason = "NVIDIA CUDA only.";
        }
        break;

      case "vllm":
        if (ecosystem === "metal") {
          fitTier = "unsupported";
          reason = "Designed for Linux NVIDIA/AMD/Intel servers, not Apple Silicon Metal.";
        } else if (ecosystem === "cpu") {
          fitTier = "caveat";
          reason = "CPU backend exists for testing, but llama.cpp / ik_llama.cpp is far better for CPU-only.";
        } else if (os === "windows") {
          fitTier = "caveat";
          reason = "Best run under Linux or WSL2; native Windows support is limited.";
        } else {
          fitTier =
            workload === "multi_user_agents" || primaryLower.includes("vllm")
              ? "recommended"
              : "supported";
          reason =
            ecosystem === "sycl"
              ? "Supports Intel XPU/Arc (Docker/Linux) for batched FP8/W4 serving."
              : "Default multi-user production engine with PagedAttention, FP8 KV, and prefix caching.";
        }
        break;

      case "sglang":
        if (ecosystem === "cuda" || ecosystem === "rocm") {
          if (os === "windows") {
            fitTier = "caveat";
            reason = "Requires Linux or WSL2 for production RadixAttention serving.";
          } else {
            fitTier = workload === "multi_user_agents" ? "recommended" : "supported";
            reason =
              "RadixAttention excels at branching agent trees and shared system-prompt reuse (plus 3-tier Paged Experts on CUDA).";
          }
        } else if (ecosystem === "sycl") {
          fitTier = workload === "giant_moe_streaming" ? "recommended" : "supported";
          reason =
            "Supports Intel Arc Pro XPU USM host-RAM expert offload (validated 64K Qwen3.8-Flash-Next recipe on Arc Pro B70 32 GB + 128 GB RAM).";
        } else {
          fitTier = "unsupported";
          reason = "Targets NVIDIA CUDA, AMD ROCm, Intel XPU (SYCL), and TPU environments.";
        }
        break;

      case "basalt":
        if (ecosystem === "cuda" && isBlackwell) {
          fitTier =
            workload === "single_user_quality" || workload === "giant_moe_streaming"
              ? "recommended"
              : "supported";
          reason =
            "Purpose-built MIT-licensed C++/CUDA Blackwell (sm_120/sm_121) binary with page-locked RAM expert tiering and embedded DFlash 2.";
        } else {
          fitTier = "unsupported";
          reason = "Requires an NVIDIA Blackwell primary GPU (sm_120 RTX 50-series/RTX PRO 6000 or sm_121 DGX Spark GB10; CUDA 13).";
        }
        break;

      case "strata":
        if (ecosystem === "cuda") {
          fitTier = workload === "giant_moe_streaming" ? "recommended" : "supported";
          reason =
            "Top controlled RAM-expert MoE streaming speed (82–88 tok/s comparative) on CUDA + AVX2/AVX-512.";
        } else {
          fitTier = "unsupported";
          reason = "Requires NVIDIA CUDA paired with AVX2/AVX-512 host CPU.";
        }
        break;

      case "magnitude":
        if (ecosystem === "sycl") {
          fitTier = "caveat";
          reason = "Runs via Vulkan/CPU on Intel Arc; validate kernel autotuning on Battlemage.";
        } else {
          fitTier = workload === "giant_moe_streaming" ? "recommended" : "supported";
          reason =
            "3-tier GPU + RAM + NVMe MoE streaming with coding-agent integrations (verify SSD residency).";
        }
        break;

      case "ik-llama-cpp":
        if (ecosystem === "cuda" || ecosystem === "cpu") {
          fitTier =
            ecosystem === "cpu" || workload === "giant_moe_streaming"
              ? "recommended"
              : "supported";
          reason =
            "Leading IQK trellis/ternary quants, AVX-512 repacking, and hybrid CPU+GPU MoE offload.";
        } else {
          fitTier = "unsupported";
          reason = "ROCm, Vulkan, and Apple Metal are unsupported (CUDA + CPU only).";
        }
        break;

      case "ktransformers":
        if (ecosystem === "metal" || ecosystem === "cpu") {
          fitTier = "unsupported";
          reason = "Targets heterogeneous CPU + NVIDIA/AMD/Intel GPU MoE offload.";
        } else {
          fitTier = workload === "giant_moe_streaming" ? "supported" : "caveat";
          reason =
            "Heterogeneous CPU-GPU MoE offload engine (also integrates as an SGLang backend).";
        }
        break;

      case "mistral-rs":
        if (ecosystem === "cuda" || ecosystem === "metal" || ecosystem === "cpu") {
          fitTier = "supported";
          reason =
            "Zero-Python Rust serving with PagedAttention, In-Situ Quantization (ISQ), and built-in MCP.";
        } else {
          fitTier = "caveat";
          reason = "Strongest on CUDA, Apple Metal, and CPU; AMD/Intel GPU coverage is secondary.";
        }
        break;

      case "hallogen":
        if (knownHwId === "strix-halo-395-128gb") {
          fitTier = "recommended";
          reason = "Hardware-tuned Hallogen runtime delivers ~2x speed over baseline llama.cpp on AMD Strix Halo 395.";
        } else {
          fitTier = "unsupported";
          reason = "Hardware-locked to AMD Strix Halo 395 unified-memory systems.";
        }
        break;

      case "tensorfold":
        if (knownHwId === "dgx-spark-gb10-128gb") {
          fitTier = "recommended";
          reason = "Zero-Python Zig runtime with custom CUDA kernels unlocks up to 97.4 tok/s decode on DGX Spark GB10 (and 2x Spark pairing).";
        } else if (ecosystem === "cuda" || ecosystem === "metal") {
          fitTier = "supported";
          reason = "Open-source zero-Python Zig inference binary with native custom CUDA and Metal kernels.";
        } else {
          fitTier = "unsupported";
          reason = "Currently targets NVIDIA CUDA (incl. DGX Spark GB10) and Apple Metal.";
        }
        break;

      case "llamaweb-webllm":
        fitTier = ecosystem === "cpu" ? "supported" : "caveat";
        reason =
          "Zero-install browser WebGPU runtime for tiny <=4B models; unnecessary when native GPU engines are available.";
        break;

      default:
        fitTier = "supported";
        reason = eng.niche;
    }

    return {
      engineId: eng.id,
      engineName: eng.name,
      domain: eng.domain,
      license: eng.license,
      niche: eng.niche,
      fitTier,
      reason,
      formatsSupported: eng.formats_supported,
      launchTemplate: eng.launch_template,
      caveats: eng.caveats,
    };
  });

  const tierOrder: Record<EngineFitTier, number> = {
    recommended: 0,
    supported: 1,
    caveat: 2,
    unsupported: 3,
  };
  return items.sort((a, b) => tierOrder[a.fitTier] - tierOrder[b.fitTier]);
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

  if (input.quantId && !kb.quantFormats.some((q) => q.id === input.quantId)) {
    throw new Error(`Unknown quantId: "${input.quantId}"`);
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

  const os: "linux" | "macos" | "windows" =
    input.os ?? (ecosystem === "metal" ? "macos" : "linux");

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
  if (ecosystem === "rocm" && os === "windows") {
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
  if (!unified && input.psuWatts !== undefined) {
    const requiredPsu = knownHw?.recommended_psu_watts
      ? Math.round(knownHw.recommended_psu_watts * (gpuCount > 1 ? 1 + (gpuCount - 1) * 0.45 : 1))
      : effectiveFastMemoryGb >= 24
        ? 850 * (gpuCount > 1 ? 1.4 : 1)
        : 650;
    if (input.psuWatts < requiredPsu) {
      bottlenecks.push(
        `PSU (${input.psuWatts} W) is undersized for sustained 24/7 AI inference on ${knownHw?.name ?? "this GPU build"} (recommended ${Math.round(requiredPsu)} W+ ATX 3.1 with native 12V-2x6).`,
      );
    }
  }

  // Pick best stack rule
  const stackRec = recommendStack(kb, platform, workload);

  // Candidate models with known parameter counts
  const candidateModels = kb.models.filter((m) => {
    if (input.permissiveLicenseOnly && !m.permissive_license) return false;
    if (m.total_params_b === null) return false;
    return true;
  });

  const preferredQuantForPlatform = (m: Model): string => {
    if (input.quantId) return input.quantId;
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
    input.kvCacheMode ??
    (ecosystem === "cuda" && isBlackwell && workload === "multi_user_agents"
      ? "fp8"
      : targetContextK > 32
        ? "k8v4"
        : "q8_0");

  const usableFastMem = round1(
    effectiveFastMemoryGb > 0
      ? effectiveFastMemoryGb * (unified ? 0.8 : 0.94)
      : ramGb * 0.7,
  );
  const usableTieredPool = round1(totalPoolWithRamGb * 0.88);

  const fallbackQuantCandidates =
    ecosystem === "metal"
      ? ["mlx-dwq-4bit", "gsq-rco-iq3-s", "unsloth-dynamic-2bit"]
      : ecosystem === "cuda"
        ? ["gsq-rco-iq3-s", "exl3-3bit", "unsloth-dynamic-2bit"]
        : ["gsq-rco-iq3-s", "unsloth-dynamic-2bit"];

  const scoredFitting: Array<{ score: number; rec: ModelFitRecommendation }> = [];
  const allEvaluations: Array<{ sortScore: number; evalItem: ModelCatalogEvaluation }> = [];

  for (const m of candidateModels) {
    const qId = preferredQuantForPlatform(m);
    const est = estimateVram(kb, {
      modelId: m.id,
      quantId: qId,
      contextK: targetContextK,
      kvCacheMode: kvMode,
    });
    const quantObj = kb.quantFormats.find((q) => q.id === qId)!;

    let fitStatus: ModelFitStatus = "too_large";
    let memoryHeadroomGb = round1(usableFastMem - est.totalGb);
    let fallbackQuantId: string | undefined;
    let fallbackQuantName: string | undefined;
    let fallbackMemoryGb: number | undefined;

    if (est.totalGb <= usableFastMem) {
      fitStatus = "in_memory";
      memoryHeadroomGb = round1(usableFastMem - est.totalGb);
    } else if (
      !unified &&
      effectiveFastMemoryGb >= 12 &&
      (m.architecture === "moe" || m.architecture === "looped_moe") &&
      (m.active_params_b ?? 99) <= 18 &&
      est.totalGb <= usableTieredPool
    ) {
      fitStatus = "tiered_moe_offload";
      memoryHeadroomGb = round1(usableTieredPool - est.totalGb);
    } else {
      // Check whether stepping down to a tighter quant fits cleanly in fast memory
      for (const candidateQ of fallbackQuantCandidates) {
        if (candidateQ === qId) continue;
        const qDef = kb.quantFormats.find((q) => q.id === candidateQ);
        if (!qDef || qDef.bytes_per_param >= quantObj.bytes_per_param) continue;
        const tightEst = estimateVram(kb, {
          modelId: m.id,
          quantId: candidateQ,
          contextK: targetContextK,
          kvCacheMode: kvMode,
        });
        if (tightEst.totalGb <= usableFastMem) {
          fitStatus = "tight_quant_needed";
          fallbackQuantId = qDef.id;
          fallbackQuantName = qDef.name;
          fallbackMemoryGb = tightEst.totalGb;
          break;
        }
      }
      memoryHeadroomGb = round1(usableFastMem - est.totalGb);
    }

    const estTokS =
      fitStatus === "in_memory" || fitStatus === "tiered_moe_offload"
        ? estimateDecodeSpeed(
            m,
            quantObj.bytes_per_param,
            bandwidthGbS,
            fitStatus,
            unified,
          )
        : fitStatus === "tight_quant_needed" && fallbackQuantId
          ? estimateDecodeSpeed(
              m,
              kb.quantFormats.find((q) => q.id === fallbackQuantId)!.bytes_per_param,
              bandwidthGbS,
              "in_memory",
              unified,
            )
          : null;

    const rankBonus = m.rank ? (6 - m.rank) * 8 : 5;
    const classWeight: Record<Model["size_class"], number> = {
      tiny: 10,
      small: 25,
      workstation: 55,
      medium: 75,
      frontier: 95,
    };

    if (
      (m.role ?? "chat") === "chat" &&
      (fitStatus === "in_memory" || fitStatus === "tiered_moe_offload")
    ) {
      const modePenalty = fitStatus === "tiered_moe_offload" ? -18 : 0;
      const speedBonus = Math.min((estTokS ?? 0) / 5, 15);
      const score = classWeight[m.size_class] + rankBonus + modePenalty + speedBonus;
      scoredFitting.push({
        score,
        rec: {
          modelId: m.id,
          modelName: m.name,
          vendor: m.vendor,
          sizeClass: m.size_class,
          license: m.license,
          fitMode: fitStatus,
          recommendedQuantId: qId,
          kvCacheMode: kvMode,
          estimatedMemoryGb: est.totalGb,
          estimatedDecodeTokS: estTokS ?? 2,
          whyPick: m.strengths,
          caveats: m.caveats,
        },
      });
    }

    const statusOrderBonus: Record<ModelFitStatus, number> = {
      in_memory: 400,
      tiered_moe_offload: 300,
      tight_quant_needed: 200,
      too_large: 0,
    };
    const sortScore =
      statusOrderBonus[fitStatus] +
      classWeight[m.size_class] +
      rankBonus +
      (fitStatus === "too_large" ? Math.max(-90, memoryHeadroomGb / 4) : 0);

    allEvaluations.push({
      sortScore,
      evalItem: {
        modelId: m.id,
        modelName: m.name,
        vendor: m.vendor,
        sizeClass: m.size_class,
        architecture: m.architecture,
        totalParamsB: m.total_params_b ?? 0,
        activeParamsB: m.active_params_b ?? m.total_params_b ?? 0,
        license: m.license,
        permissiveLicense: m.permissive_license,
        fitStatus,
        evaluatedQuantId: qId,
        evaluatedQuantName: quantObj.name,
        kvCacheMode: kvMode,
        estimatedMemoryGb: est.totalGb,
        memoryHeadroomGb,
        estimatedDecodeTokS: estTokS,
        fallbackQuantId,
        fallbackQuantName,
        fallbackMemoryGb,
        recommendedEngineHint: engineHintForModel(
          m,
          fitStatus,
          ecosystem,
          stackRec.stack.primary_engine,
        ),
        whyPick: m.strengths,
        caveats: m.caveats,
      },
    });
  }

  scoredFitting.sort((a, b) => b.score - a.score);
  const topModelRecommendations = scoredFitting.slice(0, 5).map((s) => s.rec);

  allEvaluations.sort((a, b) => b.sortScore - a.sortScore);
  const modelEvaluations = allEvaluations.map((x) => x.evalItem);

  const fitSummary = {
    inMemory: modelEvaluations.filter((m) => m.fitStatus === "in_memory").length,
    tieredMoe: modelEvaluations.filter((m) => m.fitStatus === "tiered_moe_offload").length,
    tightQuantNeeded: modelEvaluations.filter((m) => m.fitStatus === "tight_quant_needed").length,
    tooLarge: modelEvaluations.filter((m) => m.fitStatus === "too_large").length,
    totalEvaluated: modelEvaluations.length,
  };

  const engineCompatibility = evaluateEngineCompatibility(kb, {
    ecosystem,
    os,
    isBlackwell,
    knownHwId: knownHw?.id,
    workload,
    effectiveFastMemoryGb,
    recommendedPrimaryEngine: stackRec.stack.primary_engine,
  });

  const upgradePaths = kb.upgradePaths.filter((u) =>
    u.applies_to_tiers.includes(rigTier),
  );

  let estimatedBuildCostUsd: { low: number; high: number } | null = null;
  if (knownHw) {
    const low = (knownHw.street_usd_low ?? knownHw.msrp_usd ?? 0) * gpuCount;
    const high = (knownHw.street_usd_high ?? knownHw.msrp_usd ?? low) * gpuCount;
    if (low > 0) {
      const basePc =
        knownHw.category === "discrete_gpu" || knownHw.category === "workstation_gpu"
          ? 750
          : 0;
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
    usableFastMemoryGb: usableFastMem,
    totalPoolWithRamGb,
    estimatedBandwidthGbS: bandwidthGbS,
    platform,
    activeQuantOverride: input.quantId ?? null,
    activeKvCacheMode: kvMode,
    bottlenecks,
    recommendedStack: stackRec.stack,
    topModelRecommendations,
    modelEvaluations,
    fitSummary,
    engineCompatibility,
    upgradePaths,
    estimatedBuildCostUsd,
  };
}

/**
 * Count nvidia-smi CSV GPU rows (`index, name, N MiB`) in linear time.
 * Splits on newlines and commas instead of a backtracking regex.
 */
function countNvidiaSmiCsvGpuRows(text: string): number {
  let count = 0;
  const lines = text.split("\n");
  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1).trim() : rawLine.trim();
    if (!line) continue;

    const firstComma = line.indexOf(",");
    if (firstComma <= 0) continue;

    const indexField = line.slice(0, firstComma).trim();
    if (!isAsciiDigits(indexField)) continue;

    const afterIndex = line.slice(firstComma + 1);
    const secondComma = afterIndex.indexOf(",");
    if (secondComma < 0) continue;

    const nameField = afterIndex.slice(0, secondComma).trim();
    if (!nameField) continue;

    if (isNvidiaSmiMibField(afterIndex.slice(secondComma + 1))) {
      count += 1;
    }
  }
  return count;
}

function isAsciiDigits(value: string): boolean {
  if (!value) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

function isNvidiaSmiMibField(value: string): boolean {
  const field = value.trim();
  if (field.length < 4) return false;

  let i = 0;
  while (i < field.length) {
    const code = field.charCodeAt(i);
    if (code < 48 || code > 57) break;
    i += 1;
  }
  if (i === 0) return false;

  while (i < field.length && (field.charCodeAt(i) === 32 || field.charCodeAt(i) === 9)) {
    i += 1;
  }

  const unit = field.slice(i);
  return unit.length === 3 && unit.toLowerCase() === "mib";
}

/**
 * Parses pasted spec text or shell output from nvidia-smi, rocm-smi, lspci,
 * free -g, macOS system_profiler, or Windows PowerShell into a MachineProfileInput.
 */
export function parseHardwareProbeText(
  kb: KnowledgeBase,
  rawText: string,
): ParsedHardwareProbeResult {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const detected: Partial<MachineProfileInput> = {};
  const notes: string[] = [];

  if (!text) {
    return { detected, notes: ["Paste nvidia-smi, system_profiler, free -h, or a PC spec sheet."] };
  }

  // OS detection
  if (/\b(macos|darwin|apple m\d|mac studio|mac mini|macbook|system_profiler)\b/i.test(text)) {
    detected.os = "macos";
  } else if (/\b(windows|win11|win10|powershell|wmic|get-ciminstance)\b/i.test(text)) {
    detected.os = "windows";
  } else if (/\b(linux|ubuntu|arch|fedora|debian|kernel|rocm|free -g|lspci)\b/i.test(text)) {
    detected.os = "linux";
  }

  // GPU count detection (e.g. "2x RTX 3090", "4 x 5090", or multiple nvidia-smi GPU lines)
  const multMatch = text.match(/\b([2-8])\s*[x×]\s*(?:nvidia|geforce|rtx|radeon|rx|arc|a100|h100|l40)/i);
  if (multMatch) {
    detected.gpuCount = Number(multMatch[1]);
    notes.push(`Detected ${detected.gpuCount}x multi-GPU configuration.`);
  } else {
    const smiRowCount = countNvidiaSmiCsvGpuRows(text);
    if (smiRowCount > 1) {
      detected.gpuCount = Math.min(8, smiRowCount);
      notes.push(`Counted ${detected.gpuCount} GPUs from nvidia-smi rows.`);
    }
  }

  // Canonical hardware matching (most specific patterns first)
  const hwPatterns: Array<{ id: string; regex: RegExp }> = [
    { id: "rtx-pro-6000-blackwell", regex: /rtx\s+pro\s+6000/i },
    { id: "rtx-5090", regex: /rtx\s*5090/i },
    { id: "rtx-5080", regex: /rtx\s*5080/i },
    { id: "rtx-5070-ti", regex: /rtx\s*5070\s*ti/i },
    { id: "rtx-5060-ti-16gb", regex: /rtx\s*5060\s*ti/i },
    { id: "rtx-4090-used", regex: /rtx\s*4090/i },
    { id: "rtx-3090-used", regex: /rtx\s*3090/i },
    { id: "rtx-3060-12gb", regex: /rtx\s*3060\b/i },
    { id: "radeon-ai-pro-r9700", regex: /r9700|radeon\s+ai\s+pro/i },
    { id: "rx-9070-xt", regex: /rx\s*9070\s*xt/i },
    { id: "amd-mi50-32gb", regex: /\bmi50\b|instinct\s+mi50/i },
    { id: "arc-pro-b70", regex: /arc\s*pro\s*b70|\bb70\b/i },
    { id: "dgx-spark-gb10-128gb", regex: /dgx\s*spark|\bgb10\b/i },
    { id: "strix-halo-395-128gb", regex: /strix\s*halo|ryzen\s+ai\s+max\+?\s*395/i },
    { id: "beelink-strix-point-128gb", regex: /beelink.*strix\s*point|strix\s*point.*128/i },
    { id: "mac-studio-m5-ultra-512gb", regex: /m5\s*ultra.*512|512\s*gb.*m5\s*ultra/i },
    { id: "mac-studio-m5-ultra-256gb", regex: /m5\s*ultra/i },
    { id: "macbook-pro-m5-max-128gb", regex: /macbook\s*pro.*m5\s*max|m5\s*max.*macbook/i },
    { id: "mac-studio-m5-max-128gb", regex: /m5\s*max/i },
    { id: "mac-mini-m5-pro-64gb", regex: /m5\s*pro/i },
  ];

  let matchedHw: Hardware | undefined;
  for (const p of hwPatterns) {
    if (p.regex.test(text)) {
      matchedHw = kb.hardware.find((h) => h.id === p.id);
      if (matchedHw) break;
    }
  }

  if (matchedHw) {
    detected.hardwareId = matchedHw.id;
    detected.ecosystem = matchedHw.ecosystem;
    detected.unifiedMemory = matchedHw.category === "unified_desktop";
    if (matchedHw.ecosystem === "metal") detected.os = "macos";
    notes.push(`Matched catalog hardware: ${matchedHw.name} (${matchedHw.memory_gb} GB).`);
  } else {
    // Fallback custom ecosystem & VRAM parsing
    if (/\b(apple|m1|m2|m3|m4|m5|metal)\b/i.test(text)) {
      detected.ecosystem = "metal";
      detected.unifiedMemory = true;
      detected.os = "macos";
    } else if (/\b(amd|radeon|rocm|ryzen\s+ai|strix)\b/i.test(text)) {
      detected.ecosystem = "rocm";
      if (/unified|ryzen\s+ai|strix/i.test(text)) detected.unifiedMemory = true;
    } else if (/\b(intel\s+arc|battlemage|sycl|xpu)\b/i.test(text)) {
      detected.ecosystem = "sycl";
    } else if (/\b(nvidia|geforce|rtx|gtx|cuda|tesla|quadro)\b/i.test(text)) {
      detected.ecosystem = "cuda";
      if (/\b(50\d0|blackwell|gb10|b200)\b/i.test(text)) {
        detected.isBlackwell = true;
      }
    } else if (/\b(cpu[- ]only|no gpu|integrated)\b/i.test(text)) {
      detected.ecosystem = "cpu";
      detected.vramGb = 0;
    }

    // nvidia-smi MiB line (e.g. "24564 MiB" or "16303 MiB")
    const mibMatch = text.match(/\b(\d{4,6})\s*MiB\b/i);
    if (mibMatch) {
      const gb = Math.round(Number(mibMatch[1]) / 1024);
      if (gb >= 2 && gb <= 512) {
        detected.vramGb = gb;
        notes.push(`Parsed ${gb} GB VRAM from MiB output.`);
      }
    } else {
      const vramMatch = text.match(/(\d{1,3})\s*GB\s*(?:VRAM|GDDR\dX?|HBM\dE?|Unified)/i);
      if (vramMatch) {
        detected.vramGb = Number(vramMatch[1]);
        notes.push(`Parsed ${detected.vramGb} GB ${/unified/i.test(vramMatch[0]) ? "unified memory" : "VRAM"}.`);
      }
    }

    // Bandwidth hint (e.g. "896 GB/s")
    const bwMatch = text.match(/(\d{2,4})\s*GB\/s/i);
    if (bwMatch) {
      detected.bandwidthGbS = Number(bwMatch[1]);
      notes.push(`Parsed ${detected.bandwidthGbS} GB/s memory bandwidth.`);
    }
  }

  // Host RAM detection ("64 GB RAM", "96GB DDR5", "Mem: 62", "Memory: 128 GB")
  const ramExplicit =
    text.match(/(\d{2,4})\s*GB\s*(?:DDR[45]|LPDDR5X?|RAM|system\s+memory|host\s+ram)/i) ??
    text.match(/Memory:\s*(\d{2,4})\s*GB/i) ??
    text.match(/Mem:\s*(\d{2,4})(?:\s*Gi|\b)/i);
  if (ramExplicit) {
    const parsedRam = Number(ramExplicit[1]);
    if (parsedRam >= 8 && parsedRam <= 2048) {
      if (detected.unifiedMemory && !matchedHw) {
        detected.vramGb = parsedRam;
      }
      detected.ramGb = parsedRam;
      notes.push(`Parsed ${parsedRam} GB system memory.`);
    }
  }

  // PSU wattage detection ("1000W PSU", "850 W")
  const psuMatch = text.match(/\b(\d{3,4})\s*W\s*(?:PSU|ATX|Gold|Platinum|Titanium|power)/i);
  if (psuMatch) {
    detected.psuWatts = Number(psuMatch[1]);
    notes.push(`Parsed ${detected.psuWatts} W PSU.`);
  }

  // NVMe Gen detection
  if (/\b(gen\s*5|pcie\s*5\.0)\b/i.test(lower)) {
    detected.nvmeGen = 5;
    notes.push("Detected PCIe Gen5 NVMe.");
  } else if (/\b(gen\s*4|pcie\s*4\.0)\b/i.test(lower)) {
    detected.nvmeGen = 4;
  } else if (/\b(gen\s*3|pcie\s*3\.0)\b/i.test(lower)) {
    detected.nvmeGen = 3;
  }

  if (notes.length === 0) {
    notes.push("No known GPU or memory pattern detected — try including GPU name (e.g. RTX 5070 Ti) and RAM size.");
  }

  return { detected, notes };
}
