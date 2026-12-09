/**
 * Resolución pura de disputas entre las dos pasadas OCR de un ticket.
 *
 * Por qué existe: la causa raíz del error CLIKSTORE ($4,418.05 en vez de
 * $4,398.65, folio 0040CCA1872 en vez de 0041BC1A1872, confianza 92%) es que
 * el modelo lee mal los dígitos y luego "confirma" su propio error: la
 * segunda pasada recibía los valores de la primera (anclaje) y el desglose
 * mal leído (subtotal $3,751.34 + IVA $666.71) sumaba exactamente el total
 * malo, así que la "validación matemática" pasaba. Ninguna suma puede
 * detectar ese error: solo la comparación entre dos lecturas
 * INDEPENDIENTES y contra la transcripción literal de la línea TOTAL.
 *
 * Reglas (puras, sin I/O, testeables):
 * - La transcripción literal de la línea TOTAL manda: si los dígitos
 *   transcritos no coinciden con el total numérico de esa misma pasada,
 *   ese total está en disputa (el modelo lo derivó por aritmética, no lo
 *   leyó) y su confianza se capa a ≤50.
 * - Si las dos pasadas difieren en el total o en el folio, hay disputa:
 *   se conserva el valor de mayor confianza y ambas confianzas se capan
 *   a ≤50 para obligar revisión manual antes de crear la deuda.
 * - Si las dos pasadas coinciden y sus transcripciones cuadran, la
 *   confianza se conserva (el modelo pudo leer bien; no se puede probar
 *   lo contrario desde el código).
 */

export interface LecturaOcr {
  total: number;
  /** Transcripción literal, dígito por dígito, de la línea TOTAL impresa. */
  totalLineaTexto: string;
  numeroTicket: string;
  confianzaMonto: number;
  confianzaReferencia: number;
}

export interface DisputaOcrResuelta {
  total: number;
  numeroTicket: string;
  confianzaMonto: number;
  confianzaReferencia: number;
  totalEnDisputa: boolean;
  referenciaEnDisputa: boolean;
}

/** Extrae el número de una transcripción ("$ 4,398.65", "TOTAL 4398.65"). */
export function parseTotalLineaTexto(texto: string): number | null {
  if (!texto) return null;
  const limpio = texto.replace(/[^\d.,]/g, "").replace(/,/g, "");
  if (!limpio) return null;
  const n = Number(limpio);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function cap50(n: number): number {
  return Math.min(Math.max(0, Math.round(n)), 50);
}

/**
 * Voto de mayoría del TOTAL entre N lecturas independientes (tolerancia 1 centavo).
 * Si al menos dos lecturas coinciden, ese valor gana con alta confianza (un
 * misread aislado de centavos —el fallo "por 4 centavos"— queda fuera de la
 * mayoría). Si ninguna coincide, se conserva la de mayor confianza marcada en
 * disputa (≤50) para forzar revisión manual.
 */
export function votarTotal(
  lecturas: Array<{ total: number; confianza: number }>,
): { total: number; acuerdo: boolean; confianza: number } {
  const validos = lecturas.filter((l) => l.total > 0);
  if (validos.length === 0) return { total: 0, acuerdo: false, confianza: 0 };
  for (const cand of validos) {
    const coincidencias = validos.filter((l) => Math.abs(l.total - cand.total) <= 0.01);
    if (coincidencias.length >= 2) {
      return { total: cand.total, acuerdo: true, confianza: Math.max(...coincidencias.map((c) => c.confianza)) };
    }
  }
  const mejor = validos.reduce((a, b) => (b.confianza > a.confianza ? b : a));
  return { total: mejor.total, acuerdo: false, confianza: Math.min(mejor.confianza, 50) };
}

/** Voto de mayoría del FOLIO entre N lecturas (coincidencia exacta de caracteres). */
export function votarFolio(
  lecturas: Array<{ folio: string; confianza: number }>,
): { folio: string; acuerdo: boolean; confianza: number } {
  const validos = lecturas.filter((l) => l.folio);
  if (validos.length === 0) return { folio: "", acuerdo: false, confianza: 0 };
  for (const cand of validos) {
    const coincidencias = validos.filter((l) => l.folio === cand.folio);
    if (coincidencias.length >= 2) {
      return { folio: cand.folio, acuerdo: true, confianza: Math.max(...coincidencias.map((c) => c.confianza)) };
    }
  }
  const mejor = validos.reduce((a, b) => (b.confianza > a.confianza ? b : a));
  return { folio: mejor.folio, acuerdo: false, confianza: Math.min(mejor.confianza, 50) };
}

export function resolverDisputaOcr(pass1: LecturaOcr, pass2: LecturaOcr | null): DisputaOcrResuelta {
  let total = pass1.total;
  let numeroTicket = pass1.numeroTicket;
  let confianzaMonto = pass1.confianzaMonto;
  let confianzaReferencia = pass1.confianzaReferencia;
  let totalEnDisputa = false;
  let referenciaEnDisputa = false;

  // 1. Cada pasada debe cuadrar con su propia transcripción literal.
  const transcrito1 = parseTotalLineaTexto(pass1.totalLineaTexto);
  if (transcrito1 !== null && Math.abs(transcrito1 - pass1.total) > 0.01) {
    totalEnDisputa = true;
    confianzaMonto = cap50(confianzaMonto);
  }

  if (!pass2) {
    return { total, numeroTicket, confianzaMonto, confianzaReferencia, totalEnDisputa, referenciaEnDisputa };
  }

  const transcrito2 = parseTotalLineaTexto(pass2.totalLineaTexto);
  if (transcrito2 !== null && Math.abs(transcrito2 - pass2.total) > 0.01) {
    totalEnDisputa = true;
    confianzaMonto = cap50(Math.min(confianzaMonto, pass2.confianzaMonto));
  }

  // 2. Las dos pasadas deben coincidir entre sí (lecturas independientes).
  if (pass2.total > 0 && Math.abs(pass2.total - total) > 0.01) {
    totalEnDisputa = true;
    if (pass2.confianzaMonto > confianzaMonto) {
      total = pass2.total;
    }
    confianzaMonto = cap50(Math.max(confianzaMonto, pass2.confianzaMonto));
  } else if (pass2.total > 0) {
    confianzaMonto = Math.max(confianzaMonto, pass2.confianzaMonto);
  }

  if (pass2.numeroTicket && pass2.numeroTicket !== numeroTicket) {
    referenciaEnDisputa = true;
    if (pass2.confianzaReferencia > confianzaReferencia) {
      numeroTicket = pass2.numeroTicket;
    }
    confianzaReferencia = cap50(Math.max(confianzaReferencia, pass2.confianzaReferencia));
  } else if (pass2.numeroTicket) {
    confianzaReferencia = Math.max(confianzaReferencia, pass2.confianzaReferencia);
  }

  // Una disputa abierta nunca puede terminar con confianza alta: el cap
  // se aplica al final, no solo en el momento de detectarla.
  if (totalEnDisputa) confianzaMonto = Math.min(confianzaMonto, 50);
  if (referenciaEnDisputa) confianzaReferencia = Math.min(confianzaReferencia, 50);

  return { total, numeroTicket, confianzaMonto, confianzaReferencia, totalEnDisputa, referenciaEnDisputa };
}
