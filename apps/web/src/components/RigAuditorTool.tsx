import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  auditMachine,
  compareToCloud,
  parseHardwareProbeText,
  type EngineFitTier,
  type KvCacheModeId,
  type MachineProfileInput,
  type ModelFitStatus,
  type ModelSizeClass,
  type WorkloadType,
} from "@localmaxxing/core/runtime";
import { kb } from "../lib/kb";
import { registerWebMcpTool } from "../lib/webmcp";
import CopyCommandBox from "./CopyCommandBox";
import SegmentedTabs from "./SegmentedTabs";

type WorkbenchMode = "models" | "engines" | "cloud";
type FitFilter = "fitting" | "in_memory" | "tiered_moe_offload" | "tight_quant_needed" | "too_large" | "all";

const PROBE_COMMANDS = {
  linux:
    'nvidia-smi --query-gpu=index,name,memory.total --format=csv,noheader 2>/dev/null || lspci | grep -iE "vga|3d|display"; free -g | grep Mem',
  macos: 'system_profiler SPHardwareDataType | grep -E "Chip|Memory"',
  windows:
    'nvidia-smi --query-gpu=index,name,memory.total --format=csv,noheader 2>$null; (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB',
};

function webMcpAttr(attrs: Record<string, string>): Record<string, string> {
  return attrs;
}

const FIT_BADGE: Record<ModelFitStatus, { label: string; cls: string }> = {
  in_memory: { label: "In-Memory", cls: "lm-status-ok" },
  tiered_moe_offload: { label: "Tiered MoE", cls: "lm-status-info" },
  tight_quant_needed: { label: "Tight Quant", cls: "lm-status-warn" },
  too_large: { label: "Won't Fit", cls: "lm-status-err" },
};

const ENGINE_BADGE: Record<EngineFitTier, { label: string; cls: string }> = {
  recommended: { label: "Recommended", cls: "lm-status-ok" },
  supported: { label: "Supported", cls: "lm-status-info" },
  caveat: { label: "Caveat", cls: "lm-status-warn" },
  unsupported: { label: "Unsupported", cls: "lm-status-err" },
};

export default function RigAuditorTool() {
  const uid = useId();
  const [mode, setMode] = useState<WorkbenchMode>("models");
  const [presetId, setPresetId] = useState<string>("strix-halo-395-128gb");
  const [workload, setWorkload] = useState<WorkloadType>("single_user_quality");
  const [targetContextK, setTargetContextK] = useState<number>(32);
  const [permissiveOnly, setPermissiveOnly] = useState<boolean>(false);
  const [os, setOs] = useState<"linux" | "macos" | "windows">("linux");
  const [gpuCount, setGpuCount] = useState<number>(1);
  const [ramGb, setRamGb] = useState<number>(64);
  const [nvmeGen, setNvmeGen] = useState<3 | 4 | 5>(4);
  const [psuWatts, setPsuWatts] = useState<string>("");
  const [quantOverride, setQuantOverride] = useState<string>("");
  const [kvOverride, setKvOverride] = useState<string>("");

  const [customLabel, setCustomLabel] = useState<string>("");
  const [customVramGb, setCustomVramGb] = useState<number>(16);
  const [customUnified, setCustomUnified] = useState<boolean>(false);
  const [customBandwidth, setCustomBandwidth] = useState<number>(448);
  const [customEco, setCustomEco] = useState<"cuda" | "rocm" | "sycl" | "metal" | "cpu">("cuda");
  const [customBlackwell, setCustomBlackwell] = useState<boolean>(false);

  const [fitFilter, setFitFilter] = useState<FitFilter>("fitting");
  const [sizeFilter, setSizeFilter] = useState<ModelSizeClass | "all">("all");
  const [modelSearch, setModelSearch] = useState<string>("");

  const [probeOs, setProbeOs] = useState<"linux" | "macos" | "windows">("linux");
  const [probeText, setProbeText] = useState<string>("");
  const [probeFeedback, setProbeFeedback] = useState<string[]>([]);

  const [cloudPlanId, setCloudPlanId] = useState<string>("claude-max");
  const [alreadyOwned, setAlreadyOwned] = useState<boolean>(false);
  const [activeHours, setActiveHours] = useState<number>(3);
  const [customPriceUsd, setCustomPriceUsd] = useState<string>("");

  const [shareCopied, setShareCopied] = useState<boolean>(false);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const groupedHardware = useMemo(() => {
    return {
      unified: kb.hardware.filter((h) => h.category === "unified_desktop"),
      discrete: kb.hardware.filter(
        (h) => h.category === "discrete_gpu" || h.category === "workstation_gpu",
      ),
      legacy: kb.hardware.filter((h) => h.category === "legacy_trap"),
    };
  }, []);

  const selectedKnownHw = useMemo(
    () => (presetId === "custom" ? undefined : kb.hardware.find((h) => h.id === presetId)),
    [presetId],
  );

  const isUnifiedMachine =
    presetId === "custom"
      ? customUnified
      : selectedKnownHw?.category === "unified_desktop";

  // Hydrate machine config from URL query params if shared
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.size === 0) return;

    const hw = params.get("hw");
    if (hw === "custom") {
      setPresetId("custom");
    } else if (hw && kb.hardware.some((h) => h.id === hw)) {
      setPresetId(hw);
      const found = kb.hardware.find((h) => h.id === hw);
      if (found?.ecosystem === "metal") setOs("macos");
    }

    const gpus = Number(params.get("gpus"));
    if (gpus >= 1 && gpus <= 8) setGpuCount(gpus);
    const ram = Number(params.get("ram"));
    if (ram >= 8 && ram <= 2048) setRamGb(ram);
    const ctx = Number(params.get("ctx"));
    if ([8, 32, 64, 128].includes(ctx)) setTargetContextK(ctx);
    const nvme = Number(params.get("nvme"));
    if (nvme === 3 || nvme === 4 || nvme === 5) setNvmeGen(nvme);
    const psu = params.get("psu");
    if (psu && !Number.isNaN(Number(psu))) setPsuWatts(psu);
    const osParam = params.get("os");
    if (osParam === "linux" || osParam === "macos" || osParam === "windows") setOs(osParam);
    const wlParam = params.get("wl") as WorkloadType | null;
    if (
      wlParam &&
      ["single_user_quality", "giant_moe_streaming", "multi_user_agents", "quickstart_coding"].includes(wlParam)
    ) {
      setWorkload(wlParam);
    }
    const qParam = params.get("quant");
    if (qParam && kb.quantFormats.some((q) => q.id === qParam)) setQuantOverride(qParam);
    const kvParam = params.get("kv");
    if (kvParam && kb.kvCacheModes.some((k) => k.id === kvParam)) setKvOverride(kvParam);

    const vram = Number(params.get("vram"));
    if (!Number.isNaN(vram) && params.has("vram")) setCustomVramGb(vram);
    const bw = Number(params.get("bw"));
    if (bw >= 30 && bw <= 4000) setCustomBandwidth(bw);
    const eco = params.get("eco");
    if (eco === "cuda" || eco === "rocm" || eco === "sycl" || eco === "metal" || eco === "cpu") {
      setCustomEco(eco);
    }
    if (params.get("unified") === "1") setCustomUnified(true);
    if (params.get("blackwell") === "1") setCustomBlackwell(true);
    const label = params.get("label");
    if (label) setCustomLabel(label);
  }, []);

  const applyDetectedProfile = (detected: Partial<MachineProfileInput>) => {
    if (detected.hardwareId && kb.hardware.some((h) => h.id === detected.hardwareId)) {
      setPresetId(detected.hardwareId);
      const found = kb.hardware.find((h) => h.id === detected.hardwareId);
      if (found?.ecosystem === "metal") setOs("macos");
    } else if (
      detected.vramGb !== undefined ||
      detected.ecosystem !== undefined ||
      detected.bandwidthGbS !== undefined
    ) {
      setPresetId("custom");
      if (detected.vramGb !== undefined) setCustomVramGb(detected.vramGb);
      if (detected.ecosystem) setCustomEco(detected.ecosystem);
      if (detected.bandwidthGbS !== undefined) setCustomBandwidth(detected.bandwidthGbS);
      if (detected.unifiedMemory !== undefined) setCustomUnified(detected.unifiedMemory);
      if (detected.isBlackwell !== undefined) setCustomBlackwell(detected.isBlackwell);
    }

    if (detected.label !== undefined) setCustomLabel(detected.label);
    if (detected.gpuCount !== undefined) setGpuCount(Math.min(8, Math.max(1, detected.gpuCount)));
    if (detected.ramGb !== undefined) setRamGb(detected.ramGb);
    if (detected.nvmeGen === 3 || detected.nvmeGen === 4 || detected.nvmeGen === 5) {
      setNvmeGen(detected.nvmeGen);
    }
    if (detected.psuWatts !== undefined) setPsuWatts(String(detected.psuWatts));
    if (detected.os) setOs(detected.os);
    if (detected.workload) setWorkload(detected.workload);
    if (detected.targetContextK) setTargetContextK(detected.targetContextK);
    if (detected.permissiveLicenseOnly !== undefined) {
      setPermissiveOnly(detected.permissiveLicenseOnly);
    }
    if (detected.quantId !== undefined) setQuantOverride(detected.quantId);
    if (detected.kvCacheMode !== undefined) setKvOverride(detected.kvCacheMode);
  };

  const parsedPsu =
    psuWatts.trim() !== "" && !Number.isNaN(Number(psuWatts)) && Number(psuWatts) > 0
      ? Number(psuWatts)
      : undefined;

  const profile: MachineProfileInput = useMemo(() => {
    const shared = {
      nvmeGen,
      os: selectedKnownHw?.ecosystem === "metal" ? "macos" : os,
      targetContextK,
      workload,
      permissiveLicenseOnly: permissiveOnly,
      quantId: quantOverride || undefined,
      kvCacheMode: (kvOverride || undefined) as KvCacheModeId | undefined,
    };

    if (presetId === "custom") {
      return {
        label:
          customLabel.trim() ||
          (customUnified
            ? `Custom ${customVramGb} GB Unified (${customEco.toUpperCase()})`
            : customVramGb > 0
              ? `Custom ${gpuCount > 1 ? `${gpuCount}x ` : ""}${customVramGb} GB ${customEco.toUpperCase()} + ${ramGb} GB RAM`
              : `Custom CPU-Only (${ramGb} GB RAM)`),
        vramGb: customVramGb,
        ramGb,
        gpuCount: customUnified ? 1 : gpuCount,
        unifiedMemory: customUnified,
        bandwidthGbS: customBandwidth,
        ecosystem: customEco,
        isBlackwell: customBlackwell,
        psuWatts: customUnified ? undefined : parsedPsu,
        ...shared,
      };
    }

    return {
      hardwareId: presetId,
      gpuCount: isUnifiedMachine ? 1 : gpuCount,
      ramGb: isUnifiedMachine ? undefined : ramGb,
      psuWatts: isUnifiedMachine ? undefined : parsedPsu,
      ...shared,
    };
  }, [
    presetId,
    selectedKnownHw,
    isUnifiedMachine,
    customLabel,
    customVramGb,
    customUnified,
    customBandwidth,
    customEco,
    customBlackwell,
    gpuCount,
    ramGb,
    parsedPsu,
    nvmeGen,
    os,
    targetContextK,
    workload,
    permissiveOnly,
    quantOverride,
    kvOverride,
  ]);

  const audit = useMemo(() => auditMachine(kb, profile), [profile]);
  const cloudComparison = useMemo(
    () =>
      compareToCloud(kb, {
        cloudPlanId,
        machine: profile,
        alreadyOwned,
        activeHoursPerDay: activeHours,
        hardwareCostUsd:
          customPriceUsd.trim() !== "" && !Number.isNaN(Number(customPriceUsd))
            ? Number(customPriceUsd)
            : undefined,
      }),
    [cloudPlanId, profile, alreadyOwned, activeHours, customPriceUsd],
  );

  // Register interactive WebMCP co-browsing tool so browser agents can live-update the workbench
  const applyRef = useRef(applyDetectedProfile);
  applyRef.current = applyDetectedProfile;

  useEffect(() => {
    const controller = new AbortController();
    void registerWebMcpTool(
      {
        name: "configure_rig_auditor",
        title: "Configure Rig Auditor Workbench Live",
        description:
          "Updates the on-screen LocalMaxxing Rig Auditor workbench with a machine's specs (structured fields or pasted nvidia-smi/spec text) and returns the full 29-model and 16-engine evaluation.",
        annotations: { readOnlyHint: false },
        inputSchema: {
          type: "object",
          properties: {
            probeText: {
              type: "string",
              description:
                "Optional raw hardware description or nvidia-smi/system_profiler/free output to parse automatically.",
            },
            hardwareId: { type: "string", description: "Catalog hardware ID." },
            label: { type: "string", description: "Custom machine name." },
            vramGb: { type: "number" },
            ramGb: { type: "number" },
            gpuCount: { type: "number" },
            bandwidthGbS: { type: "number" },
            ecosystem: { type: "string", enum: ["cuda", "rocm", "sycl", "metal", "cpu"] },
            unifiedMemory: { type: "boolean" },
            isBlackwell: { type: "boolean" },
            os: { type: "string", enum: ["linux", "macos", "windows"] },
            nvmeGen: { type: "number", enum: [3, 4, 5] },
            psuWatts: { type: "number" },
            targetContextK: { type: "number" },
            workload: {
              type: "string",
              enum: [
                "single_user_quality",
                "giant_moe_streaming",
                "multi_user_agents",
                "quickstart_coding",
              ],
            },
            quantId: { type: "string" },
            kvCacheMode: {
              type: "string",
              enum: ["fp16", "fp8", "q8_0", "k8v4", "q4_0", "turbo4", "turbo3"],
            },
            mode: {
              type: "string",
              enum: ["models", "engines", "cloud"],
              description: "Optional workbench tab to activate on screen.",
            },
          },
        },
        execute: async (args) => {
          let nextProfile: Partial<MachineProfileInput> = {};
          const parseNotes: string[] = [];

          if (typeof args.probeText === "string" && args.probeText.trim()) {
            const parsed = parseHardwareProbeText(kb, args.probeText);
            nextProfile = { ...parsed.detected };
            parseNotes.push(...parsed.notes);
          }

          const explicitKeys = [
            "hardwareId",
            "label",
            "vramGb",
            "ramGb",
            "gpuCount",
            "bandwidthGbS",
            "ecosystem",
            "unifiedMemory",
            "isBlackwell",
            "os",
            "nvmeGen",
            "psuWatts",
            "targetContextK",
            "workload",
            "quantId",
            "kvCacheMode",
          ] as const;

          for (const key of explicitKeys) {
            if (args[key] !== undefined) {
              (nextProfile as Record<string, unknown>)[key] = args[key];
            }
          }

          applyRef.current(nextProfile);
          if (args.mode === "models" || args.mode === "engines" || args.mode === "cloud") {
            setMode(args.mode);
          }

          const evaluated = auditMachine(kb, nextProfile);
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    updatedUi: true,
                    parseNotes,
                    audit: evaluated,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        },
      },
      controller.signal,
    );

    return () => {
      controller.abort();
    };
  }, []);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return audit.modelEvaluations.filter((m) => {
      if (fitFilter === "fitting") {
        if (m.fitStatus !== "in_memory" && m.fitStatus !== "tiered_moe_offload") return false;
      } else if (fitFilter !== "all" && m.fitStatus !== fitFilter) {
        return false;
      }
      if (sizeFilter !== "all" && m.sizeClass !== sizeFilter) return false;
      if (q) {
        const hay = `${m.modelName} ${m.vendor} ${m.license} ${m.evaluatedQuantName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [audit.modelEvaluations, fitFilter, sizeFilter, modelSearch]);

  const handleApplyProbe = () => {
    const parsed = parseHardwareProbeText(kb, probeText);
    setProbeFeedback(parsed.notes);
    applyDetectedProfile(parsed.detected);
  };

  const handleCopyBuildLink = async () => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const p = new URLSearchParams();
    p.set("hw", presetId);
    if (!isUnifiedMachine) {
      if (gpuCount > 1) p.set("gpus", String(gpuCount));
      p.set("ram", String(ramGb));
      if (parsedPsu) p.set("psu", String(parsedPsu));
    }
    p.set("ctx", String(targetContextK));
    p.set("os", os);
    p.set("wl", workload);
    p.set("nvme", String(nvmeGen));
    if (quantOverride) p.set("quant", quantOverride);
    if (kvOverride) p.set("kv", kvOverride);
    if (presetId === "custom") {
      p.set("vram", String(customVramGb));
      p.set("bw", String(customBandwidth));
      p.set("eco", customEco);
      if (customUnified) p.set("unified", "1");
      if (customBlackwell) p.set("blackwell", "1");
      if (customLabel.trim()) p.set("label", customLabel.trim());
    }
    url.search = p.toString();
    window.history.replaceState(null, "", url.toString());

    try {
      await navigator.clipboard.writeText(url.toString());
      setShareCopied(true);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      shareTimerRef.current = setTimeout(() => setShareCopied(false), 2200);
    } catch {
      setShareCopied(false);
    }
  };

  const tableCaptionId = `${uid}-models-caption`;
  const engineCaptionId = `${uid}-engines-caption`;

  return (
    <section className="not-content lm-workbench" aria-label="Rig Auditor and Cloud Comparison">
      <div className="lm-wb-head">
        <div>
          <h2 className="lm-wb-title">Machine Evaluator &amp; Cloud Break-Even Workbench</h2>
          <p className="lm-wb-sub">
            Evaluate any PC you own or are shopping for against all {audit.fitSummary.totalEvaluated}{" "}
            models, {kb.quantFormats.length} quants, and {kb.engines.length} engines.
          </p>
        </div>
        <div className="lm-toolbar-actions">
          <button
            type="button"
            className="lm-btn-secondary"
            onClick={handleCopyBuildLink}
            title="Update URL and copy a shareable link to this exact machine configuration"
          >
            {shareCopied ? "Link copied" : "Copy build link"}
          </button>
          <SegmentedTabs
            ariaLabel="Workbench mode"
            value={mode}
            onChange={setMode}
            options={[
              { id: "models", label: `Models (${audit.fitSummary.inMemory + audit.fitSummary.tieredMoe})` },
              { id: "engines", label: "Engines & Upgrades" },
              { id: "cloud", label: "vs. Cloud" },
            ]}
          />
        </div>
      </div>

      {/* Declarative WebMCP HTML form wrapping machine inputs */}
      <form
        onSubmit={(e) => e.preventDefault()}
        {...webMcpAttr({
          toolname: "audit_local_ai_machine",
          tooldescription:
            "Configure a local computer, GPU build, or unified-memory workstation to evaluate fitting open-weight LLMs, quantization formats, inference engines, bottlenecks, and cloud break-even.",
        })}
      >
        <div className="lm-controls">
          <div className="lm-field">
            <label htmlFor={`${uid}-preset`}>Machine or GPU</label>
            <select
              id={`${uid}-preset`}
              name="hardwareId"
              value={presetId}
              {...webMcpAttr({
                toolparamdescription:
                  "Catalog GPU/workstation ID (e.g. strix-halo-395-128gb, rtx-5090, rtx-3090-used) or 'custom'.",
              })}
              onChange={(e) => {
                const next = e.target.value;
                setPresetId(next);
                const found = kb.hardware.find((h) => h.id === next);
                if (found?.ecosystem === "metal") {
                  setOs("macos");
                  setGpuCount(1);
                } else if (found?.category === "unified_desktop") {
                  setOs("linux");
                  setGpuCount(1);
                }
              }}
            >
              <optgroup label="Unified Desktops (64–512 GB)">
                {groupedHardware.unified.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.memory_gb} GB)
                  </option>
                ))}
              </optgroup>
              <optgroup label="Discrete & Workstation GPUs">
                {groupedHardware.discrete.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.memory_gb} GB)
                  </option>
                ))}
              </optgroup>
              <optgroup label="Legacy / Budget Traps">
                {groupedHardware.legacy.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.memory_gb} GB)
                  </option>
                ))}
              </optgroup>
              <optgroup label="Custom Build">
                <option value="custom">Custom machine specifications...</option>
              </optgroup>
            </select>
          </div>

          {!isUnifiedMachine && (
            <div className="lm-field">
              <label htmlFor={`${uid}-gpus`}>GPU count</label>
              <select
                id={`${uid}-gpus`}
                name="gpuCount"
                value={gpuCount}
                {...webMcpAttr({
                  toolparamdescription: "Number of identical discrete GPUs installed (1, 2, or 4).",
                })}
                onChange={(e) => setGpuCount(Number(e.target.value))}
              >
                <option value={1}>1&times; GPU</option>
                <option value={2}>2&times; GPUs (PCIe TP=2 / PP)</option>
                <option value={4}>4&times; GPUs (PP / DP+EP)</option>
              </select>
            </div>
          )}

          <div className="lm-field">
            <label htmlFor={`${uid}-workload`}>Primary workload</label>
            <select
              id={`${uid}-workload`}
              name="workload"
              value={workload}
              {...webMcpAttr({
                toolparamdescription:
                  "Target local AI workload: single_user_quality, giant_moe_streaming, multi_user_agents, or quickstart_coding.",
              })}
              onChange={(e) => setWorkload(e.target.value as WorkloadType)}
            >
              <option value="single_user_quality">Single-user coding &amp; quality</option>
              <option value="giant_moe_streaming">Giant MoE streaming (&gt;VRAM)</option>
              <option value="multi_user_agents">Multi-user / concurrent agents</option>
              <option value="quickstart_coding">Zero-friction quickstart</option>
            </select>
          </div>

          <div className="lm-field">
            <label htmlFor={`${uid}-ctx`}>Target context</label>
            <select
              id={`${uid}-ctx`}
              name="targetContextK"
              value={targetContextK}
              {...webMcpAttr({
                toolparamdescription: "Target context length in thousands of tokens (8, 32, 64, 128).",
              })}
              onChange={(e) => setTargetContextK(Number(e.target.value))}
            >
              <option value={8}>8K tokens</option>
              <option value={32}>32K tokens (recommended)</option>
              <option value={64}>64K tokens</option>
              <option value={128}>128K tokens</option>
            </select>
          </div>
        </div>

        {presetId === "custom" && (
          <div className="lm-controls">
            <div className="lm-field">
              <label htmlFor={`${uid}-clabel`}>Machine nickname (optional)</label>
              <input
                id={`${uid}-clabel`}
                name="label"
                type="text"
                placeholder="e.g. Basement Dual-3090 Box"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
              />
            </div>
            <div className="lm-field">
              <label htmlFor={`${uid}-cvram`}>
                {customUnified ? "Unified pool (GB)" : "Per-GPU VRAM (GB)"}
              </label>
              <input
                id={`${uid}-cvram`}
                name="vramGb"
                type="number"
                min={0}
                max={1024}
                value={customVramGb}
                {...webMcpAttr({
                  toolparamdescription: "GPU VRAM per card (or total unified pool if unifiedMemory is true) in GB.",
                })}
                onChange={(e) => setCustomVramGb(Number(e.target.value))}
              />
            </div>
            <div className="lm-field">
              <label htmlFor={`${uid}-cbw`}>Memory bandwidth (GB/s)</label>
              <input
                id={`${uid}-cbw`}
                name="bandwidthGbS"
                type="number"
                min={30}
                max={4000}
                value={customBandwidth}
                {...webMcpAttr({
                  toolparamdescription: "Effective GPU or unified memory bandwidth in GB/s.",
                })}
                onChange={(e) => setCustomBandwidth(Number(e.target.value))}
              />
            </div>
            <div className="lm-field">
              <label htmlFor={`${uid}-ceco`}>Compute ecosystem</label>
              <select
                id={`${uid}-ceco`}
                name="ecosystem"
                value={customEco}
                {...webMcpAttr({
                  toolparamdescription: "Compute backend: cuda, rocm, metal, sycl, or cpu.",
                })}
                onChange={(e) => {
                  const next = e.target.value as "cuda" | "rocm" | "sycl" | "metal" | "cpu";
                  setCustomEco(next);
                  if (next === "metal") {
                    setCustomUnified(true);
                    setOs("macos");
                  }
                }}
              >
                <option value="cuda">NVIDIA CUDA</option>
                <option value="rocm">AMD ROCm / Vulkan</option>
                <option value="metal">Apple Metal / MLX</option>
                <option value="sycl">Intel Arc SYCL / Vulkan</option>
                <option value="cpu">CPU-only</option>
              </select>
            </div>
            <div className="lm-field" style={{ justifyContent: "center", gap: "0.45rem" }}>
              <label className="lm-check">
                <input
                  type="checkbox"
                  name="unifiedMemory"
                  checked={customUnified}
                  onChange={(e) => setCustomUnified(e.target.checked)}
                />
                <span>Unified memory architecture</span>
              </label>
              <label className="lm-check">
                <input
                  type="checkbox"
                  name="isBlackwell"
                  checked={customBlackwell}
                  onChange={(e) => setCustomBlackwell(e.target.checked)}
                />
                <span>NVIDIA Blackwell (RTX 50 / GB10)</span>
              </label>
            </div>
          </div>
        )}

        <div className="lm-controls">
          <div className="lm-field">
            <label htmlFor={`${uid}-os`}>Operating system</label>
            <select
              id={`${uid}-os`}
              name="os"
              value={selectedKnownHw?.ecosystem === "metal" ? "macos" : os}
              disabled={selectedKnownHw?.ecosystem === "metal"}
              onChange={(e) => setOs(e.target.value as "linux" | "macos" | "windows")}
            >
              <option value="linux">Linux (CUDA / ROCm 10.1 / SYCL)</option>
              <option value="macos">macOS (Apple Silicon Metal/MLX)</option>
              <option value="windows">Windows (CUDA / Vulkan)</option>
            </select>
          </div>

          {!isUnifiedMachine && (
            <div className="lm-field">
              <label htmlFor={`${uid}-ram`}>Host system RAM (GB)</label>
              <select
                id={`${uid}-ram`}
                name="ramGb"
                value={ramGb}
                {...webMcpAttr({
                  toolparamdescription: "Host system RAM in GB used for tiered MoE offload.",
                })}
                onChange={(e) => setRamGb(Number(e.target.value))}
              >
                <option value={16}>16 GB RAM</option>
                <option value={32}>32 GB DDR4/DDR5</option>
                <option value={64}>64 GB DDR5</option>
                <option value={96}>96 GB DDR5 (2&times;48 GB sweet spot)</option>
                <option value={128}>128 GB RAM</option>
                <option value={192}>192 GB RAM</option>
                <option value={256}>256 GB RAM</option>
              </select>
            </div>
          )}

          <div className="lm-field">
            <label htmlFor={`${uid}-nvme`}>NVMe SSD generation</label>
            <select
              id={`${uid}-nvme`}
              name="nvmeGen"
              value={nvmeGen}
              onChange={(e) => setNvmeGen(Number(e.target.value) as 3 | 4 | 5)}
            >
              <option value={4}>PCIe Gen4 (~7 GB/s)</option>
              <option value={5}>PCIe Gen5 (~13 GB/s)</option>
              <option value={3}>PCIe Gen3 (~3.5 GB/s)</option>
            </select>
          </div>

          {!isUnifiedMachine && (
            <div className="lm-field">
              <label htmlFor={`${uid}-psu`}>PSU wattage (optional check)</label>
              <input
                id={`${uid}-psu`}
                name="psuWatts"
                type="number"
                min={300}
                max={2400}
                step={50}
                placeholder="e.g. 850 or 1200"
                value={psuWatts}
                onChange={(e) => setPsuWatts(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="lm-controls">
          <div className="lm-field">
            <label htmlFor={`${uid}-quant`}>Quantization policy</label>
            <select
              id={`${uid}-quant`}
              name="quantId"
              value={quantOverride}
              {...webMcpAttr({
                toolparamdescription:
                  "Optional quantization format ID to test across all models (blank for platform auto-selection).",
              })}
              onChange={(e) => setQuantOverride(e.target.value)}
            >
              <option value="">Auto (best quant per model &amp; platform)</option>
              {kb.quantFormats.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name} ({q.effective_bpw} bpw)
                </option>
              ))}
            </select>
          </div>

          <div className="lm-field">
            <label htmlFor={`${uid}-kv`}>KV-cache mode</label>
            <select
              id={`${uid}-kv`}
              name="kvCacheMode"
              value={kvOverride}
              onChange={(e) => setKvOverride(e.target.value)}
            >
              <option value="">
                Auto ({audit.activeKvCacheMode.toUpperCase()} for {targetContextK}K)
              </option>
              {kb.kvCacheModes.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} ({Math.round(k.multiplier_vs_fp16 * 100)}% of FP16)
                </option>
              ))}
            </select>
          </div>

          <div className="lm-field" style={{ justifyContent: "flex-end", paddingBottom: "0.4rem" }}>
            <label className="lm-check">
              <input
                type="checkbox"
                checked={permissiveOnly}
                onChange={(e) => setPermissiveOnly(e.target.checked)}
              />
              <span>Permissive licenses only (Apache 2.0 / MIT)</span>
            </label>
          </div>
        </div>
      </form>

      {/* Collapsible Machine Probe / Spec Paste Drawer */}
      <details className="lm-probe-drawer">
        <summary>Paste machine specs or shell probe output to auto-fill</summary>
        <div className="lm-probe-body">
          <p className="lm-footnote" style={{ marginTop: 0 }}>
            Sitting at a machine or looking at a PC listing? Copy a read-only probe below (or paste
            any spec string like <code>2x RTX 3090 24GB + 96GB DDR5 1200W PSU Linux</code>):
          </p>
          <div className="lm-probe-os-row">
            {(["linux", "macos", "windows"] as const).map((p) => (
              <button
                key={p}
                type="button"
                className="lm-btn-secondary"
                data-active={probeOs === p ? "true" : "false"}
                onClick={() => setProbeOs(p)}
              >
                {p === "linux" ? "Linux" : p === "macos" ? "macOS" : "Windows"}
              </button>
            ))}
          </div>
          <CopyCommandBox
            command={PROBE_COMMANDS[probeOs]}
            label={`Copy ${probeOs} hardware probe command`}
          />
          <div className="lm-field" style={{ marginTop: "0.75rem" }}>
            <label htmlFor={`${uid}-probe-input`}>Paste probe output or PC specs</label>
            <textarea
              id={`${uid}-probe-input`}
              rows={3}
              placeholder="e.g. 0, NVIDIA GeForce RTX 5070 Ti, 16303 MiB&#10;Mem: 64Gi"
              value={probeText}
              onChange={(e) => setProbeText(e.target.value)}
            />
          </div>
          <div className="lm-probe-actions">
            <button type="button" className="lm-cta-primary" onClick={handleApplyProbe}>
              Apply detected specs
            </button>
            {probeText && (
              <button
                type="button"
                className="lm-btn-secondary"
                onClick={() => {
                  setProbeText("");
                  setProbeFeedback([]);
                }}
              >
                Clear
              </button>
            )}
          </div>
          {probeFeedback.length > 0 && (
            <ul className="lm-probe-notes">
              {probeFeedback.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {/* Shared KPI Strip + Bottlenecks across Models & Engines views */}
      {mode !== "cloud" && (
        <>
          <div className="lm-kpi-strip">
            <div>
              <div className="lm-kpi-label">Capability tier</div>
              <div className="lm-kpi-value">{audit.rigTierLabel}</div>
              <div className="lm-kpi-note">{audit.machineSummary}</div>
            </div>
            <div>
              <div className="lm-kpi-label">Fast memory &amp; bandwidth</div>
              <div className="lm-kpi-value">
                {audit.effectiveFastMemoryGb} GB &middot; {audit.estimatedBandwidthGbS} GB/s
              </div>
              <div className="lm-kpi-note">
                Usable fast pool: ~{audit.usableFastMemoryGb} GB &middot; Total w/ RAM:{" "}
                {audit.totalPoolWithRamGb} GB
              </div>
            </div>
            <div>
              <div className="lm-kpi-label">Catalog fit ({audit.fitSummary.totalEvaluated} models)</div>
              <div className="lm-kpi-value">
                {audit.fitSummary.inMemory} in-memory
                {audit.fitSummary.tieredMoe > 0 ? ` + ${audit.fitSummary.tieredMoe} MoE` : ""}
              </div>
              <div className="lm-kpi-note">
                {audit.fitSummary.tightQuantNeeded} tight quant &middot; {audit.fitSummary.tooLarge}{" "}
                too large
              </div>
            </div>
            <div>
              <div className="lm-kpi-label">Est. late-2026 street build</div>
              <div className="lm-kpi-value">
                {audit.estimatedBuildCostUsd
                  ? `$${audit.estimatedBuildCostUsd.low.toLocaleString()}–$${audit.estimatedBuildCostUsd.high.toLocaleString()}`
                  : "Custom"}
              </div>
              <div className="lm-kpi-note">
                {audit.estimatedBuildCostUsd && !isUnifiedMachine
                  ? "Includes ~$750 base PC + GPU(s)"
                  : "Complete system street range"}
              </div>
            </div>
          </div>

          {audit.bottlenecks.length > 0 && (
            <div className="lm-alert">
              <strong>Diagnosed bottlenecks &amp; watch-outs</strong>
              <ul>
                {audit.bottlenecks.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {mode === "models" && (
        <div role="tabpanel">
          <div className="lm-section">
            <div className="lm-filter-bar">
              <div className="lm-filter-pills" role="group" aria-label="Filter models by fit">
                {(
                  [
                    {
                      id: "fitting",
                      label: `All Fitting (${audit.fitSummary.inMemory + audit.fitSummary.tieredMoe})`,
                    },
                    { id: "in_memory", label: `In-Memory (${audit.fitSummary.inMemory})` },
                    { id: "tiered_moe_offload", label: `Tiered MoE (${audit.fitSummary.tieredMoe})` },
                    {
                      id: "tight_quant_needed",
                      label: `Tight Quant (${audit.fitSummary.tightQuantNeeded})`,
                    },
                    { id: "too_large", label: `Won't Fit (${audit.fitSummary.tooLarge})` },
                    { id: "all", label: `All (${audit.fitSummary.totalEvaluated})` },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    className="lm-btn-secondary"
                    data-active={fitFilter === pill.id ? "true" : "false"}
                    onClick={() => setFitFilter(pill.id)}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="lm-filter-inputs">
                <select
                  aria-label="Filter by size class"
                  value={sizeFilter}
                  onChange={(e) => setSizeFilter(e.target.value as ModelSizeClass | "all")}
                >
                  <option value="all">All size classes</option>
                  <option value="tiny">Tiny (&le;4B)</option>
                  <option value="small">Small (7–14B)</option>
                  <option value="workstation">Workstation (24–40B)</option>
                  <option value="medium">Medium (70–180B)</option>
                  <option value="frontier">Frontier (235B+)</option>
                </select>
                <input
                  type="text"
                  aria-label="Search models"
                  placeholder="Filter model, vendor, license..."
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                />
              </div>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableCaptionId}
              className="lm-table-wrap"
            >
              <table className="lm-table">
                <caption id={tableCaptionId}>
                  Model compatibility matrix ({filteredModels.length} shown at {targetContextK}K
                  context, {audit.activeKvCacheMode.toUpperCase()} KV
                  {audit.activeQuantOverride ? `, forced ${audit.activeQuantOverride}` : ""})
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Fit status</th>
                    <th scope="col">Quant &amp; KV</th>
                    <th scope="col">Memory &amp; headroom</th>
                    <th scope="col">Est. decode</th>
                    <th scope="col">Engine &amp; license</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredModels.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ color: "var(--lm-muted)", padding: "1rem" }}>
                        No models match the active filters. Try switching to &ldquo;All&rdquo; or a
                        more compact quant policy.
                      </td>
                    </tr>
                  ) : (
                    filteredModels.map((m) => {
                      const badge = FIT_BADGE[m.fitStatus];
                      const headroomSign = m.memoryHeadroomGb >= 0 ? "+" : "";
                      return (
                        <tr key={m.modelId}>
                          <th scope="row">
                            {m.modelName}
                            <div
                              style={{
                                fontSize: "0.75rem",
                                fontWeight: 400,
                                color: "var(--lm-muted)",
                              }}
                            >
                              {m.vendor} &middot; {m.totalParamsB}B
                              {m.activeParamsB < m.totalParamsB
                                ? ` (${m.activeParamsB}B active MoE)`
                                : " dense"}{" "}
                              &middot; {m.sizeClass}
                            </div>
                          </th>
                          <td data-label="Fit status">
                            <span className={`lm-status ${badge.cls}`}>{badge.label}</span>
                          </td>
                          <td data-label="Quant & KV">
                            <div>
                              {m.evaluatedQuantId} + {m.kvCacheMode}
                            </div>
                            {m.fitStatus === "tight_quant_needed" && m.fallbackQuantId && (
                              <div
                                style={{
                                  fontSize: "0.75rem",
                                  color: "var(--lm-copper)",
                                  marginTop: "0.15rem",
                                }}
                              >
                                Fits with {m.fallbackQuantId} ({m.fallbackMemoryGb} GB)
                              </div>
                            )}
                          </td>
                          <td data-label="Memory">
                            <strong>{m.estimatedMemoryGb} GB</strong>
                            <div
                              style={{
                                fontSize: "0.75rem",
                                color:
                                  m.memoryHeadroomGb >= 0 ? "var(--lm-green)" : "var(--lm-red)",
                              }}
                            >
                              {headroomSign}
                              {m.memoryHeadroomGb} GB{" "}
                              {m.memoryHeadroomGb >= 0 ? "headroom" : "over pool"}
                            </div>
                          </td>
                          <td data-label="Est. decode">
                            {m.estimatedDecodeTokS !== null ? (
                              <strong>~{m.estimatedDecodeTokS} tok/s</strong>
                            ) : (
                              <span style={{ color: "var(--lm-muted)" }}>&mdash;</span>
                            )}
                          </td>
                          <td data-label="Engine & license">
                            <div style={{ fontSize: "0.78rem" }}>{m.recommendedEngineHint}</div>
                            <div style={{ fontSize: "0.75rem", color: "var(--lm-muted)" }}>
                              {m.license}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {mode === "engines" && (
        <div role="tabpanel">
          <div className="lm-section lm-two-col">
            <div>
              <h3 className="lm-section-heading">Matched primary engine &amp; kernel stack</h3>
              <p style={{ margin: "0 0 0.35rem" }}>
                <strong>{audit.recommendedStack.primary_engine}</strong>
              </p>
              <p className="lm-footnote" style={{ marginTop: 0 }}>
                Alternative: {audit.recommendedStack.alternative_engine}
              </p>
              <p style={{ margin: "0.6rem 0 0.25rem", fontSize: "var(--lm-text-sm)" }}>
                <strong>Quantization &amp; KV:</strong> {audit.recommendedStack.quant_recommendation}{" "}
                ({audit.recommendedStack.kv_cache_recommendation})
              </p>
              <p style={{ margin: "0.25rem 0 0", fontSize: "var(--lm-text-sm)" }}>
                <strong>Kernel / Speculative:</strong>{" "}
                {audit.recommendedStack.kernel_speculative_path}
              </p>
              <CopyCommandBox
                command={audit.recommendedStack.launch_command}
                label="Copy recommended launch command"
              />
            </div>

            <div>
              <h3 className="lm-section-heading">Ranked upgrade paths from this tier</h3>
              <div className="lm-row-list">
                {audit.upgradePaths.map((u) => (
                  <div
                    key={u.id}
                    style={{
                      paddingBlock: "0.55rem",
                      borderBottom: "1px solid var(--lm-border)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        alignItems: "baseline",
                      }}
                    >
                      <strong style={{ fontSize: "var(--lm-text-sm)" }}>{u.title}</strong>
                      <span
                        style={{
                          fontSize: "var(--lm-text-sm)",
                          fontWeight: 600,
                          color: "var(--lm-accent)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {u.estimated_cost_usd_high === 0
                          ? "$0"
                          : `$${u.estimated_cost_usd_low.toLocaleString()}–$${u.estimated_cost_usd_high.toLocaleString()}`}
                      </span>
                    </div>
                    <p
                      style={{
                        margin: "0.2rem 0 0",
                        fontSize: "var(--lm-text-sm)",
                        color: "var(--lm-muted)",
                      }}
                    >
                      {u.expected_gain}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lm-section">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={engineCaptionId}
              className="lm-table-wrap"
            >
              <table className="lm-table">
                <caption id={engineCaptionId}>
                  All {audit.engineCompatibility.length} inference engines evaluated for{" "}
                  {audit.machineSummary} ({os})
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Engine</th>
                    <th scope="col">Compatibility</th>
                    <th scope="col">Assessment for this build</th>
                    <th scope="col">Formats</th>
                    <th scope="col">License</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.engineCompatibility.map((eng) => {
                    const badge = ENGINE_BADGE[eng.fitTier];
                    return (
                      <tr key={eng.engineId}>
                        <th scope="row">
                          {eng.engineName}
                          <div
                            style={{
                              fontSize: "0.75rem",
                              fontWeight: 400,
                              color: "var(--lm-muted)",
                            }}
                          >
                            {eng.niche}
                          </div>
                        </th>
                        <td data-label="Compatibility">
                          <span className={`lm-status ${badge.cls}`}>{badge.label}</span>
                        </td>
                        <td data-label="Assessment">{eng.reason}</td>
                        <td data-label="Formats">{eng.formatsSupported.slice(0, 4).join(", ")}</td>
                        <td data-label="License">{eng.license}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {mode === "cloud" && (
        <div role="tabpanel">
          <div className="lm-controls">
            <div className="lm-field">
              <label htmlFor={`${uid}-cloud`}>Cloud subscription baseline</label>
              <select
                id={`${uid}-cloud`}
                value={cloudPlanId}
                onChange={(e) => setCloudPlanId(e.target.value)}
              >
                {kb.cloudBaselines.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.provider} {c.plan_name} (${c.monthly_usd}/mo)
                  </option>
                ))}
              </select>
            </div>

            <div className="lm-field">
              <label htmlFor={`${uid}-price`}>
                Upfront hardware cost USD (blank uses street avg)
              </label>
              <input
                id={`${uid}-price`}
                type="number"
                placeholder={
                  alreadyOwned ? "0 (already owned)" : String(cloudComparison.upfrontCostUsd)
                }
                disabled={alreadyOwned}
                value={customPriceUsd}
                onChange={(e) => setCustomPriceUsd(e.target.value)}
              />
            </div>

            <div className="lm-field">
              <label htmlFor={`${uid}-hours`}>Active AI usage: {activeHours} hrs/day</label>
              <input
                id={`${uid}-hours`}
                className="lm-range"
                type="range"
                min={1}
                max={12}
                value={activeHours}
                onChange={(e) => setActiveHours(Number(e.target.value))}
              />
              <label className="lm-check" style={{ marginTop: "0.2rem" }}>
                <input
                  type="checkbox"
                  checked={alreadyOwned}
                  onChange={(e) => setAlreadyOwned(e.target.checked)}
                />
                <span>I already own this machine ($0 upfront)</span>
              </label>
            </div>
          </div>

          <div className="lm-kpi-strip">
            <div>
              <div className="lm-kpi-label">Full-local break-even</div>
              <div className="lm-kpi-value">
                {cloudComparison.breakEvenMonthsFullLocal === 0
                  ? "Immediate ($0 upfront)"
                  : cloudComparison.breakEvenMonthsFullLocal !== null
                    ? `${cloudComparison.breakEvenMonthsFullLocal} months`
                    : "Never on cost alone"}
              </div>
              <div className="lm-kpi-note">
                Upfront: ${cloudComparison.upfrontCostUsd.toLocaleString()} &middot; Power: ~$
                {cloudComparison.estimatedMonthlyPowerUsd}/mo
              </div>
            </div>
            <div>
              <div className="lm-kpi-label">Hybrid break-even (Local + $20 cloud)</div>
              <div className="lm-kpi-value">
                {cloudComparison.breakEvenMonthsHybrid === 0
                  ? "Immediate"
                  : cloudComparison.breakEvenMonthsHybrid !== null
                    ? `${cloudComparison.breakEvenMonthsHybrid} months`
                    : "N/A ($20 tier)"}
              </div>
              <div className="lm-kpi-note">
                Net monthly savings: ${cloudComparison.monthlyNetSavingsHybridUsd}/mo
              </div>
            </div>
            <div>
              <div className="lm-kpi-label">Compared cloud plan</div>
              <div className="lm-kpi-value">${cloudComparison.cloudPlan.monthly_usd}/mo</div>
              <div className="lm-kpi-note">{cloudComparison.cloudPlan.flagship_tier_label}</div>
            </div>
          </div>

          <div className="lm-verdict">
            <p>
              <strong>Quality parity:</strong> {cloudComparison.qualityParityAssessment}
            </p>
            <p>
              <strong>Economics verdict:</strong> {cloudComparison.honestRecommendation}
            </p>
          </div>

          <div className="lm-section lm-two-col">
            <div>
              <h3 className="lm-section-heading">Where local wins</h3>
              <ul style={{ margin: 0, paddingLeft: "1.15rem", fontSize: "var(--lm-text-sm)" }}>
                {cloudComparison.cloudPlan.local_advantages.map((a, i) => (
                  <li key={i} style={{ marginBottom: "0.3rem" }}>
                    {a}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="lm-section-heading">Where cloud still wins</h3>
              <ul style={{ margin: 0, paddingLeft: "1.15rem", fontSize: "var(--lm-text-sm)" }}>
                {cloudComparison.cloudPlan.cloud_advantages.map((a, i) => (
                  <li key={i} style={{ marginBottom: "0.3rem" }}>
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
