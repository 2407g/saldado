/**
 * POST /api/vapi/llamar — disparador controlado de llamada saliente con Voz IA (Vapi).
 *
 * Protegido con rate limit estricto (3 llamadas / 5 min por IP). Si no hay
 * credenciales VAPI_API_KEY + VAPI_PHONE_NUMBER_ID configuradas, opera en modo
 * seguro (dry_run) preparando el guion y dejando rastro en `logs_auditoria`
 * sin marcar a números reales.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";

const BodySchema = z.object({
  cuentaId: z.string().uuid(),
  telefono: z
    .string()
    .trim()
    .regex(/^\+?\d{10,13}$/, "Teléfono inválido (10 a 13 dígitos)"),
});

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`vapi:${clientIp(req.headers)}`, 3, 300_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 3 llamadas cada 5 minutos en modo demo." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const { cuentaId, telefono } = parsed.data;
  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_nombre, concepto, monto_centavos, estatus")
    .eq("id", cuentaId)
    .maybeSingle();

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }

  const montoMxn = (Number(cuenta.monto_centavos) / 100).toFixed(2);
  const script = `Hola ${cuenta.cliente_nombre}, te saluda el asistente de Taller Mecánico Torres. Tienes un saldo pendiente de $${montoMxn} MXN por ${cuenta.concepto}. Te enviamos un enlace CoDi sin comisiones para liquidarlo al instante y recibir tu factura CFDI 4.0 automática.`;

  const vapiKey = process.env.VAPI_API_KEY;
  const vapiPhoneId = process.env.VAPI_PHONE_NUMBER_ID;

  if (vapiKey && vapiPhoneId) {
    const e164 = telefono.startsWith("+") ? telefono : `+52${telefono}`;
    try {
      const res = await fetch("https://api.vapi.ai/call/phone", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${vapiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          phoneNumberId: vapiPhoneId,
          customer: { number: e164, name: String(cuenta.cliente_nombre) },
          assistant: {
            firstMessage: script,
            model: {
              provider: "openai",
              model: "gpt-4o-mini",
              messages: [
                {
                  role: "system",
                  content:
                    "Eres el asistente amable de cobranza de Taller Mecánico Torres. Confirma si el cliente quiere pagar hoy por CoDi o dividir en parcialidades.",
                },
              ],
            },
          },
        }),
      });
      const raw = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok) {
        return NextResponse.json(
          { error: "vapi_error", detail: raw.message ?? "No se pudo iniciar la llamada" },
          { status: 502 },
        );
      }

      await logAction(sb, {
        negocioId: String(cuenta.negocio_id),
        accion: "vapi.llamada",
        detalle: `mode=live call=${raw.id ?? "sin_id"}`,
        meta: { mode: "live", cuentaId, montoMxn },
      });

      return NextResponse.json({
        ok: true,
        mode: "live",
        callId: raw.id ?? null,
        mensaje: "Llamada saliente iniciada vía Vapi.",
        script,
      });
    } catch (err) {
      return NextResponse.json(
        { error: "vapi_error", detail: err instanceof Error ? err.message : "Error de red" },
        { status: 502 },
      );
    }
  }

  await logAction(sb, {
    negocioId: String(cuenta.negocio_id),
    accion: "vapi.llamada",
    detalle: `mode=dry_run cuenta=${cuentaId}`,
    meta: { mode: "dry_run", cuentaId, montoMxn },
  });

  return NextResponse.json({
    ok: true,
    mode: "dry_run",
    mensaje:
      "Modo seguro activo (sin VAPI_API_KEY): llamada preparada y auditada sin marcar a números reales.",
    script,
  });
}
