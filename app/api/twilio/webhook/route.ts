/**
 * POST /api/twilio/webhook — receptor entrante de WhatsApp vía Twilio.
 * SMS está eliminado como canal de envío: un SMS entrante nunca recibe
 * respuesta TwiML (eso mandaría un SMS); solo WhatsApp recibe respuesta.
 *
 * Flujo:
 *   1. Recibe `From` y `Body` (`application/x-www-form-urlencoded`).
 *   2. Normaliza teléfono mexicano (10 díg. / +52 / whatsapp:+521...).
 *   3. Localiza la cuenta pendiente del remitente (o la vencida más reciente).
 *   4. Pasa el mensaje por `interpretarMensaje` (Claude / determinista) + `negociar`.
 *   5. Si hay acuerdo, genera el cobro CoDi real (Push si hay 10 díg., o Enlace)
 *      y responde TwiML con la referencia y el enlace `/pagar/[cobroId]`.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isProductionEnv, serverEnv, timingSafeSecretMatch } from "@/lib/env";
import { decryptPhone, encryptPhone } from "@/lib/phone-crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { interpretarMensaje } from "@/lib/cobranza/agent";
import { construirCalendario, evaluarCalendarioConAbonos, fechaHablada } from "@/lib/cobranza/calendario";
import { negociar } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { reconciliarCobrosPendientes } from "@/lib/cobranza/reconciliar";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import { listarAutorizaciones, activarAutorizacion, revocarAutorizacion } from "@/lib/cobranza/autorizaciones";
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { buildTwimlResponse } from "@/lib/messaging/twilio";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export const dynamic = "force-dynamic";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

function twiml(message: string, status = 200, esWhatsApp = true): NextResponse {
  // Sin WhatsApp no hay respuesta: devolver <Message> a un SMS entrante
  // enviaría un SMS, canal eliminado en Saldado.
  const body = esWhatsApp ? buildTwimlResponse(message) : `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
  return new NextResponse(body, {
    status,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

/** Calcula y verifica `X-Twilio-Signature` según especificación HMAC-SHA1 de Twilio. */
function verifyTwilioRequest(req: NextRequest, params: URLSearchParams, authToken: string): boolean {
  const sigHeader = req.headers.get("x-twilio-signature")?.trim();
  if (!sigHeader) return false;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "") ?? "https";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const canonicalUrl = `${proto}://${host}${req.nextUrl.pathname}${req.nextUrl.search}`;

  const sortedEntries = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const data = canonicalUrl + sortedEntries.map(([k, v]) => `${k}${v}`).join("");
  const computed = crypto.createHmac("sha1", authToken).update(data, "utf8").digest("base64");
  return timingSafeSecretMatch(sigHeader, computed);
}

export async function POST(req: NextRequest) {
  const rawForm = await req.text();
  const params = new URLSearchParams(rawForm);
  const esWhatsApp = /^whatsapp:/i.test((params.get("From") ?? "").trim());
  const responder = (message: string, status = 200) => twiml(message, status, esWhatsApp);

  const twilioToken = serverEnv.twilioAuthToken;
  if (!twilioToken) {
    if (isProductionEnv()) {
      return responder("Servicio temporalmente no disponible.", 500);
    }
  } else if (!verifyTwilioRequest(req, params, twilioToken)) {
    return responder("Firma Twilio inválida.", 401);
  }

  const rawFrom = (params.get("From") ?? "").replace(/^whatsapp:/i, "").trim();
  const rawBody = (params.get("Body") ?? "").trim();
  const buttonPayload = (params.get("ButtonPayload") ?? "").trim();
  const messageSid = params.get("MessageSid") ?? "";

  // Botones Quick Reply de pago/negociación → se mapean a una intención de
  // texto y siguen el flujo normal basado en la cuenta. Los de autorización
  // (mandato recurrente) se resuelven aparte, más abajo, sin requerir cuenta.
  let effectiveBody = rawBody;
  if (buttonPayload === "PAGAR_AHORA") effectiveBody = "Quiero pagar el total ahora";
  else if (buttonPayload === "PEDIR_PARCIALIDADES") effectiveBody = "Quiero pagar en parcialidades";

  if (!effectiveBody && !buttonPayload) {
    return responder("Hola, soy el asistente de Saldado. Escríbeme si quieres pagar el total, pedir pronto pago o dividir en parcialidades.");
  }

  const phone = normalizeMexicanPhone(rawFrom);
  const rlKey = phone?.local10 ?? (rawFrom || "anon");
  const rl = await checkRateLimit(`twilio-in:${rlKey}`, 15, 60_000, { failClosed: true });
  if (!rl.ok) {
    return responder("Recibimos demasiados mensajes seguidos. Intenta de nuevo en un minuto.", 429);
  }

  const sb = supabaseAdmin();

  // ── Botones de AUTORIZACIÓN del mandato recurrente (no requieren cuenta) ──
  if (buttonPayload === "AUTORIZAR_CODI" || buttonPayload === "VER_DETALLE") {
    if (!phone) {
      return responder("No pudimos identificar tu número. Pídele al negocio que te reenvíe la invitación.");
    }
    const mandatos = await listarAutorizaciones(sb, DEMO_NEGOCIO_ID);
    const mio = mandatos.find((m) => {
      const t = m.clienteTel ? normalizeMexicanPhone(m.clienteTel) : null;
      return Boolean(t && t.local10 === phone.local10);
    });
    if (!mio) {
      return responder("No encontramos una solicitud de cobro recurrente a tu número. Pídele al negocio que te reenvíe la invitación.");
    }
    const montoMxn = (mio.montoCentavos / 100).toFixed(2);
    if (buttonPayload === "VER_DETALLE") {
      return responder(
        `Detalle de tu cobro recurrente: ${mio.concepto} por $${montoMxn} MXN cada mes (día ${mio.diaCobro}). Apruebas cada cobro en tu app bancaria y puedes cancelar respondiendo BAJA. Toca "Autorizar" para activarlo.`,
      );
    }
    if (mio.estatus === "activa") {
      return responder(
        `Tu cobro recurrente de ${mio.concepto} ($${montoMxn} MXN/mes) ya estaba activo. Cada mes te llega el cobro CoDi para aprobarlo; responde BAJA para cancelar.`,
      );
    }
    const activado = await activarAutorizacion(sb, DEMO_NEGOCIO_ID, mio.id);
    await logAction(sb, {
      negocioId: DEMO_NEGOCIO_ID,
      accion: activado ? "autorizacion.confirmada" : "autorizacion.error",
      detalle: `whatsapp boton AUTORIZAR_CODI mandato=${mio.id}`,
      meta: { autorizacionId: mio.id, canal: "whatsapp_boton", sid: messageSid || "sin_sid" },
    });
    return responder(
      activado
        ? `✓ Listo ${mio.clienteNombre || ""}. Autorizaste el cobro recurrente de ${mio.concepto} por $${montoMxn} MXN cada mes (día ${mio.diaCobro}). Cada mes te llegará el cobro CoDi para aprobarlo en tu app. Responde BAJA para cancelar.`
        : "No pudimos activar tu autorización en este momento. Intenta de nuevo o pídele ayuda al negocio.",
    );
  }

  // "BAJA": cancela el cobro recurrente activo del remitente (opt-out).
  if (/^\s*baja\s*$/i.test(effectiveBody) && phone) {
    const mandatos = await listarAutorizaciones(sb, DEMO_NEGOCIO_ID);
    const mioActivo = mandatos.find((m) => {
      const t = m.clienteTel ? normalizeMexicanPhone(m.clienteTel) : null;
      return Boolean(t && t.local10 === phone.local10 && m.estatus === "activa");
    });
    if (mioActivo) {
      await revocarAutorizacion(sb, DEMO_NEGOCIO_ID, mioActivo.id);
      await logAction(sb, {
        negocioId: DEMO_NEGOCIO_ID,
        accion: "autorizacion.revocada",
        detalle: `whatsapp BAJA mandato=${mioActivo.id}`,
        meta: { autorizacionId: mioActivo.id, canal: "whatsapp" },
      });
      return responder("Listo, cancelamos tu cobro recurrente. No se generarán más cobros. Si necesitas algo más, aquí estamos.");
    }
  }

  // Buscar únicamente la cuenta pendiente asociada exactamente al teléfono remitente (cero fuga cruzada).
  type CuentaRow = {
    id: string;
    negocio_id: string;
    cliente_nombre: string;
    cliente_tel: string | null;
    concepto: string;
    monto_centavos: number;
    pagado_centavos: number | null;
    estatus: string;
  };

  let cuenta: CuentaRow | null = null;
  if (phone) {
    const { data } = await sb
      .from("cuentas_por_cobrar")
      .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .in("estatus", ["vencida", "en_cobro"])
      .order("creado_el", { ascending: false })
      .limit(200);
    for (const row of (data as CuentaRow[] | null) ?? []) {
      const dec = decryptPhone(row.cliente_tel);
      const parsedTel = dec ? normalizeMexicanPhone(dec) : null;
      if (parsedTel && parsedTel.local10 === phone.local10) {
        cuenta = row;
        break;
      }
    }
  }

  if (!cuenta) {
    return responder("No encontramos un saldo pendiente asociado a tu número en este momento. ¡Gracias!");
  }

  const negocio = await getNegocioConfig(cuenta.negocio_id);
  if (!negocio) {
    return responder("Servicio temporalmente no disponible. Intenta más tarde.");
  }

  const montoTotalCentavos = Math.max(
    0,
    Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0),
  );
  if (montoTotalCentavos <= 0) {
    return responder("Esta cuenta ya fue saldada por completo. ¡Muchas gracias!");
  }
  const politica = await getPoliticaNegocio(sb, negocio.id);
  const { intencion, mensajeConversacional, motor } = await interpretarMensaje(
    effectiveBody,
    {
      clienteNombre: cuenta.cliente_nombre,
      concepto: cuenta.concepto,
      montoMxn: montoTotalCentavos / 100,
    },
    politica,
  );

  // Confirmación de pago ("ya pagué"): NUNCA se le repite la oferta de pago.
  // Se verifica el abono real contra pey (misma lógica que el cuadre diario y
  // el disparador manual) antes de responder, para no decir "gracias por
  // pagar" si en realidad aún no se refleja.
  if (intencion.tipo === "confirma_pago") {
    const recon = await reconciliarCobrosPendientes(sb, { cuentaId: cuenta.id, limit: 5 });
    const { data: cuentaFresca } = await sb
      .from("cuentas_por_cobrar")
      .select("monto_centavos, pagado_centavos")
      .eq("id", cuenta.id)
      .maybeSingle();

    await logAction(sb, {
      negocioId: negocio.id,
      accion: "twilio.mensaje",
      detalle: `sid=${messageSid || "sin_sid"} confirma_pago reconciliados=${recon.reconciliados}`,
      meta: { motor, intencion: intencion.tipo, cuentaId: cuenta.id, reconciliados: recon.reconciliados },
    });

    const montoCuentaFresco = Number(cuentaFresca?.monto_centavos ?? cuenta.monto_centavos);
    const pagadoFresco = Number(cuentaFresca?.pagado_centavos ?? cuenta.pagado_centavos ?? 0);
    const saldoFresco = Math.max(0, montoCuentaFresco - pagadoFresco);

    if (saldoFresco <= 0) {
      return responder(
        `¡Gracias ${cuenta.cliente_nombre}! Tu pago quedó confirmado y tu cuenta está saldada por completo. Tu factura CFDI 4.0 ya se generó automáticamente.`,
      );
    }

    if (recon.reconciliados > 0) {
      const { data: plan } = await sb
        .from("planes_pago")
        .select("parcialidades, monto_parcial_centavos, acordado_el")
        .eq("cuenta_id", cuenta.id)
        .order("acordado_el", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (plan && Number(plan.parcialidades) > 1) {
        const cal = construirCalendario({
          totalCentavos: montoCuentaFresco,
          parcialidades: Number(plan.parcialidades),
          montoPrimeraCentavos: Number(plan.monto_parcial_centavos),
          fechaBase: plan.acordado_el ? new Date(String(plan.acordado_el)) : new Date(),
          diasEntrePagos: politica.diasEntrePagos,
        });
        const siguiente = evaluarCalendarioConAbonos(cal, pagadoFresco).find((c) => !c.pagada);
        if (siguiente) {
          return responder(
            `¡Gracias! Confirmamos tu pago. Tu próximo pago es de $${(siguiente.pendienteCentavos / 100).toFixed(2)} MXN el ${fechaHablada(siguiente.venceEl)}; ese día te mandamos el cobro CoDi.`,
          );
        }
      }
      return responder(`¡Gracias! Confirmamos tu abono. Tu saldo pendiente actual es $${(saldoFresco / 100).toFixed(2)} MXN.`);
    }

    return responder(
      `Según nuestros registros tu pago aún no se refleja — a veces el banco tarda unos minutos en confirmarlo. En cuanto se acredite lo detectamos solos. Si aún no pagas, tu cobro pendiente es de $${(saldoFresco / 100).toFixed(2)} MXN.`,
    );
  }

  if (intencion.tipo === "reagendar") {
    const seg = await crearSeguimiento(sb, {
      negocioId: negocio.id,
      cuentaId: cuenta.id,
      tipo: "callback",
      canal: phone ? "voz" : "whatsapp",
      dias: intencion.dias,
      fechaIso: intencion.fechaIso,
      motivo: intencion.motivo ?? effectiveBody.slice(0, 140),
      telefono: phone?.e164 ?? decryptPhone(cuenta.cliente_tel) ?? null,
    });
    await logAction(sb, {
      negocioId: negocio.id,
      accion: "twilio.mensaje",
      detalle: `sid=${messageSid || "sin_sid"} reagendar=${seg.fechaIso}`,
      meta: { motor, intencion: intencion.tipo, cuentaId: cuenta.id, seguimientoId: seg.id },
    });
    return responder(
      `Entendido, dejamos agendado tu seguimiento automático para el ${seg.fechaTexto} (${seg.fechaIso}). Te contactaremos ese día. ¡Gracias!`,
    );
  }

  const crudo = negociar(montoTotalCentavos, intencion, politica);
  const resultado = {
    ...crudo,
    montoCobroCentavos: Math.max(1, crudo.montoCobroCentavos),
  };

  if (!resultado.aceptada) {
    await logAction(sb, {
      negocioId: negocio.id,
      accion: "twilio.mensaje",
      detalle: `sid=${messageSid || "sin_sid"} acuerdo=no`,
      meta: { motor, intencion: intencion.tipo, cuentaId: cuenta.id },
    });
    return responder(mensajeConversacional ?? resultado.resumen);
  }

  if (!negocio.peyApiKey) {
    return responder("El comercio aún no completa su llave CoDi en Saldado.");
  }

  if (resultado.parcialidades > 1) {
    await sb.from("planes_pago").insert({
      cuenta_id: cuenta.id,
      parcialidades: resultado.parcialidades,
      monto_parcial_centavos: resultado.montoCobroCentavos,
    });
  }

  const metodo = phone?.local10 ? "pn" : "enlace";
  const conceptoCobro =
    resultado.parcialidades > 1
      ? `Parcialidad 1/${resultado.parcialidades} ${cuenta.concepto}`
      : `Saldo ${cuenta.concepto}`;

  try {
    const cobro = await emitirCobroCodi({
      sb,
      negocio,
      cuentaId: cuenta.id,
      concepto: conceptoCobro,
      montoCentavos: resultado.montoCobroCentavos,
      metodo,
      payerPhone: phone?.local10,
      enviarSms: false, // La respuesta TwiML ya entrega el mensaje al cliente sin duplicar.
      origin: resolvePublicOrigin(req.nextUrl.origin),
    });

    await logAction(sb, {
      negocioId: negocio.id,
      accion: "twilio.mensaje",
      detalle: `sid=${messageSid || "sin_sid"} cobro=${cobro.cobroId}`,
      meta: {
        motor,
        intencion: intencion.tipo,
        metodo,
        montoMxn: cobro.montoCentavos / 100,
      },
    });

    const montoMxn = (cobro.montoCentavos / 100).toFixed(2);
    const notaPush =
      metodo === "pn"
        ? "Enviamos el Push CoDi a tu app bancaria y también puedes pagar aquí:"
        : "Paga sin comisiones por CoDi aquí:";
    const textoRespuesta = `${mensajeConversacional ?? resultado.resumen} Monto: $${montoMxn} MXN (Ref. #${cobro.numRef}). ${notaPush} ${cobro.paymentUrl}`;

    return responder(textoRespuesta);
  } catch (err) {
    console.error("[twilio/webhook] error emitiendo cobro:", err instanceof Error ? err.message : err);
    return responder("Tuvimos un problema temporal al generar tu cobro CoDi. Por favor reintenta en un minuto.");
  }
}
