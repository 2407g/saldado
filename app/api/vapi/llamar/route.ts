/**
 * POST /api/vapi/llamar — disparador de llamada saliente con Voz IA (Vapi).
 *
 * - Normaliza teléfonos mexicanos (+52 + 10 díg. para Vapi y 10 díg. para Pey Push).
 * - Si existen VAPI_API_KEY + VAPI_PHONE_NUMBER_ID, lanza llamada real con
 *   `assistantId` (si VAPI_ASSISTANT_ID está definido) o con asistente transitorio
 *   en español de México conectado a `/api/vapi/webhook` para ejecutar
 *   `generar_cobro_codi` en vivo durante la conversación.
 * - Protegido con rate-limit estricto (3 llamadas / 5 min por IP).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { serverEnv } from "@/lib/env";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { negociar, POLITICA_DEFAULT } from "@/lib/cobranza/policy";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const BodySchema = z.object({
  cuentaId: z.string().uuid(),
  telefono: z.string().trim().min(10, "Teléfono requerido (10 dígitos MX)").max(24),
});

function resolveWebhookOrigin(requestOrigin: string): string {
  const origin = resolvePublicOrigin(requestOrigin);
  return origin.includes("localhost") ? "https://saldado-zeta.vercel.app" : origin;
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`vapi:${clientIp(req.headers)}`, 3, 300_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 3 llamadas cada 5 minutos en la demo." },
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

  const phone = normalizeMexicanPhone(parsed.data.telefono);
  if (!phone) {
    return NextResponse.json(
      { error: "telefono_invalido", detail: "Ingresa un teléfono mexicano válido de 10 dígitos (ej. 5512345678)." },
      { status: 422 },
    );
  }

  const { cuentaId } = parsed.data;
  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_nombre, concepto, monto_centavos, estatus")
    .eq("id", cuentaId)
    .maybeSingle();

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }
  if (cuenta.estatus === "pagada") {
    return NextResponse.json(
      { error: "cuenta_ya_pagada", detail: "Esta cuenta ya fue liquidada." },
      { status: 409 },
    );
  }

  const { data: negocio } = await sb
    .from("negocios")
    .select("nombre")
    .eq("id", cuenta.negocio_id)
    .maybeSingle();

  const negocioNombre = String(negocio?.nombre ?? "Taller Mecánico Torres");
  const montoTotalCentavos = Number(cuenta.monto_centavos);
  const montoMxn = (montoTotalCentavos / 100).toFixed(2);

  const prontoPago = negociar(montoTotalCentavos, { tipo: "pronto_pago" }, POLITICA_DEFAULT);
  const minParcialidad = negociar(
    montoTotalCentavos,
    { tipo: "parcialidades", cantidad: POLITICA_DEFAULT.maxParcialidades },
    POLITICA_DEFAULT,
  );
  const montoProntoMxn = (Math.max(1, prontoPago.montoCobroCentavos) / 100).toFixed(2);
  const montoMinParcialMxn = (Math.max(1, minParcialidad.montoCobroCentavos) / 100).toFixed(2);

  const firstMessage = `Hola ${cuenta.cliente_nombre}, te saluda el asistente de cobranza de ${negocioNombre}. Te llamo por tu saldo pendiente de ${montoMxn} pesos por ${cuenta.concepto}. Si gustas, en este mismo momento te envío un cobro CoDi sin comisiones directo a tu celular para que quede saldado y facturado al instante. ¿Prefieres liquidarlo hoy o dividirlo en parcialidades?`;

  const webhookUrl = `${resolveWebhookOrigin(req.nextUrl.origin)}/api/vapi/webhook`;
  const vapiKey = serverEnv.vapiApiKey;
  const vapiPhoneId = serverEnv.vapiPhoneNumberId;
  const vapiAssistantId = serverEnv.vapiAssistantId;
  const vapiSecret = serverEnv.vapiWebhookSecret;

  if (vapiKey && vapiPhoneId) {
    const serverConfig = {
      url: webhookUrl,
      ...(vapiSecret ? { secret: vapiSecret } : {}),
    };

    const systemPrompt = [
      `Eres el asistente virtual de cobranza de ${negocioNombre} en México. Hablas español mexicano natural, breve, amable y resolutivo (máximo 2 oraciones por turno).`,
      `Datos reales de la cuenta por cobrar (NUNCA inventes montos ni IDs):`,
      `- cuentaId: "${cuentaId}"`,
      `- Cliente: "${cuenta.cliente_nombre}"`,
      `- Concepto: "${cuenta.concepto}"`,
      `- Saldo total: $${montoMxn} MXN`,
      `- Teléfono del cliente (10 dígitos): "${phone.local10}"`,
      `Política de negociación permitida (lib/cobranza/policy):`,
      `1. Pago total hoy: $${montoMxn} MXN.`,
      `2. Pronto pago hoy (hasta ${Math.round(POLITICA_DEFAULT.maxDescuentoProntoPago * 100)}% de descuento): $${montoProntoMxn} MXN si liquida hoy.`,
      `3. Parcialidades (hasta ${POLITICA_DEFAULT.maxParcialidades} pagos, primer pago mínimo ${Math.round(POLITICA_DEFAULT.minPrimerPago * 100)}%): pago inicial mínimo de $${montoMinParcialMxn} MXN hoy.`,
      `Regla de cobro en vivo:`,
      `- En cuanto el cliente acepte un monto dentro de política, invoca INMEDIATAMENTE la herramienta \`generar_cobro_codi\` pasando cuentaId="${cuentaId}", montoPesos (número exacto acordado) y metodo="push" (para notificación directa a su app bancaria) o "enlace" (si pide un link).`,
      `- Cuando la herramienta responda, confirma verbalmente el monto, la referencia numérica y despídete indicando que su factura CFDI 4.0 se emitirá automáticamente al pagar.`,
    ].join("\n");

    const callBody = vapiAssistantId
      ? {
          phoneNumberId: vapiPhoneId,
          customer: { number: phone.e164, name: String(cuenta.cliente_nombre) },
          metadata: {
            cuentaId,
            negocioId: String(cuenta.negocio_id),
            payerPhone: phone.local10,
          },
          assistantId: vapiAssistantId,
          assistantOverrides: {
            firstMessage,
            serverUrl: webhookUrl,
            server: serverConfig,
            variableValues: {
              cuentaId,
              clienteNombre: String(cuenta.cliente_nombre),
              concepto: String(cuenta.concepto),
              montoMxn,
              telefono10: phone.local10,
            },
          },
        }
      : {
          phoneNumberId: vapiPhoneId,
          customer: { number: phone.e164, name: String(cuenta.cliente_nombre) },
          metadata: {
            cuentaId,
            negocioId: String(cuenta.negocio_id),
            payerPhone: phone.local10,
          },
          assistant: {
            name: "Saldado Cobranza",
            firstMessage,
            serverUrl: webhookUrl,
            server: serverConfig,
            transcriber: {
              provider: "deepgram",
              model: "nova-2",
              language: "es",
            },
            voice: {
              provider: "openai",
              voiceId: "nova",
            },
            model: {
              provider: "openai",
              model: "gpt-4o-mini",
              messages: [{ role: "system", content: systemPrompt }],
              tools: [
                {
                  type: "function",
                  function: {
                    name: "generar_cobro_codi",
                    description:
                      "Genera un cobro CoDi real en Pey durante la llamada y actualiza el tablero en tiempo real.",
                    parameters: {
                      type: "object",
                      properties: {
                        cuentaId: {
                          type: "string",
                          description: "UUID exacto de la cuenta por cobrar.",
                        },
                        montoPesos: {
                          type: "number",
                          description: "Monto acordado en pesos MXN dentro de política.",
                        },
                        metodo: {
                          type: "string",
                          enum: ["push", "enlace"],
                          description:
                            "Usa 'push' para enviar notificación CoDi a la app bancaria del cliente o 'enlace' para link de pago.",
                        },
                      },
                      required: ["cuentaId", "montoPesos", "metodo"],
                    },
                  },
                  server: serverConfig,
                },
              ],
            },
          },
        };

    try {
      const res = await fetch("https://api.vapi.ai/call/phone", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${vapiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(callBody),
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
        meta: { mode: "live", cuentaId, montoMxn, telefono: phone.e164 },
      });

      return NextResponse.json({
        ok: true,
        mode: "live",
        callId: raw.id ?? null,
        telefonoNormalizado: phone,
        webhookUrl,
        mensaje: `Llamada saliente iniciada hacia ${phone.e164} vía Vapi.`,
        script: firstMessage,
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
    meta: { mode: "dry_run", cuentaId, montoMxn, telefono: phone.e164 },
  });

  return NextResponse.json({
    ok: true,
    mode: "dry_run",
    telefonoNormalizado: phone,
    webhookUrl,
    mensaje:
      "Modo seguro activo (faltan VAPI_API_KEY / VAPI_PHONE_NUMBER_ID): llamada preparada y auditada sin marcar a números reales.",
    script: firstMessage,
  });
}
