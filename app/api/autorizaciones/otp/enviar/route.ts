/**
 * POST /api/autorizaciones/otp/enviar — envía el código de confirmación (OTP)
 * al teléfono del mandato, antes de activarlo (análogo al "código de
 * confirmación antes de cobrar" de Varísimo).
 *
 * Público, pero solo funciona con un token de mandato firmado por el negocio
 * (Regla 19 anti-acoso): el código SIEMPRE se envía al teléfono que el propio
 * negocio registró en `preparar`, nunca a uno que el visitante escriba.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyMandatoToken, issueOtpToken } from "@/lib/consent-token";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { sendProactivo } from "@/lib/messaging/twilio";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

const BodySchema = z.object({ token: z.string().min(10) });

export async function POST(req: NextRequest) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido" }, { status: 422 });
  }

  const payload = verifyMandatoToken(parsed.data.token);
  if (!payload) {
    return NextResponse.json(
      { error: "enlace_invalido", detail: "El enlace es inválido o expiró. Pídele uno nuevo al negocio." },
      { status: 400 },
    );
  }
  if (!payload.tel) {
    return NextResponse.json(
      { error: "sin_telefono", detail: "Este mandato no tiene teléfono para verificar por código." },
      { status: 422 },
    );
  }

  // Doble límite: por teléfono (anti-spam a un número) y por IP (anti-abuso).
  const rlTel = await checkRateLimit(`otp-enviar-tel:${payload.tel}`, 3, 600_000, { failClosed: true });
  if (!rlTel.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Demasiados códigos enviados a este número. Espera unos minutos." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rlTel.retryAfterMs / 1000)) } },
    );
  }
  const rlIp = await checkRateLimit(`otp-enviar-ip:${clientIp(req.headers)}`, 10, 600_000, { failClosed: true });
  if (!rlIp.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil(rlIp.retryAfterMs / 1000)) } });
  }

  const codigo = String(crypto.randomInt(100_000, 1_000_000));
  const otpToken = issueOtpToken({ tel: payload.tel, mandatoToken: parsed.data.token, codigo });

  const envio = await sendProactivo({
    to: payload.tel,
    body: `Tu código para autorizar el cobro recurrente con ${payload.neg} es: ${codigo}. Expira en 5 minutos. No lo compartas con nadie.`,
  });

  await logAction(supabaseAdmin(), {
    negocioId: payload.nid,
    accion: envio.ok ? "autorizacion.otp_enviado" : "autorizacion.otp_error_envio",
    detalle: `canal=${envio.canal} ${envio.ok ? "ok" : envio.error ?? "fallo"}`,
    meta: { canal: envio.canal },
  });

  if (!envio.ok) {
    return NextResponse.json(
      { error: "envio_fallido", detail: "No se pudo enviar el código por WhatsApp. SMS ya no es canal de Saldado; verifica que el número tenga WhatsApp e intenta de nuevo." },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true, otpToken, canal: envio.canal, telefonoEnmascarado: `•••• ${payload.tel.slice(-4)}` });
}
