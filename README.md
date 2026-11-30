# LocalMaxxing

Data-first local AI inference knowledge base, interactive hardware/cloud decision engine, and Cloudflare-native MCP server (`https://localai.smartlikeacrow.com`).

## Architecture (Unified Cloudflare Workers Stack)

- **`data/`** — Schema-validated YAML single source of truth (`models`, `quantization`, `hardware`, `engines`, `stacks`, `upgrade-paths`, `cloud-baselines`, `sources`, `kb-meta`) with `evidence_tier`, `observed_at`, and strict `source_ids` referential integrity.
- **`content/`** — Pure, agent-friendly MDX wiki pages normalized from the reference handbook plus launch recipes, cloud-vs-local economics, glossary, and changelog.
- **`packages/core/`** — Shared TypeScript library + zero-FS runtime (`@localmaxxing/core/runtime`) and build-time `kb-bundle.json`, `llms.txt`, and `llms-full.txt`.
- **`apps/mcp/`** — Dual-transport MCP server (`@modelcontextprotocol/sdk`) AND unified Cloudflare Worker (`cloudflare.config.ts` + `vite.config.ts` via `cf` CLI v1.0): bundles the Streamable HTTP `/mcp` Worker with the static Astro Starlight assets (`apps/web/dist`), plus an offline `stdio` CLI (`pnpm mcp:stdio`).
- **`apps/web/`** — Pure static Astro 7 + Starlight + React Islands wiki (all 5 interactive dashboards, Pagefind search, KaTeX math, `/llms.txt`, `/llms-full.txt`).
- **`.github/workflows/` + `scripts/update/`** — Automated CI validation + free weekly GitHub Actions Signal Collector (see [docs/REFRESH_PLAYBOOK.md](docs/REFRESH_PLAYBOOK.md)).

## Commands

```bash
pnpm install
pnpm validate   # Validate all YAML schemas, source references, and freshness
pnpm build      # Build core bundle + MCP + Astro Starlight Cloudflare Worker
pnpm test       # Run core calculator/auditor + MCP Streamable HTTP contract tests
pnpm typecheck  # Strict TypeScript + Astro check across all packages
pnpm dev        # Run local dev server (wiki + live /mcp)
pnpm deploy     # Build and deploy unified Cloudflare Worker via `cf deploy`
pnpm mcp:stdio  # Run offline local stdio MCP server
```
