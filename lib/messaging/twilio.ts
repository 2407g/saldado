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
    });

    const raw = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) {
      console.error("[twilio] envío SMS falló:", res.status, raw.message ?? "");
      return { ok: false, error: raw.message ?? `HTTP ${res.status}` };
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
