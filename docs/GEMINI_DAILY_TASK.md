# Daily Gemini Research Task & T3 Code PR Listener

This document contains the canonical prompt for your daily Gemini scheduled task and the contract between the generated Google Doc and the lightweight T3 Code listener (`scripts/update/check-gemini-report.ts`).

---

## 1. Gemini Scheduled Task Prompt (Google Drive Live-Brief Mode — Recommended)

Gemini's web app relies on Google Search grounding and often fails to fetch unindexed raw `.md`/`.yaml` URLs directly (even on public repos), whereas it has **native Google Drive access** to the `LocalMaxxing Daily Reports` folder.

After every deploy, the daily T3 listener automatically syncs the freshly built `packages/core/dist/research-brief.md` into a Google Doc in `LocalMaxxing Daily Reports` titled **`LocalMaxxing Research Brief (Live)`** (and it is also published publicly at `https://localai.smartlikeacrow.com/research-brief.md`).

Paste this permanent pointer prompt into your scheduled Gemini task once:

```markdown
Open and read the Google Doc titled `LocalMaxxing Research Brief (Live)` in my Google Drive folder `LocalMaxxing Daily Reports` (if unavailable, fall back to `https://localai.smartlikeacrow.com/research-brief.md`).

Follow every instruction in that brief to run today's 24–72 hour local AI inference research sweep using its live backlog, active debates, coverage gaps, verification rules, and exact YAML output format.

Write the resulting Markdown report to a single new Google Doc in `LocalMaxxing Daily Reports` titled `LocalMaxxing Daily Signal — YYYY-MM-DD` (using today's ISO date). Enforce the 7-day rolling retention rule on `LocalMaxxing Daily Signal — *` reports only (never delete `LocalMaxxing Research Brief (Live)`). Do not force-resolve disputed claims — tag contested vendor claims as `evidence_tier: "disputed"`.
```

---

## 2. Canonical Fallback Prompt & Schema Reference

```markdown
You are the daily research analyst for **LocalMaxxing**, a structured knowledge base covering local AI inference (open-weight models, quantization, hardware, inference engines, stack recipes, upgrade paths, and cloud/API baselines).

## Objective
Run a daily sweep covering the **past 24–72 hours** (use today's ISO date `YYYY-MM-DD`) for material, verifiable updates to the local AI inference ecosystem. Produce **one Google Doc** in the Drive folder `LocalMaxxing Daily Reports` titled:
`LocalMaxxing Daily Signal — YYYY-MM-DD`

**Retention rule:** Keep only the **7 most recent daily reports** in `LocalMaxxing Daily Reports`. If your Drive tool supports removing/trashing older files, delete or move to Trash any `LocalMaxxing Daily Signal — *` doc older than 7 days; otherwise, list any expired doc titles in the `cleanup_candidates` frontmatter field so the downstream script can prune them.

---

## 1. Sources to Check (in priority order)
Prefer primary, linkable sources over aggregator blogs or rumors:
1. **Engine & Runtime Releases / Changelogs (GitHub Releases, PRs, official blogs):**
   - **Emerging & specialized engine stacks (high priority):**
     - **Basalt** (`jesdga95/basalt` — MIT Blackwell C++/CUDA MoE engine, RAM tiering, DFlash 2, `--kv nvfp4`/`k8v5`)
     - **SGLang Paged Experts** (`sgl-project/sglang` — 3-tier GPU/RAM/NVMe paging & Intel XPU USM offload)
     - **Strata** & **RustingStrata** (MoE expert streaming, Xolotl Direct NVMe tiering, RTX 30/40 verification)
     - **Magnitude** (`magnitudedev/magnitude` — 3-tier VRAM/RAM/NVMe streaming, TileLang/TVM autotuned kernels, independent tok/s benchmarks)
     - **TensorFold** (open-source zero-Python Zig CUDA/Metal engine, DGX Spark GB10 / Omarchy 4.6 pairing) & **Hallogen** (AMD Strix Halo optimizer)
     - **Any newly emerging local inference engine/stack** gaining real adoption (e.g., `DGPP`, `oMLX`, `mistral.rs`, `LlamaWeb`, `ik_llama.cpp`, `KTransformers`, `LMCache`, DFlash/MTP/Humming backends).
   - **Core engines:** `ggml-org/llama.cpp`, `vllm-project/vllm`, `sgl-project/sglang`, `turboderp-org/exllamav3`, `NVIDIA/TensorRT-LLM`, `ml-explore/mlx-lm`, `ollama/ollama`, LM Studio / `llmster`, `LostRuins/koboldcpp`.
2. **Open-Weight Model Releases & Model Cards (Chat, VLM, Embeddings, Audio):**
   - Hugging Face model cards, vendor release posts (Qwen, DeepSeek, GLM, Gemma, Llama, Mistral, Nemotron, Phi, Hunyuan, Inkling, Amazon Ergo, Ai2 Olmicro, IBM Granite, etc.), and independent leaderboards (Artificial Analysis, LiveCodeBench, SWE-bench Verified, DeepSWE, AIME, BFCL/tool-calling).
   - **Backlog check:** Read `unknown_fields_backlog` in `data/kb-meta.yaml` (or `https://localai.smartlikeacrow.com/research-brief.md`) rather than relying on a static list.
3. **Quantization & KV-Cache Research:**
   - Unsloth Dynamic GGUF updates, ISTA-DASLab GSQ-RCO, EXL3/QTIP, IQK/BitNet, NVFP4/MXFP4/FP8 kernels, KV-cache compression (`K8V4`, `K8V5`, `TurboQuant`, `--kv nvfp4`, Hadamard 4-bit KV).
4. **Hardware Pricing & Benchmarks:**
   - Material (>10%) street-price shifts or new SKU launches for NVIDIA RTX 50/40/30 series & RTX PRO 6000 / DGX Spark GB10 / RTX Spark N1X, AMD Radeon / Strix Halo, Apple Silicon (M4/M5 desktop & MacBook Pro), Intel Arc Pro.
   - Controlled community/independent tok/s and 133K prefill benchmarks (r/LocalLLaMA, r/LocalLLM, llama.cpp discussions, MLPerf, reputable hardware reviewers).
5. **Cloud Subscriptions & Hosted Open-Weight API Baselines:**
   - Pricing, context-window, or usage-limit changes for frontier cloud plans (Claude, ChatGPT, Gemini) AND budget hosted open-weight APIs (DeepSeek API, OpenRouter, Together, Fireworks, Cerebras/Groq).
6. **Active Community Debates:**
   - Read `active_debates` in `data/kb-meta.yaml` (or `https://localai.smartlikeacrow.com/research-brief.md`). Do not force-resolve disputed claims; keep contested vendor claims tagged `evidence_tier: "disputed"`.

---

## 2. Strict Verification & Signal Rules
- **Delta-only, high-signal:** Only include changes with concrete, verifiable impact (new release, benchmark, price shift >10%, resolved debate, new engine/stack, or newly disclosed spec). Ignore hype, unverified social posts, and minor patch bumps with no user-facing impact.
- **If nothing material changed:** Still create today's doc, set `status: no_changes` in the header block, and write a 2-sentence summary of what was checked. Do **not** pad the report.
- **Every numeric claim MUST include:**
  - `evidence_tier`: one of `independent` | `vendor` | `community` | `disputed`
  - `observed_at`: `YYYY-MM-DD`
  - A direct, working `url` (no bare domain homepages if a specific release/post URL exists).
- **Never fabricate missing fields:** If a model card omits a spec (e.g., `context_native_k` or `license`), explicitly mark it `null` and note it for `unknown_fields_backlog`.
- **Non-chat models (embeddings / rerankers / audio):** Use `role: "embedding" | "reranker" | "audio"`, `architecture: "encoder"` (for dual-encoders), `kv_attention_type: "none"`, and `kv_gb_per_32k_fp16: 0`.
- **Separate benchmark harnesses:** Never mix vendor SSD-streaming numbers with controlled RAM-only offload numbers; label `harness_type` as `controlled_ram` | `vendor_ssd` | `naive_baseline`.

---

## 3. Required Output Structure (Google Doc)
Format the entire document in clean Markdown so an automated listener can parse it reliably.

### A. Machine-Readable Header (exact fenced YAML block at the very top)
```yaml
report_date: "YYYY-MM-DD"
window_checked: "YYYY-MM-DD to YYYY-MM-DD"
status: "changes_detected" # or "no_changes"
change_count: 0
target_files: [] # subset of: data/models.yaml, data/engines.yaml, data/stacks.yaml, data/quantization.yaml, data/hardware.yaml, data/cloud-baselines.yaml, data/upgrade-paths.yaml, data/kb-meta.yaml, data/sources.yaml
pr_title_suggestion: "chore(kb): daily signal update YYYY-MM-DD — <short summary>"
cleanup_candidates: [] # doc titles older than 7 days if not auto-deleted
```

### B. Executive Summary
- 3–6 bullet points summarizing what changed and why it matters for local inference builders.

### C. Proposed Data Changes (grouped by target file)
Include **only** sections that have changes. For each item, specify `action: add | update`, the kebab-case `id`, a 1-line rationale, and a schema-aligned YAML snippet:

- **`data/engines.yaml`** (including `moe_offload_benchmarks`):
  - Fields: `id`, `name`, `domain` (`desktop_foundation` | `tiered_moe` | `production_serving` | `platform_native` | `rust_embedded` | `compiler` | `browser` | `lan_distributed` | `legacy`), `license`, `niche`, `strengths`, `hardware_support`, `formats_supported`, `status` (`active` | `experimental` | `maintenance`), `launch_template`, `caveats`, `observed_at`, `source_refs`.
- **`data/stacks.yaml`** (new or updated platform + workload stack recipes):
  - Fields: `id`, `platform` (`nvidia_blackwell` | `nvidia_ampere_ada` | `amd_rdna4_strix` | `apple_silicon` | `intel_arc_pro` | `cpu_browser`), `workload` (`single_user_quality` | `giant_moe_streaming` | `multi_user_agents` | `quickstart_coding`), `primary_engine`, `alternative_engine`, `engine_tags`, `quant_recommendation`, `kv_cache_recommendation`, `quant_tags`, `kernel_speculative_path`, `kernel_tags`, `watch_out`, `launch_command`, `source_refs`.
- **`data/models.yaml`**:
  - Fields: `id`, `name`, `vendor`, `role` (`chat` | `embedding` | `reranker` | `audio`), `size_class` (`tiny` | `small` | `workstation` | `medium` | `frontier`), `architecture` (`dense` | `moe` | `looped_moe` | `hybrid_linear` | `ternary` | `encoder`), `total_params_b`, `active_params_b`, `context_native_k`, `modalities` (`text` | `image` | `audio` | `video`), `license`, `permissive_license`, `kv_attention_type` (`full` | `hybrid_linear` | `mla` | `sparse` | `none`), `kv_gb_per_32k_fp16`, `default_recommended_quant`, `strengths`, `caveats`, `hardware_fit_summary`, `benchmarks` (with `metric`, `value`, `unit`, `evidence_tier`, `source_refs`), `observed_at`, `source_refs`.
- **`data/quantization.yaml`**, **`data/hardware.yaml`**, **`data/cloud-baselines.yaml`**, **`data/upgrade-paths.yaml`**:
  - Same pattern: `action`, `id`, changed fields only, `evidence_tier`, `observed_at`, `source_refs`.
- **`data/kb-meta.yaml`**:
  - Updates to `active_debates` (`status: active | monitoring | resolved`) and `unknown_fields_backlog`.

### D. Content / Wiki Prose Notes
- List any `content/*.mdx` articles that should be updated to stay consistent with the YAML changes above (e.g., new engine comparisons, launch flags, or pricing tables).

### E. Sources (for `data/sources.yaml`)
Provide a numbered YAML list matching every `source_refs` key used above (e.g., `new-1`, `new-2`—the PR script will assign final sequential `src-N` IDs):
```yaml
new_sources:
  - ref: "new-1"
    title: "Exact Page or Release Title"
    url: "https://..."
    publisher: "Publisher Name"
    accessed_at: "YYYY-MM-DD"
```
```

---

## 2. Running the Lightweight Listener (`scripts/update/check-gemini-report.ts`)

The listener supports three input sources so you can pick whichever matches your machine:

### Option A — `rclone` (Recommended on Linux)
```bash
# Configure once: rclone config (create a "gdrive" Google Drive remote)
pnpm signals:gemini -- --rclone-remote "gdrive:LocalMaxxing Daily Reports" --prune
```

### Option B — Google Drive REST API
```bash
export GDRIVE_FOLDER_ID="<your-folder-id>"
# Either a short-lived access token OR OAuth refresh credentials:
export GDRIVE_CLIENT_ID="..."
export GDRIVE_CLIENT_SECRET="..."
export GDRIVE_REFRESH_TOKEN="..."

pnpm signals:gemini -- --prune
```

### Option C — Local Directory or Exported Markdown File
```bash
pnpm signals:gemini -- --dir ~/Drive/"LocalMaxxing Daily Reports"
# or single file:
pnpm signals:gemini -- --file /path/to/LocalMaxxing-Daily-Signal-2026-12-01.md
```

### Suggested Daily `/schedule` Prompt in T3 Code
Run once daily (e.g. 15–30 minutes after your Gemini task completes):

> Run `pnpm signals:gemini -- --rclone-remote "gdrive:LocalMaxxing Daily Reports" --prune`.
> - If JSON output has `"action": "skip"`, stop immediately and report the reason.
> - If `"action": "create_pr"`, create a new branch `kb/daily-signal-<reportDate>`, read `.cache/latest-gemini-report.md`, apply the verified changes to `data/*.yaml` (assigning sequential `src-N` IDs in `data/sources.yaml`) and any affected `content/*.mdx` pages, update `data/kb-meta.yaml` (`last_updated`, `snapshot_date`), run `pnpm validate && pnpm build && pnpm test && pnpm typecheck`, open a PR with the suggested title, and then run `pnpm signals:gemini -- --mark-processed <reportDate>`.
