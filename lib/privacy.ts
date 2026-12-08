/**
 * Utilidades de privacidad y enmascaramiento PII (LFPDPPP / Regla AURBIT 1, 3).
 * Garantiza que teléfonos, llaves y secretos nunca salgan a logs ni respuestas públicas.
 */

const SENSITIVE_META_KEYS = new Set([
  "credencialesCifradas",
  "credenciales_cifradas",
  "cipher",
  "token",
  "access_token",
  "refresh_token",
  "apiKey",
  "api_key",
  "secret",
  "password",
  "privateKey",
]);

const PHONE_META_KEYS = new Set([
  "telefono",
  "tel",
  "phone",
  "to",
  "from",
  "payerPhone",
  "cliente_tel",
]);

/** Enmascara un teléfono dejando visibles solo los últimos 4 dígitos. */
export function maskPhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return `••• ••• ${digits.slice(-4)}`;
}

/** Reemplaza cualquier secuencia telefónica de 10+ dígitos embebida en texto libre. */
export function sanitizePhoneText(text?: string | null): string | null {
  if (!text) return text ?? null;
  return text.replace(/(?:\+?52[\s-]*)?(?:\d[\s-]?){9,13}\d/g, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length < 10) return match;
    return `••• ••• ${digits.slice(-4)}`;
  });
}

/** Enmascara credenciales o API keys dejando solo prefijo y sufijo. */
export function maskSecret(raw: string, prefixLen = 8, suffixLen = 4): string {
  if (!raw) return "";
  if (raw.length <= prefixLen + suffixLen + 2) return "••••••••";
  return `${raw.slice(0, prefixLen)}••••${raw.slice(-suffixLen)}`;
}

/** Purga llaves de credenciales/tokens y enmascara teléfonos en objetos `meta` antes de auditar. */
export function sanitizeAuditMeta(
  meta?: Record<string, unknown> | null
): Record<string, unknown> {
  if (!meta) return {};

  const cleanValue = (val: unknown): unknown => {
    if (val === null || val === undefined) return val;
    if (typeof val === "string") return sanitizePhoneText(val) ?? val;
    if (Array.isArray(val)) return val.map(cleanValue);
    if (typeof val === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (SENSITIVE_META_KEYS.has(k)) continue;
        if (PHONE_META_KEYS.has(k) && typeof v === "string") {
          out[k] = maskPhone(v);
          continue;
        }
        out[k] = cleanValue(v);
      }
      return out;
    }
    return val;
  };

  return cleanValue(meta) as Record<string, unknown>;
}
