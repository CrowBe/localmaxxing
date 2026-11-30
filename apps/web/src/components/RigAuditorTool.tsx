import { useId, useMemo, useState } from "react";
import {
  auditMachine,
  compareToCloud,
  type MachineProfileInput,
  type WorkloadType,
} from "@localmaxxing/core/runtime";
import { kb } from "../lib/kb";
import CopyCommandBox from "./CopyCommandBox";
import SegmentedTabs from "./SegmentedTabs";

const PRESETS: Array<{ id: string; label: string; profile: MachineProfileInput }> = [
  {
    id: "strix-halo-395-128gb",
    label: "AMD Strix Halo 395 (128 GB Unified)",
    profile: { hardwareId: "strix-halo-395-128gb", os: "linux" },
  },
  {
    id: "mac-studio-m5-max-128gb",
    label: "Apple Mac Studio M5 Max (128 GB)",
    profile: { hardwareId: "mac-studio-m5-max-128gb", os: "macos" },
  },
  {
    id: "mac-studio-m5-ultra-256gb",
    label: "Apple Mac Studio M5 Ultra (256 GB)",
    profile: { hardwareId: "mac-studio-m5-ultra-256gb", os: "macos" },
  },
  {
    id: "dgx-spark-gb10-128gb",
    label: "NVIDIA DGX Spark GB10 (128 GB)",
    profile: { hardwareId: "dgx-spark-gb10-128gb", os: "linux" },
  },
  {
    id: "rtx-5090",
    label: "NVIDIA RTX 5090 (32 GB)",
    profile: { hardwareId: "rtx-5090", ramGb: 96, nvmeGen: 5, os: "linux" },
  },
  {
    id: "radeon-ai-pro-r9700",
    label: "AMD Radeon AI PRO R9700 (32 GB)",
    profile: { hardwareId: "radeon-ai-pro-r9700", ramGb: 64, nvmeGen: 4, os: "linux" },
  },
  {
    id: "arc-pro-b70",
    label: "Intel Arc Pro B70 (32 GB)",
    profile: { hardwareId: "arc-pro-b70", ramGb: 64, nvmeGen: 4, os: "linux" },
  },
  {
    id: "rtx-3090-used",
    label: "Used NVIDIA RTX 3090 (24 GB)",
    profile: { hardwareId: "rtx-3090-used", ramGb: 64, nvmeGen: 4, os: "linux" },
  },
  {
    id: "rtx-5070-ti",
    label: "NVIDIA RTX 5070 Ti (16 GB)",
    profile: { hardwareId: "rtx-5070-ti", ramGb: 64, nvmeGen: 4, os: "linux" },
  },
  {
    id: "rtx-5060-ti-16gb",
    label: "NVIDIA RTX 5060 Ti (16 GB)",
    profile: { hardwareId: "rtx-5060-ti-16gb", ramGb: 64, nvmeGen: 4, os: "linux" },
  },
  {
    id: "custom",
    label: "Custom machine specifications...",
    profile: {
      label: "Custom Machine",
      vramGb: 16,
      ramGb: 32,
      unifiedMemory: false,
      bandwidthGbS: 448,
      ecosystem: "cuda",
      isBlackwell: false,
      nvmeGen: 4,
      os: "linux",
    },
  },
];

export default function RigAuditorTool() {
  const uid = useId();
  const [mode, setMode] = useState<"audit" | "cloud">("audit");
  const [presetId, setPresetId] = useState<string>("strix-halo-395-128gb");
  const [workload, setWorkload] = useState<WorkloadType>("single_user_quality");
  const [targetContextK, setTargetContextK] = useState<number>(32);
  const [permissiveOnly, setPermissiveOnly] = useState<boolean>(false);
  const [os, setOs] = useState<"linux" | "macos" | "windows">("linux");
  const [ramGb, setRamGb] = useState<number>(64);
  const [nvmeGen, setNvmeGen] = useState<3 | 4 | 5>(4);

  const [customVramGb, setCustomVramGb] = useState<number>(16);
  const [customUnified, setCustomUnified] = useState<boolean>(false);
  const [customBandwidth, setCustomBandwidth] = useState<number>(448);
  const [customEco, setCustomEco] = useState<"cuda" | "rocm" | "sycl" | "metal" | "cpu">("cuda");
  const [customBlackwell, setCustomBlackwell] = useState<boolean>(false);

  const [cloudPlanId, setCloudPlanId] = useState<string>("claude-max");
  const [alreadyOwned, setAlreadyOwned] = useState<boolean>(false);
  const [activeHours, setActiveHours] = useState<number>(3);
  const [customPriceUsd, setCustomPriceUsd] = useState<string>("");

  const isUnifiedPreset =
    presetId.includes("mac") ||
    presetId.includes("strix") ||
    presetId.includes("dgx");

  const profile: MachineProfileInput = useMemo(() => {
    if (presetId === "custom") {
      return {
        label: customUnified
          ? `Custom ${customVramGb} GB Unified (${customEco.toUpperCase()})`
          : customVramGb > 0
            ? `Custom ${customVramGb} GB ${customEco.toUpperCase()} + ${ramGb} GB RAM`
            : `Custom CPU-Only (${ramGb} GB RAM)`,
        vramGb: customVramGb,
        ramGb,
        unifiedMemory: customUnified,
        bandwidthGbS: customBandwidth,
        ecosystem: customEco,
        isBlackwell: customBlackwell,
        nvmeGen,
        os,
        targetContextK,
        workload,
        permissiveLicenseOnly: permissiveOnly,
      };
    }
    const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0]!;
    return {
      ...preset.profile,
      ramGb: isUnifiedPreset ? undefined : ramGb,
      nvmeGen,
      os: presetId.includes("mac") ? "macos" : os,
      targetContextK,
      workload,
      permissiveLicenseOnly: permissiveOnly,
    };
  }, [
    presetId,
    isUnifiedPreset,
    customVramGb,
    customUnified,
    customBandwidth,
    customEco,
    customBlackwell,
    ramGb,
    nvmeGen,
    os,
    targetContextK,
    workload,
    permissiveOnly,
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

  const tableCaptionId = `${uid}-models-caption`;

  return (
    <section className="not-content lm-workbench" aria-label="Rig Auditor and Cloud Comparison">
      <div className="lm-wb-head">
        <div>
          <h2 className="lm-wb-title">Rig Auditor &amp; Cloud Break-Even Workbench</h2>
          <p className="lm-wb-sub">
            Same deterministic engine that backs our remote MCP server at /mcp.
          </p>
        </div>
        <SegmentedTabs
          ariaLabel="Workbench mode"
          value={mode}
          onChange={setMode}
          options={[
            { id: "audit", label: "Audit Machine" },
            { id: "cloud", label: "Compare vs. Cloud" },
          ]}
        />
      </div>

      <div className="lm-controls">
        <div className="lm-field">
          <label htmlFor={`${uid}-preset`}>Machine or GPU</label>
          <select
            id={`${uid}-preset`}
            value={presetId}
            onChange={(e) => {
              const next = e.target.value;
              setPresetId(next);
              const found = PRESETS.find((p) => p.id === next);
              if (found?.profile.os) setOs(found.profile.os);
            }}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="lm-field">
          <label htmlFor={`${uid}-workload`}>Primary workload</label>
          <select
            id={`${uid}-workload`}
            value={workload}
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
            value={targetContextK}
            onChange={(e) => setTargetContextK(Number(e.target.value))}
          >
            <option value={8}>8K tokens</option>
            <option value={32}>32K tokens (recommended)</option>
            <option value={64}>64K tokens</option>
            <option value={128}>128K tokens</option>
          </select>
        </div>

        <div className="lm-field">
          <label htmlFor={`${uid}-os`}>Operating system</label>
          <select
            id={`${uid}-os`}
            value={os}
            onChange={(e) => setOs(e.target.value as "linux" | "macos" | "windows")}
          >
            <option value="linux">Linux (CUDA / ROCm 10.1 / SYCL)</option>
            <option value="macos">macOS (Apple Silicon Metal/MLX)</option>
            <option value="windows">Windows (CUDA / Vulkan)</option>
          </select>
        </div>
      </div>

      {presetId === "custom" ? (
        <div className="lm-controls">
          <div className="lm-field">
            <label htmlFor={`${uid}-cvram`}>VRAM or unified pool (GB)</label>
            <input
              id={`${uid}-cvram`}
              type="number"
              min={0}
              max={1024}
              value={customVramGb}
              onChange={(e) => setCustomVramGb(Number(e.target.value))}
            />
          </div>
          <div className="lm-field">
            <label htmlFor={`${uid}-cram`}>Host system RAM (GB)</label>
            <input
              id={`${uid}-cram`}
              type="number"
              min={8}
              max={1024}
              value={ramGb}
              onChange={(e) => setRamGb(Number(e.target.value))}
            />
          </div>
          <div className="lm-field">
            <label htmlFor={`${uid}-cbw`}>Memory bandwidth (GB/s)</label>
            <input
              id={`${uid}-cbw`}
              type="number"
              min={30}
              max={4000}
              value={customBandwidth}
              onChange={(e) => setCustomBandwidth(Number(e.target.value))}
            />
          </div>
          <div className="lm-field">
            <label htmlFor={`${uid}-ceco`}>Compute ecosystem</label>
            <select
              id={`${uid}-ceco`}
              value={customEco}
              onChange={(e) =>
                setCustomEco(e.target.value as "cuda" | "rocm" | "sycl" | "metal" | "cpu")
              }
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
                checked={customUnified}
                onChange={(e) => setCustomUnified(e.target.checked)}
              />
              <span>Unified memory architecture</span>
            </label>
            <label className="lm-check">
              <input
                type="checkbox"
                checked={customBlackwell}
                onChange={(e) => setCustomBlackwell(e.target.checked)}
              />
              <span>NVIDIA Blackwell (RTX 50 / GB10)</span>
            </label>
          </div>
        </div>
      ) : (
        <div className="lm-controls">
          {!isUnifiedPreset && (
            <div className="lm-field">
              <label htmlFor={`${uid}-ram`}>Host system RAM (for MoE offload)</label>
              <select
                id={`${uid}-ram`}
                value={ramGb}
                onChange={(e) => setRamGb(Number(e.target.value))}
              >
                <option value={32}>32 GB DDR5</option>
                <option value={64}>64 GB DDR5</option>
                <option value={96}>96 GB DDR5 (2x48 GB AM5 sweet spot)</option>
                <option value={128}>128 GB RAM</option>
              </select>
            </div>
          )}
          <div className="lm-field">
            <label htmlFor={`${uid}-nvme`}>NVMe SSD generation</label>
            <select
              id={`${uid}-nvme`}
              value={nvmeGen}
              onChange={(e) => setNvmeGen(Number(e.target.value) as 3 | 4 | 5)}
            >
              <option value={4}>PCIe Gen4 (~7 GB/s)</option>
              <option value={5}>PCIe Gen5 (~13 GB/s)</option>
              <option value={3}>PCIe Gen3 (~3.5 GB/s)</option>
            </select>
          </div>
          <div className="lm-field" style={{ justifyContent: "flex-end", paddingBottom: "0.4rem" }}>
            <label className="lm-check">
              <input
                type="checkbox"
                checked={permissiveOnly}
                onChange={(e) => setPermissiveOnly(e.target.checked)}
              />
              <span>Permissive licenses only (Apache 2.0 / MIT / OpenMDW)</span>
            </label>
          </div>
        </div>
      )}

      {mode === "audit" ? (
        <div role="tabpanel">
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
                Combined VRAM + RAM pool: {audit.totalPoolWithRamGb} GB
              </div>
            </div>
            <div>
              <div className="lm-kpi-label">Estimated late-2026 build cost</div>
              <div className="lm-kpi-value">
                {audit.estimatedBuildCostUsd
                  ? `$${audit.estimatedBuildCostUsd.low.toLocaleString()}–$${audit.estimatedBuildCostUsd.high.toLocaleString()}`
                  : "Custom"}
              </div>
              <div className="lm-kpi-note">
                Includes ~$750 base PC for standalone GPU presets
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

          <div className="lm-section">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={tableCaptionId}
              className="lm-table-wrap"
            >
              <table className="lm-table">
                <caption id={tableCaptionId}>
                  Top fitting models &amp; expected decode throughput
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Fit mode</th>
                    <th scope="col">Quant &amp; KV</th>
                    <th scope="col">Memory</th>
                    <th scope="col">Est. decode</th>
                    <th scope="col">License</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.topModelRecommendations.map((m) => (
                    <tr key={m.modelId}>
                      <th scope="row">
                        {m.modelName}
                        <div style={{ fontSize: "0.75rem", fontWeight: 400, color: "var(--lm-muted)" }}>
                          {m.vendor} &middot; {m.sizeClass}
                        </div>
                      </th>
                      <td data-label="Fit mode">
                        <span
                          className={`lm-status ${
                            m.fitMode === "in_memory" ? "lm-status-ok" : "lm-status-warn"
                          }`}
                        >
                          {m.fitMode === "in_memory" ? "In-Memory" : "Tiered MoE"}
                        </span>
                      </td>
                      <td data-label="Quant & KV">
                        {m.recommendedQuantId} + {m.kvCacheMode}
                      </td>
                      <td data-label="Memory">{m.estimatedMemoryGb} GB</td>
                      <td data-label="Est. decode">
                        <strong>~{m.estimatedDecodeTokS} tok/s</strong>
                      </td>
                      <td data-label="License">{m.license}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lm-section lm-two-col">
            <div>
              <h3 className="lm-section-heading">Matched engine &amp; kernel stack</h3>
              <p style={{ margin: "0 0 0.35rem" }}>
                <strong>{audit.recommendedStack.primary_engine}</strong>
              </p>
              <p className="lm-footnote" style={{ marginTop: 0 }}>
                Alternative: {audit.recommendedStack.alternative_engine}
              </p>
              <p style={{ margin: "0.6rem 0 0.25rem", fontSize: "var(--lm-text-sm)" }}>
                <strong>Quantization &amp; KV:</strong> {audit.recommendedStack.quant_recommendation} ({audit.recommendedStack.kv_cache_recommendation})
              </p>
              <p style={{ margin: "0.25rem 0 0", fontSize: "var(--lm-text-sm)" }}>
                <strong>Kernel / Speculative:</strong> {audit.recommendedStack.kernel_speculative_path}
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
        </div>
      ) : (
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
                Upfront: ${cloudComparison.upfrontCostUsd.toLocaleString()} &middot; Power: ~${cloudComparison.estimatedMonthlyPowerUsd}/mo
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
                  <li key={i} style={{ marginBottom: "0.3rem" }}>{a}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="lm-section-heading">Where cloud still wins</h3>
              <ul style={{ margin: 0, paddingLeft: "1.15rem", fontSize: "var(--lm-text-sm)" }}>
                {cloudComparison.cloudPlan.cloud_advantages.map((a, i) => (
                  <li key={i} style={{ marginBottom: "0.3rem" }}>{a}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
