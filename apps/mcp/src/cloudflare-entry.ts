import type { KnowledgeBase } from "@localmaxxing/core/runtime";
import kbBundle from "@localmaxxing/core/kb-bundle.json" with { type: "json" };
import { handleMcpRequest } from "./worker.js";

const kb = kbBundle as unknown as KnowledgeBase;

interface Env {
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      return handleMcpRequest(request, kb);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  },
};
