# LocalMaxxing Agent Instructions

## Cloudflare Tooling
- **Always prefer the `cf` CLI** (`cf deploy`, `cf dev`, `cf build`, `cf workers ...`, `cf dns ...`, `cf auth list`) over legacy `wrangler`.
- `cf` is already installed and authenticated on this machine (`default` profile). Do not ask the user to run `wrangler login`.
- Canonical Cloudflare configuration lives in `apps/mcp/cloudflare.config.ts` paired with `apps/mcp/vite.config.ts` (`@cloudflare/vite-plugin` v2), bundling the MCP Worker (`apps/mcp/src/cloudflare-entry.ts`) together with the static Astro Starlight wiki (`apps/web/dist`). There is no `wrangler` dependency or `wrangler.jsonc` in this repository.

## Knowledge Base Discipline
- **`data/*.yaml`** is the single source of truth for models, quantization, hardware, engines, stacks, upgrade paths, cloud baselines, and citations. Every numeric claim must carry `evidence_tier`, `observed_at`, and valid `source_ids`.
- **`content/*.mdx`** holds clean prose without JSX imports (consumed by MCP `get_article` and `/llms-full.txt`). `apps/web/scripts/sync-assets.mjs` composes these into Starlight pages with interactive React islands.
- Run `pnpm validate && pnpm build && pnpm test && pnpm typecheck` before committing or deploying.
