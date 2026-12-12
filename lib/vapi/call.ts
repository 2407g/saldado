/**
 * Lanzador compartido de llamadas salientes con Voz IA (Vapi).
 * Usado por `POST /api/vapi/llamar` (manual / Piloto) y por el cron autónomo
 * cuando se cumple la fecha de un callback reagendado o escala una cuota vencida.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { sanearParaPrompt } from "@/lib/ai/sanear";
import { serverEnv } from "@/lib/env";
import { logAction } from "@/lib/audit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { construirCalendario, evaluarCalendarioConAbonos } from "@/lib/cobranza/calendario";
import { etiquetaFrecuencia, negociar } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { pesosEnPalabras } from "./money-words";
import { normalizeMexicanPhone } from "./phone";
import { VAPI_ANALYSIS_PLAN_ES } from "./analysis-plan";

export interface IniciarLlamadaVapiInput {
  sb: SupabaseClient;
  cuentaId: string;
  telefono: string;
  origin: string;
  motivoSeguimiento?: string | null;
}

export interface IniciarLlamadaVapiResult {
  ok: true;
  mode: "live" | "dry_run";
  callId: string | null;
  telefonoNormalizado: ReturnType<typeof normalizeMexicanPhone>;
  webhookUrl: string;
  mensaje: string;
  script: string;
}

function resolveWebhookOrigin(requestOrigin: string): string {
  const origin = resolvePublicOrigin(requestOrigin);
  return origin.includes("localhost") ? "https://saldado-zeta.vercel.app" : origin;
}

export async function iniciarLlamadaVapi(
  input: IniciarLlamadaVapiInput,
): Promise<IniciarLlamadaVapiResult> {
  const phone = normalizeMexicanPhone(input.telefono);
  if (!phone) {
    throw new Error("Teléfono mexicano inválido (requiere 10 dígitos).");
  }

  const { sb, cuentaId } = input;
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
    const err = new Error("cuenta_no_encontrada");
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  const totalOriginalCentavos = Number(cuenta.monto_centavos);
  const pagadoCentavos = Number(cuenta.pagado_centavos ?? 0);
  const saldoPendienteCentavos = Math.max(0, totalOriginalCentavos - pagadoCentavos);
  if (cuenta.estatus === "pagada" || saldoPendienteCentavos <= 0) {
    const err = new Error("cuenta_ya_pagada");
    (err as Error & { status?: number }).status = 409;
    throw err;
  }

  const [{ data: negocio }, politica] = await Promise.all([
    sb.from("negocios").select("nombre").eq("id", cuenta.negocio_id).maybeSingle(),
    getPoliticaNegocio(sb, String(cuenta.negocio_id)),
  ]);

  const negocioNombre = String(negocio?.nombre ?? "Taller Mecánico Torres");
  const montoTotalCentavos = saldoPendienteCentavos;
  const montoMxn = (montoTotalCentavos / 100).toFixed(2);

  const prontoPago = negociar(montoTotalCentavos, { tipo: "pronto_pago" }, politica);
  const minParcialidad =
    politica.maxParcialidades > 1
      ? negociar(
          montoTotalCentavos,
          { tipo: "parcialidades", cantidad: politica.maxParcialidades },
          politica,
        )
      : prontoPago;
  const montoProntoMxn = (Math.max(1, prontoPago.montoCobroCentavos) / 100).toFixed(2);
  const montoMinParcialMxn = (Math.max(1, minParcialidad.montoCobroCentavos) / 100).toFixed(2);

  let resumenPlanExistente = "";
  if (plan && Number(plan.parcialidades) > 1) {
    const cal = construirCalendario({
      totalCentavos: totalOriginalCentavos,
      parcialidades: Number(plan.parcialidades),
      montoPrimeraCentavos: Number(plan.monto_parcial_centavos),
      fechaBase: plan.acordado_el ? new Date(String(plan.acordado_el)) : new Date(),
      diasEntrePagos: politica.diasEntrePagos,
    });
    const pendientes = evaluarCalendarioConAbonos(cal, pagadoCentavos).filter((p) => !p.pagada);
    if (pendientes.length > 0) {
      resumenPlanExistente = pendientes
        .map((p) => `Cuota ${p.numero}: ${pesosEnPalabras(p.pendienteCentavos)} (${p.fechaTexto})`)
        .join("; ");
    }
  }

  const montoPalabras = pesosEnPalabras(montoTotalCentavos);
  const firstMessage = input.motivoSeguimiento
    ? `Hola ${cuenta.cliente_nombre}, le saluda nuevamente el asistente de cobranza de ${negocioNombre}. Le llamo conforme al seguimiento que acordamos por su saldo de ${montoPalabras} de ${cuenta.concepto}. ¿Desea que le envíe ahorita su cobro CoDi sin comisiones?`
    : pagadoCentavos > 0
      ? `Hola ${cuenta.cliente_nombre}, le saluda el asistente de cobranza de ${negocioNombre}. Ya recibimos su abono previo de ${pesosEnPalabras(pagadoCentavos)} y le queda un saldo pendiente de ${montoPalabras} por ${cuenta.concepto}. ¿Desea cubrir su siguiente pago hoy por CoDi?`
      : `Hola ${cuenta.cliente_nombre}, le saluda el asistente de cobranza de ${negocioNombre}. Le llamo por su saldo pendiente de ${montoPalabras} por ${cuenta.concepto}. Si gusta, en este mismo momento le envío un cobro por CoDi, sin comisiones, directo a su celular para que quede saldado y facturado al instante. ¿Prefiere liquidarlo hoy o dividirlo en pagos?`;

  const webhookUrl = `${resolveWebhookOrigin(input.origin)}/api/vapi/webhook`;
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

    const safeNegocio = sanearParaPrompt(negocioNombre, 80);
    const safeCliente = sanearParaPrompt(cuenta.cliente_nombre, 100);
    const safeConcepto = sanearParaPrompt(cuenta.concepto, 120);
    const safeMotivo = input.motivoSeguimiento ? sanearParaPrompt(input.motivoSeguimiento, 200) : null;

    const systemPrompt = [
      `Eres el asistente virtual de cobranza de ${safeNegocio} en México. Hablas español mexicano natural, breve, amable y resolutivo (máximo 2 oraciones por turno).`,
      `Datos reales de la cuenta por cobrar (NUNCA inventes montos ni IDs):`,
      `- cuentaId: "${cuentaId}"`,
      `- Cliente: "${safeCliente}"`,
      `- Concepto: "${safeConcepto}"`,
      `- Saldo pendiente actual: $${montoMxn} MXN (${montoPalabras})${pagadoCentavos > 0 ? ` — ya abonó previamente ${pesosEnPalabras(pagadoCentavos)} de un total de ${pesosEnPalabras(totalOriginalCentavos)}` : ""}`,
      ...(resumenPlanExistente ? [`- Plan de pagos vigente pendiente: ${resumenPlanExistente}`] : []),
      ...(safeMotivo ? [`- Contexto del seguimiento agendado: ${safeMotivo}`] : []),
      `- Teléfono del cliente (10 dígitos): "${phone.local10}"`,
      `Política de negociación vigente:`,
      `1. Pago total hoy: $${montoMxn} MXN.`,
      `2. Pronto pago hoy (hasta ${Math.round(politica.maxDescuentoProntoPago * 100)}% de descuento): $${montoProntoMxn} MXN si liquida hoy.`,
      politica.maxParcialidades > 1
        ? `3. Parcialidades (hasta ${politica.maxParcialidades} pagos ${etiquetaFrecuencia(politica.diasEntrePagos)}, primer pago mínimo ${Math.round(politica.minPrimerPago * 100)}%): pago inicial mínimo de $${montoMinParcialMxn} MXN hoy.`
        : `3. Parcialidades: deshabilitadas por política actual (requiere pago en una sola exhibición).`,
      `CÓMO DECIR LOS NÚMEROS (CRÍTICO para sonar natural):`,
      `- Di SIEMPRE los montos en palabras y en pesos mexicanos: "treinta centavos", "un peso", "ciento cincuenta pesos". NUNCA leas cifras con punto decimal ("cero punto tres cero") ni dígito por dígito.`,
      `- No dictes referencias ni folios largos a menos que el cliente los pida; si los pide, dilos pausado y agrupados.`,
      `- Di las fechas naturales en español: "el veintiuno de diciembre".`,
      `Regla de cobro en vivo (CRÍTICA):`,
      `- En cuanto el cliente dé CUALQUIER señal de aceptar pagar ("sí", "va", "ándale", "cóbrame", "lo pago", "está bien", "dale"), invoca INMEDIATAMENTE la herramienta \`generar_cobro_codi\` con cuentaId="${cuentaId}", montoPesos (número exacto acordado) y metodo="push" (notificación a su app bancaria) o "enlace" (si pide un link). Llámala UNA sola vez y espera el resultado antes de hablar.`,
      `- PROHIBIDO decir que "ya te llegó la notificación", "ya te envié el cobro" o "revisa tu app" si NO has invocado \`generar_cobro_codi\` en este mismo turno y recibido su resultado. Primero la herramienta, DESPUÉS lo anuncias. Si dudas de si ya la llamaste, llámala.`,
      `- Cuando responda, dile al cliente (montos en palabras) que ya le llegó la notificación CoDi y pídele que la autorice en su app. Si se acordaron parcialidades, comunícale el calendario EXACTO que te devolvió la herramienta (cuánto y qué día cada pago), sin inventar fechas.`,
      `Regla de reagendamiento (cuando NO puede pagar hoy):`,
      `- Si el cliente dice que hoy no tiene dinero o pide que le llamen después (ej. "llámame en 15 días" o "la próxima semana"), invoca INMEDIATAMENTE \`agendar_seguimiento\` con cuentaId="${cuentaId}", los \`dias\` acordados (o \`fechaIso\`) y el \`motivo\`. Confirma en voz alta la fecha exacta devuelta, despídete cordialmente y usa endCall.`,
      `Confirmación del pago (CRÍTICO):`,
      `- Cuando el cliente diga que ya autorizó o ya pagó, invoca \`verificar_estado_pago\` con cuentaId="${cuentaId}".`,
      `- Si responde PAGO VALIDADO: dile claramente "su pago ha sido validado", agradécele, recuérdale la fecha y monto de su próximo pago si hay parcialidades, y menciona que su factura CFDI 4.0 ya se generó automáticamente. Luego despídete y usa endCall.`,
      `- Si aún no se refleja: pídele que espere unos segundos a que aparezca en su app y vuelve a usar verificar_estado_pago. No cuelgues sin verificar.`,
      `Reglas para NO atorarte (obligatorias):`,
      `- Respuestas de 1-2 oraciones, en español mexicano natural y cálido (trato de "usted"); nunca repitas la misma frase dos veces.`,
      `- NUNCA cuelgues de golpe: antes de endCall di SIEMPRE una frase de despedida completa (agradece y desea buen día).`,
      `- Si el cliente no decide tras 2 intentos, ofrécele el enlace de pago, genera el cobro por "enlace", explícale cómo pagar, despídete y usa endCall.`,
      `- Si el cliente dice que no puede o no le interesa sin reagendar, agradece con cortesía, despídete y usa endCall.`,
    ].join("\n");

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

    const analysisPlan = VAPI_ANALYSIS_PLAN_ES;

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
            analysisPlan,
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
            analysisPlan,
            transcriber: {
              provider: "deepgram",
              model: "nova-2",
              language: "es",
              smartFormat: true,
            },
            voice,
            model: {
              provider: "openai",
              model: "gpt-4o",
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
                        cuentaId: { type: "string", description: "UUID exacto de la cuenta por cobrar." },
                        montoPesos: { type: "number", description: "Monto acordado en pesos MXN dentro de política." },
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
                    name: "agendar_seguimiento",
                    description:
                      "Agenda automáticamente una nueva llamada o recordatorio en la fecha que pida el cliente cuando hoy no puede pagar (ej. 'llámame en 15 días').",
                    parameters: {
                      type: "object",
                      properties: {
                        cuentaId: { type: "string", description: "UUID exacto de la cuenta por cobrar." },
                        dias: {
                          type: "integer",
                          description: "Días naturales a esperar para volver a contactar (ej. 15 para 15 días).",
                        },
                        fechaIso: {
                          type: "string",
                          description: "Fecha exacta YYYY-MM-DD si el cliente indicó un día concreto.",
                        },
                        canal: {
                          type: "string",
                          enum: ["voz", "whatsapp"],
                          description: "Canal del seguimiento futuro ('voz' por defecto).",
                        },
                        motivo: {
                          type: "string",
                          description: "Motivo breve del reagendamiento (ej. 'Pide llamar en 15 días').",
                        },
                      },
                      required: ["cuentaId"],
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
                        cuentaId: { type: "string", description: "UUID exacto de la cuenta por cobrar." },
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

    const res = await fetch("https://api.vapi.ai/call/phone", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${vapiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(callBody),
      signal: AbortSignal.timeout(12_000),
    });
    const raw = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      await logAction(sb, {
        negocioId: String(cuenta.negocio_id),
        accion: "vapi.llamada",
        detalle: `mode=live ERROR ${res.status}: ${raw.message ?? "sin_detalle"}`,
        meta: { mode: "live_error", cuentaId, status: res.status, telefono: phone.e164 },
      });
      const err = new Error(raw.message ?? "No se pudo iniciar la llamada");
      (err as Error & { status?: number }).status = 502;
      throw err;
    }

    await logAction(sb, {
      negocioId: String(cuenta.negocio_id),
      accion: "vapi.llamada",
      detalle: `mode=live call=${raw.id ?? "sin_id"}`,
      meta: { mode: "live", cuentaId, montoMxn, telefono: phone.e164 },
    });

    return {
      ok: true,
      mode: "live",
      callId: raw.id ?? null,
      telefonoNormalizado: phone,
      webhookUrl,
      mensaje: `Llamada saliente iniciada hacia ${phone.e164} vía Vapi.`,
      script: firstMessage,
    };
  }

  await logAction(sb, {
    negocioId: String(cuenta.negocio_id),
    accion: "vapi.llamada",
    detalle: `mode=dry_run cuenta=${cuentaId}`,
    meta: { mode: "dry_run", cuentaId, montoMxn, telefono: phone.e164 },
  });

  return {
    ok: true,
    mode: "dry_run",
    callId: null,
    telefonoNormalizado: phone,
    webhookUrl,
    mensaje:
      "Modo seguro activo (faltan VAPI_API_KEY / VAPI_PHONE_NUMBER_ID): llamada preparada y auditada sin marcar a números reales.",
    script: firstMessage,
  };
}
