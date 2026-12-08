/**
 * Adaptador stdio del servidor MCP de Saldado (recicla el patrón de `@aurbit/mcp-server`).
 * Reenvía las 6 herramientas de forma segura vía JSON-RPC HTTPS hacia `/api/mcp`
 * autenticado con `SALDADO_MCP_API_KEY`.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
export interface BridgeConfig {
    apiUrl: string;
    apiKey: string;
}
export declare function buildSaldadoMcpServer(cfg: BridgeConfig): Server;
