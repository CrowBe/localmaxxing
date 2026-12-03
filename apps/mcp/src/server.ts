import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  KbSearchIndex,
  auditMachine,
  compareToCloud,
  estimateVram,
  recommendStack,
  type KnowledgeBase,
} from "@localmaxxing/core/runtime";
import { z } from "zod";

function formatJsonText(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

function resolveSources(kb: KnowledgeBase, ids: string[]) {
  const map = new Map(kb.sources.map((s) => [s.id, s]));
  return ids
    .map((id) => map.get(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({ id: s.id, title: s.title, url: s.url }));
}

export function createLocalMaxxingMcpServer(kb: KnowledgeBase): McpServer {
  const searchIndex = new KbSearchIndex(kb);

  const server = new McpServer({
    name: "localmaxxing",
    version: kb.meta.kb_version,
  });

  // ================= RESOURCES =================

  server.registerResource(
    "kb-status",
    "kb://status",
    {
      title: "LocalMaxxing KB Status & Freshness",
      description:
        "Dataset version, last updated date, entity counts, active community debates, and open verification items.",
      mimeType: "application/json",
    },
    async () => ({
      contents: [
        {
          uri: "kb://status",
          mimeType: "application/json",
          text: formatJsonText({
            kb_version: kb.meta.kb_version,
            last_updated: kb.meta.last_updated,
            counts: {
              models: kb.models.length,
              quant_formats: kb.quantFormats.length,
              kv_cache_modes: kb.kvCacheModes.length,
              hardware: kb.hardware.length,
              engines: kb.engines.length,
              stacks: kb.stacks.length,
              upgrade_paths: kb.upgradePaths.length,
              cloud_baselines: kb.cloudBaselines.length,
              articles: kb.articles.length,
              sources: kb.sources.length,
            },
            active_debates: kb.meta.active_debates,
            unknown_fields_backlog: kb.meta.unknown_fields_backlog,
          }),
        },
      ],
    }),
  );

  server.registerResource(
    "kb-changelog",
    "kb://changelog/latest",
    {
      title: "LocalMaxxing Latest Changelog",
      description: "Recent knowledge base releases and tracked updates.",
      mimeType: "text/markdown",
    },
    async () => {
      const changelog = kb.articles.find((a) => a.slug === "changelog");
      return {
        contents: [
          {
            uri: "kb://changelog/latest",
            mimeType: "text/markdown",
            text: changelog?.body ?? "No changelog available.",
          },
        ],
      };
    },
  );

  server.registerResource(
    "kb-page",
    new ResourceTemplate("kb://page/{slug}", {
      list: async () => ({
        resources: kb.articles.map((a) => ({
          uri: `kb://page/${a.slug}`,
          name: a.title,
          description: a.description,
          mimeType: "text/markdown",
        })),
      }),
    }),
    {
      title: "LocalMaxxing Wiki Article",
      description: "Clean Markdown content of any LocalMaxxing wiki page.",
      mimeType: "text/markdown",
    },
    async (uri, variables) => {
      const slug = String(variables.slug ?? "");
      const article = kb.articles.find((a) => a.slug === slug);
      if (!article) {
        throw new Error(`Wiki page not found: "${slug}"`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: `---\ntitle: ${article.title}\nslug: ${article.slug}\nlast_verified: ${article.last_verified}\n---\n\n${article.body}`,
          },
        ],
      };
    },
  );

  server.registerResource(
    "kb-entity",
    new ResourceTemplate("kb://entity/{type}/{id}", {
      list: async () => ({
        resources: [
          ...kb.models.map((m) => ({
            uri: `kb://entity/model/${m.id}`,
            name: m.name,
            description: `${m.vendor} (${m.size_class})`,
            mimeType: "application/json",
          })),
          ...kb.hardware.map((h) => ({
            uri: `kb://entity/hardware/${h.id}`,
            name: h.name,
            description: `${h.memory_gb} GB ${h.memory_type} (${h.role_badge})`,
            mimeType: "application/json",
          })),
        ],
      }),
    }),
    {
      title: "LocalMaxxing Structured Entity",
      description:
        "Canonical JSON record for a model, hardware, quant, engine, cloud_baseline, or upgrade_path.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      const type = String(variables.type ?? "");
      const id = String(variables.id ?? "");
      const lookup: Record<string, unknown> = {
        model: kb.models.find((x) => x.id === id),
        hardware: kb.hardware.find((x) => x.id === id),
        quant: kb.quantFormats.find((x) => x.id === id),
        engine: kb.engines.find((x) => x.id === id),
        cloud_baseline: kb.cloudBaselines.find((x) => x.id === id),
        upgrade_path: kb.upgradePaths.find((x) => x.id === id),
      };
      const entity = lookup[type];
      if (!entity) {
        throw new Error(`Entity not found: ${type}/${id}`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: formatJsonText(entity),
          },
        ],
      };
    },
  );

  // ================= TOOLS =================

  server.registerTool(
    "audit_machine",
    {
      title: "Audit Machine / Prospective Build",
      description:
        "Evaluate an existing computer or prospective purchase for local AI inference. Returns capability tier, physical/software bottlenecks, top fitting models with estimated tok/s, matched engine/quant/kernel stack + launch command, and ranked upgrade paths.",
      inputSchema: {
        hardwareId: z
          .string()
          .optional()
          .describe(
            "Optional canonical hardware ID (e.g. 'rtx-5070-ti', 'rtx-5090', 'rtx-3090-used', 'radeon-ai-pro-r9700', 'strix-halo-395-128gb', 'mac-studio-m5-max-128gb', 'dgx-spark-gb10-128gb').",
          ),
        label: z.string().optional().describe("Custom machine description."),
        vramGb: z
          .number()
          .nonnegative()
          .optional()
          .describe("GPU VRAM (or unified memory pool if unifiedMemory=true) in GB."),
        ramGb: z
          .number()
          .positive()
          .optional()
          .describe("Host system RAM in GB."),
        unifiedMemory: z
          .boolean()
          .optional()
          .describe("True for Apple Silicon, AMD Strix Halo, or NVIDIA DGX Spark."),
        bandwidthGbS: z
          .number()
          .positive()
          .optional()
          .describe("Memory bandwidth in GB/s."),
        ecosystem: z
          .enum(["cuda", "rocm", "sycl", "metal", "cpu"])
          .optional(),
        isBlackwell: z
          .boolean()
          .optional()
          .describe("True for NVIDIA RTX 50xx / RTX PRO Blackwell / DGX Spark."),
        nvmeGen: z.union([z.literal(3), z.literal(4), z.literal(5)]).optional(),
        psuWatts: z.number().positive().optional(),
        os: z.enum(["linux", "macos", "windows"]).optional(),
        gpuCount: z.number().int().min(1).max(8).optional(),
        targetContextK: z.number().positive().optional(),
        workload: z
          .enum([
            "single_user_quality",
            "giant_moe_streaming",
            "multi_user_agents",
            "quickstart_coding",
          ])
          .optional(),
        permissiveLicenseOnly: z.boolean().optional(),
        quantId: z
          .string()
          .optional()
          .describe(
            "Optional quantization format ID override (e.g. 'gguf-q4-k-m', 'gsq-rco-iq3-s', 'nvfp4', 'mlx-dwq-4bit', 'fp8'). Auto-selected if omitted.",
          ),
        kvCacheMode: z
          .enum(["fp16", "fp8", "q8_0", "k8v4", "q4_0", "turbo4", "turbo3"])
          .optional()
          .describe("Optional KV-cache quantization override. Auto-selected if omitted."),
        includeFullMatrix: z
          .boolean()
          .optional()
          .describe(
            "When true, includes the complete 29-model compatibility matrix (in-memory, tiered MoE, tight quant fallback, too large) and all 16 engine compatibility evaluations.",
          ),
      },
    },
    async (args) => {
      const { includeFullMatrix, ...profileArgs } = args;
      const result = auditMachine(kb, profileArgs);
      const compactAudit = includeFullMatrix
        ? result
        : {
            ...result,
            modelEvaluations: undefined,
            engineCompatibility: result.engineCompatibility.filter(
              (e) => e.fitTier === "recommended" || e.fitTier === "supported",
            ),
          };
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              kb_version: kb.meta.kb_version,
              last_updated: kb.meta.last_updated,
              audit: compactAudit,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "compare_to_cloud",
    {
      title: "Compare Local Rig vs. Cloud Subscription",
      description:
        "Compare buying or using a local AI machine against a cloud subscription (Claude Pro/Max/Ultra, ChatGPT Plus/Pro 200, Google AI Pro, Heavy Coding Agent API). Computes upfront cost, electricity, full-local and hybrid (+$20/mo) break-even months, quality parity, and honest trade-offs.",
      inputSchema: {
        cloudPlanId: z
          .enum([
            "claude-pro",
            "claude-max",
            "claude-ultra",
            "chatgpt-plus",
            "chatgpt-pro-200",
            "google-ai-pro",
            "heavy-coding-api",
            "hosted-open-weights-api",
          ])
          .describe("Target cloud subscription plan ID."),
        hardwareId: z
          .string()
          .optional()
          .describe("Optional canonical hardware ID to evaluate."),
        vramGb: z.number().nonnegative().optional(),
        ramGb: z.number().positive().optional(),
        unifiedMemory: z.boolean().optional(),
        ecosystem: z
          .enum(["cuda", "rocm", "sycl", "metal", "cpu"])
          .optional(),
        hardwareCostUsd: z
          .number()
          .nonnegative()
          .optional()
          .describe("Explicit upfront hardware budget/cost in USD."),
        alreadyOwned: z
          .boolean()
          .optional()
          .describe("Set true if you already own this machine ($0 upfront)."),
        activeHoursPerDay: z.number().positive().max(24).optional(),
        kwhRateUsd: z.number().positive().optional(),
      },
    },
    async (args) => {
      const machine =
        args.hardwareId || args.vramGb !== undefined || args.ramGb !== undefined
          ? {
              hardwareId: args.hardwareId,
              vramGb: args.vramGb,
              ramGb: args.ramGb,
              unifiedMemory: args.unifiedMemory,
              ecosystem: args.ecosystem,
            }
          : undefined;
      const result = compareToCloud(kb, {
        cloudPlanId: args.cloudPlanId,
        machine,
        hardwareCostUsd: args.hardwareCostUsd,
        alreadyOwned: args.alreadyOwned,
        activeHoursPerDay: args.activeHoursPerDay,
        kwhRateUsd: args.kwhRateUsd,
      });
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              kb_version: kb.meta.kb_version,
              last_updated: kb.meta.last_updated,
              comparison: result,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "estimate_vram",
    {
      title: "Estimate VRAM & KV-Cache Footprint",
      description:
        "Calculate exact weights GB, KV-cache GB (accounting for hybrid-linear & MLA attention), runtime overhead, total GB, and hardware fit verdict for a model + quantization + context length.",
      inputSchema: {
        modelId: z.string().describe("Model ID (e.g. 'qwen3-8-27b', 'inkling-2-mini', 'qwen3-8-flash-next')."),
        quantId: z
          .string()
          .optional()
          .describe("Quant ID (e.g. 'gsq-rco-iq3-s', 'unsloth-ud-q4-k-xl', 'exl3-4bpw', 'nvfp4', 'mxfp4', 'mlx-dwq-4bit')."),
        contextK: z
          .number()
          .positive()
          .max(1024)
          .default(32)
          .describe("Context length in thousands of tokens (e.g. 32, 64, 128)."),
        kvCacheMode: z
          .enum(["fp16", "fp8", "q8_0", "k8v4", "q4_0", "turbo4", "turbo3"])
          .optional()
          .describe("KV-cache precision mode (default 'q8_0')."),
      },
    },
    async (args) => {
      const est = estimateVram(kb, args);
      return {
        content: [{ type: "text", text: formatJsonText(est) }],
      };
    },
  );

  server.registerTool(
    "recommend_stack",
    {
      title: "Recommend Inference Engine, Quant & Kernel Stack",
      description:
        "Select the optimal late-2026 inference engine, quantization format, KV cache, kernel/speculative decoding path, watch-outs, and launch command for a hardware platform and workload.",
      inputSchema: {
        platform: z.enum([
          "nvidia_blackwell",
          "nvidia_ampere_ada",
          "amd_rdna4_strix",
          "apple_silicon",
          "intel_arc_pro",
          "cpu_browser",
        ]),
        workload: z.enum([
          "single_user_quality",
          "giant_moe_streaming",
          "multi_user_agents",
          "quickstart_coding",
        ]),
      },
    },
    async (args) => {
      const rec = recommendStack(kb, args.platform, args.workload);
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              ...rec,
              sources: resolveSources(kb, rec.stack.source_ids),
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "query_models",
    {
      title: "Filter Open-Weight Models",
      description:
        "Query the structured late-2026 open-weight model catalog by memory tier, license, parameter ceiling, modality, architecture, or context length.",
      inputSchema: {
        sizeClass: z
          .enum(["tiny", "small", "workstation", "medium", "frontier"])
          .optional(),
        permissiveOnly: z.boolean().optional(),
        maxTotalParamsB: z.number().positive().optional(),
        modality: z.enum(["text", "image", "audio", "video"]).optional(),
        architecture: z
          .enum(["dense", "moe", "looped_moe", "hybrid_linear", "ternary", "encoder"])
          .optional(),
        minContextK: z.number().positive().optional(),
      },
    },
    async (args) => {
      const matches = kb.models.filter((m) => {
        if (args.sizeClass && m.size_class !== args.sizeClass) return false;
        if (args.permissiveOnly && !m.permissive_license) return false;
        if (
          args.maxTotalParamsB !== undefined &&
          (m.total_params_b === null || m.total_params_b > args.maxTotalParamsB)
        ) {
          return false;
        }
        if (args.modality && !m.modalities.includes(args.modality)) return false;
        if (args.architecture && m.architecture !== args.architecture) return false;
        if (
          args.minContextK !== undefined &&
          (m.context_native_k === null || m.context_native_k < args.minContextK)
        ) {
          return false;
        }
        return true;
      });
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              count: matches.length,
              last_updated: kb.meta.last_updated,
              models: matches,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "query_hardware",
    {
      title: "Filter Local AI Hardware (GPUs & Unified Desktops)",
      description:
        "Filter discrete GPUs, workstation GPUs, and 64-512 GB unified-memory AI desktops by memory capacity, street price, ecosystem, and native FP8/FP4 support.",
      inputSchema: {
        category: z
          .enum([
            "discrete_gpu",
            "workstation_gpu",
            "unified_desktop",
            "legacy_trap",
          ])
          .optional(),
        ecosystem: z.enum(["cuda", "rocm", "sycl", "metal"]).optional(),
        minMemoryGb: z.number().positive().optional(),
        maxStreetUsd: z.number().positive().optional(),
        fp8Only: z.boolean().optional(),
        fp4Only: z.boolean().optional(),
      },
    },
    async (args) => {
      const matches = kb.hardware.filter((h) => {
        if (args.category && h.category !== args.category) return false;
        if (args.ecosystem && h.ecosystem !== args.ecosystem) return false;
        if (args.minMemoryGb !== undefined && h.memory_gb < args.minMemoryGb) {
          return false;
        }
        if (args.maxStreetUsd !== undefined) {
          const price = h.street_usd_low ?? h.msrp_usd;
          if (price === null || price > args.maxStreetUsd) return false;
        }
        if (args.fp8Only && !h.fp8_native) return false;
        if (args.fp4Only && !h.fp4_native) return false;
        return true;
      });
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              count: matches.length,
              last_updated: kb.meta.last_updated,
              hardware: matches,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "compare_entities",
    {
      title: "Side-by-Side Entity Comparison",
      description:
        "Compare 2 to 4 models, hardware targets, quantization formats, engines, or cloud plans side-by-side with explicit evidence tiers and caveats.",
      inputSchema: {
        type: z.enum([
          "model",
          "hardware",
          "quant",
          "engine",
          "cloud_baseline",
        ]),
        ids: z.array(z.string().min(1)).min(2).max(4),
      },
    },
    async (args) => {
      const collections = {
        model: kb.models,
        hardware: kb.hardware,
        quant: kb.quantFormats,
        engine: kb.engines,
        cloud_baseline: kb.cloudBaselines,
      };
      const items = collections[args.type] as Array<{ id: string }>;
      const found = args.ids.map((id) => {
        const match = items.find((item) => item.id === id);
        if (!match) {
          throw new Error(`Unknown ${args.type} id: "${id}"`);
        }
        return match;
      });
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              type: args.type,
              last_updated: kb.meta.last_updated,
              items: found,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "search_kb",
    {
      title: "Search LocalMaxxing Knowledge Base",
      description:
        "Full-text BM25 search across all wiki articles, models, hardware, quantization formats, engines, upgrade paths, and cloud baselines.",
      inputSchema: {
        query: z.string().min(1),
        type: z
          .enum([
            "article",
            "model",
            "hardware",
            "quant",
            "engine",
            "cloud_baseline",
            "upgrade_path",
          ])
          .optional(),
        section: z.string().optional(),
        limit: z.number().int().min(1).max(25).optional(),
      },
    },
    async (args) => {
      const hits = searchIndex.search(args.query, {
        type: args.type,
        section: args.section,
        limit: args.limit ?? 8,
      });
      return {
        content: [
          {
            type: "text",
            text: formatJsonText({
              query: args.query,
              count: hits.length,
              hits,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_article",
    {
      title: "Read Wiki Article",
      description:
        "Read a LocalMaxxing wiki page in clean Markdown. Optionally pass sectionHeading to retrieve only a specific H2/H3 section.",
      inputSchema: {
        slug: z
          .string()
          .describe(
            "Article slug: 'overview', 'models', 'quantization', 'hardware', 'engines', 'playbooks', 'cloud-vs-local', 'glossary', or 'changelog'.",
          ),
        sectionHeading: z.string().optional(),
      },
    },
    async (args) => {
      const article = kb.articles.find((a) => a.slug === args.slug);
      if (!article) {
        const available = kb.articles.map((a) => a.slug).join(", ");
        throw new Error(
          `Unknown article slug "${args.slug}". Available: ${available}`,
        );
      }

      let body = article.body;
      if (args.sectionHeading) {
        const needle = args.sectionHeading.toLowerCase();
        const lines = article.body.split("\n");
        const startIdx = lines.findIndex(
          (l) => /^#{2,3}\s+/.test(l) && l.toLowerCase().includes(needle),
        );
        if (startIdx >= 0) {
          const level = lines[startIdx]!.match(/^(#{2,3})/)?.[1]?.length ?? 2;
          let endIdx = lines.length;
          for (let i = startIdx + 1; i < lines.length; i++) {
            const m = lines[i]!.match(/^(#{1,3})\s+/);
            if (m && m[1]!.length <= level) {
              endIdx = i;
              break;
            }
          }
          body = lines.slice(startIdx, endIdx).join("\n").trim();
        }
      }

      return {
        content: [
          {
            type: "text",
            text: `# ${article.title}\n_Last verified: ${article.last_verified}_\n\n${body}`,
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_kb_status",
    {
      title: "Get KB Freshness, Debates & Gaps",
      description:
        "Inspect dataset version, last_updated date, active community debates, and unknown model-card fields to calibrate answer confidence.",
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: "text",
          text: formatJsonText({
            kb_version: kb.meta.kb_version,
            last_updated: kb.meta.last_updated,
            source_handbook_title: kb.meta.source_handbook_title,
            active_debates: kb.meta.active_debates,
            unknown_fields_backlog: kb.meta.unknown_fields_backlog,
          }),
        },
      ],
    }),
  );

  // ================= PROMPTS =================

  server.registerPrompt(
    "inspect-this-machine",
    {
      title: "Inspect This Machine & Audit for Local AI",
      description:
        "Inspect the current machine's GPU, VRAM, RAM, CPU, and NVMe storage using read-only OS commands, then run LocalMaxxing audit_machine and compare_to_cloud.",
      argsSchema: {
        target_cloud_plan: z
          .string()
          .optional()
          .describe("Optional cloud plan to benchmark against (e.g. 'claude-max', 'claude-pro')."),
      },
    },
    async (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Please inspect the hardware of the machine I am currently sitting on using read-only commands appropriate for my OS:",
              "- Linux: `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader` (or `rocm-smi` / `lspci | grep -i vga`), `free -h`, `lscpu | grep -E 'Model name|Flags'`, `lsblk -d -o NAME,MODEL,TRAN`",
              "- macOS: `system_profiler SPHardwareDataType SPDisplaysDataType`",
              "- Windows: `nvidia-smi`, `Get-CimInstance Win32_ComputerSystem`, `Get-CimInstance Win32_VideoController`",
              "",
              "Then call the LocalMaxxing `audit_machine` tool with the detected specs (matching a canonical `hardwareId` if applicable) and call `compare_to_cloud` with `alreadyOwned: true`" +
                (args.target_cloud_plan
                  ? ` targeting '${args.target_cloud_plan}'.`
                  : " targeting 'claude-max'."),
              "",
              "Present a concise LocalMaxxing report covering: (1) Capability Tier & Bottlenecks, (2) Top 3 Models + Exact Quants + Expected tok/s, (3) Optimal Engine + Copy-Paste Launch Command, (4) Ranked Upgrade Paths, and (5) Honest Cloud Subscription Comparison.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "plan-ai-build",
    {
      title: "Plan a Local AI Hardware Purchase vs. Cloud Spend",
      description:
        "Given a hardware budget and target workload or cloud subscription, build a complete local AI purchase & software plan.",
      argsSchema: {
        budget_usd: z.string().describe("Target budget in USD (e.g. '2000' or '4000')."),
        replacing_plan: z
          .string()
          .optional()
          .describe("Cloud subscription to compare against (e.g. 'claude-max', 'claude-ultra')."),
      },
    },
    async (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `I have a budget of $${args.budget_usd} USD to buy or build a local AI machine${args.replacing_plan ? ` as an alternative to ${args.replacing_plan}` : ""}. Use LocalMaxxing's \`query_hardware\`, \`audit_machine\`, \`estimate_vram\`, and \`compare_to_cloud\` tools to recommend the top 2 hardware options at current late-2026 street prices, flag any PSU/PCIe/ROCm/SM120 traps, list the best models + expected tok/s, and give an honest break-even & hybrid-cloud verdict.`,
          },
        },
      ],
    }),
  );

  return server;
}
