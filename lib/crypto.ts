/**
 * Cifrado simétrico para secretos por tenant (AES-256-GCM).
 *
 * Las llaves de pey/Facturapi de cada negocio se guardan CIFRADAS en la BD,
 * nunca en claro. La master key vive en SALDADO_ENCRYPTION_KEY (32 bytes base64),
 * fuera del repo. Formato almacenado: "iv:tag:ciphertext" en base64.
 *
 * Compatibilidad: decrypt() cae a texto plano si el valor no trae el formato
 * cifrado (permite sembrar config de demo rápido, pero prod siempre cifra).
 */
import crypto from "node:crypto";
import { serverEnv } from "./env";

const ALGO = "aes-256-gcm";

function masterKey(): Buffer {
  const raw = serverEnv.encryptionKey;
  if (!raw) throw new Error("[crypto] falta SALDADO_ENCRYPTION_KEY");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("[crypto] SALDADO_ENCRYPTION_KEY debe ser 32 bytes en base64");
  return key;
}

export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, masterKey(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decrypt(stored: string): string {
  const parts = stored.split(":");
  if (parts.length !== 3) return stored; // compat: valor en texto plano
  const [ivB64, tagB64, ctB64] = parts;
  const decipher = crypto.createDecipheriv(ALGO, masterKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}
