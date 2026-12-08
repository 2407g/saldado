/**
 * POST /api/twilio/webhook — receptor entrante de SMS / WhatsApp vía Twilio.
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
import { negociar } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { buildTwimlResponse } from "@/lib/messaging/twilio";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export const dynamic = "force-dynamic";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

function twiml(message: string, status = 200): NextResponse {
  return new NextResponse(buildTwimlResponse(message), {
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

  const twilioToken = serverEnv.twilioAuthToken;
  if (!twilioToken) {
    if (isProductionEnv()) {
      return twiml("Servicio temporalmente no disponible.", 500);
    }
  } else if (!verifyTwilioRequest(req, params, twilioToken)) {
    return twiml("Firma Twilio inválida.", 401);
  }

  const rawFrom = (params.get("From") ?? "").replace(/^whatsapp:/i, "").trim();
  const rawBody = (params.get("Body") ?? "").trim();
  const messageSid = params.get("MessageSid") ?? "";

  if (!rawBody) {
    return twiml("Hola, soy el asistente de Saldado. Escríbeme si quieres pagar el total, pedir pronto pago o dividir en parcialidades.");
  }

  const phone = normalizeMexicanPhone(rawFrom);
  const rlKey = phone?.local10 ?? (rawFrom || "anon");
  const rl = await checkRateLimit(`twilio-in:${rlKey}`, 15, 60_000, { failClosed: true });
  if (!rl.ok) {
    return twiml("Recibimos demasiados mensajes seguidos. Intenta de nuevo en un minuto.", 429);
  }

  const sb = supabaseAdmin();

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
    return twiml("No encontramos un saldo pendiente asociado a tu número en este momento. ¡Gracias!");
  }

  const negocio = await getNegocioConfig(cuenta.negocio_id);
  if (!negocio) {
    return twiml("Servicio temporalmente no disponible. Intenta más tarde.");
  }

  const montoTotalCentavos = Math.max(
    0,
    Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0),
  );
  if (montoTotalCentavos <= 0) {
    return twiml("Esta cuenta ya fue saldada por completo. ¡Muchas gracias!");
  }
  const politica = await getPoliticaNegocio(sb, negocio.id);
  const { intencion, mensajeConversacional, motor } = await interpretarMensaje(
    rawBody,
    {
      clienteNombre: cuenta.cliente_nombre,
      concepto: cuenta.concepto,
      montoMxn: montoTotalCentavos / 100,
    },
    politica,
  );

  if (intencion.tipo === "reagendar") {
    const seg = await crearSeguimiento(sb, {
      negocioId: negocio.id,
      cuentaId: cuenta.id,
      tipo: "callback",
      canal: phone ? "voz" : "whatsapp",
      dias: intencion.dias,
      fechaIso: intencion.fechaIso,
      motivo: intencion.motivo ?? rawBody.slice(0, 140),
      telefono: phone?.e164 ?? decryptPhone(cuenta.cliente_tel) ?? null,
    });
    await logAction(sb, {
      negocioId: negocio.id,
      accion: "twilio.mensaje",
      detalle: `sid=${messageSid || "sin_sid"} reagendar=${seg.fechaIso}`,
      meta: { motor, intencion: intencion.tipo, cuentaId: cuenta.id, seguimientoId: seg.id },
    });
    return twiml(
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
    return twiml(mensajeConversacional ?? resultado.resumen);
  }

  if (!negocio.peyApiKey) {
    return twiml("El comercio aún no completa su llave CoDi en Saldado.");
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

    return twiml(textoRespuesta);
  } catch (err) {
    console.error("[twilio/webhook] error emitiendo cobro:", err instanceof Error ? err.message : err);
    return twiml("Tuvimos un problema temporal al generar tu cobro CoDi. Por favor reintenta en un minuto.");
  }
}
