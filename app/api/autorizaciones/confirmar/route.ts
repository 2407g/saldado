/**
 * POST /api/autorizaciones/confirmar — el CLIENTE confirma el cobro recurrente
 * desde el enlace `/autorizar/[token]` que le envió el negocio.
 *
 * Público, pero solo funciona con un token firmado por el negocio (admin lo
 * emitió en `preparar`): esa firma es la prueba de que el negocio autorizó
 * contactar a ese teléfono (Regla 19). Al confirmar, persiste el mandato
 * activo (service_role) con consentimiento del titular registrado.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { verifyMandatoToken } from "@/lib/consent-token";
import { crearAutorizacion } from "@/lib/cobranza/autorizaciones";

export const dynamic = "force-dynamic";

const BodySchema = z.object({ token: z.string().min(10) });

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`autorizaciones-confirmar:${clientIp(req.headers)}`, 12, 60_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido" }, { status: 422 });
  }

  const payload = verifyMandatoToken(parsed.data.token);
  if (!payload) {
    return NextResponse.json({ error: "enlace_invalido", detail: "El enlace es inválido o expiró. Pídele uno nuevo al negocio." }, { status: 400 });
  }

  // Defensa en profundidad: si el mandato tiene teléfono, DEBE confirmarse por
  // código OTP (POST /api/autorizaciones/otp/enviar + /otp/verificar), no por
  // esta ruta directa — así nadie se salta la verificación de identidad.
  // Esta ruta solo sirve para los mandatos sin teléfono registrado.
  if (payload.tel) {
    return NextResponse.json(
      {
        error: "otp_requerido",
        detail: "Este mandato requiere verificar un código enviado por SMS/WhatsApp. Usa /api/autorizaciones/otp/enviar.",
      },
      { status: 409 },
    );
  }

  const sb = supabaseAdmin();
  const res = await crearAutorizacion({
    sb,
    negocioId: payload.nid,
    clienteNombre: payload.nom,
    telefono: payload.tel || null,
    concepto: payload.con,
    montoCentavos: payload.mc,
    montoMaxCentavos: payload.mc,
    diaCobro: payload.dia,
    canal: payload.canal,
    consentimientoCanal: "link",
    consentimientoRef: `link:${payload.exp}`,
  });

  if (!res.ok) {
    console.error("[autorizaciones/confirmar] error:", res.error);
    return NextResponse.json({ error: "no_se_pudo_crear", detail: "No se pudo activar el mandato. Aplica la migración 008." }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: payload.nid,
    accion: "autorizacion.confirmada",
    detalle: `${payload.nom} autorizó cobro recurrente · $${(payload.mc / 100).toFixed(2)} MXN · día ${payload.dia}`,
    meta: { autorizacionId: res.autorizacion.id, canal: "link", montoCentavos: payload.mc, proximoCobro: res.autorizacion.proximoCobro },
  });

  return NextResponse.json({
    ok: true,
    negocio: payload.neg,
    concepto: payload.con,
    montoCentavos: payload.mc,
    diaCobro: payload.dia,
    proximoCobro: res.autorizacion.proximoCobro,
  });
}
