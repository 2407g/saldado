/**
 * Cifrado simétrico AES-256-GCM en servidor para secretos de negocios e integraciones.
 * Regla AURBIT 12 y 15: exige `server-only`, `authTagLength: 16`, IV de 12 bytes y rechaza texto plano.
 */
import "server-only";
import crypto from "node:crypto";
import { serverEnv } from "./env";

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const AUTH_TAG_LEN = 16;

function masterKey(): Buffer {
  const raw = serverEnv.encryptionKey;
  if (!raw) throw new Error("[crypto] falta SALDADO_ENCRYPTION_KEY");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("[crypto] SALDADO_ENCRYPTION_KEY debe ser 32 bytes en base64");
  }
  return key;
}

/** Cifra texto plano con AES-256-GCM y etiqueta de autenticación de 16 bytes (`iv:tag:ct`). */
export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, masterKey(), iv, {
    authTagLength: AUTH_TAG_LEN,
  });
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

/** Descifra `iv:tag:ct` validando estrictamente tamaños de IV (12B), tag (16B) y autenticidad GCM. */
export function decrypt(stored: string): string {
  const parts = stored.split(":");
  if (parts.length !== 3) {
    throw new Error("[crypto] formato cifrado inválido; texto plano rechazado");
  }
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ct = Buffer.from(ctB64, "base64");
  if (iv.length !== IV_LEN || tag.length !== AUTH_TAG_LEN || ct.length === 0) {
    throw new Error("[crypto] longitudes de IV/AuthTag/ciphertext inválidas");
  }
  const decipher = crypto.createDecipheriv(ALGO, masterKey(), iv, {
    authTagLength: AUTH_TAG_LEN,
  });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}
