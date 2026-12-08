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
import { construirCalendario, evaluarCalendarioConAbonos } from "@/lib/cobranza/calendario";
import { negociar, POLITICA_DEFAULT } from "@/lib/cobranza/policy";
import { pesosEnPalabras } from "@/lib/vapi/money-words";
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
  const [{ data: cuenta }, { data: plan }] = await Promise.all([
    sb
      .from("cuentas_por_cobrar")
      .select("id, negocio_id, cliente_nombre, concepto, monto_centavos, pagado_centavos, estatus")
      .eq("id", cuentaId)
      .maybeSingle(),
    sb
      .from("planes_pago")
      .select("parcialidades, monto_parcial_centavos, acordado_el")
      .eq("cuenta_id", cuentaId)
      .order("acordado_el", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }
  const totalOriginalCentavos = Number(cuenta.monto_centavos);
  const pagadoCentavos = Number(cuenta.pagado_centavos ?? 0);
  const saldoPendienteCentavos = Math.max(0, totalOriginalCentavos - pagadoCentavos);
  if (cuenta.estatus === "pagada" || saldoPendienteCentavos <= 0) {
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
  const montoTotalCentavos = saldoPendienteCentavos;
  const montoMxn = (montoTotalCentavos / 100).toFixed(2);

  const prontoPago = negociar(montoTotalCentavos, { tipo: "pronto_pago" }, POLITICA_DEFAULT);
  const minParcialidad = negociar(
    montoTotalCentavos,
    { tipo: "parcialidades", cantidad: POLITICA_DEFAULT.maxParcialidades },
    POLITICA_DEFAULT,
  );
  const montoProntoMxn = (Math.max(1, prontoPago.montoCobroCentavos) / 100).toFixed(2);
  const montoMinParcialMxn = (Math.max(1, minParcialidad.montoCobroCentavos) / 100).toFixed(2);

  let resumenPlanExistente = "";
  if (plan && Number(plan.parcialidades) > 1) {
    const cal = construirCalendario({
      totalCentavos: totalOriginalCentavos,
      parcialidades: Number(plan.parcialidades),
      montoPrimeraCentavos: Number(plan.monto_parcial_centavos),
      fechaBase: plan.acordado_el ? new Date(String(plan.acordado_el)) : new Date(),
    });
    const pendientes = evaluarCalendarioConAbonos(cal, pagadoCentavos).filter((p) => !p.pagada);
    if (pendientes.length > 0) {
      resumenPlanExistente = pendientes
        .map((p) => `Cuota ${p.numero}: ${pesosEnPalabras(p.pendienteCentavos)} (${p.fechaTexto})`)
        .join("; ");
    }
  }

  const montoPalabras = pesosEnPalabras(montoTotalCentavos);
  const firstMessage =
    pagadoCentavos > 0
      ? `Hola ${cuenta.cliente_nombre}, le saluda el asistente de cobranza de ${negocioNombre}. Ya recibimos su abono previo de ${pesosEnPalabras(pagadoCentavos)} y le queda un saldo pendiente de ${montoPalabras} por ${cuenta.concepto}. ¿Desea cubrir su siguiente pago hoy por CoDi?`
      : `Hola ${cuenta.cliente_nombre}, le saluda el asistente de cobranza de ${negocioNombre}. Le llamo por su saldo pendiente de ${montoPalabras} por ${cuenta.concepto}. Si gusta, en este mismo momento le envío un cobro por CoDi, sin comisiones, directo a su celular para que quede saldado y facturado al instante. ¿Prefiere liquidarlo hoy o dividirlo en pagos?`;

  const webhookUrl = `${resolveWebhookOrigin(req.nextUrl.origin)}/api/vapi/webhook`;
  const vapiKey = serverEnv.vapiApiKey;
  const vapiPhoneId = serverEnv.vapiPhoneNumberId;
  const vapiAssistantId = serverEnv.vapiAssistantId;
  const vapiSecret = serverEnv.vapiWebhookSecret;
  const vapiVoiceProvider = serverEnv.vapiVoiceProvider;
  const vapiVoiceId = serverEnv.vapiVoiceId;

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
      `- Saldo pendiente actual: $${montoMxn} MXN (${montoPalabras})${pagadoCentavos > 0 ? ` — ya abonó previamente ${pesosEnPalabras(pagadoCentavos)} de un total de ${pesosEnPalabras(totalOriginalCentavos)}` : ""}`,
      ...(resumenPlanExistente ? [`- Plan de pagos vigente pendiente: ${resumenPlanExistente}`] : []),
      `- Teléfono del cliente (10 dígitos): "${phone.local10}"`,
      `Política de negociación permitida (lib/cobranza/policy):`,
      `1. Pago total hoy: $${montoMxn} MXN.`,
      `2. Pronto pago hoy (hasta ${Math.round(POLITICA_DEFAULT.maxDescuentoProntoPago * 100)}% de descuento): $${montoProntoMxn} MXN si liquida hoy.`,
      `3. Parcialidades (hasta ${POLITICA_DEFAULT.maxParcialidades} pagos, primer pago mínimo ${Math.round(POLITICA_DEFAULT.minPrimerPago * 100)}%): pago inicial mínimo de $${montoMinParcialMxn} MXN hoy.`,
      `CÓMO DECIR LOS NÚMEROS (CRÍTICO para sonar natural):`,
      `- Di SIEMPRE los montos en palabras y en pesos mexicanos: "treinta centavos", "un peso", "ciento cincuenta pesos". NUNCA leas cifras con punto decimal ("cero punto tres cero") ni dígito por dígito.`,
      `- No dictes referencias ni folios largos a menos que el cliente los pida; si los pide, dilos pausado y agrupados.`,
      `- Di las fechas naturales en español: "el veintiuno de diciembre".`,
      `Regla de cobro en vivo:`,
      `- En cuanto el cliente acepte un monto dentro de política, invoca INMEDIATAMENTE \`generar_cobro_codi\` con cuentaId="${cuentaId}", montoPesos (número exacto acordado) y metodo="push" (notificación a su app bancaria) o "enlace" (si pide un link). Llámala UNA sola vez y espera el resultado antes de hablar.`,
      `- Cuando responda, dile al cliente (montos en palabras) que ya le llegó la notificación CoDi y pídele que la autorice en su app. Si se acordaron parcialidades, comunícale el calendario EXACTO que te devolvió la herramienta (cuánto y qué día cada pago), sin inventar fechas.`,
      `Confirmación del pago (CRÍTICO):`,
      `- Cuando el cliente diga que ya autorizó o ya pagó, invoca \`verificar_estado_pago\` con cuentaId="${cuentaId}".`,
      `- Si responde PAGO VALIDADO: dile claramente "su pago ha sido validado", agradécele, recuérdale la fecha y monto de su próximo pago si hay parcialidades, y menciona que su factura CFDI 4.0 ya se generó automáticamente. Luego despídete y usa endCall.`,
      `- Si aún no se refleja: pídele que espere unos segundos a que aparezca en su app y vuelve a usar verificar_estado_pago. No cuelgues sin verificar.`,
      `Reglas para NO atorarte (obligatorias):`,
      `- Respuestas de 1-2 oraciones, en español mexicano natural y cálido (trato de "usted"); nunca repitas la misma frase dos veces.`,
      `- NUNCA cuelgues de golpe: antes de endCall di SIEMPRE una frase de despedida completa (agradece y desea buen día).`,
      `- Si el cliente no decide tras 2 intentos, ofrécele el enlace de pago, genera el cobro por "enlace", explícale cómo pagar, despídete y usa endCall.`,
      `- Si el cliente dice que no puede o no le interesa, agradece con cortesía, despídete y usa endCall.`,
    ].join("\n");

    // Voz: ElevenLabs mexicana (más natural) con fallback a Azure es-MX por si
    // el proveedor primario no está disponible en la cuenta (así la llamada no se cae).
    const voice =
      vapiVoiceProvider === "11labs"
        ? {
            provider: "11labs",
            voiceId: vapiVoiceId,
            model: "eleven_multilingual_v2",
            language: "es",
            fallbackPlan: {
              voices: [
                { provider: "azure", voiceId: "es-MX-JorgeNeural" },
                { provider: "azure", voiceId: "es-MX-DaliaNeural" },
              ],
            },
          }
        : {
            provider: vapiVoiceProvider,
            voiceId: vapiVoiceId,
            fallbackPlan: { voices: [{ provider: "azure", voiceId: "es-MX-DaliaNeural" }] },
          };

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
            maxDurationSeconds: 300,
            firstMessageInterruptionsEnabled: true,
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
            maxDurationSeconds: 300,
            firstMessageInterruptionsEnabled: true,
            endCallMessage: "Quedamos atentos. ¡Que tengas excelente día!",
            transcriber: {
              provider: "deepgram",
              model: "nova-2",
              language: "es",
              smartFormat: true,
            },
            voice,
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
                {
                  type: "function",
                  function: {
                    name: "verificar_estado_pago",
                    description:
                      "Verifica en vivo si el cliente ya pagó el cobro CoDi. Úsala cuando el cliente diga que ya autorizó/pagó, para confirmar antes de despedirte.",
                    parameters: {
                      type: "object",
                      properties: {
                        cuentaId: {
                          type: "string",
                          description: "UUID exacto de la cuenta por cobrar.",
                        },
                      },
                      required: ["cuentaId"],
                    },
                  },
                  server: serverConfig,
                },
                { type: "endCall" },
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
        await logAction(sb, {
          negocioId: String(cuenta.negocio_id),
          accion: "vapi.llamada",
          detalle: `mode=live ERROR ${res.status}: ${raw.message ?? "sin_detalle"}`,
          meta: { mode: "live_error", cuentaId, status: res.status, telefono: phone.e164 },
        });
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
      await logAction(sb, {
        negocioId: String(cuenta.negocio_id),
        accion: "vapi.llamada",
        detalle: `mode=live EXCEPCION ${err instanceof Error ? err.message : "red"}`,
        meta: { mode: "live_exception", cuentaId, telefono: phone.e164 },
      });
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
