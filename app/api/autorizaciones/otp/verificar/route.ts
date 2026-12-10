/**
 * POST /api/autorizaciones/otp/verificar — valida el código de 6 dígitos
 * enviado por SMS/WhatsApp y, si coincide, ACTIVA el mandato de cobro
 * recurrente. Prueba dura de que quien autoriza es el dueño real del
 * teléfono (análogo al "código de confirmación antes de cobrar" de Varísimo).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { verifyMandatoToken, verifyOtpToken } from "@/lib/consent-token";
import { crearAutorizacion } from "@/lib/cobranza/autorizaciones";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  otpToken: z.string().min(10),
  codigo: z.string().trim().regex(/^\d{6}$/, "El código debe tener 6 dígitos"),
});

const REASON_TO_DETAIL: Record<string, { status: number; detail: string }> = {
  token_invalido: { status: 400, detail: "El código expiró o el enlace es inválido. Solicita uno nuevo." },
  expirado: { status: 410, detail: "El código ya expiró (5 minutos). Solicita uno nuevo." },
  codigo_incorrecto: { status: 401, detail: "El código no es correcto. Verifica el SMS/WhatsApp e intenta de nuevo." },
};

export async function POST(req: NextRequest) {
  // Limita intentos de adivinar el código: 8 intentos / 10 min por IP, más que
  // suficiente para un usuario real y negligible frente a 900,000 combinaciones.
  const rl = await checkRateLimit(`otp-verificar:${clientIp(req.headers)}`, 8, 600_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Demasiados intentos. Espera unos minutos y solicita un código nuevo." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido", detail: parsed.error.issues[0]?.message }, { status: 422 });
  }

  const verif = verifyOtpToken(parsed.data.otpToken, parsed.data.codigo);
  if (!verif.ok) {
    const info = REASON_TO_DETAIL[verif.reason] ?? { status: 400, detail: "No se pudo verificar el código." };
    return NextResponse.json({ error: verif.reason, detail: info.detail }, { status: info.status });
  }

  // Defensa en profundidad: re-verificar el token de mandato original (pudo
  // expirar entre que se envió el OTP y que el cliente lo confirma).
  const mandato = verifyMandatoToken(verif.payload.mandatoToken);
  if (!mandato) {
    return NextResponse.json(
      { error: "enlace_invalido", detail: "El enlace original ya expiró. Pídele uno nuevo al negocio." },
      { status: 400 },
    );
  }

  const sb = supabaseAdmin();
  const res = await crearAutorizacion({
    sb,
    negocioId: mandato.nid,
    clienteNombre: mandato.nom,
    telefono: mandato.tel || null,
    concepto: mandato.con,
    montoCentavos: mandato.mc,
    montoMaxCentavos: mandato.mc,
    diaCobro: mandato.dia,
    canal: mandato.canal,
    consentimientoCanal: "otp",
    consentimientoRef: `otp:${Date.now()}`,
  });

  if (!res.ok) {
    console.error("[autorizaciones/otp/verificar] error:", res.error);
    return NextResponse.json({ error: "no_se_pudo_crear", detail: "No se pudo activar el mandato." }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: mandato.nid,
    accion: "autorizacion.confirmada",
    detalle: `${mandato.nom} autorizó cobro recurrente (código verificado) · $${(mandato.mc / 100).toFixed(2)} MXN · día ${mandato.dia}`,
    meta: { autorizacionId: res.autorizacion.id, canal: "otp", montoCentavos: mandato.mc, proximoCobro: res.autorizacion.proximoCobro },
  });

  return NextResponse.json({
    ok: true,
    negocio: mandato.neg,
    concepto: mandato.con,
    montoCentavos: mandato.mc,
    diaCobro: mandato.dia,
    proximoCobro: res.autorizacion.proximoCobro,
  });
}
