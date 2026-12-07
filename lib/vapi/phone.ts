/**
 * Normalización de teléfonos mexicanos para Vapi (+52 + 10 díg.) y Pey Push CoDi (10 díg.).
 *
 * Acepta formatos como: 5512345678, +525512345678, 525512345678, +5215512345678,
 * 5215512345678 o con espacios/guiones.
 */

export interface NormalizedMexicanPhone {
  /** Formato E.164 mexicano requerido por Vapi/Twilio: +52XXXXXXXXXX. */
  e164: string;
  /** 10 dígitos nacionales limpios requeridos por Pey /codi/pn. */
  local10: string;
}

/** Normaliza un teléfono mexicano o devuelve null si no corresponde a 10 dígitos MX. */
export function normalizeMexicanPhone(raw: string): NormalizedMexicanPhone | null {
  const digits = raw.replace(/\D/g, "");
  let local10 = "";

  if (digits.length === 10) {
    local10 = digits;
  } else if (digits.length === 12 && digits.startsWith("52")) {
    local10 = digits.slice(2);
  } else if (digits.length === 13 && digits.startsWith("521")) {
    local10 = digits.slice(3);
  } else {
    return null;
  }

  if (!/^\d{10}$/.test(local10)) return null;
  return {
    e164: `+52${local10}`,
    local10,
  };
}
