#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadKnowledgeBase } from "@localmaxxing/core";
import { createLocalMaxxingMcpServer } from "./server.js";

async function main(): Promise<void> {
  const kb = loadKnowledgeBase();
  const server = createLocalMaxxingMcpServer(kb);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `LocalMaxxing MCP server (stdio) running — KB v${kb.meta.kb_version} (${kb.models.length} models, ${kb.hardware.length} hardware targets)`,
  );
}

main().catch((err) => {
  console.error("Fatal error in LocalMaxxing MCP stdio server:", err);
  process.exit(1);
});
