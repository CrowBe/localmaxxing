import type { KnowledgeBase, Model, QuantFormat } from "./schema.js";

export type KvCacheModeId =
  | "fp16"
  | "fp8"
  | "q8_0"
  | "k8v4"
  | "q4_0"
  | "turbo4"
  | "turbo3";

export interface VramEstimateInput {
  modelId: string;
  quantId?: string;
  contextK: number;
  kvCacheMode?: KvCacheModeId;
  overheadGb?: number;
}

export interface VramEstimateResult {
  modelId: string;
  modelName: string;
  totalParamsB: number;
  activeParamsB: number;
  quantId: string;
  quantName: string;
  effectiveBpw: number;
  contextK: number;
  kvCacheMode: KvCacheModeId;
  weightsGb: number;
  kvCacheGb: number;
  overheadGb: number;
  totalGb: number;
  fitsMemoryTiers: number[];
  fitVerdict: string;
  notes: string[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

const STANDARD_TIERS_GB = [8, 12, 16, 24, 32, 48, 64, 96, 128, 256, 512];

export function calculateVramForModel(
  model: Model,
  quant: QuantFormat,
  kvMultiplier: number,
  kvCacheMode: KvCacheModeId,
  contextK: number,
  overheadGbOverride?: number,
): VramEstimateResult {
  const totalParamsB = model.total_params_b ?? 300;
  const activeParamsB = model.active_params_b ?? totalParamsB;

  const weightsGb = totalParamsB * quant.bytes_per_param;
  const kvCacheGb = model.kv_gb_per_32k_fp16 * (contextK / 32) * kvMultiplier;
  const defaultOverhead =
    totalParamsB >= 200 ? 3.5 : totalParamsB >= 100 ? 2.5 : 1.2;
  const overheadGb = overheadGbOverride ?? defaultOverhead;
  const totalGb = weightsGb + kvCacheGb + overheadGb;

  const fitsMemoryTiers = STANDARD_TIERS_GB.filter((tier) => totalGb <= tier * 0.94);

  let fitVerdict: string;
  if (totalGb <= 7.5) {
    fitVerdict = "Fits 8 GB laptop / edge device or any discrete GPU";
  } else if (totalGb <= 11.4) {
    fitVerdict = "Fits 12 GB GPU (RTX 3060 12 GB) or 16 GB unified memory";
  } else if (totalGb <= 15.2) {
    fitVerdict = "Fits 16 GB GPU (RTX 5060 Ti / 5070 Ti / RX 9070 XT) or 24 GB Mac";
  } else if (totalGb <= 22.8) {
    fitVerdict = "Fits 24 GB GPU (RTX 3090 / 4090) or 32-36 GB Mac";
  } else if (totalGb <= 30.5) {
    fitVerdict = "Fits 32 GB GPU (RTX 5090 / Radeon R9700 / Arc Pro B70) or 48 GB Mac";
  } else if (totalGb <= 60) {
    fitVerdict = "Fits 64 GB Mac mini M5 Pro, dual 32 GB GPUs, or 64 GB+ unified memory";
  } else if (totalGb <= 90) {
    fitVerdict = "Fits 96 GB RTX PRO 6000 or 128 GB unified desktop (Strix Halo / M5 Max / DGX Spark)";
  } else if (totalGb <= 120) {
    fitVerdict = "Fits 128 GB unified desktop (Strix Halo 395 / Mac Studio M5 Max / DGX Spark) or tiered VRAM+RAM MoE offload";
  } else if (totalGb <= 240) {
    fitVerdict = "Fits 256 GB Mac Studio M5 Ultra or tiered GPU+RAM+NVMe MoE streaming";
  } else if (totalGb <= 480) {
    fitVerdict = "Fits 512 GB Mac Studio M5 Ultra or multi-GPU/EPYC server + NVMe streaming";
  } else {
    fitVerdict = "Exceeds single-box desktop memory; requires multi-node cluster or aggressive NVMe streaming";
  }

  const notes: string[] = [];
  if (model.kv_attention_type === "none") {
    notes.push(
      "Non-autoregressive encoder/embedding model — no growing KV cache across generation tokens; memory footprint is weights plus batch activation overhead.",
    );
  } else if (model.kv_attention_type === "hybrid_linear") {
    notes.push(
      "Hybrid linear-attention architecture significantly reduces KV-cache growth at long contexts compared to standard full-attention transformers.",
    );
  } else if (model.kv_attention_type === "mla") {
    notes.push(
      "Multi-Head Latent Attention (MLA) compresses KV cache substantially; avoid high Tensor Parallelism without NVLink (use DP+EP instead).",
    );
  }
  if (model.kv_attention_type !== "none" && contextK > 32 && kvCacheMode === "fp16") {
    notes.push(
      "Context exceeds 32K with FP16 KV cache — switching to K8V4 or FP8 KV cuts KV RAM by 50-62.5% with negligible quality loss.",
    );
  }
  if (model.total_params_b === null) {
    notes.push(
      "Exact parameter count was undisclosed in reviewed model cards; estimate uses a conservative placeholder.",
    );
  }

  return {
    modelId: model.id,
    modelName: model.name,
    totalParamsB,
    activeParamsB,
    quantId: quant.id,
    quantName: quant.name,
    effectiveBpw: quant.effective_bpw,
    contextK,
    kvCacheMode,
    weightsGb: round1(weightsGb),
    kvCacheGb: round1(kvCacheGb),
    overheadGb: round1(overheadGb),
    totalGb: round1(totalGb),
    fitsMemoryTiers,
    fitVerdict,
    notes,
  };
}

export function estimateVram(
  kb: KnowledgeBase,
  input: VramEstimateInput,
): VramEstimateResult {
  const model = kb.models.find((m) => m.id === input.modelId);
  if (!model) {
    throw new Error(`Unknown modelId: "${input.modelId}"`);
  }

  const quantId = input.quantId ?? model.default_recommended_quant;
  const quant = kb.quantFormats.find((q) => q.id === quantId);
  if (!quant) {
    throw new Error(`Unknown quantId: "${quantId}"`);
  }

  const kvCacheMode: KvCacheModeId = input.kvCacheMode ?? "q8_0";
  const kvModeObj = kb.kvCacheModes.find((k) => k.id === kvCacheMode);
  if (!kvModeObj) {
    throw new Error(`Unknown kvCacheMode: "${kvCacheMode}"`);
  }

  return calculateVramForModel(
    model,
    quant,
    kvModeObj.multiplier_vs_fp16,
    kvCacheMode,
    input.contextK,
    input.overheadGb,
  );
}
