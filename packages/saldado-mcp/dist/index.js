#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Entrypoint stdio de `@saldado/mcp-server`.
 */
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const server_1 = require("./server");
async function main() {
    const apiUrl = process.env.SALDADO_API_URL ?? "https://saldado-zeta.vercel.app";
    const apiKey = process.env.SALDADO_MCP_API_KEY ?? "";
    if (!apiKey) {
        console.error("Falta SALDADO_MCP_API_KEY en el entorno del proceso MCP.");
        process.exit(1);
    }
    const server = (0, server_1.buildSaldadoMcpServer)({ apiUrl, apiKey });
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    console.error(`@saldado/mcp-server activo en STDIO -> ${apiUrl}/api/mcp`);
}
main().catch((err) => {
    console.error("Error arrancando @saldado/mcp-server:", err);
    process.exit(1);
});
