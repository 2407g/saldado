"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildSaldadoMcpServer = buildSaldadoMcpServer;
/**
 * Adaptador stdio del servidor MCP de Saldado (recicla el patrón de `@aurbit/mcp-server`).
 * Reenvía las 6 herramientas de forma segura vía JSON-RPC HTTPS hacia `/api/mcp`
 * autenticado con `SALDADO_MCP_API_KEY`.
 */
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const SALDADO_TOOLS = [
    {
        name: "saldado_listar_cartera",
        description: "Lista cuentas por cobrar de Saldado con su saldo real, abonos y origen.",
        inputSchema: {
            type: "object",
            properties: {
                negocioId: { type: "string", description: "UUID del negocio (opcional)." },
                estatus: {
                    type: "string",
                    enum: ["vigente", "vencida", "en_cobro", "pagada", "cancelada"],
                },
            },
        },
    },
    {
        name: "saldado_generar_cobro_codi",
        description: "Genera un cobro CoDi real en Saldado (QR, Push a 10 dígitos o enlace /pagar/[id]).",
        inputSchema: {
            type: "object",
            properties: {
                cuentaId: { type: "string" },
                clienteNombre: { type: "string" },
                telefono: { type: "string" },
                concepto: { type: "string" },
                montoPesos: { type: "number" },
                metodo: { type: "string", enum: ["qr", "pn", "enlace"] },
            },
        },
    },
    {
        name: "saldado_estatus_pago",
        description: "Consulta el estatus de pago CoDi, saldo pendiente, UUID CFDI 4.0 y Merkle Root.",
        inputSchema: {
            type: "object",
            properties: {
                cobroId: { type: "string" },
                cuentaId: { type: "string" },
            },
        },
    },
    {
        name: "saldado_agendar_llamada_voz",
        description: "Dispara llamada saliente de Voz IA (Vapi) o agenda seguimiento automático para dentro de N días.",
        inputSchema: {
            type: "object",
            properties: {
                cuentaId: { type: "string" },
                telefono: { type: "string" },
                dias: { type: "integer" },
                motivo: { type: "string" },
            },
            required: ["cuentaId"],
        },
    },
    {
        name: "saldado_timbrar_recibo",
        description: "Obtiene el UUID CFDI 4.0, links PDF/XML y prueba Merkle SHA-256 de un cobro liquidado.",
        inputSchema: {
            type: "object",
            properties: {
                cobroId: { type: "string" },
                cuentaId: { type: "string" },
            },
        },
    },
    {
        name: "saldado_conectar_crm",
        description: "Devuelve URL OAuth o instrucciones de conexión para HubSpot, Salesforce, Alegra, Bind o Webhook.",
        inputSchema: {
            type: "object",
            properties: {
                provider: {
                    type: "string",
                    enum: ["hubspot", "salesforce", "alegra", "bind", "webhook"],
                },
            },
            required: ["provider"],
        },
    },
];
async function callRemoteTool(cfg, name, args) {
    const endpoint = `${cfg.apiUrl.replace(/\/+$/, "")}/api/mcp`;
    const res = await fetch(endpoint, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${cfg.apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: Date.now(),
            method: "tools/call",
            params: { name, arguments: args },
        }),
    });
    const payload = (await res.json());
    if (!res.ok || payload.error) {
        return {
            isError: true,
            content: [{ type: "text", text: payload.error?.message ?? `HTTP ${res.status}` }],
        };
    }
    return {
        isError: payload.result?.isError ?? false,
        content: (payload.result?.content ?? []).map((c) => ({ type: "text", text: c.text })),
    };
}
function buildSaldadoMcpServer(cfg) {
    const server = new index_js_1.Server({ name: "saldado-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });
    server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
        tools: SALDADO_TOOLS,
    }));
    server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
        const args = (request.params.arguments ?? {});
        return callRemoteTool(cfg, request.params.name, args);
    });
    return server;
}
