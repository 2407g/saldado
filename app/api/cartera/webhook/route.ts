/**
 * POST /api/cartera/webhook — ingesta genérica firmada HMAC-SHA256 (Zapier / Make / n8n / ERP).
 *
 * Recibe 1 cuenta o un lote (`{ cuentas: [...] }`), verifica `x-saldado-signature`
 * contra el secreto cifrado del negocio (`provider = "webhook"`), normaliza
 * montos/teléfonos y realiza upsert deduplicado en `cuentas_por_cobrar`.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { obtenerConexion } from "@/lib/integraciones/store";
import { upsertCuentas, type CuentaNormalizada } from "@/lib/cartera/normalizador";

export const dynamic = "force-dynamic";

const CuentaInputSchema = z
  .object({
    clienteNombre: z.string().trim().min(1).max(120),
    telefono: z.string().trim().max(24).optional().nullable(),
    concepto: z.string().trim().min(1).max(120),
    montoPesos: z.number().positive().optional(),
    montoCentavos: z.number().int().positive().optional(),
    venceEl: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    externalId: z.string().trim().max(120).optional().nullable(),
    rfc: z.string().trim().max(16).optional().nullable(),
    regimenSat: z.string().trim().max(8).optional().nullable(),
    origen: z.string().trim().max(32).optional(),
  })
  .refine((v) => v.montoCentavos !== undefined || v.montoPesos !== undefined, {
    message: "Indica montoPesos o montoCentavos",
  });

const BodySchema = z.union([
  CuentaInputSchema,
  z.object({
    cuentas: z.array(CuentaInputSchema).min(1).max(25),
  }),
]);

function verifyHmac(secret: string, rawBody: string, providedHeader: string | null): boolean {
  if (!providedHeader) return false;
  const cleanProvided = providedHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanProvided)) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(cleanProvided, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`cartera-wh:${clientIp(req.headers)}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const rawBody = await req.text();
  const rawNeg = req.headers.get("x-saldado-negocio-id")?.trim();
  const negocioId = rawNeg && z.string().uuid().safeParse(rawNeg).success ? rawNeg : DEMO_NEGOCIO_ID;

  const sb = supabaseAdmin();
  const conn = await obtenerConexion<{ secret?: string }>(sb, negocioId, "webhook");
  const secret = conn?.credenciales?.secret;
  if (!secret) {
    return NextResponse.json(
      { error: "webhook_no_configurado", detail: "Genera primero tu secreto HMAC en /demo → Integraciones." },
      { status: 401 },
    );
  }

  const sig = req.headers.get("x-saldado-signature");
  if (!verifyHmac(secret, rawBody, sig)) {
    return NextResponse.json({ error: "firma_invalida" }, { status: 401 });
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "json_invalido" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(jsonBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const items = "cuentas" in parsed.data ? parsed.data.cuentas : [parsed.data];
  const normalizadas: CuentaNormalizada[] = items.map((item) => ({
    clienteNombre: item.clienteNombre,
    telefono: item.telefono ?? null,
    concepto: item.concepto,
    montoCentavos: item.montoCentavos ?? Math.round((item.montoPesos ?? 0) * 100),
    venceEl: item.venceEl ?? null,
    externalId: item.externalId ?? null,
    rfc: item.rfc ?? null,
    regimenSat: item.regimenSat ?? null,
    origen: item.origen ?? "webhook",
  }));

  const result = await upsertCuentas(sb, negocioId, normalizadas);
  await logAction(sb, {
    negocioId,
    accion: "cartera.webhook",
    detalle: `importadas=${result.importedCount} omitidas=${result.skippedCount}`,
    meta: { importedCount: result.importedCount, skippedCount: result.skippedCount },
  });

  return NextResponse.json(
    {
      ok: true,
      importedCount: result.importedCount,
      skippedCount: result.skippedCount,
      cuentas: result.cuentas,
    },
    { status: 201 },
  );
}
