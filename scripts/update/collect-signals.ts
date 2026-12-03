import {
  loadKnowledgeBase,
  validateKnowledgeBase,
} from "../../packages/core/src/index.js";

const TRACKED_REPOS = [
  "ggml-org/llama.cpp",
  "vllm-project/vllm",
  "sgl-project/sglang",
  "turboderp-org/exllamav3",
  "jesdga95/basalt",
  "magnitudedev/magnitude",
  "ml-explore/mlx-lm",
  "ollama/ollama",
  "LostRuins/koboldcpp",
  "EricLBuehler/mistral.rs",
  "LMCache/LMCache",
  "ikawrakow/ik_llama.cpp",
  "kvcache-ai/ktransformers",
  "NVIDIA/TensorRT-LLM",
];

interface ReleaseInfo {
  repo: string;
  tag: string;
  publishedAt: string;
  url: string;
}

async function fetchLatestRelease(repo: string): Promise<ReleaseInfo | null> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "localmaxxing-signal-collector",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/releases/latest`,
      { headers },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      published_at?: string;
      html_url?: string;
    };
    if (!data.tag_name) return null;
    return {
      repo,
      tag: data.tag_name,
      publishedAt: (data.published_at ?? "").slice(0, 10),
      url: data.html_url ?? `https://github.com/${repo}/releases`,
    };
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const kb = loadKnowledgeBase();
  const issues = validateKnowledgeBase(kb, { staleThresholdDays: 60 });
  const staleWarnings = issues.filter((i) => i.code === "STALE_ENTRY");

  const releases = (
    await Promise.all(TRACKED_REPOS.map((r) => fetchLatestRelease(r)))
  ).filter((r): r is ReleaseInfo => r !== null);

  const lines: string[] = [
    `# Weekly LocalMaxxing Signal Digest`,
    ``,
    `- **Generated:** ${new Date().toISOString().slice(0, 10)}`,
    `- **Current KB Version:** \`${kb.meta.kb_version}\` (last updated \`${kb.meta.last_updated}\`)`,
    ``,
    `## Latest Tracked Engine Releases`,
    ``,
    `| Repository | Latest Tag | Published | Link |`,
    `| :--- | :--- | :--- | :--- |`,
    ...releases.map(
      (r) => `| \`${r.repo}\` | \`${r.tag}\` | ${r.publishedAt} | [Release](${r.url}) |`,
    ),
    ``,
    `## Active Community Debates (${kb.meta.active_debates.length})`,
    ...kb.meta.active_debates.map(
      (d) => `- **${d.title}** (\`${d.status}\`): ${d.summary}`,
    ),
    ``,
    `## Undisclosed / Unknown Fields Backlog (${kb.meta.unknown_fields_backlog.length})`,
    ...kb.meta.unknown_fields_backlog.map(
      (u) => `- \`${u.entity_type}:${u.entity_id}\` missing \`${u.missing_field}\` — ${u.note}`,
    ),
    ``,
    `## Entries Older Than 60 Days (${staleWarnings.length})`,
    ...(staleWarnings.length > 0
      ? staleWarnings.map((w) => `- ${w.message}`)
      : [`- None — all records verified within the past 60 days.`]),
    ``,
    `---`,
    `_Run an Antigravity refresh against this digest to verify updates, edit \`data/*.yaml\` + \`content/*.mdx\`, run \`pnpm validate && pnpm build && pnpm test\`, and open a PR._`,
  ];

  console.log(lines.join("\n"));
}

main();
