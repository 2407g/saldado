/**
 * Helpers de privacidad para no exponer números telefónicos completos en el cliente (/demo).
 */

/**
 * Enmascara un teléfono mostrando solo los últimos 4 dígitos (`••• ••• 2387`).
 * Si el texto ya está enmascarado o no tiene al menos 4 dígitos, devuelve null.
 */
export function maskPhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return `••• ••• ${digits.slice(-4)}`;
}

/**
 * Reemplaza teléfonos mexicanos o internacionales dentro de textos libres (ej. logs_auditoria.detalle)
 * por la versión enmascarada `••• ••• XXXX`.
 */
export function sanitizePhoneText(text?: string | null): string | null {
  if (!text) return null;
  return text.replace(/(?:\+?\d[\d\s-]{8,15}\d)/g, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length < 10) return match;
    return `••• ••• ${digits.slice(-4)}`;
  });
}

/**
 * Limpia un objeto meta de auditoría eliminando o enmascarando campos telefónicos.
 */
export function sanitizeAuditMeta(
  meta: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!meta || typeof meta !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(meta)) {
    if (typeof val === "string" && /tel|phone|celular|from|to/i.test(key)) {
      out[key] = maskPhone(val) ?? "••• ••• ••••";
    } else if (typeof val === "string") {
      out[key] = sanitizePhoneText(val) ?? val;
    } else {
      out[key] = val;
    }
  }
  return out;
}
