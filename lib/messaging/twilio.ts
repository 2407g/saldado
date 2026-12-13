/**
 * Mensajería real vía Twilio: WhatsApp + respuestas TwiML de WhatsApp.
 *
 * SMS está eliminado como canal de envío en Saldado (decisión 2026-12-13):
 * ningún flujo debe mandar SMS Twilio automático ni manual. Las funciones
 * `sendSms`/`sendCobroSms` quedan como no-op defensivo para callers viejos;
 * el canal de mensajería es WhatsApp y el cobro sigue por Push CoDi/enlace/QR.
 * No se borran variables ni historial.
 */
import { serverEnv } from "@/lib/env";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

// Los traductores de error son PUROS y viven en `./mensajes` (sin server-only)
// para que el tablero `/demo` de cliente pueda importarlos sin arrastrar
// `serverEnv`. Aquí se re-exportan para no romper los imports del servidor.
export { sanitizeTwilioError, mensajeErrorEnvioHumano } from "./mensajes";
import { sanitizeTwilioError } from "./mensajes";

/** WhatsApp Twilio listo para enviar (SMS ya no forma parte del canal). */
export function isTwilioConfigured(): boolean {
  return Boolean(
    serverEnv.twilioAccountSid &&
      serverEnv.twilioAuthToken &&
      serverEnv.twilioWhatsappNumber,
  );
}

export const SMS_DESACTIVADO = true;

export interface SendSmsResult {
  ok: boolean;
  sid?: string;
  skipped?: boolean;
  error?: string;
}

/**
 * SMS eliminado: no-op defensivo. Nunca llama a Twilio, aunque un caller
 * viejo lo invoque o las variables SMS sigan configuradas.
 */
export async function sendSms(_input: { to: string; body: string }): Promise<SendSmsResult> {
  return { ok: false, skipped: true, error: "sms_desactivado" };
}

/** Cobro por SMS eliminado: no-op defensivo; usar WhatsApp/Push/enlace/QR. */
export async function sendCobroSms(_input: {
  to: string;
  negocioNombre: string;
  montoCentavos: number;
  numRef: string;
  paymentUrl: string;
  esPush?: boolean;
}): Promise<SendSmsResult> {
  return { ok: false, skipped: true, error: "sms_desactivado" };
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
  // (distinto a Vapi, que usa +52 + 10 díg.). Si no se respeta, WhatsApp no entrega.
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
 * por WhatsApp (`sendProactivo` = solo WhatsApp, sin fallback SMS). Nunca rompe.
 */
export async function enviarRecordatorioProactivo(input: {
  to: string;
  nombreCliente: string;
  nombreNegocio: string;
  montoCentavos: number;
  concepto: string;
  fechaLimite: string;
  fallbackBody: string;
}): Promise<SendSmsResult & { canal: "whatsapp" | "ninguno"; viaPlantilla: boolean }> {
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
 * Envío proactivo: solo WhatsApp. Sin sin fallback SMS (canal eliminado).
 * Devuelve el canal que efectivamente entregó.
 */
export async function sendProactivo(input: { to: string; body: string }): Promise<SendSmsResult & { canal: "whatsapp" | "ninguno" }> {
  const wa = await sendWhatsApp(input);
  if (wa.ok) return { ...wa, canal: "whatsapp" };
  return { ...wa, canal: "ninguno" };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Genera TwiML seguro para responder solo a webhooks entrantes de WhatsApp. */
export function buildTwimlResponse(message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(message)}</Message></Response>`;
}
