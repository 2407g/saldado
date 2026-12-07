/**
 * Saldado — verificación del webhook de pey (Standard Webhooks).
 *
 * pey firma con el esquema Standard Webhooks (https://www.standardwebhooks.com):
 *   firma = base64( HMAC_SHA256( secret, "{id}.{timestamp}.{rawBody}" ) )
 * El header `webhook-signature` puede traer varias firmas separadas por espacio,
 * cada una con formato "v1,<firma>". El secreto suele venir "whsec_<base64>".
 *
 * Fail-closed: cualquier duda → false. El caller responde 400 y pey reintenta.
 */
import crypto from "node:crypto";

export interface WebhookHeaders {
  id: string | null;        // webhook-id
  timestamp: string | null; // webhook-timestamp
  signature: string | null; // webhook-signature
}

const TOLERANCE_SECONDS = 300; // ±5 min anti-replay

/** Extrae los 3 headers de Standard Webhooks de un Headers/Request. */
export function readWebhookHeaders(h: Headers): WebhookHeaders {
  return {
    id: h.get("webhook-id"),
    timestamp: h.get("webhook-timestamp"),
    signature: h.get("webhook-signature"),
  };
}

/**
 * Verifica la firma del webhook contra el body crudo.
 * @param rawBody  cuerpo tal cual llegó (string sin re-serializar).
 * @param headers  los 3 headers webhook-*.
 * @param secret   PEY_WEBHOOK_SECRET (con o sin prefijo whsec_).
 */
export function verifyStandardWebhook(
  rawBody: string,
  headers: WebhookHeaders,
  secret: string,
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !secret) return false;

  // Anti-replay: timestamp dentro de la ventana.
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > TOLERANCE_SECONDS) return false;

  // El secreto viene base64, usualmente con prefijo "whsec_".
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const expected = crypto.createHmac("sha256", key).update(signedContent).digest("base64");

  // El header puede traer varias firmas: "v1,xxx v1,yyy".
  const provided = signature.split(" ").map((p) => p.split(",")[1] ?? p);
  return provided.some((sig) => timingSafeEqualB64(sig, expected));
}

function timingSafeEqualB64(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
