import { useMemo, useState } from "react";
import type { Hardware } from "@localmaxxing/core/runtime";
import { kb } from "../lib/kb";
import SegmentedTabs from "./SegmentedTabs";

const ECO_COLORS: Record<Hardware["ecosystem"], string> = {
  cuda: "var(--lm-accent)",
  rocm: "var(--lm-red)",
  sycl: "var(--lm-teal)",
  metal: "var(--lm-purple)",
};

const DESKTOP_128_BENCH = [
  {
    name: "Mac Studio M5 Max (~$5,099)",
    color: "var(--lm-purple)",
    baseTok: 47.7,
    optTok: 62.0,
    optTokLabel: "47.7 llama.cpp (MLX faster)",
    basePrefillMin: 2.7,
    optPrefillMin: 2.7,
    optPrefillLabel: "2.7 min (llama.cpp)",
  },
  {
    name: "DGX Spark GB10 (~$7K–$8K)",
    color: "var(--lm-accent)",
    baseTok: 29.0,
    optTok: 97.4,
    optTokLabel: "97.4 tok/s (TensorFold peak)",
    basePrefillMin: 2.8,
    optPrefillMin: 1.12,
    optPrefillLabel: "67 sec (TensorFold)",
  },
  {
    name: "AMD Strix Halo 395 (~$4,000)",
    color: "var(--lm-red)",
    baseTok: 26.6,
    optTok: 51.0,
    optTokLabel: "51.0 tok/s (Hallogen)",
    basePrefillMin: 8.1,
    optPrefillMin: 1.18,
    optPrefillLabel: "71 sec (Hallogen)",
  },
  {
    name: "Beelink Strix Point (~$3,000)",
    color: "var(--lm-border-strong)",
    baseTok: 10.6,
    optTok: 10.6,
    optTokLabel: "10.6 tok/s (no Hallogen)",
    basePrefillMin: 26.8,
    optPrefillMin: 26.8,
    optPrefillLabel: "26.8 min (llama.cpp only)",
  },
];

export default function HardwareFrontierTool() {
  const [filter, setFilter] = useState<"all" | "discrete" | "unified">("all");
  const [selectedId, setSelectedId] = useState<string>("strix-halo-395-128gb");
  const [benchMode, setBenchMode] = useState<"optimized" | "baseline">("optimized");

  const items = useMemo(() => {
    return kb.hardware.filter((h) => {
      if (filter === "discrete") return h.memory_gb <= 32;
      if (filter === "unified") return h.memory_gb >= 64;
      return true;
    });
  }, [filter]);

  const selected =
    kb.hardware.find((h) => h.id === selectedId) ?? items[0] ?? kb.hardware[0]!;

  // Log2 memory axis (10 GB -> 600 GB) & Bandwidth axis (0 -> 2000 GB/s)
  const minLog = Math.log2(10);
  const maxLog = Math.log2(600);
  const xFor = (gb: number) => 64 + ((Math.log2(gb) - minLog) / (maxLog - minLog)) * 556;
  const yFor = (bw: number) => 222 - (Math.min(bw, 2000) / 2000) * 190;

  return (
    <section
      className="not-content lm-workbench"
      aria-label="Hardware Capacity vs Bandwidth Frontier and 128 GB Desktop Benchmarks"
    >
      <div className="lm-wb-head">
        <div>
          <h2 className="lm-wb-title">Hardware Capacity-vs-Bandwidth Frontier</h2>
          <p className="lm-wb-sub">
            Click or focus any point to inspect MSRP vs. late-2026 street pricing, TDP, and software tier.
          </p>
        </div>
        <SegmentedTabs
          ariaLabel="Hardware category filter"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "All hardware" },
            { id: "discrete", label: "Discrete ≤32 GB" },
            { id: "unified", label: "Unified & Pro ≥64 GB" },
          ]}
        />
      </div>

      <div className="lm-section" style={{ borderTop: 0, paddingTop: "0.75rem" }}>
        <div className="lm-svg-wrap">
          <svg
            viewBox="0 0 660 255"
            width="100%"
            role="img"
            aria-label="Scatter plot of memory capacity versus memory bandwidth for consumer GPUs and unified-memory AI desktops"
            style={{ maxWidth: "700px", display: "block" }}
          >
            {[0, 400, 800, 1200, 1600, 2000].map((bw) => (
              <g key={bw}>
                <line
                  x1={64}
                  x2={628}
                  y1={yFor(bw)}
                  y2={yFor(bw)}
                  stroke="var(--lm-border)"
                  strokeDasharray="3 3"
                />
                <text
                  x={54}
                  y={yFor(bw) + 4}
                  fontSize="11"
                  textAnchor="end"
                  fill="var(--lm-muted)"
                >
                  {bw}
                </text>
              </g>
            ))}

            {[16, 24, 32, 64, 128, 256, 512].map((gb) => (
              <text
                key={gb}
                x={xFor(gb)}
                y={244}
                fontSize="11"
                textAnchor="middle"
                fill="var(--lm-muted)"
              >
                {gb} GB
              </text>
            ))}

            {items.map((h) => {
              const isSel = h.id === selected.id;
              const cx = xFor(h.memory_gb);
              const cy = yFor(h.bandwidth_gb_s);
              // Flip label left for >= 96 GB so long names never clip at the right SVG edge
              const flipLeft = h.memory_gb >= 96;
              return (
                <g
                  key={h.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${h.name}: ${h.memory_gb} GB, ${h.bandwidth_gb_s} GB/s`}
                  style={{ cursor: "pointer" }}
                  onClick={() => setSelectedId(h.id)}
                  onFocus={() => setSelectedId(h.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(h.id);
                    }
                  }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSel ? 8.5 : 6}
                    fill={ECO_COLORS[h.ecosystem]}
                    stroke={isSel ? "var(--lm-text)" : "var(--lm-surface)"}
                    strokeWidth={isSel ? 2.5 : 1.5}
                  />
                  {isSel && (
                    <text
                      x={cx + (flipLeft ? -12 : 12)}
                      y={cy + (cy < 45 ? 16 : -10)}
                      textAnchor={flipLeft ? "end" : "start"}
                      fontSize="11.5"
                      fontWeight="700"
                      fill="var(--lm-text)"
                    >
                      {h.name}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        <div
          style={{
            display: "flex",
            gap: "1rem",
            flexWrap: "wrap",
            fontSize: "var(--lm-text-sm)",
            color: "var(--lm-muted)",
            marginTop: "0.35rem",
          }}
        >
          <span><strong style={{ color: ECO_COLORS.cuda }}>●</strong> NVIDIA CUDA</span>
          <span><strong style={{ color: ECO_COLORS.rocm }}>●</strong> AMD ROCm / Vulkan</span>
          <span><strong style={{ color: ECO_COLORS.sycl }}>●</strong> Intel SYCL / Vulkan</span>
          <span><strong style={{ color: ECO_COLORS.metal }}>●</strong> Apple Metal / MLX</span>
        </div>

        <div className="lm-kpi-strip" style={{ marginTop: "0.85rem" }}>
          <div>
            <div className="lm-kpi-label">{selected.role_badge}</div>
            <div className="lm-kpi-value" style={{ fontSize: "1.08rem" }}>{selected.name}</div>
            <div className="lm-kpi-note">{selected.verdict}</div>
          </div>
          <div>
            <div className="lm-kpi-label">Memory &amp; power</div>
            <div className="lm-kpi-value" style={{ fontSize: "1.08rem" }}>
              {selected.memory_gb} GB &middot; {selected.bandwidth_gb_s} GB/s
            </div>
            <div className="lm-kpi-note">
              {selected.memory_type} &middot; {selected.tdp_watts} W &middot; FP8: {selected.fp8_native ? "Yes" : "No"} / FP4: {selected.fp4_native ? "Yes" : "No"}
            </div>
          </div>
          <div>
            <div className="lm-kpi-label">List vs. late-2026 street</div>
            <div className="lm-kpi-value" style={{ fontSize: "1.08rem" }}>
              {selected.street_usd_low
                ? `$${selected.street_usd_low.toLocaleString()}–$${(selected.street_usd_high ?? selected.street_usd_low).toLocaleString()}`
                : selected.msrp_usd
                  ? `$${selected.msrp_usd.toLocaleString()}`
                  : "Used market"}
            </div>
            <div className="lm-kpi-note">
              {selected.msrp_usd ? `MSRP $${selected.msrp_usd.toLocaleString()}` : "Discontinued / used"}
            </div>
          </div>
        </div>
      </div>

      {/* Part 2: 128 GB Desktop Benchmarks */}
      <div className="lm-section">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: "0.85rem",
          }}
        >
          <h3 className="lm-section-heading" style={{ margin: 0 }}>
            Measured 128 GB AI desktop shootout (Qwen3.8-Flash-Next 94 GB Q4)
          </h3>
          <SegmentedTabs
            ariaLabel="Desktop benchmark engine mode"
            value={benchMode}
            onChange={setBenchMode}
            options={[
              { id: "baseline", label: "Baseline llama.cpp" },
              { id: "optimized", label: "Optimized native stack" },
            ]}
          />
        </div>

        <div className="lm-two-col">
          <div>
            <div style={{ fontSize: "var(--lm-text-sm)", fontWeight: 600, color: "var(--lm-muted)", marginBottom: "0.5rem" }}>
              Single-user decode speed (tok/s, higher is better)
            </div>
            {DESKTOP_128_BENCH.map((b) => {
              const val = benchMode === "optimized" ? b.optTok : b.baseTok;
              return (
                <div key={b.name} style={{ marginBottom: "0.65rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", fontSize: "var(--lm-text-sm)" }}>
                    <span>{b.name}</span>
                    <strong>{benchMode === "optimized" ? b.optTokLabel : `${b.baseTok} tok/s`}</strong>
                  </div>
                  <div className="lm-bar-track" style={{ marginTop: "0.25rem" }}>
                    <div
                      className="lm-bar-fill"
                      style={{ width: `${Math.min(100, (val / 100) * 100)}%`, background: b.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            <div style={{ fontSize: "var(--lm-text-sm)", fontWeight: 600, color: "var(--lm-muted)", marginBottom: "0.5rem" }}>
              133K-token prompt prefill time (minutes, lower is better)
            </div>
            {DESKTOP_128_BENCH.map((b) => {
              const val = benchMode === "optimized" ? b.optPrefillMin : b.basePrefillMin;
              return (
                <div key={b.name} style={{ marginBottom: "0.65rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", fontSize: "var(--lm-text-sm)" }}>
                    <span>{b.name}</span>
                    <strong>{benchMode === "optimized" ? b.optPrefillLabel : `${b.basePrefillMin} min`}</strong>
                  </div>
                  <div className="lm-bar-track" style={{ marginTop: "0.25rem" }}>
                    <div
                      className="lm-bar-fill"
                      style={{ width: `${Math.min(100, (val / 28) * 100)}%`, background: b.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
