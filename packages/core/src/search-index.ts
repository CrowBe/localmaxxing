import MiniSearch from "minisearch";
import type { KnowledgeBase } from "./schema.js";

export type SearchDocumentType =
  | "article"
  | "model"
  | "hardware"
  | "quant"
  | "engine"
  | "cloud_baseline"
  | "upgrade_path";

export interface SearchDocument {
  id: string;
  type: SearchDocumentType;
  title: string;
  section: string;
  summary: string;
  body: string;
  lastVerified: string;
  sourceIds: string[];
}

export interface SearchHit {
  id: string;
  type: SearchDocumentType;
  title: string;
  section: string;
  summary: string;
  lastVerified: string;
  sourceIds: string[];
  score: number;
}

export class KbSearchIndex {
  private readonly mini: MiniSearch<SearchDocument>;
  private readonly docsById = new Map<string, SearchDocument>();

  constructor(kb: KnowledgeBase) {
    this.mini = new MiniSearch<SearchDocument>({
      fields: ["title", "summary", "body", "section"],
      storeFields: ["id", "type", "title", "section", "summary", "lastVerified", "sourceIds"],
      searchOptions: {
        boost: { title: 3, summary: 2 },
        fuzzy: 0.15,
        prefix: true,
      },
    });

    const docs: SearchDocument[] = [];

    for (const a of kb.articles) {
      docs.push({
        id: `article:${a.slug}`,
        type: "article",
        title: a.title,
        section: a.section,
        summary: a.description,
        body: a.body,
        lastVerified: a.last_verified,
        sourceIds: [],
      });
    }

    for (const m of kb.models) {
      docs.push({
        id: `model:${m.id}`,
        type: "model",
        title: `${m.name} (${m.vendor})`,
        section: `models/${m.size_class}`,
        summary: `${m.size_class} ${m.architecture} ${m.license} — ${m.strengths}`,
        body: `${m.hardware_fit_summary} ${m.caveats.join(" ")} ${m.benchmarks.map((b) => `${b.metric} ${b.value}${b.unit}`).join(" ")}`,
        lastVerified: m.observed_at,
        sourceIds: m.source_ids,
      });
    }

    for (const h of kb.hardware) {
      docs.push({
        id: `hardware:${h.id}`,
        type: "hardware",
        title: h.name,
        section: `hardware/${h.category}`,
        summary: `${h.role_badge} · ${h.memory_gb} GB ${h.memory_type} · ${h.bandwidth_gb_s} GB/s · ${h.ecosystem}`,
        body: `${h.verdict} ${h.caveats.join(" ")}`,
        lastVerified: h.observed_at,
        sourceIds: h.source_ids,
      });
    }

    for (const q of kb.quantFormats) {
      docs.push({
        id: `quant:${q.id}`,
        type: "quant",
        title: q.name,
        section: "quantization",
        summary: `${q.layer_type} · ${q.effective_bpw} bpw · ${q.best_use_case}`,
        body: `${q.caveats.join(" ")} ${q.engines.join(" ")}`,
        lastVerified: q.observed_at,
        sourceIds: q.source_ids,
      });
    }

    for (const e of kb.engines) {
      docs.push({
        id: `engine:${e.id}`,
        type: "engine",
        title: e.name,
        section: `engines/${e.domain}`,
        summary: `${e.niche} — ${e.strengths}`,
        body: `${e.hardware_support.join(" ")} ${e.formats_supported.join(" ")} ${e.caveats.join(" ")}`,
        lastVerified: e.observed_at,
        sourceIds: e.source_ids,
      });
    }

    for (const c of kb.cloudBaselines) {
      docs.push({
        id: `cloud_baseline:${c.id}`,
        type: "cloud_baseline",
        title: `${c.provider} ${c.plan_name} ($${c.monthly_usd}/mo)`,
        section: "cloud-vs-local",
        summary: c.honest_verdict,
        body: `${c.flagship_tier_label} ${c.local_advantages.join(" ")} ${c.cloud_advantages.join(" ")}`,
        lastVerified: c.observed_at,
        sourceIds: c.source_ids,
      });
    }

    for (const u of kb.upgradePaths) {
      docs.push({
        id: `upgrade_path:${u.id}`,
        type: "upgrade_path",
        title: u.title,
        section: "upgrade-paths",
        summary: `${u.what_to_change} -> ${u.expected_gain}`,
        body: u.watch_outs.join(" "),
        lastVerified: kb.meta.last_updated,
        sourceIds: u.source_ids,
      });
    }

    for (const d of docs) {
      this.docsById.set(d.id, d);
    }
    this.mini.addAll(docs);
  }

  search(
    query: string,
    options?: {
      type?: SearchDocumentType;
      section?: string;
      limit?: number;
    },
  ): SearchHit[] {
    const raw = this.mini.search(query);
    const filtered = raw.filter((r) => {
      const doc = this.docsById.get(String(r.id));
      if (!doc) return false;
      if (options?.type && doc.type !== options.type) return false;
      if (options?.section && !doc.section.startsWith(options.section)) {
        return false;
      }
      return true;
    });

    const limit = options?.limit ?? 10;
    return filtered.slice(0, limit).map((r) => {
      const doc = this.docsById.get(String(r.id))!;
      return {
        id: doc.id,
        type: doc.type,
        title: doc.title,
        section: doc.section,
        summary: doc.summary,
        lastVerified: doc.lastVerified,
        sourceIds: doc.sourceIds,
        score: Math.round(r.score * 100) / 100,
      };
    });
  }
}
