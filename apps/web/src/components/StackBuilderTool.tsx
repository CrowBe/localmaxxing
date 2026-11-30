import { useId, useMemo, useState } from "react";
import {
  recommendStack,
  type HardwarePlatform,
  type WorkloadType,
} from "@localmaxxing/core/runtime";
import { kb } from "../lib/kb";
import CopyCommandBox from "./CopyCommandBox";
import SegmentedTabs from "./SegmentedTabs";

const PLATFORMS: Array<{ id: HardwarePlatform; label: string }> = [
  { id: "nvidia_blackwell", label: "NVIDIA Blackwell (RTX 50xx / GB10)" },
  { id: "nvidia_ampere_ada", label: "NVIDIA Ampere / Ada (RTX 30xx / 40xx)" },
  { id: "amd_rdna4_strix", label: "AMD RDNA4 / Strix Halo (R9700 / 395)" },
  { id: "apple_silicon", label: "Apple Silicon (M4 / M5 Pro, Max, Ultra)" },
  { id: "intel_arc_pro", label: "Intel Arc Pro (B60 / B70)" },
  { id: "cpu_browser", label: "CPU-Only / Browser WebGPU" },
];

const WORKLOADS: Array<{ id: WorkloadType; label: string }> = [
  { id: "single_user_quality", label: "Single-user quality" },
  { id: "giant_moe_streaming", label: "Giant MoE streaming" },
  { id: "multi_user_agents", label: "Multi-user / agents" },
  { id: "quickstart_coding", label: "Quickstart coding" },
];

export default function StackBuilderTool() {
  const uid = useId();
  const [platform, setPlatform] = useState<HardwarePlatform>("nvidia_blackwell");
  const [workload, setWorkload] = useState<WorkloadType>("single_user_quality");

  const rec = useMemo(() => recommendStack(kb, platform, workload), [platform, workload]);

  return (
    <section
      className="not-content lm-workbench"
      aria-label="Interactive Local Inference Stack Builder and MoE Offloading"
    >
      <div className="lm-wb-head">
        <div>
          <h2 className="lm-wb-title">Inference Stack Builder &amp; Three-Tier MoE Offloading</h2>
          <p className="lm-wb-sub">
            Select your hardware platform and workload for a matched engine, quantization, kernel path, and launch command.
          </p>
        </div>
      </div>

      <div style={{ marginTop: "0.95rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
        <div className="lm-field" style={{ maxWidth: "420px" }}>
          <label htmlFor={`${uid}-platform`}>Hardware platform</label>
          <select
            id={`${uid}-platform`}
            value={platform}
            onChange={(e) => setPlatform(e.target.value as HardwarePlatform)}
          >
            {PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div style={{ fontSize: "var(--lm-text-sm)", fontWeight: 600, color: "var(--lm-muted)", marginBottom: "0.25rem" }}>
            Primary workload
          </div>
          <SegmentedTabs
            ariaLabel="Primary inference workload"
            value={workload}
            onChange={setWorkload}
            options={WORKLOADS}
          />
        </div>
      </div>

      {rec.fallbackNote && <p className="lm-footnote">{rec.fallbackNote}</p>}

      <div className="lm-kpi-strip" style={{ marginTop: "1rem" }}>
        <div>
          <div className="lm-kpi-label">Primary engine stack</div>
          <div className="lm-kpi-value" style={{ fontSize: "1.05rem" }}>
            {rec.stack.primary_engine}
          </div>
          <div className="lm-kpi-note">Alt: {rec.stack.alternative_engine}</div>
        </div>
        <div>
          <div className="lm-kpi-label">Quantization &amp; KV cache</div>
          <div className="lm-kpi-value" style={{ fontSize: "1.05rem" }}>
            {rec.stack.quant_recommendation}
          </div>
          <div className="lm-kpi-note">KV: {rec.stack.kv_cache_recommendation}</div>
        </div>
        <div>
          <div className="lm-kpi-label">Kernel &amp; speculative path</div>
          <div style={{ fontSize: "var(--lm-text-sm)", marginTop: "0.2rem", color: "var(--lm-text)" }}>
            {rec.stack.kernel_speculative_path}
          </div>
        </div>
      </div>

      <div className="lm-alert">
        <strong>Hardware / engine watch-out:</strong> {rec.stack.watch_out}
      </div>

      <CopyCommandBox
        command={rec.stack.launch_command}
        label="Copy stack launch command"
      />

      {/* Three-Tier MoE Architecture Schematic */}
      <div className="lm-section">
        <h3 className="lm-section-heading">
          Three-tier MoE offloading architecture (VRAM &rarr; Host RAM &rarr; NVMe SSD)
        </h3>
        <div className="lm-svg-wrap">
          <svg
            viewBox="0 0 680 212"
            width="100%"
            role="img"
            aria-label="Diagram showing GPU VRAM tier 1, Host System RAM tier 2, NVMe SSD tier 3, and overlapped compute and prefetch execution"
            style={{ maxWidth: "700px", display: "block" }}
          >
            <rect x="8" y="8" width="384" height="54" rx="8" fill="var(--lm-accent-soft)" stroke="var(--lm-accent)" strokeWidth="1.5" />
            <text x="200" y="27" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--lm-accent)">
              Tier 1 · GPU VRAM (Pinned Attention + Hot Experts + Active KV)
            </text>
            <text x="200" y="48" textAnchor="middle" fontSize="10.5" fill="var(--lm-text)">
              Shared layers &amp; router · Hot expert cache · Fast active KV
            </text>

            <text x="200" y="77" textAnchor="middle" fontSize="10" fill="var(--lm-muted)">
              &#9650; Lookahead prefetch over PCIe
            </text>

            <rect x="8" y="84" width="384" height="54" rx="8" fill="var(--lm-green-soft)" stroke="var(--lm-teal)" strokeWidth="1.5" />
            <text x="200" y="103" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--lm-teal)">
              Tier 2 · Host System RAM (Warm Pool + CPU SIMD Fallback)
            </text>
            <text x="200" y="124" textAnchor="middle" fontSize="10.5" fill="var(--lm-text)">
              Warm experts · Long-context KV · AVX-512 concurrent fallback
            </text>

            <text x="200" y="153" textAnchor="middle" fontSize="10" fill="var(--lm-muted)">
              &#9650; Direct uncached read-only I/O (zero flash wear)
            </text>

            <rect x="8" y="160" width="384" height="44" rx="8" fill="var(--lm-surface-subtle)" stroke="var(--lm-border-strong)" strokeWidth="1.5" />
            <text x="200" y="186" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--lm-text)">
              Tier 3 · NVMe SSD (Cold Experts · &ge;95.9–97.8% Cache Hit Target)
            </text>

            <rect x="412" y="44" width="260" height="120" rx="8" fill="var(--lm-surface-subtle)" stroke="var(--lm-border)" />
            <text x="542" y="66" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--lm-text)">
              Overlapped Execution
            </text>
            <rect x="428" y="78" width="166" height="26" rx="6" fill="var(--lm-accent)" />
            <text x="511" y="95" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--lm-accent-text)">
              Layer N GPU Compute
            </text>
            <rect x="486" y="112" width="170" height="26" rx="6" fill="var(--lm-teal)" />
            <text x="571" y="129" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#ffffff">
              Layer N+1 Expert Prefetch
            </text>
            <text x="542" y="154" textAnchor="middle" fontSize="9.5" fill="var(--lm-muted)">
              Topic switches trigger temporary cache-miss stalls
            </text>
          </svg>
        </div>
      </div>

      {/* MoE Offloading Throughput Chart */}
      <div className="lm-section">
        <h3 className="lm-section-heading">MoE offloading throughput by engine (tokens / sec)</h3>
        {kb.moeOffloadBenchmarks.map((b) => {
          const pct = Math.min(100, (b.decode_tok_s_high / 100) * 100);
          const color =
            b.harness_type === "controlled_ram"
              ? "var(--lm-accent)"
              : b.harness_type === "vendor_ssd"
                ? "var(--lm-copper)"
                : "var(--lm-border-strong)";
          return (
            <div key={b.label} style={{ marginBottom: "0.7rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", fontSize: "var(--lm-text-sm)" }}>
                <span>
                  {b.label}{" "}
                  <span style={{ color: "var(--lm-muted)" }}>({b.evidence_tier})</span>
                </span>
                <strong>
                  {b.decode_tok_s_low === b.decode_tok_s_high
                    ? `${b.decode_tok_s_high} tok/s`
                    : `${b.decode_tok_s_low}–${b.decode_tok_s_high} tok/s`}
                </strong>
              </div>
              <div className="lm-bar-track" style={{ marginTop: "0.25rem" }}>
                <div className="lm-bar-fill" style={{ width: `${Math.max(1.5, pct)}%`, background: color }} />
              </div>
            </div>
          );
        })}
        <p className="lm-footnote">
          Harness note: Strata, llama.cpp, vLLM, and naive offload rows reflect comparative RAM-resident expert pools. Magnitude&apos;s 41 tok/s bar is a first-party vendor claim (2-bit + 64K + speculative decoding from PCIe 4.0 SSD) and is not from the same controlled harness.
        </p>
      </div>
    </section>
  );
}
