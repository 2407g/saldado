/**
 * Conversión de montos (centavos) a palabras en español mexicano para la VOZ.
 *
 * El TTS lee "0.30" como "cero punto treinta" y "1.00" como "uno punto cero cero",
 * lo cual suena robótico y poco natural. Esta utilidad convierte el monto a su
 * forma hablada ("treinta centavos", "un peso", "ciento cincuenta pesos con
 * cincuenta centavos") para inyectarla en el guion de la llamada. Cubre el rango
 * del demo (0 a 999,999.99 MXN); suficiente para cobranza de PyMEs.
 */

const UNIDADES = [
  "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve",
  "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete",
  "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés",
  "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const CENTENAS = [
  "", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos",
  "seiscientos", "setecientos", "ochocientos", "novecientos",
];

/** Convierte un entero 0-999 a palabras. `apocopar` usa "un" en vez de "uno" (p. ej. "un peso"). */
function centenasEnPalabras(n: number, apocopar: boolean): string {
  if (n === 100) return "cien";
  let out = "";
  const c = Math.floor(n / 100);
  const resto = n % 100;
  if (c > 0) out += CENTENAS[c];
  if (resto > 0) {
    if (out) out += " ";
    if (resto < 30) {
      out += resto === 1 && apocopar ? "un" : UNIDADES[resto];
    } else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      out += DECENAS[d];
      if (u > 0) out += ` y ${u === 1 && apocopar ? "un" : UNIDADES[u]}`;
    }
  }
  return out;
}

/** Convierte un entero 0-999,999 a palabras. */
function enteroEnPalabras(n: number, apocopar: boolean): string {
  if (n === 0) return "cero";
  if (n < 1000) return centenasEnPalabras(n, apocopar);
  const miles = Math.floor(n / 1000);
  const resto = n % 1000;
  const milesTxt = miles === 1 ? "mil" : `${centenasEnPalabras(miles, false)} mil`;
  if (resto === 0) return milesTxt;
  return `${milesTxt} ${centenasEnPalabras(resto, apocopar)}`;
}

/**
 * Devuelve el monto hablado natural, p. ej.:
 *   30   -> "treinta centavos"
 *   100  -> "un peso"
 *   150  -> "un peso con cincuenta centavos"
 *   15050 -> "ciento cincuenta pesos con cincuenta centavos"
 */
export function pesosEnPalabras(centavos: number): string {
  const seguros = Math.max(0, Math.round(centavos));
  const pesos = Math.floor(seguros / 100);
  const cent = seguros % 100;

  const partePesos =
    pesos > 0 ? `${enteroEnPalabras(pesos, true)} ${pesos === 1 ? "peso" : "pesos"}` : "";
  const parteCent =
    cent > 0 ? `${enteroEnPalabras(cent, false)} ${cent === 1 ? "centavo" : "centavos"}` : "";

  if (partePesos && parteCent) return `${partePesos} con ${parteCent}`;
  if (partePesos) return partePesos;
  if (parteCent) return parteCent;
  return "cero pesos";
}
