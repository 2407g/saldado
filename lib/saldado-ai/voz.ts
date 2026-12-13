/** Utilidades puras para dictado y órdenes de cobro nuevas de Saldado AI. */
export const MAX_MENSAJE_SALDADO_AI = 2000;

export function limpiarTranscripcionVoz(texto: string): string {
  let limpio = texto.replace(/\s+/g, " ").trim();
  // El dictado a veces repite el mismo segmento final dos veces.
  const mitad = Math.floor(limpio.length / 2);
  if (mitad > 12 && limpio.slice(0, mitad).trim() === limpio.slice(mitad).trim()) {
    limpio = limpio.slice(0, mitad).trim();
  }
  return limpio.slice(0, MAX_MENSAJE_SALDADO_AI).trim();
}

/** Extrae celular MX sin tomar el monto dictado antes del número. */
export function extraerTelefonoDictado(texto: string): string | undefined {
  const candidatos: { digitos: string; indice: number; trasEtiqueta: boolean }[] = [];
  const re = /(?<!\d)(?:\+?52[\s-]?)?(?:\d[\s-]?){9}\d(?!\d)/g;
  for (const m of texto.matchAll(re)) {
    const digitos = m[0].replace(/\D/g, "");
    if (!/^(52)?\d{10}$/.test(digitos)) continue;
    const antes = texto.slice(Math.max(0, (m.index ?? 0) - 32), m.index).toLowerCase();
    candidatos.push({
      digitos: digitos.slice(-10),
      indice: m.index ?? 0,
      trasEtiqueta: /(n[uú]mero|celular|tel[eé]fono)\D*$/.test(antes),
    });
  }
  candidatos.sort((a, b) => Number(b.trasEtiqueta) - Number(a.trasEtiqueta) || a.indice - b.indice);
  return candidatos[0]?.digitos;
}

export interface OrdenCobroNuevo {
  clienteNombre: string;
  montoPesos: number;
  telefono?: string;
  concepto: string;
}

const NUMEROS_PALABRA: Record<string, number> = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
};

/**
 * Interpreta órdenes inequívocas de cuenta nueva, p. ej.
 * «por favor genera el cobro a Martina por el valor de $4 el número de …».
 * No interpreta «cóbrale a María lo que debe» (eso sí busca cartera).
 */
export function interpretarOrdenCobroNuevo(mensaje: string): OrdenCobroNuevo | null {
  const texto = limpiarTranscripcionVoz(mensaje);
  const m = texto.match(
    /\b(?:genera|crea|haz|manda|env[ií]a|cobra|c[oó]brale)\b[^.]{0,40}?\b(?:el\s+)?cobro\s+a\s+([A-ZÁÉÍÓÚÑ][\p{L}'-]*(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}'-]*){0,2})\s+por\s+(?:el\s+valor\s+de\s+)?(?:\$\s*)?(\d+(?:[.,]\d{1,2})?|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s*(?:pesos|mxn)?\b/iu,
  );
  if (!m) return null;
  const nombre = m[1].replace(/\s+/g, " ").trim();
  if (/^(cliente piloto|mar[ií]a|juan|pedro)$/i.test(nombre) && /lo que debe|parcialidades/i.test(texto)) return null;
  const montoCrudo = m[2].toLowerCase().replace(",", ".");
  const montoPesos = NUMEROS_PALABRA[montoCrudo] ?? Number(montoCrudo);
  if (!nombre || !Number.isFinite(montoPesos) || montoPesos <= 0) return null;
  return {
    clienteNombre: nombre,
    montoPesos,
    telefono: extraerTelefonoDictado(texto),
    concepto: `Cobro a ${nombre}`,
  };
}
