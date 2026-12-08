/**
 * Cifrado AES-256-GCM de números telefónicos en reposo (`cliente_tel`) y lectura segura.
 * Regla AURBIT 1, 3, 15: nunca almacenar teléfonos en texto plano ni exponerlos a rol anon.
 */
import "server-only";
import crypto from "node:crypto";

const ALGO = "aes-256-gcm";
const AUTH_TAG_LEN = 16;
const IV_LEN = 12;
const PREFIX = "telv1:";

function getPhoneMasterKey(): Buffer {
  const raw = process.env.SALDADO_ENCRYPTION_KEY?.trim();
  if (!raw) throw new Error("[phone-crypto] falta SALDADO_ENCRYPTION_KEY");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("[phone-crypto] SALDADO_ENCRYPTION_KEY debe ser 32 bytes base64");
  }
  return crypto.createHmac("sha256", key).update("saldado:phone-enc:v1").digest();
}

/** Indica si un valor ya se encuentra cifrado con el prefijo de versión actual. */
export function isEncryptedPhone(val?: string | null): boolean {
  return Boolean(val && val.startsWith(PREFIX));
}

/** Cifra un teléfono normalizado E.164 con AES-256-GCM (authTagLength 16). */
export function encryptPhone(e164: string): string {
  const clean = e164.trim();
  if (!clean) return "";
  if (isEncryptedPhone(clean)) return clean;
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, getPhoneMasterKey(), iv, {
    authTagLength: AUTH_TAG_LEN,
  });
  const ct = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}

/**
 * Descifra un teléfono cifrado (`telv1:...`) o devuelve vacío si está corrupto.
 * Mantiene compatibilidad temporal solo con E.164 legado previo al barrido completo.
 */
export function decryptPhone(stored?: string | null): string | null {
  if (!stored) return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith(PREFIX)) {
    return /^\+?[1-9]\d{9,14}$/.test(trimmed) ? trimmed : null;
  }
  const parts = trimmed.slice(PREFIX.length).split(":");
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ct = Buffer.from(ctB64, "base64");
  if (iv.length !== IV_LEN || tag.length !== AUTH_TAG_LEN || ct.length === 0) {
    return null;
  }
  try {
    const decipher = crypto.createDecipheriv(ALGO, getPhoneMasterKey(), iv, {
      authTagLength: AUTH_TAG_LEN,
    });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch (err) {
    console.error("[phone-crypto] fallo al descifrar cliente_tel:", err instanceof Error ? err.message : "error");
    return null;
  }
}
