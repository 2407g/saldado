/**
 * Mensajería real vía Twilio (SMS / WhatsApp + respuestas TwiML).
 *
 * Si las credenciales `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y
 * `TWILIO_PHONE_NUMBER` (o `TWILIO_FROM_NUMBER`) están configuradas, envía
 * automáticamente el enlace de pago `/pagar/[cobroId]` al cliente. Si faltan,
 * devuelve `{ ok: false, skipped: true }` sin romper el cobro CoDi principal.
 */
import { serverEnv } from "@/lib/env";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

// Los traductores de error son PUROS y viven en `./mensajes` (sin server-only)
// para que el tablero `/demo` de cliente pueda importarlos sin arrastrar
// `serverEnv`. Aquí se re-exportan para no romper los imports del servidor.
export { sanitizeTwilioError, mensajeErrorEnvioHumano } from "./mensajes";
import { sanitizeTwilioError } from "./mensajes";

export function isTwilioConfigured(): boolean {
  return Boolean(
    serverEnv.twilioAccountSid &&
      serverEnv.twilioAuthToken &&
      serverEnv.twilioPhoneNumber,
  );
}

export interface SendSmsResult {
  ok: boolean;
  sid?: string;
  skipped?: boolean;
  error?: string;
}

/** Envía un SMS real usando la REST API de Twilio (sin SDK pesado). */
export async function sendSms(input: { to: string; body: string }): Promise<SendSmsResult> {
  const sid = serverEnv.twilioAccountSid;
  const token = serverEnv.twilioAuthToken;
  const from = serverEnv.twilioPhoneNumber;

  if (!sid || !token || !from) {
    return { ok: false, skipped: true };
  }

  const normalized = normalizeMexicanPhone(input.to);
  const toE164 = normalized?.e164 ?? (input.to.startsWith("+") ? input.to.trim() : "");
  if (!toE164) {
    return { ok: false, error: "telefono_invalido" };
  }

  try {
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const params = new URLSearchParams({
      To: toE164,
      From: from,
      Body: input.body.slice(0, 1500),
    });

    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    const raw = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) {
      console.error("[twilio] envío SMS falló:", res.status);
      return { ok: false, error: sanitizeTwilioError(raw.message) };
    }

    return { ok: true, sid: raw.sid };
  } catch (err) {
    console.error("[twilio] red error:", err instanceof Error ? err.message : err);
    return { ok: false, error: err instanceof Error ? err.message : "network_error" };
  }
}

/** Envía SMS estándar de Saldado con el enlace de pago CoDi y la referencia numérica. */
export async function sendCobroSms(input: {
  to: string;
  negocioNombre: string;
  montoCentavos: number;
  numRef: string;
  paymentUrl: string;
  esPush?: boolean;
}): Promise<SendSmsResult> {
  const montoMxn = (input.montoCentavos / 100).toFixed(2);
  const pushNota = input.esPush
    ? "Ya enviamos la notificación Push CoDi a tu app bancaria. También puedes pagar aquí: "
    : "Paga sin comisiones por CoDi aquí: ";
  const body = `${input.negocioNombre} (Saldado): cobro por $${montoMxn} MXN (Ref. #${input.numRef}). ${pushNota}${input.paymentUrl}`;
  return sendSms({ to: input.to, body });
}

/**
 * Envía un mensaje de WhatsApp real vía Twilio (prefijo `whatsapp:`). Usa el
 * número de `TWILIO_WHATSAPP_NUMBER` (Sandbox o productivo). Devuelve skipped si
 * no está configurado.
 */
export async function sendWhatsApp(input: { to: string; body: string }): Promise<SendSmsResult> {
  const sid = serverEnv.twilioAccountSid;
  const token = serverEnv.twilioAuthToken;
  const waFromRaw = serverEnv.twilioWhatsappNumber;

  if (!sid || !token || !waFromRaw) {
    return { ok: false, skipped: true };
  }
  const from = waFromRaw.startsWith("whatsapp:") ? waFromRaw : `whatsapp:${waFromRaw}`;

  // WhatsApp México: Twilio registra la línea con el prefijo móvil +521 + 10 díg.
  // (distinto a SMS/Vapi, que usan +52 + 10 díg.). Si no se respeta, el mensaje
  // no llega y cae a SMS.
  const normalized = normalizeMexicanPhone(input.to);
  let toWa = "";
  if (normalized) {
    toWa = `whatsapp:+521${normalized.local10}`;
  } else if (input.to.startsWith("whatsapp:")) {
    toWa = input.to.trim();
  } else if (input.to.startsWith("+")) {
    toWa = `whatsapp:${input.to.trim()}`;
  } else {
    return { ok: false, error: "telefono_invalido" };
  }

  try {
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const params = new URLSearchParams({
      To: toWa,
      From: from,
      Body: input.body.slice(0, 1500),
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const raw = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) {
      console.error("[twilio] envío WhatsApp falló:", res.status, raw.message ?? "sin detalle");
      return { ok: false, error: sanitizeTwilioError(raw.message) };
    }
    return { ok: true, sid: raw.sid };
  } catch (err) {
    console.error("[twilio] red error (wa):", err instanceof Error ? err.message : err);
    return { ok: false, error: err instanceof Error ? err.message : "network_error" };
  }
}

/**
 * Envía WhatsApp con PLANTILLA aprobada (Content Template SID "HX..."). Es
 * obligatorio para mensajes que inicia el negocio fuera de la ventana de 24 h.
 * `contentVariables` se serializa como {"1":"...","2":"..."} para Twilio.
 */
export async function sendWhatsAppTemplate(input: {
  to: string;
  contentSid: string;
  contentVariables: Record<string, string>;
}): Promise<SendSmsResult> {
  const sid = serverEnv.twilioAccountSid;
  const token = serverEnv.twilioAuthToken;
  const waFromRaw = serverEnv.twilioWhatsappNumber;
  if (!sid || !token || !waFromRaw || !input.contentSid) {
    return { ok: false, skipped: true };
  }
  const from = waFromRaw.startsWith("whatsapp:") ? waFromRaw : `whatsapp:${waFromRaw}`;

  const normalized = normalizeMexicanPhone(input.to);
  let toWa = "";
  if (normalized) toWa = `whatsapp:+521${normalized.local10}`;
  else if (input.to.startsWith("whatsapp:")) toWa = input.to.trim();
  else if (input.to.startsWith("+")) toWa = `whatsapp:${input.to.trim()}`;
  else return { ok: false, error: "telefono_invalido" };

  try {
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const params = new URLSearchParams({
      To: toWa,
      From: from,
      ContentSid: input.contentSid,
      ContentVariables: JSON.stringify(input.contentVariables),
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const raw = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) {
      console.error("[twilio] plantilla WhatsApp falló:", res.status, raw.message ?? "sin detalle");
      return { ok: false, error: sanitizeTwilioError(raw.message) };
    }
    return { ok: true, sid: raw.sid };
  } catch (err) {
    console.error("[twilio] red error (wa template):", err instanceof Error ? err.message : err);
    return { ok: false, error: err instanceof Error ? err.message : "network_error" };
  }
}

const mxnFmt = (centavos: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(centavos / 100);

/** Plantilla Quick Reply: invitación a autorizar el cobro recurrente CoDi. */
export function enviarPlantillaAutorizacionCodi(input: {
  to: string;
  nombreCliente: string;
  nombreNegocio: string;
  montoCentavos: number;
  concepto: string;
}): Promise<SendSmsResult> {
  return sendWhatsAppTemplate({
    to: input.to,
    contentSid: serverEnv.twilioTemplateAutorizacionCodi ?? "",
    contentVariables: {
      "1": input.nombreCliente,
      "2": input.nombreNegocio,
      "3": mxnFmt(input.montoCentavos),
      "4": input.concepto,
    },
  });
}

/** Plantilla Quick Reply: recordatorio de saldo y parcialidades. */
export function enviarPlantillaRecordatorioPago(input: {
  to: string;
  nombreCliente: string;
  nombreNegocio: string;
  montoCentavos: number;
  concepto: string;
  fechaLimite: string;
}): Promise<SendSmsResult> {
  return sendWhatsAppTemplate({
    to: input.to,
    contentSid: serverEnv.twilioTemplateRecordatorioPago ?? "",
    contentVariables: {
      "1": input.nombreCliente,
      "2": input.nombreNegocio,
      "3": mxnFmt(input.montoCentavos),
      "4": input.concepto,
      "5": input.fechaLimite,
    },
  });
}

/**
 * Recordatorio de pago que INICIA el negocio (cobro recurrente, recordatorio):
 * fuera de la ventana de 24 h WhatsApp solo entrega por PLANTILLA aprobada. Se
 * intenta la plantilla `recordatorio_pago`; si su Content SID no está
 * configurado o el envío falla, cae de forma controlada al mensaje libre
 * multicanal (`sendProactivo` = WhatsApp dentro de 24 h → SMS). Nunca rompe.
 */
export async function enviarRecordatorioProactivo(input: {
  to: string;
  nombreCliente: string;
  nombreNegocio: string;
  montoCentavos: number;
  concepto: string;
  fechaLimite: string;
  fallbackBody: string;
}): Promise<SendSmsResult & { canal: "whatsapp" | "sms" | "ninguno"; viaPlantilla: boolean }> {
  if (serverEnv.twilioTemplateRecordatorioPago) {
    const t = await enviarPlantillaRecordatorioPago({
      to: input.to,
      nombreCliente: input.nombreCliente,
      nombreNegocio: input.nombreNegocio,
      montoCentavos: input.montoCentavos,
      concepto: input.concepto,
      fechaLimite: input.fechaLimite,
    });
    if (t.ok) return { ...t, canal: "whatsapp", viaPlantilla: true };
    // Plantilla no entregó (SID inválido, número no apto, etc.): fallback libre.
    console.warn("[twilio] plantilla recordatorio no entregó, fallback a envío libre:", t.error ?? "skipped");
  }
  const p = await sendProactivo({ to: input.to, body: input.fallbackBody });
  return { ...p, viaPlantilla: false };
}

/**
 * Envío proactivo multicanal: intenta WhatsApp primero y cae a SMS si WhatsApp
 * no está configurado o falla. Devuelve el canal que efectivamente entregó.
 */
export async function sendProactivo(input: { to: string; body: string }): Promise<SendSmsResult & { canal: "whatsapp" | "sms" | "ninguno" }> {
  const wa = await sendWhatsApp(input);
  if (wa.ok) return { ...wa, canal: "whatsapp" };

  const sms = await sendSms(input);
  if (sms.ok) return { ...sms, canal: "sms" };

  // Ninguno entregó: devuelve el error más informativo.
  return { ...(wa.skipped ? sms : wa), canal: "ninguno" };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Genera TwiML seguro para responder a webhooks entrantes de Twilio SMS/WhatsApp. */
export function buildTwimlResponse(message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(message)}</Message></Response>`;
}
