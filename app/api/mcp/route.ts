/**
 * GET / POST /api/mcp — Servidor MCP remoto (JSON-RPC 2.0 sobre HTTP) de Saldado.
 *
 * - `GET`: metadata pública de descubrimiento.
 * - `POST`: autenticado por `Authorization: Bearer <API_KEY>` (valida contra la
 *   key cifrada del negocio `provider='mcp'` o `SALDADO_MCP_API_KEY`).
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

export const dynamic = "force-dynamic";

function safeMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export async function GET(req: NextRequest) {
  const origin = resolvePublicOrigin(req.nextUrl.origin);
  return NextResponse.json({
    ok: true,
    name: "saldado-mcp",
    version: "1.0.0",
    protocolVersion: "2024-11-05",
    transport: "http-jsonrpc",
    endpoint: `${origin}/api/mcp`,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    auth: "Envía Authorization: Bearer <SALDADO_MCP_API_KEY> generada en /demo → Conectar CRM / ERP / MCP.",
  });
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`mcp:${clientIp(req.headers)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32029, message: "Rate limit excedido" }, id: null },
      { status: 429 },
    );
  }

  const rawNeg = req.headers.get("x-saldado-negocio-id")?.trim();
  const candidateNegocioId = rawNeg && z.string().uuid().safeParse(rawNeg).success ? rawNeg : DEMO_NEGOCIO_ID;
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Falta Authorization: Bearer <key>" }, id: null },
      { status: 401 },
    );
  }

  const sb = supabaseAdmin();
  const envKey = serverEnv.saldadoMcpApiKey;
  const authorizedByEnvKey = Boolean(envKey) && safeMatch(token, envKey!);

  // La clave global (env) nunca debe poder operar como un negocio arbitrario:
  // solo se busca la clave por-negocio cuando la global no autorizó ya.
  const conn = authorizedByEnvKey
    ? null
    : await obtenerConexion<{ apiKey?: string }>(sb, candidateNegocioId, "mcp");
  const storedKey = conn?.credenciales?.apiKey;
  const authorizedByStoredKey = Boolean(storedKey) && safeMatch(token, storedKey!);

  if (!authorizedByEnvKey && !authorizedByStoredKey) {
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "API key MCP inválida" }, id: null },
      { status: 401 },
    );
  }

  // La clave por-negocio ya prueba pertenencia a `candidateNegocioId`; la clave
  // global (env) solo puede operar como el negocio demo, nunca suplantar el
  // negocioId que el cliente pase por header.
  const negocioId = authorizedByEnvKey ? DEMO_NEGOCIO_ID : candidateNegocioId;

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

  if (rpc.method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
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

  if (rpc.method === "tools/call") {
    const toolName = typeof rpc.params?.name === "string" ? rpc.params.name : "";
    const args =
      rpc.params?.arguments && typeof rpc.params.arguments === "object"
        ? (rpc.params.arguments as Record<string, unknown>)
        : {};

    try {
      const origin = resolvePublicOrigin(req.nextUrl.origin);
      const data = await executeMcpTool(sb, negocioId, origin, toolName, args);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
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

  return NextResponse.json({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Método no soportado: ${rpc.method}` },
  });
}
