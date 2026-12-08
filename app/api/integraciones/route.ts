/**
 * GET / POST / DELETE /api/integraciones — gestión multi-tenant de conectores CRM, ERP, Webhook y MCP.
 *
 * Todas las credenciales se almacenan cifradas con AES-256-GCM en servidor y
 * jamás se devuelven en `GET`. Los secretos generados para `webhook` y `mcp` se
 * muestran una única vez en la respuesta de `POST`.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { INTEGRACIONES_CATALOGO, type ProviderId } from "@/lib/integraciones/catalogo";
import { maskSecret } from "@/lib/privacy";
import {
  desconectarConexion,
  guardarConexion,
  listarConexionesPublicas,
} from "@/lib/integraciones/store";
import { oauthProviderReady } from "@/lib/oauth/config";

export const dynamic = "force-dynamic";

const ProviderEnum = z.enum(["hubspot", "salesforce", "alegra", "bind", "webhook", "mcp"]);

const PostSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("hubspot"),
    negocioId: z.string().uuid().optional(),
    accessToken: z.string().trim().min(8, "Token de HubSpot requerido"),
    accountLabel: z.string().trim().max(80).optional(),
  }),
  z.object({
    provider: z.literal("salesforce"),
    negocioId: z.string().uuid().optional(),
    accessToken: z.string().trim().min(8, "Access Token requerido"),
    instanceUrl: z.string().trim().url("Instance URL válida requerida"),
    accountLabel: z.string().trim().max(80).optional(),
  }),
  z.object({
    provider: z.literal("alegra"),
    negocioId: z.string().uuid().optional(),
    email: z.string().trim().email("Correo válido de Alegra requerido"),
    token: z.string().trim().min(6, "API Token de Alegra requerido"),
  }),
  z.object({
    provider: z.literal("bind"),
    negocioId: z.string().uuid().optional(),
    apiKey: z.string().trim().min(8, "API Key de Bind ERP requerida"),
    bankAccountId: z.string().trim().max(64).optional(),
  }),
  z.object({
    provider: z.literal("webhook"),
    negocioId: z.string().uuid().optional(),
    secret: z.string().trim().min(16).max(128).optional(),
  }),
  z.object({
    provider: z.literal("mcp"),
    negocioId: z.string().uuid().optional(),
  }),
]);

const DeleteSchema = z.object({
  provider: ProviderEnum,
  negocioId: z.string().uuid().optional(),
});

export async function GET(req: NextRequest) {
  const rawNeg = req.nextUrl.searchParams.get("negocioId");
  const negocioId = rawNeg && z.string().uuid().safeParse(rawNeg).success ? rawNeg : DEMO_NEGOCIO_ID;
  const sb = supabaseAdmin();
  const conexiones = await listarConexionesPublicas(sb, negocioId);

  return NextResponse.json({
    ok: true,
    catalogo: INTEGRACIONES_CATALOGO,
    conexiones,
    oauthReady: {
      hubspot: oauthProviderReady("hubspot"),
      salesforce: oauthProviderReady("salesforce"),
    },
  });
}

function isAdminRequest(req: NextRequest): boolean {
  const expected = process.env.DEMO_ADMIN_KEY?.trim();
  const provided = req.headers.get("x-saldado-admin")?.trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      {
        error: "protegido_en_demo",
        detail:
          "En esta demo pública las credenciales no se guardan ni se rotan secretos HMAC/MCP. Inicia sesión con cuenta de negocio o usa sincronización efímera por sesión.",
      },
      { status: 403 },
    );
  }

  const rl = await checkRateLimit(`integraciones:${clientIp(req.headers)}`, 15, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const sb = supabaseAdmin();
  const origin = resolvePublicOrigin(req.nextUrl.origin);
  const data = parsed.data;
  const negocioId = data.negocioId ?? DEMO_NEGOCIO_ID;

  if (data.provider === "hubspot") {
    await guardarConexion(sb, {
      negocioId,
      provider: "hubspot",
      tipo: "oauth",
      credencialesObj: { accessToken: data.accessToken },
      accountLabel: data.accountLabel ?? "HubSpot (token manual)",
    });
    return NextResponse.json({ ok: true, provider: "hubspot", connected: true });
  }

  if (data.provider === "salesforce") {
    const cleanUrl = data.instanceUrl.replace(/\/+$/, "");
    await guardarConexion(sb, {
      negocioId,
      provider: "salesforce",
      tipo: "oauth",
      credencialesObj: { accessToken: data.accessToken },
      instanceUrl: cleanUrl,
      accountLabel: data.accountLabel ?? "Salesforce (token manual)",
    });
    return NextResponse.json({ ok: true, provider: "salesforce", connected: true });
  }

  if (data.provider === "alegra") {
    await guardarConexion(sb, {
      negocioId,
      provider: "alegra",
      tipo: "apikey",
      credencialesObj: { email: data.email, token: data.token },
      accountLabel: data.email,
    });
    return NextResponse.json({ ok: true, provider: "alegra", connected: true });
  }

  if (data.provider === "bind") {
    await guardarConexion(sb, {
      negocioId,
      provider: "bind",
      tipo: "apikey",
      credencialesObj: { apiKey: data.apiKey, bankAccountId: data.bankAccountId ?? null },
      accountLabel: "Bind ERP México",
    });
    return NextResponse.json({ ok: true, provider: "bind", connected: true });
  }

  if (data.provider === "webhook") {
    const secret = data.secret ?? crypto.randomBytes(24).toString("hex");
    await guardarConexion(sb, {
      negocioId,
      provider: "webhook",
      tipo: "apikey",
      credencialesObj: { secret },
      accountLabel: "Webhook Zapier / Make",
    });
    return NextResponse.json({
      ok: true,
      provider: "webhook",
      connected: true,
      webhookUrl: `${origin}/api/cartera/webhook`,
      secretMasked: maskSecret(secret, 6, 4),
      nota: "Secreto HMAC rotado y cifrado con AES-256-GCM. No se expone en texto plano en la demo pública.",
    });
  }

  // provider === "mcp"
  const apiKey = `sld_mcp_${crypto.randomBytes(24).toString("hex")}`;
  await guardarConexion(sb, {
    negocioId,
    provider: "mcp",
    tipo: "apikey",
    credencialesObj: { apiKey },
    accountLabel: "Servidor MCP Saldado",
  });

  const claudeDesktopConfig = {
    mcpServers: {
      saldado: {
        command: "npx",
        args: ["-y", "tsx", "packages/saldado-mcp/src/index.ts"],
        env: {
          SALDADO_API_URL: origin,
          SALDADO_MCP_API_KEY: "<TU_API_KEY_MCP>",
        },
      },
    },
  };

  return NextResponse.json({
    ok: true,
    provider: "mcp",
    connected: true,
    mcpUrl: `${origin}/api/mcp`,
    apiKeyMasked: maskSecret(apiKey, 10, 4),
    claudeDesktopConfig,
    nota: "API key MCP rotada y cifrada con AES-256-GCM. No se expone en texto plano en la demo pública.",
  });
}

export async function DELETE(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { error: "protegido_en_demo", detail: "Acción protegida en la demo pública." },
      { status: 403 },
    );
  }
  const parsed = DeleteSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido" }, { status: 422 });
  }

  await desconectarConexion(
    supabaseAdmin(),
    parsed.data.negocioId ?? DEMO_NEGOCIO_ID,
    parsed.data.provider as ProviderId,
  );
  return NextResponse.json({ ok: true });
}
