import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const coreRequire = createRequire(
  new URL("../../packages/core/package.json", import.meta.url),
);
const { parse: parseYaml } = coreRequire("yaml") as {
  parse: (src: string) => unknown;
};
const { z } = coreRequire("zod") as typeof import("zod");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const CACHE_DIR = path.join(REPO_ROOT, ".cache");
const STATE_PATH = path.join(CACHE_DIR, "gemini-reports-state.json");
const LATEST_REPORT_PATH = path.join(CACHE_DIR, "latest-gemini-report.md");

const REPORT_NAME_REGEX =
  /LocalMaxxing Daily Signal\s*[—–-]\s*(\d{4}-\d{2}-\d{2})/i;

const ReportHeaderSchema = z.object({
  report_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  window_checked: z.string().min(1),
  status: z.enum(["changes_detected", "no_changes"]),
  change_count: z.number().int().nonnegative(),
  target_files: z.array(z.string()).default([]),
  pr_title_suggestion: z.string().min(1),
  cleanup_candidates: z.array(z.string()).default([]),
});
type ReportHeader = z.infer<typeof ReportHeaderSchema>;

const StateSchema = z.object({
  processedDates: z.array(z.string()).default([]),
  lastCheckedAt: z.string().optional(),
});
type ListenerState = z.infer<typeof StateSchema>;

interface RemoteReport {
  id: string;
  name: string;
  date: string;
  source: "file" | "dir" | "rclone" | "gdrive";
  localPath?: string;
}

interface CliOptions {
  file?: string;
  dir?: string;
  rcloneRemote?: string;
  prune: boolean;
  retainDays: number;
  markProcessed?: string;
  force: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    rcloneRemote: process.env.GDRIVE_RCLONE_REMOTE,
    prune: false,
    retainDays: 7,
    force: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--file" && argv[i + 1]) {
      opts.file = argv[++i];
    } else if (arg === "--dir" && argv[i + 1]) {
      opts.dir = argv[++i];
    } else if (arg === "--rclone-remote" && argv[i + 1]) {
      opts.rcloneRemote = argv[++i];
    } else if (arg === "--prune") {
      opts.prune = true;
    } else if (arg === "--retain-days" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i]!, 10);
      if (Number.isFinite(parsed) && parsed > 0) opts.retainDays = parsed;
    } else if (arg === "--mark-processed" && argv[i + 1]) {
      opts.markProcessed = argv[++i];
    } else if (arg === "--force") {
      opts.force = true;
    }
  }

  return opts;
}

function loadState(): ListenerState {
  if (!fs.existsSync(STATE_PATH)) {
    return { processedDates: [] };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    return StateSchema.parse(raw);
  } catch {
    return { processedDates: [] };
  }
}

function saveState(state: ListenerState): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function extractReportDate(name: string): string | null {
  const match = name.match(REPORT_NAME_REGEX);
  return match?.[1] ?? null;
}

function isOlderThanDays(isoDate: string, retainDays: number): boolean {
  const reportMs = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(reportMs)) return false;
  const ageDays = (Date.now() - reportMs) / (1000 * 60 * 60 * 24);
  return ageDays > retainDays;
}

function parseReportHeader(markdown: string): ReportHeader {
  const cleaned = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trimStart();

  // Support Google Docs text/plain code blocks (\uEC03...\uEC02) at top, --- frontmatter, or fenced ```yaml blocks
  const gdocCodeBlockMatch = cleaned.match(/^\uEC03([\s\S]*?)\uEC02/);
  const frontmatterMatch = cleaned.match(/^---\s*\n([\s\S]*?)\n---/);
  const fencedMatch = cleaned.match(/```ya?ml\s*\n([\s\S]*?)```/i);
  const yamlText =
    gdocCodeBlockMatch?.[1] ?? frontmatterMatch?.[1] ?? fencedMatch?.[1];

  if (!yamlText) {
    throw new Error(
      "Could not find a fenced ```yaml header block in the Gemini report.",
    );
  }

  // Google Docs occasionally converts straight quotes to smart quotes
  const normalizedYaml = yamlText
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");

  const parsed = parseYaml(normalizedYaml);
  return ReportHeaderSchema.parse(parsed);
}

function resolveInputPath(inputPath: string): string {
  if (path.isAbsolute(inputPath)) return inputPath;
  const fromCwd = path.resolve(inputPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(REPO_ROOT, inputPath);
}

// --- Source 1: Local directory ---
function listDirReports(dirPath: string): RemoteReport[] {
  const absDir = resolveInputPath(dirPath);
  if (!fs.existsSync(absDir)) {
    throw new Error(`Directory not found: ${absDir}`);
  }
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  const reports: RemoteReport[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const date = extractReportDate(entry.name);
    if (!date) continue;
    reports.push({
      id: entry.name,
      name: entry.name,
      date,
      source: "dir",
      localPath: path.join(absDir, entry.name),
    });
  }
  return reports.sort((a, b) => b.date.localeCompare(a.date));
}

// --- Source 2: rclone ---
function listRcloneReports(remote: string): RemoteReport[] {
  const stdout = execFileSync(
    "rclone",
    ["lsjson", "--drive-export-formats", "md", remote],
    { encoding: "utf8" },
  );
  const items = JSON.parse(stdout) as Array<{
    ID?: string;
    Name: string;
    IsDir?: boolean;
  }>;

  const reports: RemoteReport[] = [];
  for (const item of items) {
    if (item.IsDir) continue;
    const date = extractReportDate(item.Name);
    if (!date) continue;
    reports.push({
      id: item.ID ?? item.Name,
      name: item.Name,
      date,
      source: "rclone",
    });
  }
  return reports.sort((a, b) => b.date.localeCompare(a.date));
}

function readRcloneReport(remote: string, report: RemoteReport): string {
  const remotePath = `${remote.replace(/\/$/, "")}/${report.name}`;
  return execFileSync(
    "rclone",
    ["cat", "--drive-export-formats", "md", remotePath],
    { encoding: "utf8" },
  );
}

function pruneRcloneReports(
  remote: string,
  reports: RemoteReport[],
  retainDays: number,
): string[] {
  const pruned: string[] = [];
  for (const report of reports) {
    if (!isOlderThanDays(report.date, retainDays)) continue;
    const remotePath = `${remote.replace(/\/$/, "")}/${report.name}`;
    execFileSync("rclone", ["deletefile", remotePath], { encoding: "utf8" });
    pruned.push(report.name);
  }
  return pruned;
}

// --- Source 3: Google Drive REST API ---
async function getGDriveAccessToken(): Promise<string> {
  if (process.env.GDRIVE_ACCESS_TOKEN) {
    return process.env.GDRIVE_ACCESS_TOKEN;
  }
  const clientId = process.env.GDRIVE_CLIENT_ID;
  const clientSecret = process.env.GDRIVE_CLIENT_SECRET;
  const refreshToken = process.env.GDRIVE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Google Drive API requires GDRIVE_ACCESS_TOKEN or GDRIVE_CLIENT_ID + GDRIVE_CLIENT_SECRET + GDRIVE_REFRESH_TOKEN.",
    );
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to refresh Google OAuth token (${res.status}).`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error("Google OAuth response did not include access_token.");
  }
  return data.access_token;
}

async function listGDriveReports(
  folderId: string,
  token: string,
): Promise<RemoteReport[]> {
  const q = `'${folderId}' in parents and trashed = false`;
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", q);
  url.searchParams.set("fields", "files(id,name,mimeType)");
  url.searchParams.set("orderBy", "name desc");
  url.searchParams.set("pageSize", "50");

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Google Drive list failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    files?: Array<{ id: string; name: string; mimeType?: string }>;
  };

  const reports: RemoteReport[] = [];
  for (const file of data.files ?? []) {
    const date = extractReportDate(file.name);
    if (!date) continue;
    reports.push({
      id: file.id,
      name: file.name,
      date,
      source: "gdrive",
    });
  }
  return reports.sort((a, b) => b.date.localeCompare(a.date));
}

async function readGDriveReport(
  report: RemoteReport,
  token: string,
): Promise<string> {
  // Try text/markdown export first (supported for Google Docs), fallback to text/plain
  for (const mimeType of ["text/markdown", "text/plain"]) {
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(report.id)}/export?mimeType=${encodeURIComponent(mimeType)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      return await res.text();
    }
  }
  // If it's a plain uploaded file rather than a Google Doc, download media directly
  const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(report.id)}?alt=media`;
  const mediaRes = await fetch(mediaUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!mediaRes.ok) {
    throw new Error(`Failed to fetch Drive file ${report.id} (${mediaRes.status}).`);
  }
  return await mediaRes.text();
}

async function pruneGDriveReports(
  reports: RemoteReport[],
  retainDays: number,
  token: string,
): Promise<string[]> {
  const pruned: string[] = [];
  for (const report of reports) {
    if (!isOlderThanDays(report.date, retainDays)) continue;
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(report.id)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ trashed: true }),
      },
    );
    if (res.ok) {
      pruned.push(report.name);
    }
  }
  return pruned;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const state = loadState();

  if (opts.markProcessed) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.markProcessed)) {
      throw new Error("--mark-processed expects YYYY-MM-DD");
    }
    if (!state.processedDates.includes(opts.markProcessed)) {
      state.processedDates.push(opts.markProcessed);
      state.processedDates.sort();
    }
    state.lastCheckedAt = new Date().toISOString();
    saveState(state);
    console.log(
      JSON.stringify(
        { action: "marked_processed", reportDate: opts.markProcessed },
        null,
        2,
      ),
    );
    return;
  }

  let reports: RemoteReport[] = [];
  let gdriveToken: string | undefined;
  let pruned: string[] = [];

  if (opts.file) {
    const absFile = resolveInputPath(opts.file);
    const name = path.basename(absFile);
    const content = fs.readFileSync(absFile, "utf8");
    const header = parseReportHeader(content);
    reports = [
      {
        id: name,
        name,
        date: header.report_date,
        source: "file",
        localPath: absFile,
      },
    ];
  } else if (opts.dir) {
    reports = listDirReports(opts.dir);
    if (opts.prune) {
      for (const report of reports) {
        if (isOlderThanDays(report.date, opts.retainDays) && report.localPath) {
          fs.unlinkSync(report.localPath);
          pruned.push(report.name);
        }
      }
      reports = reports.filter((r) => !pruned.includes(r.name));
    }
  } else if (opts.rcloneRemote) {
    reports = listRcloneReports(opts.rcloneRemote);
    if (opts.prune) {
      pruned = pruneRcloneReports(opts.rcloneRemote, reports, opts.retainDays);
      reports = reports.filter((r) => !pruned.includes(r.name));
    }
  } else if (process.env.GDRIVE_FOLDER_ID) {
    gdriveToken = await getGDriveAccessToken();
    reports = await listGDriveReports(process.env.GDRIVE_FOLDER_ID, gdriveToken);
    if (opts.prune) {
      pruned = await pruneGDriveReports(reports, opts.retainDays, gdriveToken);
      reports = reports.filter((r) => !pruned.includes(r.name));
    }
  } else {
    throw new Error(
      "No report source configured. Pass --file, --dir, --rclone-remote (or set GDRIVE_RCLONE_REMOTE / GDRIVE_FOLDER_ID).",
    );
  }

  const candidate = reports.find(
    (r) => opts.force || !state.processedDates.includes(r.date),
  );

  if (!candidate) {
    state.lastCheckedAt = new Date().toISOString();
    saveState(state);
    console.log(
      JSON.stringify(
        {
          action: "skip",
          reason: "no_new_report",
          pruned,
        },
        null,
        2,
      ),
    );
    return;
  }

  let content: string;
  if (candidate.source === "file" || candidate.source === "dir") {
    content = fs.readFileSync(candidate.localPath!, "utf8");
  } else if (candidate.source === "rclone") {
    content = readRcloneReport(opts.rcloneRemote!, candidate);
  } else {
    content = await readGDriveReport(candidate, gdriveToken!);
  }

  const header = parseReportHeader(content);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(LATEST_REPORT_PATH, content, "utf8");

  if (header.status === "no_changes" || header.change_count === 0) {
    if (!state.processedDates.includes(header.report_date)) {
      state.processedDates.push(header.report_date);
      state.processedDates.sort();
    }
    state.lastCheckedAt = new Date().toISOString();
    saveState(state);
    console.log(
      JSON.stringify(
        {
          action: "skip",
          reason: "no_changes",
          reportDate: header.report_date,
          windowChecked: header.window_checked,
          pruned,
        },
        null,
        2,
      ),
    );
    return;
  }

  state.lastCheckedAt = new Date().toISOString();
  saveState(state);
  console.log(
    JSON.stringify(
      {
        action: "create_pr",
        reportDate: header.report_date,
        windowChecked: header.window_checked,
        changeCount: header.change_count,
        targetFiles: header.target_files,
        prTitle: header.pr_title_suggestion,
        reportPath: LATEST_REPORT_PATH,
        cleanupCandidates: header.cleanup_candidates,
        pruned,
      },
      null,
      2,
    ),
  );
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`check-gemini-report error: ${message}`);
  process.exit(1);
});
