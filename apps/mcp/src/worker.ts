import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { KnowledgeBase } from "@localmaxxing/core/runtime";
import { createLocalMaxxingMcpServer } from "./server.js";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Stateless Web-Standard Streamable HTTP MCP handler compatible with Cloudflare Workers,
 * Astro server routes, Deno, Bun, and Node 20+.
 */
export async function handleMcpRequest(
  request: Request,
  kb: KnowledgeBase,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method === "GET") {
    const accept = request.headers.get("accept") ?? "";
    if (!accept.includes("text/event-stream")) {
      return withCors(
        Response.json({
          name: "LocalMaxxing MCP Server",
          protocol: "MCP Streamable HTTP",
          version: kb.meta.kb_version,
          last_updated: kb.meta.last_updated,
          endpoint: "/mcp",
          usage: "Connect any MCP client (Claude Desktop, Cursor, T3 Code, Claude Code) via Streamable HTTP POST to this URL.",
        }),
      );
    }
  }

  const server = createLocalMaxxingMcpServer(kb);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  const response = await transport.handleRequest(request);
  return withCors(response);
}
