import {
  KbSearchIndex,
  auditMachine,
  compareToCloud,
  estimateVram,
  recommendStack,
  type HardwarePlatform,
  type KvCacheModeId,
  type MachineProfileInput,
  type WorkloadType,
} from "@localmaxxing/core/runtime";
import { kb } from "./kb";

export interface WebMcpToolAnnotations {
  readOnlyHint?: boolean;
  consequentialHint?: boolean;
  untrustedContentHint?: boolean;
}

export interface WebMcpToolDefinition {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: WebMcpToolAnnotations;
  readOnlyHint?: boolean;
  execute: (
    args: Record<string, unknown>,
    context?: { signal?: AbortSignal },
  ) => Promise<unknown> | unknown;
}

export interface WebModelContext {
  registerTool: (
    tool: WebMcpToolDefinition,
    options?: { signal?: AbortSignal },
  ) => Promise<void> | void;
  getTools?: () => Promise<Array<{ name: string; description?: string }>> | Array<{ name: string; description?: string }>;
}

export type WebMcpSurface =
  | "document.modelContext"
  | "navigator.modelContext"
  | null;

export interface WebMcpDetectionResult {
  available: boolean;
  surface: WebMcpSurface;
  context: WebModelContext | null;
}

export const GLOBAL_WEBMCP_TOOL_NAMES = [
  "audit_machine",
  "compare_to_cloud",
  "estimate_vram",
  "recommend_stack",
  "query_models",
  "search_kb",
] as const;

export function detectWebMcp(): WebMcpDetectionResult {
  if (typeof document !== "undefined") {
    const docMc = (document as unknown as { modelContext?: WebModelContext })
      .modelContext;
    if (docMc && typeof docMc.registerTool === "function") {
      return {
        available: true,
        surface: "document.modelContext",
        context: docMc,
      };
    }
  }
  if (typeof navigator !== "undefined") {
    const navMc = (navigator as unknown as { modelContext?: WebModelContext })
      .modelContext;
    if (navMc && typeof navMc.registerTool === "function") {
      return {
        available: true,
        surface: "navigator.modelContext",
        context: navMc,
      };
    }
  }
  return { available: false, surface: null, context: null };
}

function asMcpContent(payload: unknown) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export async function registerWebMcpTool(
  tool: WebMcpToolDefinition,
  signal?: AbortSignal,
): Promise<boolean> {
  const { context } = detectWebMcp();
  if (!context) return false;
  try {
    await context.registerTool(tool, signal ? { signal } : undefined);
    return true;
  } catch {
    return false;
  }
}

let globalController: AbortController | null = null;
let globalRegisteredNames: string[] = [];

export function getRegisteredGlobalWebMcpTools(): string[] {
  return [...globalRegisteredNames];
}

export async function registerGlobalLocalMaxxingWebMcpTools(): Promise<{
  available: boolean;
  surface: WebMcpSurface;
  registered: string[];
}> {
  const { available, surface, context } = detectWebMcp();
  if (!available || !context) {
    return { available: false, surface: null, registered: [] };
  }

  if (globalController && !globalController.signal.aborted) {
    return { available: true, surface, registered: [...globalRegisteredNames] };
  }

  globalController = new AbortController();
  const { signal } = globalController;
  const searchIndex = new KbSearchIndex(kb);

  const tools: WebMcpToolDefinition[] = [
    {
      name: "audit_machine",
      title: "Audit Machine / Prospective Build",
      description:
        "Evaluate an existing PC, GPU, or unified-memory workstation against LocalMaxxing's 29 models, 13 quant formats, and 16 engines. Returns capability tier, bottlenecks, fitting models with tok/s, matched stack, and upgrade paths.",
      annotations: { readOnlyHint: true },
      readOnlyHint: true,
      inputSchema: {
        type: "object",
        properties: {
          hardwareId: {
            type: "string",
            description:
              "Optional catalog hardware ID (e.g. 'rtx-5090', 'rtx-3090-used', 'rtx-5070-ti', 'radeon-ai-pro-r9700', 'strix-halo-395-128gb', 'mac-studio-m5-max-128gb').",
          },
          vramGb: { type: "number", description: "GPU VRAM or unified memory pool in GB." },
          ramGb: { type: "number", description: "Host system RAM in GB." },
          gpuCount: { type: "number", description: "Number of identical GPUs (1-8)." },
          bandwidthGbS: { type: "number", description: "Memory bandwidth in GB/s." },
          ecosystem: {
            type: "string",
            enum: ["cuda", "rocm", "sycl", "metal", "cpu"],
          },
          unifiedMemory: { type: "boolean" },
          isBlackwell: { type: "boolean" },
          os: { type: "string", enum: ["linux", "macos", "windows"] },
          nvmeGen: { type: "number", enum: [3, 4, 5] },
          psuWatts: { type: "number" },
          targetContextK: { type: "number", description: "Context window in K tokens (default 32)." },
          workload: {
            type: "string",
            enum: [
              "single_user_quality",
              "giant_moe_streaming",
              "multi_user_agents",
              "quickstart_coding",
            ],
          },
          quantId: { type: "string", description: "Optional quant ID override." },
          kvCacheMode: {
            type: "string",
            enum: ["fp16", "fp8", "q8_0", "k8v4", "q4_0", "turbo4", "turbo3"],
          },
          permissiveLicenseOnly: { type: "boolean" },
          includeFullMatrix: {
            type: "boolean",
            description: "Include all 29 model evaluations and all 16 engine compatibility rows.",
          },
        },
      },
      execute: async (args) => {
        const { includeFullMatrix, ...profile } = args as MachineProfileInput & {
          includeFullMatrix?: boolean;
        };
        const result = auditMachine(kb, profile);
        return asMcpContent({
          kb_version: kb.meta.kb_version,
          audit: includeFullMatrix
            ? result
            : {
                ...result,
                modelEvaluations: undefined,
                engineCompatibility: result.engineCompatibility.filter(
                  (e) => e.fitTier === "recommended" || e.fitTier === "supported",
                ),
              },
        });
      },
    },
    {
      name: "compare_to_cloud",
      title: "Compare Local Rig vs. Cloud Subscription",
      description:
        "Compute upfront cost, power cost, full-local and hybrid (+$20/mo) break-even months, and quality parity against a consumer AI subscription.",
      annotations: { readOnlyHint: true },
      readOnlyHint: true,
      inputSchema: {
        type: "object",
        properties: {
          cloudPlanId: {
            type: "string",
            enum: [
              "claude-pro",
              "claude-max",
              "claude-ultra",
              "chatgpt-plus",
              "chatgpt-pro-200",
              "google-ai-pro",
              "heavy-coding-api",
              "hosted-open-weights-api",
            ],
          },
          hardwareId: { type: "string" },
          vramGb: { type: "number" },
          ramGb: { type: "number" },
          unifiedMemory: { type: "boolean" },
          ecosystem: { type: "string", enum: ["cuda", "rocm", "sycl", "metal", "cpu"] },
          hardwareCostUsd: { type: "number" },
          alreadyOwned: { type: "boolean" },
          activeHoursPerDay: { type: "number" },
        },
        required: ["cloudPlanId"],
      },
      execute: async (args) => {
        const result = compareToCloud(kb, {
          cloudPlanId: String(args.cloudPlanId),
          machine:
            args.hardwareId || args.vramGb !== undefined || args.ramGb !== undefined
              ? (args as MachineProfileInput)
              : undefined,
          hardwareCostUsd:
            typeof args.hardwareCostUsd === "number" ? args.hardwareCostUsd : undefined,
          alreadyOwned: Boolean(args.alreadyOwned),
          activeHoursPerDay:
            typeof args.activeHoursPerDay === "number" ? args.activeHoursPerDay : undefined,
        });
        return asMcpContent({ kb_version: kb.meta.kb_version, comparison: result });
      },
    },
    {
      name: "estimate_vram",
      title: "Estimate Model VRAM & KV Cache",
      description:
        "Calculate weights GB, KV-cache GB (accounting for hybrid-linear/MLA vs full attention), overhead, and hardware tier fit.",
      annotations: { readOnlyHint: true },
      readOnlyHint: true,
      inputSchema: {
        type: "object",
        properties: {
          modelId: { type: "string", description: "Canonical model ID from LocalMaxxing." },
          quantId: { type: "string", description: "Optional quant ID (defaults to model recommendation)." },
          contextK: { type: "number", description: "Context window in K tokens (e.g. 32, 64, 128)." },
          kvCacheMode: {
            type: "string",
            enum: ["fp16", "fp8", "q8_0", "k8v4", "q4_0", "turbo4", "turbo3"],
          },
        },
        required: ["modelId", "contextK"],
      },
      execute: async (args) => {
        const result = estimateVram(kb, {
          modelId: String(args.modelId),
          quantId: typeof args.quantId === "string" ? args.quantId : undefined,
          contextK: Number(args.contextK ?? 32),
          kvCacheMode: (args.kvCacheMode as KvCacheModeId | undefined) ?? "q8_0",
        });
        return asMcpContent(result);
      },
    },
    {
      name: "recommend_stack",
      title: "Recommend Engine & Kernel Stack",
      description:
        "Match hardware platform and workload to the recommended inference engine, quantization, KV cache, watch-outs, and launch command.",
      annotations: { readOnlyHint: true },
      readOnlyHint: true,
      inputSchema: {
        type: "object",
        properties: {
          platform: {
            type: "string",
            enum: [
              "nvidia_blackwell",
              "nvidia_ampere_ada",
              "amd_rdna4_strix",
              "apple_silicon",
              "intel_arc_pro",
              "cpu_browser",
            ],
          },
          workload: {
            type: "string",
            enum: [
              "single_user_quality",
              "giant_moe_streaming",
              "multi_user_agents",
              "quickstart_coding",
            ],
          },
        },
        required: ["platform", "workload"],
      },
      execute: async (args) => {
        const rec = recommendStack(
          kb,
          args.platform as HardwarePlatform,
          args.workload as WorkloadType,
        );
        return asMcpContent(rec);
      },
    },
    {
      name: "query_models",
      title: "Query Open-Weight Model Catalog",
      description:
        "Filter LocalMaxxing's 29 late-2026 open-weight models by size class, license, max total parameters, or architecture.",
      annotations: { readOnlyHint: true },
      readOnlyHint: true,
      inputSchema: {
        type: "object",
        properties: {
          sizeClass: {
            type: "string",
            enum: ["tiny", "small", "workstation", "medium", "frontier"],
          },
          permissiveOnly: { type: "boolean" },
          maxTotalParamsB: { type: "number" },
          architecture: {
            type: "string",
            enum: ["dense", "moe", "looped_moe", "hybrid_linear", "ternary", "encoder"],
          },
        },
      },
      execute: async (args) => {
        const filtered = kb.models.filter((m) => {
          if (args.sizeClass && m.size_class !== args.sizeClass) return false;
          if (args.permissiveOnly && !m.permissive_license) return false;
          if (
            typeof args.maxTotalParamsB === "number" &&
            (m.total_params_b ?? Infinity) > args.maxTotalParamsB
          ) {
            return false;
          }
          if (args.architecture && m.architecture !== args.architecture) return false;
          return true;
        });
        return asMcpContent({
          count: filtered.length,
          models: filtered.map((m) => ({
            id: m.id,
            name: m.name,
            vendor: m.vendor,
            size_class: m.size_class,
            architecture: m.architecture,
            total_params_b: m.total_params_b,
            active_params_b: m.active_params_b,
            license: m.license,
            default_recommended_quant: m.default_recommended_quant,
            hardware_fit_summary: m.hardware_fit_summary,
          })),
        });
      },
    },
    {
      name: "search_kb",
      title: "Search LocalMaxxing Knowledge Base",
      description:
        "BM25 search across all LocalMaxxing wiki pages, models, hardware, quantization formats, engines, and cloud baselines.",
      annotations: { readOnlyHint: true },
      readOnlyHint: true,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query text." },
          limit: { type: "number", description: "Max results (default 8)." },
        },
        required: ["query"],
      },
      execute: async (args) => {
        const hits = searchIndex.search(String(args.query ?? ""), {
          limit: typeof args.limit === "number" ? args.limit : 8,
        });
        return asMcpContent({ count: hits.length, hits });
      },
    },
  ];

  const registered: string[] = [];
  for (const tool of tools) {
    try {
      await context.registerTool(tool, { signal });
      registered.push(tool.name);
    } catch {
      // Skip duplicate or rejected tool registration without breaking page rendering
    }
  }
  globalRegisteredNames = registered;
  return { available: true, surface, registered };
}
