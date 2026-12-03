import { z } from "zod";

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected ISO date YYYY-MM-DD");

export const EvidenceTierSchema = z.enum([
  "independent",
  "vendor",
  "community",
  "disputed",
]);
export type EvidenceTier = z.infer<typeof EvidenceTierSchema>;

export const SourceSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive().optional(),
  title: z.string().min(1),
  url: z.string().url(),
  publisher: z.string().optional(),
  accessed_at: IsoDateSchema,
});
export type Source = z.infer<typeof SourceSchema>;

export const SourcesFileSchema = z.object({
  sources: z.array(SourceSchema).min(1),
});

export const BenchmarkClaimSchema = z.object({
  metric: z.string().min(1),
  value: z.number(),
  unit: z.string().min(1),
  evidence_tier: EvidenceTierSchema,
  notes: z.string().optional(),
  source_ids: z.array(z.string().min(1)).min(1),
});
export type BenchmarkClaim = z.infer<typeof BenchmarkClaimSchema>;

export const ModelSizeClassSchema = z.enum([
  "tiny",
  "small",
  "workstation",
  "medium",
  "frontier",
]);
export type ModelSizeClass = z.infer<typeof ModelSizeClassSchema>;

export const ModelArchitectureSchema = z.enum([
  "dense",
  "moe",
  "looped_moe",
  "hybrid_linear",
  "ternary",
  "encoder",
]);
export type ModelArchitecture = z.infer<typeof ModelArchitectureSchema>;

export const ModelRoleSchema = z.enum([
  "chat",
  "embedding",
  "reranker",
  "audio",
]);
export type ModelRole = z.infer<typeof ModelRoleSchema>;

export const ModalitySchema = z.enum(["text", "image", "audio", "video"]);
export type Modality = z.infer<typeof ModalitySchema>;

export const KvAttentionTypeSchema = z.enum([
  "full",
  "hybrid_linear",
  "mla",
  "sparse",
  "none",
]);
export type KvAttentionType = z.infer<typeof KvAttentionTypeSchema>;

export const ModelSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    vendor: z.string().min(1),
    role: ModelRoleSchema.default("chat"),
    size_class: ModelSizeClassSchema,
    rank: z.number().int().min(1).max(5).nullable(),
    architecture: ModelArchitectureSchema,
    total_params_b: z.number().positive().nullable(),
    active_params_b: z.number().positive().nullable(),
    effective_params_b: z.number().positive().optional(),
    context_native_k: z.number().positive().nullable(),
    context_extended_k: z.number().positive().nullable().optional(),
    modalities: z.array(ModalitySchema).min(1),
    license: z.string().min(1),
    permissive_license: z.boolean(),
    kv_attention_type: KvAttentionTypeSchema,
    /** Calibrated KV-cache footprint in GB at 32K context with FP16 KV precision */
    kv_gb_per_32k_fp16: z.number().nonnegative(),
    default_recommended_quant: z.string().min(1),
    native_precision: z.string().optional(),
    strengths: z.string().min(1),
    caveats: z.array(z.string()).default([]),
    hardware_fit_summary: z.string().min(1),
    benchmarks: z.array(BenchmarkClaimSchema).default([]),
    observed_at: IsoDateSchema,
    source_ids: z.array(z.string().min(1)).min(1),
  })
  .refine(
    (m) =>
      m.total_params_b === null ||
      m.active_params_b === null ||
      m.active_params_b <= m.total_params_b + 0.01,
    {
      message: "active_params_b cannot exceed total_params_b",
    },
  );
export type Model = z.infer<typeof ModelSchema>;

export const ModelsFileSchema = z.object({
  models: z.array(ModelSchema).min(1),
});

export const EcosystemSchema = z.enum([
  "cuda",
  "cuda_blackwell",
  "rocm",
  "vulkan",
  "metal",
  "sycl",
  "cpu",
]);
export type Ecosystem = z.infer<typeof EcosystemSchema>;

export const QuantFormatSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  layer_type: z.string().min(1),
  effective_bpw: z.number().positive().max(16),
  bpw_range: z.tuple([z.number().positive(), z.number().positive()]),
  bytes_per_param: z.number().positive().max(2.5),
  kld_4bit: z.number().nonnegative().optional(),
  quality_tier: z.enum([
    "near_lossless",
    "leading",
    "very_high",
    "very_good",
    "good",
    "moderate",
    "specialized",
  ]),
  ecosystems: z.array(EcosystemSchema).min(1),
  engines: z.array(z.string().min(1)).min(1),
  best_use_case: z.string().min(1),
  caveats: z.array(z.string()).default([]),
  evidence_tier: EvidenceTierSchema,
  observed_at: IsoDateSchema,
  source_ids: z.array(z.string().min(1)).min(1),
});
export type QuantFormat = z.infer<typeof QuantFormatSchema>;

export const QuantizationFileSchema = z.object({
  quant_formats: z.array(QuantFormatSchema).min(1),
  kv_cache_modes: z.array(
    z.object({
      id: z.enum(["fp16", "fp8", "q8_0", "k8v4", "q4_0", "turbo4", "turbo3"]),
      name: z.string().min(1),
      multiplier_vs_fp16: z.number().positive().max(1),
      recommended_engines: z.array(z.string().min(1)).min(1),
      notes: z.string().min(1),
      evidence_tier: EvidenceTierSchema,
      source_ids: z.array(z.string().min(1)).min(1),
    }),
  ),
});
export type QuantizationFile = z.infer<typeof QuantizationFileSchema>;

export const HardwareBenchmarkSchema = z.object({
  model_name: z.string().min(1),
  engine: z.string().min(1),
  quant: z.string().min(1),
  decode_tok_s: z.number().positive().optional(),
  prefill_seconds_133k: z.number().positive().optional(),
  evidence_tier: EvidenceTierSchema,
  notes: z.string().optional(),
  source_ids: z.array(z.string().min(1)).min(1),
});

export const HardwareSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  vendor: z.enum(["NVIDIA", "AMD", "Intel", "Apple", "Beelink"]),
  category: z.enum([
    "discrete_gpu",
    "workstation_gpu",
    "unified_desktop",
    "legacy_trap",
  ]),
  role_badge: z.string().min(1),
  memory_gb: z.number().positive(),
  memory_type: z.string().min(1),
  bandwidth_gb_s: z.number().positive(),
  measured_bandwidth_gb_s: z.number().positive().optional(),
  fp8_native: z.boolean(),
  fp4_native: z.boolean(),
  tdp_watts: z.number().positive(),
  msrp_usd: z.number().positive().nullable(),
  street_usd_low: z.number().positive().nullable(),
  street_usd_high: z.number().positive().nullable(),
  ecosystem: z.enum(["cuda", "rocm", "sycl", "metal"]),
  software_tier: z.enum(["tier_1", "tier_2", "tier_3", "unsupported"]),
  recommended_psu_watts: z.number().positive().optional(),
  tok_s_14b_q4_est: z.number().positive().optional(),
  reported_benchmarks: z.array(HardwareBenchmarkSchema).default([]),
  verdict: z.string().min(1),
  caveats: z.array(z.string()).default([]),
  observed_at: IsoDateSchema,
  source_ids: z.array(z.string().min(1)).min(1),
});
export type Hardware = z.infer<typeof HardwareSchema>;

export const HardwareFileSchema = z.object({
  hardware: z.array(HardwareSchema).min(1),
});

export const EngineDomainSchema = z.enum([
  "desktop_foundation",
  "tiered_moe",
  "production_serving",
  "platform_native",
  "rust_embedded",
  "compiler",
  "browser",
  "lan_distributed",
  "legacy",
]);

export const EngineSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  domain: EngineDomainSchema,
  license: z.string().min(1),
  niche: z.string().min(1),
  strengths: z.string().min(1),
  hardware_support: z.array(z.string().min(1)).min(1),
  formats_supported: z.array(z.string().min(1)).min(1),
  status: z.enum(["active", "experimental", "maintenance"]),
  launch_template: z.string().optional(),
  caveats: z.array(z.string()).default([]),
  observed_at: IsoDateSchema,
  source_ids: z.array(z.string().min(1)).min(1),
});
export type Engine = z.infer<typeof EngineSchema>;

export const EnginesFileSchema = z.object({
  engines: z.array(EngineSchema).min(1),
  moe_offload_benchmarks: z
    .array(
      z.object({
        engine_id: z.string().min(1),
        label: z.string().min(1),
        decode_tok_s_low: z.number().nonnegative(),
        decode_tok_s_high: z.number().nonnegative(),
        harness_type: z.enum(["controlled_ram", "vendor_ssd", "naive_baseline"]),
        notes: z.string().min(1),
        evidence_tier: EvidenceTierSchema,
        source_ids: z.array(z.string().min(1)).min(1),
      }),
    )
    .default([]),
});
export type EnginesFile = z.infer<typeof EnginesFileSchema>;

export const HardwarePlatformSchema = z.enum([
  "nvidia_blackwell",
  "nvidia_ampere_ada",
  "amd_rdna4_strix",
  "apple_silicon",
  "intel_arc_pro",
  "cpu_browser",
]);
export type HardwarePlatform = z.infer<typeof HardwarePlatformSchema>;

export const WorkloadTypeSchema = z.enum([
  "single_user_quality",
  "giant_moe_streaming",
  "multi_user_agents",
  "quickstart_coding",
]);
export type WorkloadType = z.infer<typeof WorkloadTypeSchema>;

export const StackRuleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  platform: HardwarePlatformSchema,
  workload: WorkloadTypeSchema,
  primary_engine: z.string().min(1),
  alternative_engine: z.string().min(1),
  engine_tags: z.array(z.string().min(1)).min(1),
  quant_recommendation: z.string().min(1),
  kv_cache_recommendation: z.string().min(1),
  quant_tags: z.array(z.string().min(1)).min(1),
  kernel_speculative_path: z.string().min(1),
  kernel_tags: z.array(z.string().min(1)).min(1),
  watch_out: z.string().min(1),
  launch_command: z.string().min(1),
  source_ids: z.array(z.string().min(1)).min(1),
});
export type StackRule = z.infer<typeof StackRuleSchema>;

export const StacksFileSchema = z.object({
  stacks: z.array(StackRuleSchema).min(1),
});

export const RigTierSchema = z.enum([
  "edge_cpu",
  "entry_gpu",
  "workstation_gpu",
  "prosumer_unified",
  "frontier_workstation",
]);
export type RigTier = z.infer<typeof RigTierSchema>;

export const UpgradePathSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  applies_to_tiers: z.array(RigTierSchema).min(1),
  cost_tier: z.enum([
    "free_tuning",
    "under_500",
    "mid_upgrade",
    "platform_jump",
  ]),
  estimated_cost_usd_low: z.number().nonnegative(),
  estimated_cost_usd_high: z.number().nonnegative(),
  what_to_change: z.string().min(1),
  expected_gain: z.string().min(1),
  watch_outs: z.array(z.string()).default([]),
  source_ids: z.array(z.string().min(1)).min(1),
});
export type UpgradePath = z.infer<typeof UpgradePathSchema>;

export const UpgradePathsFileSchema = z.object({
  upgrade_paths: z.array(UpgradePathSchema).min(1),
});

export const CloudBaselineSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  provider: z.string().min(1),
  plan_name: z.string().min(1),
  monthly_usd: z.number().nonnegative(),
  annual_effective_monthly_usd: z.number().nonnegative().optional(),
  flagship_tier_label: z.string().min(1),
  approx_swe_bench_pct: z.number().min(0).max(100),
  context_k: z.number().positive(),
  usage_limits: z.string().min(1),
  privacy_model: z.string().min(1),
  closest_local_rig_tiers: z.array(RigTierSchema).min(1),
  local_advantages: z.array(z.string().min(1)).min(1),
  cloud_advantages: z.array(z.string().min(1)).min(1),
  honest_verdict: z.string().min(1),
  observed_at: IsoDateSchema,
  source_ids: z.array(z.string().min(1)).min(1),
});
export type CloudBaseline = z.infer<typeof CloudBaselineSchema>;

export const CloudBaselinesFileSchema = z.object({
  cloud_baselines: z.array(CloudBaselineSchema).min(1),
});

export const KbMetaSchema = z.object({
  kb_version: z.string().min(1),
  last_updated: IsoDateSchema,
  snapshot_date: IsoDateSchema,
  source_handbook_title: z.string().min(1),
  active_debates: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      summary: z.string().min(1),
      status: z.enum(["active", "monitoring", "resolved"]),
      source_ids: z.array(z.string().min(1)).min(1),
    }),
  ),
  unknown_fields_backlog: z.array(
    z.object({
      entity_type: z.string().min(1),
      entity_id: z.string().min(1),
      missing_field: z.string().min(1),
      note: z.string().min(1),
    }),
  ),
});
export type KbMeta = z.infer<typeof KbMetaSchema>;

export interface KnowledgeBase {
  meta: KbMeta;
  sources: Source[];
  models: Model[];
  quantFormats: QuantFormat[];
  kvCacheModes: QuantizationFile["kv_cache_modes"];
  hardware: Hardware[];
  engines: Engine[];
  moeOffloadBenchmarks: EnginesFile["moe_offload_benchmarks"];
  stacks: StackRule[];
  upgradePaths: UpgradePath[];
  cloudBaselines: CloudBaseline[];
  articles: WikiArticle[];
}

export interface WikiArticle {
  slug: string;
  title: string;
  description: string;
  section: string;
  last_verified: string;
  body: string;
  filePath: string;
}
