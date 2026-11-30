import { describe, expect, it } from "vitest";
import { loadKnowledgeBase } from "@localmaxxing/core";
import { handleMcpRequest } from "../worker.js";

const kb = loadKnowledgeBase();

async function rpcCall(method: string, params: Record<string, unknown> = {}, id = 1) {
  const req = new Request("https://localai.smartlikeacrow.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    }),
  });
  const res = await handleMcpRequest(req, kb);
  expect(res.status).toBe(200);
  return (await res.json()) as {
    jsonrpc: string;
    id: number;
    result?: Record<string, unknown>;
    error?: Record<string, unknown>;
  };
}

describe("LocalMaxxing MCP Streamable HTTP Worker", () => {
  it("serves discovery metadata on browser GET /mcp and CORS on OPTIONS", async () => {
    const optRes = await handleMcpRequest(
      new Request("https://localai.smartlikeacrow.com/mcp", { method: "OPTIONS" }),
      kb,
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const getRes = await handleMcpRequest(
      new Request("https://localai.smartlikeacrow.com/mcp", { method: "GET" }),
      kb,
    );
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as { name: string; version: string };
    expect(body.name).toContain("LocalMaxxing");
    expect(body.version).toBe(kb.meta.kb_version);
  });

  it("lists all 10 tools, 2 prompts, and static resources over JSON-RPC", async () => {
    const toolsRes = await rpcCall("tools/list");
    const tools = (toolsRes.result?.tools ?? []) as Array<{ name: string }>;
    const toolNames = tools.map((t) => t.name);
    expect(toolNames).toContain("audit_machine");
    expect(toolNames).toContain("compare_to_cloud");
    expect(toolNames).toContain("estimate_vram");
    expect(toolNames).toContain("recommend_stack");
    expect(toolNames).toContain("search_kb");
    expect(toolNames.length).toBe(10);

    const promptsRes = await rpcCall("prompts/list", {}, 2);
    const prompts = (promptsRes.result?.prompts ?? []) as Array<{ name: string }>;
    expect(prompts.map((p) => p.name)).toEqual(
      expect.arrayContaining(["inspect-this-machine", "plan-ai-build"]),
    );
  });

  it("executes audit_machine, compare_to_cloud, estimate_vram, and search_kb accurately", async () => {
    const auditRes = await rpcCall(
      "tools/call",
      {
        name: "audit_machine",
        arguments: { hardwareId: "strix-halo-395-128gb", os: "linux" },
      },
      3,
    );
    const auditText = (
      (auditRes.result?.content as Array<{ text: string }>)?.[0]?.text ?? ""
    );
    const auditPayload = JSON.parse(auditText);
    expect(auditPayload.audit.rigTier).toBe("prosumer_unified");
    expect(auditPayload.audit.recommendedStack.primary_engine).toContain("Hallogen");
    expect(auditPayload.audit.fitSummary.inMemory).toBeGreaterThan(10);

    const matrixRes = await rpcCall(
      "tools/call",
      {
        name: "audit_machine",
        arguments: {
          hardwareId: "rtx-3090-used",
          gpuCount: 2,
          ramGb: 96,
          quantId: "gguf-q4-k-m",
          kvCacheMode: "k8v4",
          includeFullMatrix: true,
        },
      },
      31,
    );
    const matrixPayload = JSON.parse(
      (matrixRes.result?.content as Array<{ text: string }>)?.[0]?.text ?? "{}",
    );
    expect(matrixPayload.audit.modelEvaluations.length).toBeGreaterThanOrEqual(25);
    expect(matrixPayload.audit.engineCompatibility.length).toBe(kb.engines.length);
    expect(matrixPayload.audit.activeQuantOverride).toBe("gguf-q4-k-m");

    const cloudRes = await rpcCall(
      "tools/call",
      {
        name: "compare_to_cloud",
        arguments: {
          cloudPlanId: "claude-max",
          hardwareId: "radeon-ai-pro-r9700",
        },
      },
      4,
    );
    const cloudPayload = JSON.parse(
      (cloudRes.result?.content as Array<{ text: string }>)?.[0]?.text ?? "{}",
    );
    expect(cloudPayload.comparison.cloudPlan.monthly_usd).toBe(100);
    expect(cloudPayload.comparison.breakEvenMonthsFullLocal).toBeGreaterThan(0);

    const vramRes = await rpcCall(
      "tools/call",
      {
        name: "estimate_vram",
        arguments: {
          modelId: "qwen3-8-27b",
          quantId: "gsq-rco-iq3-s",
          contextK: 32,
          kvCacheMode: "q8_0",
        },
      },
      5,
    );
    const vramPayload = JSON.parse(
      (vramRes.result?.content as Array<{ text: string }>)?.[0]?.text ?? "{}",
    );
    expect(vramPayload.totalGb).toBeCloseTo(16.7, 1);
  });

  it("reads wiki articles via get_article and kb://page/{slug} resource", async () => {
    const articleRes = await rpcCall(
      "tools/call",
      { name: "get_article", arguments: { slug: "cloud-vs-local" } },
      6,
    );
    const text =
      (articleRes.result?.content as Array<{ text: string }>)?.[0]?.text ?? "";
    expect(text).toContain("Hybrid LocalMaxxing Sweet Spot");

    const resRead = await rpcCall(
      "resources/read",
      { uri: "kb://page/glossary" },
      7,
    );
    const contents = resRead.result?.contents as Array<{ text: string }>;
    expect(contents?.[0]?.text).toContain("SM120");
  });
});
