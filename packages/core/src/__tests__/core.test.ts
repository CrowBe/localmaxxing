import { describe, expect, it } from "vitest";
import {
  KbSearchIndex,
  auditMachine,
  compareToCloud,
  estimateVram,
  loadKnowledgeBase,
  recommendStack,
  validateKnowledgeBase,
} from "../index.js";

const kb = loadKnowledgeBase();

describe("KnowledgeBase loading & referential integrity", () => {
  it("loads all canonical datasets and wiki articles with zero validation errors", () => {
    const issues = validateKnowledgeBase(kb, {
      referenceDate: new Date("2026-11-30T00:00:00Z"),
    });
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
    expect(kb.sources.length).toBeGreaterThanOrEqual(170);
    expect(kb.models.length).toBeGreaterThanOrEqual(25);
    expect(kb.hardware.length).toBeGreaterThanOrEqual(15);
    expect(kb.engines.length).toBeGreaterThanOrEqual(14);
    expect(kb.articles.length).toBeGreaterThanOrEqual(8);
  });
});

describe("VRAM & KV-Cache Calculator", () => {
  it("matches handbook calibration for Qwen3.8-27B + GSQ-RCO IQ3_S + 32K Q8_0 (~16.7-16.8 GB)", () => {
    const est = estimateVram(kb, {
      modelId: "qwen3-8-27b",
      quantId: "gsq-rco-iq3-s",
      contextK: 32,
      kvCacheMode: "q8_0",
    });
    expect(est.weightsGb).toBeCloseTo(11.8, 1);
    expect(est.kvCacheGb).toBeCloseTo(3.7, 1);
    expect(est.overheadGb).toBeCloseTo(1.2, 1);
    expect(est.totalGb).toBeGreaterThanOrEqual(16.6);
    expect(est.totalGb).toBeLessThanOrEqual(16.9);
    expect(est.fitVerdict).toContain("24 GB");
  });

  it("reflects Qwen3.5-9B hybrid-linear 4.3 GB KV cache at 128K FP16 vs Granite 4.2 8B 21.5 GB", () => {
    const qwen = estimateVram(kb, {
      modelId: "qwen3-5-9b",
      quantId: "gguf-q4-k-m",
      contextK: 128,
      kvCacheMode: "fp16",
    });
    const granite = estimateVram(kb, {
      modelId: "granite-4-2-8b",
      quantId: "gguf-q4-k-m",
      contextK: 128,
      kvCacheMode: "fp16",
    });
    expect(qwen.kvCacheGb).toBeCloseTo(4.3, 1);
    expect(granite.kvCacheGb).toBeCloseTo(21.5, 1);
  });

  it("warns when using FP16 KV cache above 32K context", () => {
    const est = estimateVram(kb, {
      modelId: "gemma-4-31b",
      contextK: 64,
      kvCacheMode: "fp16",
    });
    expect(est.notes.some((n) => n.includes("K8V4"))).toBe(true);
  });
});

describe("Stack Recommender", () => {
  it("returns exact SM120 Blackwell FA2 watch-out for consumer RTX 50xx", () => {
    const rec = recommendStack(kb, "nvidia_blackwell", "single_user_quality");
    expect(rec.matchedExact).toBe(true);
    expect(rec.stack.primary_engine).toContain("ExLlamaV3");
    expect(rec.stack.watch_out).toContain("SM120");
  });

  it("falls back cleanly when an uncommon platform+workload pair is requested", () => {
    const rec = recommendStack(kb, "intel_arc_pro", "giant_moe_streaming");
    expect(rec.matchedExact).toBe(false);
    expect(rec.stack.platform).toBe("intel_arc_pro");
  });
});

describe("Rig Auditor & Upgrade Path Advisor", () => {
  it("audits RTX 5060 Ti 16 GB + 32 GB RAM and diagnoses RAM & VRAM bottlenecks", () => {
    const audit = auditMachine(kb, {
      hardwareId: "rtx-5060-ti-16gb",
      ramGb: 32,
      nvmeGen: 4,
    });
    expect(audit.rigTier).toBe("entry_gpu");
    expect(audit.topModelRecommendations.length).toBeGreaterThan(0);
    expect(audit.bottlenecks.some((b) => b.includes("Host RAM"))).toBe(true);
    expect(audit.bottlenecks.some((b) => b.includes("SM120"))).toBe(true);
    expect(audit.upgradePaths.some((u) => u.id === "ram-64-128gb-moe-unlock")).toBe(
      true,
    );
  });

  it("audits AMD Strix Halo 395 128 GB and recommends 120B-180B MoEs + Hallogen stack", () => {
    const audit = auditMachine(kb, {
      hardwareId: "strix-halo-395-128gb",
      os: "linux",
    });
    expect(audit.rigTier).toBe("prosumer_unified");
    expect(audit.recommendedStack.primary_engine).toContain("Hallogen");
    expect(
      audit.topModelRecommendations.some(
        (m) => m.sizeClass === "medium" && m.fitMode === "in_memory",
      ),
    ).toBe(true);
  });

  it("flags Windows ROCm caveat on AMD Radeon AI PRO R9700", () => {
    const audit = auditMachine(kb, {
      hardwareId: "radeon-ai-pro-r9700",
      os: "windows",
      ramGb: 64,
    });
    expect(audit.bottlenecks.some((b) => b.includes("Windows ROCm"))).toBe(true);
  });
});

describe("Cloud Subscription Comparator", () => {
  it("computes realistic break-even for Strix Halo 128 GB vs Claude Ultra ($200/mo)", () => {
    const cmp = compareToCloud(kb, {
      cloudPlanId: "claude-ultra",
      machine: { hardwareId: "strix-halo-395-128gb" },
    });
    expect(cmp.upfrontCostUsd).toBe(3900);
    expect(cmp.breakEvenMonthsFullLocal).toBeGreaterThan(15);
    expect(cmp.breakEvenMonthsFullLocal).toBeLessThan(26);
    expect(cmp.honestRecommendation).toContain("Strong financial");
  });

  it("gives $0 break-even when machine is already owned", () => {
    const cmp = compareToCloud(kb, {
      cloudPlanId: "claude-pro",
      machine: { hardwareId: "mac-studio-m5-max-128gb" },
      alreadyOwned: true,
    });
    expect(cmp.upfrontCostUsd).toBe(0);
    expect(cmp.breakEvenMonthsFullLocal).toBe(0);
    expect(cmp.honestRecommendation).toContain("already own");
  });
});

describe("Unified Search Index", () => {
  it("finds both structured entities and wiki articles with relevant ranking", () => {
    const idx = new KbSearchIndex(kb);
    const hits = idx.search("Strix Halo Hallogen");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.id === "hardware:strix-halo-395-128gb")).toBe(true);

    const kvHits = idx.search("K8V4 TurboQuant", { type: "article" });
    expect(kvHits.length).toBeGreaterThan(0);
    expect(kvHits[0]?.id).toContain("quantization");
  });
});
