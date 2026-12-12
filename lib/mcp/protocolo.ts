/**
 * Negociación de versión del protocolo MCP para /api/mcp (Streamable HTTP).
 * Si el cliente pide en `initialize` una versión que este servidor entiende,
 * se responde con la misma; si no, con la más reciente.
 */
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

export function negociarVersion(pedida: unknown): string {
  return typeof pedida === "string" && (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(pedida)
    ? pedida
    : MCP_PROTOCOL_VERSIONS[0];
}
