import { useId, useMemo, useState } from "react";
import { estimateVram, type KvCacheModeId } from "@localmaxxing/core/runtime";
import { kb } from "../lib/kb";
import SegmentedTabs from "./SegmentedTabs";

interface KldPoint {
  label: string;
  bpw: number;
  kld: number;
  color: string;
  dx: number;
  dy: number;
  anchor: "start" | "end" | "middle";
  optimal?: boolean;
}

const KLD_POINTS: KldPoint[] = [
  {
    label: "EXL3 Trellis (0.0066)",
    bpw: 4.05,
    kld: 0.0066,
    color: "var(--lm-accent)",
    dx: -12,
    dy: 16,
    anchor: "middle",
    optimal: true,
  },
  {
    label: "GGUF UD-IQ4_XS (0.0162)",
    bpw: 4.05,
    kld: 0.0162,
    color: "var(--lm-teal)",
    dx: 12,
    dy: 4,
    anchor: "start",
  },
  {
    label: "NVFP4 W4A16 (0.0102)",
    bpw: 4.8,
    kld: 0.0102,
    color: "var(--lm-copper)",
    dx: -12,
    dy: -8,
    anchor: "end",
  },
  {
    label: "NVFP4 W4A4 (0.0244)",
    bpw: 4.8,
    kld: 0.0244,
    color: "var(--lm-copper)",
    dx: -12,
    dy: 4,
    anchor: "end",
  },
  {
    label: "GGUF UD-Q4_K_XL (0.0084)",
    bpw: 5.2,
    kld: 0.0084,
    color: "var(--lm-teal)",
    dx: -10,
    dy: 20,
    anchor: "end",
  },
];

const KV_OPTIONS: Array<{ id: KvCacheModeId; label: string }> = [
  { id: "fp16", label: "FP16 (1.0x)" },
  { id: "fp8", label: "FP8 (0.5x)" },
  { id: "q8_0", label: "Q8_0 (0.5x)" },
  { id: "k8v4", label: "K8V4 (0.375x)" },
  { id: "turbo4", label: "Turbo4 (0.35x)" },
  { id: "q4_0", label: "Q4_0 (0.25x)" },
];

export default function QuantVramTool() {
  const uid = useId();
  const [modelId, setModelId] = useState<string>("qwen3-8-27b");
  const [quantId, setQuantId] = useState<string>("gsq-rco-iq3-s");
  const [contextK, setContextK] = useState<number>(32);
  const [kvMode, setKvMode] = useState<KvCacheModeId>("q8_0");

  const estimate = useMemo(
    () => estimateVram(kb, { modelId, quantId, contextK, kvCacheMode: kvMode }),
    [modelId, quantId, contextK, kvMode],
  );

  const scaleMax =
    estimate.totalGb > 128 ? 512 : estimate.totalGb > 64 ? 256 : 128;
  const wPct = Math.min(100, (estimate.weightsGb / scaleMax) * 100);
  const kvPct = Math.min(100 - wPct, (estimate.kvCacheGb / scaleMax) * 100);
  const ohPct = Math.min(100 - wPct - kvPct, (estimate.overheadGb / scaleMax) * 100);

  // KLD Scatter coordinates (SVG 660x260 with spacious margins so zero labels collide)
  const xFor = (bpw: number) => 66 + ((bpw - 3.5) / 2.0) * 554;
  const yFor = (kld: number) => 210 - (kld / 0.03) * 175;

  return (
    <section
      className="not-content lm-workbench"
      aria-label="Quantization Quality Frontier and VRAM Calculator"
    >
      <div className="lm-wb-head">
        <div>
          <h2 className="lm-wb-title">4-Bit KLD Frontier &amp; Live VRAM Calculator</h2>
          <p className="lm-wb-sub">
            Compare published KL-divergence drift at ~4 bpw and estimate exact deployment memory before downloading.
          </p>
        </div>
      </div>

      {/* Part 1: KLD Scatter */}
      <div className="lm-section" style={{ borderTop: 0, paddingTop: "0.75rem" }}>
        <h3 className="lm-section-heading">
          Measured quality vs. effective bit-width (lower KLD &amp; lower bpw is better)
        </h3>
        <div className="lm-svg-wrap">
          <svg
            viewBox="0 0 660 250"
            width="100%"
            role="img"
            aria-label="Scatter plot comparing KL divergence against effective bits per weight for EXL3, Unsloth Dynamic GGUF, and NVFP4"
            style={{ maxWidth: "700px", display: "block" }}
          >
            {/* Optimal Zone */}
            <rect
              x={xFor(3.5)}
              y={yFor(0.01)}
              width={xFor(4.35) - xFor(3.5)}
              height={yFor(0) - yFor(0.01)}
              fill="var(--lm-accent-soft)"
              rx="4"
            />
            <text
              x={xFor(3.53)}
              y={yFor(0.0012)}
              fontSize="11"
              fill="var(--lm-accent)"
              fontWeight="600"
            >
              Optimal frontier (compact &amp; high fidelity)
            </text>

            {/* Gridlines */}
            {[0, 0.01, 0.02, 0.03].map((k) => (
              <g key={k}>
                <line
                  x1={66}
                  x2={620}
                  y1={yFor(k)}
                  y2={yFor(k)}
                  stroke="var(--lm-border)"
                  strokeDasharray="3 3"
                />
                <text
                  x={56}
                  y={yFor(k) + 4}
                  fontSize="11"
                  textAnchor="end"
                  fill="var(--lm-muted)"
                >
                  {k.toFixed(3)}
                </text>
              </g>
            ))}

            {[3.5, 4.0, 4.5, 5.0, 5.5].map((b) => (
              <text
                key={b}
                x={xFor(b)}
                y={236}
                fontSize="11"
                textAnchor="middle"
                fill="var(--lm-muted)"
              >
                {b.toFixed(1)} bpw
              </text>
            ))}

            {/* Points with manually cleared label positions */}
            {KLD_POINTS.map((pt) => {
              const cx = xFor(pt.bpw);
              const cy = yFor(pt.kld);
              return (
                <g key={pt.label}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={pt.optimal ? 7 : 5.5}
                    fill={pt.color}
                    stroke="var(--lm-surface)"
                    strokeWidth="2"
                  />
                  <text
                    x={cx + pt.dx}
                    y={cy + pt.dy}
                    textAnchor={pt.anchor}
                    fontSize="11.5"
                    fontWeight="600"
                    fill="var(--lm-text)"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Part 2: Live VRAM Calculator */}
      <div className="lm-section">
        <h3 className="lm-section-heading">VRAM &amp; unified memory footprint estimator</h3>

        <div className="lm-controls-2">
          <div className="lm-field">
            <label htmlFor={`${uid}-model`}>Model preset</label>
            <select
              id={`${uid}-model`}
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
            >
              {kb.models
                .filter((m) => m.total_params_b !== null)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.total_params_b}B {m.architecture.replace("_", " ")})
                  </option>
                ))}
            </select>
          </div>

          <div className="lm-field">
            <label htmlFor={`${uid}-quant`}>Quantization format</label>
            <select
              id={`${uid}-quant`}
              value={quantId}
              onChange={(e) => setQuantId(e.target.value)}
            >
              {kb.quantFormats.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name} ({q.effective_bpw} bpw &middot; {q.bytes_per_param} B/p)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ marginTop: "0.95rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div className="lm-field">
            <label htmlFor={`${uid}-ctx`}>Context length: {contextK}K tokens</label>
            <input
              id={`${uid}-ctx`}
              className="lm-range"
              type="range"
              min={8}
              max={256}
              step={8}
              value={contextK}
              onChange={(e) => setContextK(Number(e.target.value))}
            />
          </div>

          <div>
            <div style={{ fontSize: "var(--lm-text-sm)", fontWeight: 600, color: "var(--lm-muted)", marginBottom: "0.25rem" }}>
              KV-cache precision
            </div>
            <SegmentedTabs
              ariaLabel="KV-cache precision mode"
              value={kvMode}
              onChange={setKvMode}
              options={KV_OPTIONS}
            />
          </div>
        </div>

        <div style={{ marginTop: "1.1rem" }}>
          <div className="lm-stack-bar" aria-hidden="true">
            <div style={{ width: `${wPct}%`, background: "var(--lm-accent)" }} />
            <div style={{ width: `${kvPct}%`, background: "var(--lm-copper)" }} />
            <div style={{ width: `${ohPct}%`, background: "var(--lm-border-strong)" }} />
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "0.5rem",
              marginTop: "0.45rem",
              fontSize: "var(--lm-text-sm)",
            }}
          >
            <span>
              <strong style={{ color: "var(--lm-accent)" }}>Weights:</strong> {estimate.weightsGb} GB &middot;{" "}
              <strong style={{ color: "var(--lm-copper)" }}>KV Cache:</strong> {estimate.kvCacheGb} GB &middot;{" "}
              <strong>Overhead:</strong> {estimate.overheadGb} GB &middot;{" "}
              <strong>Total: {estimate.totalGb} GB</strong>
            </span>
            <span style={{ color: "var(--lm-muted)" }}>Scale: 0–{scaleMax} GB</span>
          </div>
        </div>

        <div className="lm-verdict" style={{ marginTop: "0.85rem" }}>
          <p>
            <strong>Hardware fit:</strong> {estimate.fitVerdict}
          </p>
          {estimate.notes.map((n, i) => (
            <p key={i} style={{ fontSize: "var(--lm-text-sm)", color: "var(--lm-muted)" }}>
              {n}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
