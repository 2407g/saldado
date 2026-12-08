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

export function isTwilioConfigured(): boolean {
  return Boolean(
    serverEnv.twilioAccountSid &&
      serverEnv.twilioAuthToken &&
      serverEnv.twilioPhoneNumber,
  );
}

/**
 * Sanea errores del proveedor: Twilio devuelve el Account SID en texto plano
 * en sus mensajes ("Account AC… exceeded the 5 daily messages limit").
 * Nunca se propaga el mensaje crudo a logs, bitácora ni respuestas: solo un
 * código genérico. El detalle técnico queda en `console.error` del servidor.
 */
export function sanitizeTwilioError(raw?: string | null): string {
  const msg = (raw ?? "").toLowerCase();
  if (/exceed|limit|quota|63007|63038/.test(msg)) return "limite_diario_twilio";
  if (/invalid|not a valid|not verified|21211|21608/.test(msg)) return "destinatario_invalido";
  if (/unreachable|not reachable/.test(msg)) return "destinatario_no_alcanzable";
  return "envio_fallido";
}

/**
 * Mensaje humano para un código de fallo de envío (nunca el mensaje crudo
 * del proveedor). El fallo debe verse como error, no como éxito: antes un
 * envío fallido se mostraba en verde ("Cobro generado…") porque la ruta
 * respondía 200 con `okEnvio: false` y el cliente lo trataba como ok.
 */
export function mensajeErrorEnvioHumano(codigo?: string | null): string {
  switch ((codigo ?? "").trim()) {
    case "limite_diario_twilio":
      return "No se envió el mensaje: se alcanzó el límite diario de Twilio (5 mensajes). El cobro CoDi sí quedó generado; reintenta mañana o usa el enlace de pago.";
    case "destinatario_invalido":
      return "No se envió el mensaje: el número de destino no es válido o no está verificado. Revisa el celular e inténtalo de nuevo.";
    case "destinatario_no_alcanzable":
      return "No se envió el mensaje: el número de destino no es alcanzable por WhatsApp/SMS en este momento.";
    case "telefono_invalido":
      return "No se envió el mensaje: falta un celular mexicano válido de 10 dígitos.";
    case "rate_limited":
      return "Demasiados recordatorios seguidos: espera unos minutos antes de reintentar.";
    default:
      return "No se pudo enviar el mensaje por WhatsApp/SMS. El cobro CoDi sí quedó generado; usa el enlace de pago.";
  }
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
      console.error("[twilio] envío WhatsApp falló:", res.status);
      return { ok: false, error: sanitizeTwilioError(raw.message) };
    }
    return { ok: true, sid: raw.sid };
  } catch (err) {
    console.error("[twilio] red error (wa):", err instanceof Error ? err.message : err);
    return { ok: false, error: err instanceof Error ? err.message : "network_error" };
  }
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
