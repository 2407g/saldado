/**
 * GET / POST /api/mcp — Servidor MCP remoto (JSON-RPC 2.0 sobre HTTP) de Saldado.
 *
 * - `GET`: metadata pública de descubrimiento.
 * - `POST`: `initialize` / `tools/list` / `ping` siempre responden sin auth
 *   (descubrimiento, cero riesgo). `tools/call` tiene dos niveles:
 *     - CON `Authorization: Bearer <API_KEY>` válida (negocio o
 *       `SALDADO_MCP_API_KEY`): las 6 herramientas completas, igual que
 *       siempre.
 *     - SIN key ("modo demo público", para que cualquier juez conecte desde
 *       Claude Web sin pedir nada): solo `saldado_listar_cartera`,
 *       `saldado_estatus_pago` y `saldado_generar_cobro_codi` en QR/enlace
 *       (nunca Push CoDi ni envío de WhatsApp/SMS — se ignora cualquier
 *       `telefono`), siempre forzado a `DEMO_NEGOCIO_ID` sin importar lo que
 *       pida el argumento o el header, y con un límite de escritura propio
 *       más estricto. `saldado_agendar_llamada_voz`, `saldado_timbrar_recibo`
 *       y `saldado_conectar_crm` siguen exigiendo key real.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { serverEnv } from "@/lib/env";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { obtenerConexion } from "@/lib/integraciones/store";
import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp/server-core";
import { MCP_PROTOCOL_VERSIONS, negociarVersion } from "@/lib/mcp/protocolo";

export const dynamic = "force-dynamic";

function safeMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function sinStream() {
  // Streamable HTTP: un servidor que no abre flujo SSE por GET responde 405,
  // y así Claude, ChatGPT y demás clientes siguen solo con POST.
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return sinStream();
}

export async function GET(req: NextRequest) {
  if ((req.headers.get("accept") ?? "").includes("text/event-stream")) return sinStream();
  const origin = resolvePublicOrigin(req.nextUrl.origin);
  return NextResponse.json({
    ok: true,
    name: "saldado-mcp",
    version: "1.0.0",
    protocolVersion: MCP_PROTOCOL_VERSIONS[0],
    transport: "streamable-http",
    endpoint: `${origin}/api/mcp`,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    auth:
      "Sin Authorization: modo demo público (solo lectura + QR/enlace CoDi, cero WhatsApp/SMS/Voz, scoped a la cartera demo). " +
      "Con Authorization: Bearer <SALDADO_MCP_API_KEY> (o key de negocio generada en /demo → Integraciones): las 6 herramientas completas.",
  });
}

// Herramientas permitidas SIN API key (modo demo público): solo lectura y
// generación de QR/enlace CoDi. Nunca Voz IA, nunca CFDI/Merkle, nunca
// conectores CRM — esas siguen exigiendo la key real del negocio.
const PUBLIC_TOOLS = new Set(["saldado_listar_cartera", "saldado_estatus_pago", "saldado_generar_cobro_codi"]);

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`mcp:${clientIp(req.headers)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32029, message: "Rate limit excedido" }, id: null },
      { status: 429 },
    );
  }

  const rpc = (await req.json().catch(() => null)) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  } | null;

  if (!rpc || typeof rpc.method !== "string") {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32600, message: "Solicitud JSON-RPC inválida" }, id: null },
      { status: 400 },
    );
  }

  const id = rpc.id ?? null;

  // Notificaciones (sin `id`, p. ej. notifications/initialized): el spec pide
  // 202 sin cuerpo, no una respuesta JSON-RPC.
  if (rpc.id === undefined && rpc.method.startsWith("notifications/")) {
    return new NextResponse(null, { status: 202 });
  }

  // Descubrimiento del protocolo: siempre público, sin excepción (cero riesgo,
  // necesario para que Claude Web complete el handshake MCP sin pedir key).
  if (rpc.method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: negociarVersion(rpc.params?.protocolVersion),
        capabilities: { tools: {} },
        serverInfo: { name: "saldado-mcp", version: "1.0.0" },
      },
    });
  }

  if (rpc.method === "notifications/initialized" || rpc.method === "ping") {
    return NextResponse.json({ jsonrpc: "2.0", id, result: {} });
  }

  if (rpc.method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (rpc.method !== "tools/call") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Método no soportado: ${rpc.method}` },
    });
  }

  const toolName = typeof rpc.params?.name === "string" ? rpc.params.name : "";
  const args: Record<string, unknown> =
    rpc.params?.arguments && typeof rpc.params.arguments === "object"
      ? { ...(rpc.params.arguments as Record<string, unknown>) }
      : {};

  const rawNeg = req.headers.get("x-saldado-negocio-id")?.trim();
  const candidateNegocioId = rawNeg && z.string().uuid().safeParse(rawNeg).success ? rawNeg : DEMO_NEGOCIO_ID;
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  const sb = supabaseAdmin();
  const envKey = serverEnv.saldadoMcpApiKey;
  const authorizedByEnvKey = Boolean(token) && Boolean(envKey) && safeMatch(token, envKey!);

  // La clave global (env) nunca debe poder operar como un negocio arbitrario:
  // solo se busca la clave por-negocio cuando la global no autorizó ya, y
  // solo si de verdad llegó un token (evita una consulta vacía en modo público).
  const conn =
    !authorizedByEnvKey && token ? await obtenerConexion<{ apiKey?: string }>(sb, candidateNegocioId, "mcp") : null;
  const storedKey = conn?.credenciales?.apiKey;
  const authorizedByStoredKey = Boolean(storedKey) && safeMatch(token, storedKey!);
  const authorized = authorizedByEnvKey || authorizedByStoredKey;

  let negocioId = authorizedByStoredKey ? candidateNegocioId : DEMO_NEGOCIO_ID;
  let aviso: string | null = null;

  if (!authorized) {
    if (!PUBLIC_TOOLS.has(toolName)) {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: "Requiere API key de comercio; puedes probar Voz IA y WhatsApp en vivo directo en /demo.",
            },
          ],
        },
      });
    }

    // Modo público: SIEMPRE el negocio demo, sin importar header ni argumento
    // de la propia llamada — cierra cualquier forma de apuntar a otro negocio.
    negocioId = DEMO_NEGOCIO_ID;
    args.negocioId = DEMO_NEGOCIO_ID;

    if (toolName === "saldado_generar_cobro_codi") {
      if (typeof args.telefono === "string" && args.telefono.trim()) {
        delete args.telefono;
        aviso = "Modo demo público: se ignoró el teléfono (sin WhatsApp/SMS/Push sin API key de comercio); se generó QR/enlace.";
      }
      if (args.metodo === "pn") {
        args.metodo = "qr";
        aviso ??= "Modo demo público: Push CoDi requiere API key de comercio; se generó QR en su lugar.";
      }

      // Límite propio y más estricto para la ÚNICA herramienta pública que
      // crea un cobro CoDi real contra pey — nadie debe poder generar cobros
      // de prueba sin tope solo por no traer Authorization.
      const rlPublic = await checkRateLimit(`mcp:public-write:${clientIp(req.headers)}`, 5, 60_000, {
        failClosed: true,
      });
      if (!rlPublic.ok) {
        return NextResponse.json({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "Límite de la demo pública alcanzado (máx. 5 cobros/min). Intenta de nuevo en un momento." }],
          },
        });
      }
    }
  }

  try {
    const origin = resolvePublicOrigin(req.nextUrl.origin);
    const data = await executeMcpTool(sb, negocioId, origin, toolName, args, !authorized);
    const payload = aviso && data && typeof data === "object" ? { ...(data as Record<string, unknown>), aviso } : data;
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      },
    });
  } catch (err) {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [
          {
            type: "text",
            text: err instanceof Error ? err.message : "Error ejecutando herramienta MCP",
          },
        ],
      },
    });
  }
}
