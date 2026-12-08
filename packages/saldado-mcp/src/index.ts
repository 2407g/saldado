#!/usr/bin/env node
/**
 * Entrypoint stdio de `@saldado/mcp-server`.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildSaldadoMcpServer } from "./server";

async function main() {
  const apiUrl = process.env.SALDADO_API_URL ?? "https://saldado-zeta.vercel.app";
  const apiKey = process.env.SALDADO_MCP_API_KEY ?? "";
  if (!apiKey) {
    console.error("Falta SALDADO_MCP_API_KEY en el entorno del proceso MCP.");
    process.exit(1);
  }

  const server = buildSaldadoMcpServer({ apiUrl, apiKey });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`@saldado/mcp-server activo en STDIO -> ${apiUrl}/api/mcp`);
}

main().catch((err) => {
  console.error("Error arrancando @saldado/mcp-server:", err);
  process.exit(1);
});
