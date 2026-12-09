/**
 * POST /api/autorizaciones/invitar — el NEGOCIO (admin) invita a un cliente a
 * autorizar el cobro recurrente por WhatsApp usando la PLANTILLA aprobada
 * `saldado_autorizacion_codi` (Quick Reply: AUTORIZAR_CODI / VER_DETALLE).
 *
 * Crea el mandato en estado `pausada` (consentimiento pendiente) y envía la
 * plantilla. Cuando el cliente toca "Autorizar", el webhook de Twilio lo activa.
 * Solo admin (Regla 19 anti-acoso): el negocio decide a quién invitar.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { logAction } from "@/lib/audit";
import { getNegocioConfig } from "@/lib/negocios";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { crearAutorizacion } from "@/lib/cobranza/autorizaciones";
import { enviarPlantillaAutorizacionCodi } from "@/lib/messaging/twilio";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  clienteNombre: z.string().trim().min(2).max(100),
  telefono: z.string().trim().min(10).max(24),
  concepto: z.string().trim().max(110).optional().or(z.literal("")),
  montoPesos: z.coerce.number().finite().min(0.01).max(500_000),
  diaCobro: z.coerce.number().int().min(1).max(28).default(1),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`autorizaciones-invitar:${clientIp(req.headers)}`, 15, 60_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } });
  }
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: "solo_admin", detail: "Invitar a autorizar requiere la clave del negocio." }, { status: 403 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido", detail: parsed.error.issues[0]?.message }, { status: 422 });
  }

  const phone = normalizeMexicanPhone(parsed.data.telefono);
  if (!phone) {
    return NextResponse.json({ error: "telefono_invalido", detail: "Celular MX de 10 dígitos." }, { status: 422 });
  }

  const concepto = parsed.data.concepto && parsed.data.concepto.trim() ? parsed.data.concepto.trim() : "Mensualidad";
  const montoCentavos = Math.round(parsed.data.montoPesos * 100);
  const sb = supabaseAdmin();
  const negocio = await getNegocioConfig(DEMO_NEGOCIO_ID);

  // Mandato pendiente de consentimiento (lo activa el cliente desde WhatsApp).
  const res = await crearAutorizacion({
    sb,
    negocioId: DEMO_NEGOCIO_ID,
    clienteNombre: parsed.data.clienteNombre,
    telefono: phone.e164,
    concepto,
    montoCentavos,
    montoMaxCentavos: montoCentavos,
    diaCobro: parsed.data.diaCobro,
    canal: "whatsapp",
    estatus: "pausada",
    consentimientoCanal: "whatsapp",
  });
  if (!res.ok) {
    return NextResponse.json({ error: "no_se_pudo_crear", detail: "Aplica la migración 008 en Supabase." }, { status: 500 });
  }

  const envio = await enviarPlantillaAutorizacionCodi({
    to: phone.e164,
    nombreCliente: parsed.data.clienteNombre,
    nombreNegocio: negocio?.nombre ?? "Saldado",
    montoCentavos,
    concepto,
  });

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: envio.ok ? "autorizacion.invitada" : "autorizacion.invitada_sin_envio",
    detalle: `plantilla autorizacion -> ${parsed.data.clienteNombre} (${envio.ok ? "enviada" : envio.error ?? "no enviada"})`,
    meta: { autorizacionId: res.autorizacion.id, montoCentavos, canalEnvio: "whatsapp", sid: envio.sid },
  });

  return NextResponse.json({
    ok: true,
    autorizacionId: res.autorizacion.id,
    estatus: "pausada",
    envio: { ok: envio.ok, skipped: envio.skipped ?? false, error: envio.error },
  });
}
