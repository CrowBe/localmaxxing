# LocalMaxxing Refresh & Deployment Playbook ($0 Extra API Cost)

## 1. Deploying to Cloudflare Workers (Wiki + Live `/mcp` in One Deploy via `cf`)

`cf` is already authenticated on this machine (`cf auth list`). There is zero `wrangler` dependency—`apps/mcp/cloudflare.config.ts` bundles the MCP Worker and static Astro Starlight assets (`apps/web/dist`) into one Cloudflare Worker:

```bash
cd /home/crowbe/Development/localmaxxing
pnpm deploy:dry-run   # Builds core + wiki + cf Build Output and validates upload
pnpm deploy           # Builds and deploys live via `cf deploy`
```

Once `smartlikeacrow.com` is active in your Cloudflare zone, uncomment `domains` in `apps/mcp/cloudflare.config.ts`:

```ts
domains: ["localai.smartlikeacrow.com"],
```

And connect your GitHub repository in Cloudflare (or via `cf builds`) with:
- **Build command:** `pnpm build`
- **Deploy command:** `pnpm --filter @localmaxxing/mcp exec cf deploy --prebuilt`

Every push to `main` automatically rebuilds the static Starlight wiki, all 5 interactive calculators, `/llms.txt`, `/llms-full.txt`, and the live `/mcp` Streamable HTTP endpoint.

---

## 2. Three-Layer Update Workflow

### Layer 1 — Weekly Signal Collector (GitHub Actions, Free)
`.github/workflows/weekly-signals.yml` runs every Monday on public GitHub Actions runners (no LLM API keys), checking tracked GitHub engine releases, active debates, unknown model-card fields, and >60-day staleness, updating a single **Weekly LocalMaxxing Signal Digest** issue.

### Layer 2 — Scheduled Antigravity Refresh (`/schedule`, Included in Subscription)
Use `/schedule` in Antigravity/T3 Code on a bi-weekly or monthly cadence with a prompt like:

> Read the latest Weekly LocalMaxxing Signal Digest (or run `scripts/update/collect-signals.ts`), research any new open-weight model releases, late-2026/2027 GPU street price shifts, engine releases, or cloud subscription pricing changes with sources, update `data/*.yaml` and `content/*.mdx` (tagging `evidence_tier` and `observed_at`), add a changelog entry, run `pnpm validate && pnpm build && pnpm test && pnpm typecheck`, and open a GitHub PR.

### Layer 3 — Quarterly Gemini Web Deep Research Import
Whenever you run a fresh Deep Research report in the Gemini web UI:
1. Share the Google Doc (read-only link) or export Markdown.
2. Ask Antigravity: *"Diff this Google Doc against `data/*.yaml` and `content/`, update any changed models, prices, benchmarks, or debates with citations and `evidence_tier`, run `pnpm validate && pnpm test && pnpm build`, and open a PR."*
