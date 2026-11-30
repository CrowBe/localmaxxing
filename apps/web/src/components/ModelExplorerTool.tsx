import { useId, useMemo, useState } from "react";
import type { Model, ModelSizeClass } from "@localmaxxing/core/runtime";
import { kb } from "../lib/kb";
import SegmentedTabs from "./SegmentedTabs";

const TIERS: Array<{ id: ModelSizeClass; label: string; subtitle: string }> = [
  { id: "tiny", label: "Tiny (≤4B)", subtitle: "Phones, 8 GB laptops & WebGPU tabs" },
  { id: "small", label: "Small (7–15B)", subtitle: "8–16 GB single GPUs & 16 GB laptops" },
  { id: "workstation", label: "Workstation (20–35B)", subtitle: "Single 24–32 GB GPU or 32–48 GB Mac" },
  { id: "medium", label: "Medium (40–180B)", subtitle: "64–128 GB unified memory or dual GPU" },
  { id: "frontier", label: "Frontier (>180B)", subtitle: "256–512 GB Mac Studio Ultra or SSD streaming" },
];

export default function ModelExplorerTool() {
  const uid = useId();
  const [tier, setTier] = useState<ModelSizeClass>("workstation");
  const [permissiveOnly, setPermissiveOnly] = useState<boolean>(false);
  const [scale, setScale] = useState<"linear" | "log">("linear");
  const [sortBy, setSortBy] = useState<"rank" | "total" | "active" | "context">("rank");
  const [selectedId, setSelectedId] = useState<string>("inkling-2-mini");

  const models = useMemo(() => {
    const filtered = kb.models.filter((m) => {
      if (m.size_class !== tier) return false;
      if (permissiveOnly && !m.permissive_license) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === "total") return (b.total_params_b ?? 0) - (a.total_params_b ?? 0);
      if (sortBy === "active") return (b.active_params_b ?? 0) - (a.active_params_b ?? 0);
      if (sortBy === "context") return (b.context_native_k ?? 0) - (a.context_native_k ?? 0);
      return (a.rank ?? 99) - (b.rank ?? 99);
    });
  }, [tier, permissiveOnly, sortBy]);

  const maxTotal = useMemo(
    () => Math.max(1, ...models.map((m) => m.total_params_b ?? 0)),
    [models],
  );

  const barPct = (val: number | null) => {
    if (!val || val <= 0) return 0;
    if (scale === "log") {
      return Math.min(100, (Math.log10(val + 1) / Math.log10(maxTotal + 1)) * 100);
    }
    return Math.min(100, (val / maxTotal) * 100);
  };

  const activeColor = (m: Model) => {
    if (m.architecture === "looped_moe") return "var(--lm-copper)";
    if (m.architecture === "moe") return "var(--lm-teal)";
    return "var(--lm-accent)";
  };

  const tierInfo = TIERS.find((t) => t.id === tier)!;

  return (
    <section className="not-content lm-workbench" aria-label="Open-Weight Model Explorer">
      <div className="lm-wb-head">
        <div>
          <h2 className="lm-wb-title">Open-Weight Model Explorer</h2>
          <p className="lm-wb-sub">
            Compare total parameter footprint (VRAM/RAM capacity) against active parameters per token (decode speed).
          </p>
        </div>
      </div>

      <div style={{ marginTop: "0.75rem" }}>
        <SegmentedTabs
          ariaLabel="Model hardware size class"
          value={tier}
          onChange={(next) => {
            setTier(next);
            const first = kb.models.find((m) => m.size_class === next);
            if (first) setSelectedId(first.id);
          }}
          options={TIERS.map((t) => ({ id: t.id, label: t.label }))}
        />
      </div>

      <div className="lm-controls" style={{ alignItems: "end" }}>
        <div className="lm-field">
          <label htmlFor={`${uid}-sort`}>Sort models by</label>
          <select
            id={`${uid}-sort`}
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "rank" | "total" | "active" | "context")}
          >
            <option value="rank">Editorial rank</option>
            <option value="total">Total parameters (largest first)</option>
            <option value="active">Active parameters (largest first)</option>
            <option value="context">Native context window</option>
          </select>
        </div>

        <div className="lm-field">
          <label htmlFor={`${uid}-scale`}>Parameter bar scale</label>
          <select
            id={`${uid}-scale`}
            value={scale}
            onChange={(e) => setScale(e.target.value as "linear" | "log")}
          >
            <option value="linear">Linear scale</option>
            <option value="log">Logarithmic scale</option>
          </select>
        </div>

        <div className="lm-field" style={{ paddingBottom: "0.45rem" }}>
          <label className="lm-check">
            <input
              type="checkbox"
              checked={permissiveOnly}
              onChange={(e) => setPermissiveOnly(e.target.checked)}
            />
            <span>Permissive licenses only</span>
          </label>
        </div>
      </div>

      <p className="lm-footnote" style={{ marginTop: "0.75rem", marginBottom: "0.5rem" }}>
        <strong>{tierInfo.label}</strong> &middot; {tierInfo.subtitle}. Select any row to inspect strengths, hardware fit, and caveats.
      </p>

      <div className="lm-row-list">
        {models.map((m) => {
          const isSelected = m.id === selectedId;
          const activeVal = m.effective_params_b ?? m.active_params_b;
          const activePct =
            m.total_params_b && activeVal
              ? Math.round((activeVal / m.total_params_b) * 100)
              : null;
          const topBench = m.benchmarks[0];

          return (
            <div
              key={m.id}
              className="lm-row-item"
              data-selected={isSelected ? "true" : "false"}
              role="button"
              tabIndex={0}
              aria-expanded={isSelected}
              onClick={() => setSelectedId(m.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedId(m.id);
                }
              }}
            >
              <div className="lm-model-row-grid">
                <div>
                  <div style={{ fontWeight: 700, color: "var(--lm-text)" }}>
                    {m.rank ? `#${m.rank} ` : ""}
                    {m.name}
                  </div>
                  <div style={{ fontSize: "var(--lm-text-sm)", color: "var(--lm-muted)" }}>
                    {m.vendor} &middot; {m.architecture.replace("_", " ")} &middot;{" "}
                    {m.context_native_k ? `${m.context_native_k}K ctx` : "Context undisclosed"}
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                    <div className="lm-bar-track">
                      <div
                        className="lm-bar-fill"
                        style={{
                          width: `${barPct(m.total_params_b)}%`,
                          background: "var(--lm-border-strong)",
                        }}
                      />
                    </div>
                    <span style={{ fontSize: "0.78rem", minWidth: "78px", color: "var(--lm-muted)" }}>
                      {m.total_params_b ? `${m.total_params_b}B total` : "Undisclosed"}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                    <div className="lm-bar-track">
                      <div
                        className="lm-bar-fill"
                        style={{
                          width: `${barPct(activeVal ?? null)}%`,
                          background: activeColor(m),
                        }}
                      />
                    </div>
                    <span style={{ fontSize: "0.78rem", minWidth: "78px", fontWeight: 600 }}>
                      {activeVal ? `${activeVal}B act.` : "N/A"}
                      {activePct !== null ? ` (${activePct}%)` : ""}
                    </span>
                  </div>
                </div>

                <div style={{ textAlign: "right", fontSize: "var(--lm-text-sm)" }}>
                  <div
                    style={{
                      fontWeight: 600,
                      color: m.permissive_license ? "var(--lm-green)" : "var(--lm-copper)",
                    }}
                  >
                    {m.license}
                  </div>
                  {topBench && (
                    <div style={{ marginTop: "0.15rem", color: "var(--lm-muted)" }}>
                      <strong style={{ color: "var(--lm-text)" }}>
                        {topBench.value}
                        {topBench.unit === "%" ? "%" : ` ${topBench.unit}`}
                      </strong>{" "}
                      {topBench.metric} ({topBench.evidence_tier})
                    </div>
                  )}
                </div>
              </div>

              {isSelected && (
                <div
                  style={{
                    marginTop: "0.75rem",
                    paddingTop: "0.65rem",
                    borderTop: "1px solid var(--lm-border)",
                    fontSize: "var(--lm-text-sm)",
                  }}
                >
                  <p style={{ margin: "0 0 0.3rem" }}>
                    <strong>Strengths:</strong> {m.strengths}
                  </p>
                  <p style={{ margin: "0 0 0.3rem" }}>
                    <strong>Hardware fit:</strong> {m.hardware_fit_summary}
                  </p>
                  {m.caveats.length > 0 && (
                    <p style={{ margin: 0, color: "var(--lm-copper)" }}>
                      <strong>Caveats:</strong> {m.caveats.join(" ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
