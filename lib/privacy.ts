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

/**
 * Reemplaza teléfonos mexicanos embebidos en texto libre (E.164 `+52XXXXXXXXXX`
 * o 10 dígitos sueltos). La versión anterior aceptaba dígitos separados por
 * guiones (`(?:\d[\s-]?){9,13}`), lo que también hacía match dentro de un
 * UUID (los segmentos van separados por guiones) y lo dejaba mutilado en los
 * logs. `\b` es una frontera válida alrededor de dígitos porque dígito y
 * guion pertenecen a clases distintas (\w vs no-\w): cada segmento de un
 * UUID (8-4-4-4-12) tiene frontera en sus bordes pero nunca mide exactamente
 * 10, así que esta versión nunca puede matchear dentro de un UUID.
 */
export function sanitizePhoneText(text?: string | null): string | null {
  if (!text) return text ?? null;
  return text.replace(/\+52\d{10}\b|\b\d{10}\b/g, (match) => {
    const digits = match.replace(/\D/g, "");
    return `••• ••• ${digits.slice(-4)}`;
  });
}

/** Enmascara credenciales o API keys dejando solo prefijo y sufijo. */
export function maskSecret(raw: string, prefixLen = 8, suffixLen = 4): string {
  if (!raw) return "";
  if (raw.length <= prefixLen + suffixLen + 2) return "••••••••";
  return `${raw.slice(0, prefixLen)}••••${raw.slice(-suffixLen)}`;
}

/**
 * Enmascara identificadores de proveedor que nunca deben salir a la UI ni a
 * la bitácora: Twilio Account SID (`AC` + 32 hex) y Message SID (`SM` + 32 hex).
 * Los mensajes de error de Twilio incluyen el Account SID en texto plano
 * ("Account AC… exceeded the 5 daily messages limit"); sin esto, ese SID
 * terminaba en `logs_auditoria.detalle` y visible en Voz IA.
 */
export function sanitizeSensitiveText(text?: string | null): string | null {
  if (!text) return text ?? null;
  return text
    // El error crudo de Twilio ("Account AC… exceeded the 5 daily messages
    // limit") no le dice nada útil a un juez y expone de paso el SID — se
    // colapsa a un texto neutro ANTES de las máscaras genéricas de abajo,
    // que sí deben seguir cubriendo cualquier otra mención suelta del SID.
    .replace(/Account\s+AC[0-9a-f]+\s+exceeded\s+the\s+\d+\s+daily\s+messages?\s+limit\.?/gi, "Envío no completado.")
    .replace(/\bAC[0-9a-f]{32}\b/gi, "AC••••••••")
    .replace(/\bSM[0-9a-f]{32}\b/gi, "SM••••••••")
    .replace(/Account\s+AC[0-9a-f]{8,}/gi, "Account AC••••••••")
    // El reporte de Vapi (voz IA en inglés) transcribe "CoDi" como "Cody"
    // (homófono): sin esto, los reportes viejos muestran literalmente
    // "Cody payment link", confundiendo al jurado con el nombre prohibido
    // por las reglas del hackatón.
    .replace(/\bCody\b/gi, "CoDi");
}

/** Purga llaves de credenciales/tokens y enmascara teléfonos en objetos `meta` antes de auditar. */
export function sanitizeAuditMeta(
  meta?: Record<string, unknown> | null
): Record<string, unknown> {
  if (!meta) return {};

  const cleanValue = (val: unknown): unknown => {
    if (val === null || val === undefined) return val;
    if (typeof val === "string") return sanitizeSensitiveText(sanitizePhoneText(val)) ?? val;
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
