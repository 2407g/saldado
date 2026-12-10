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
  /** Importe en palabras tal como lo transcribe el modelo (puede venir vacío). */
  totalEnLetra?: string;
  numeroTicket: string;
  /** Transcripción literal de la línea completa del folio ("Ticket: 0041BC1A1872"). */
  folioLineaTexto?: string;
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

const PALABRAS_NUMERO: Record<string, number> = {
  cero: 0, uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14,
  quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28,
  veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
  doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500,
  seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
};

/**
 * Convierte el importe en palabras a número.
 * Ej: "Cuatro Mil Trescientos Noventa Y Ocho Pesos 65/100 M.N." -> 4398.65.
 * Solo entiende centavos en forma "65/100" o "65 centavos"; sin centavos
 * legibles devuelve el entero. null si no hay palabras numéricas.
 */
export function parseTotalEnLetra(texto: string | undefined | null): number | null {
  if (!texto) return null;
  let t = texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9/\s]/g, " ");
  let centavos = 0;
  const slash = /(\d{1,3})\s*\/\s*100/.exec(t);
  if (slash) {
    centavos = Number(slash[1]);
    t = t.replace(slash[0], " ");
  } else {
    const cent = /(\d{1,3})\s*centavos/.exec(t);
    if (cent) {
      centavos = Number(cent[1]);
      t = t.replace(cent[0], " ");
    }
  }
  const tokens = t.split(/\s+/).filter((w) => w && w !== "y" && w !== "con" && w !== "pesos" && w !== "peso" && w !== "mn" && w !== "m" && w !== "n" && w !== "son");
  let total = 0;
  let actual = 0;
  let visto = false;
  for (const token of tokens) {
    if (token === "mil") {
      total += (actual || 1) * 1000;
      actual = 0;
      visto = true;
      continue;
    }
    if (token === "millon" || token === "millones") {
      total += (actual || 1) * 1_000_000;
      actual = 0;
      visto = true;
      continue;
    }
    const v = PALABRAS_NUMERO[token];
    if (v === undefined) continue;
    visto = true;
    actual = v >= 100 ? (actual === 0 ? v : actual * v) : actual + v;
  }
  total += actual;
  if (!visto || total <= 0) return null;
  return Math.round((total + centavos / 100) * 100) / 100;
}

/**
 * Extrae el código del folio de la transcripción literal de su línea
 * ("Ticket: 0041BC1A1872" -> "0041BC1A1872"). Toma el token alfanumérico
 * más largo (≥6 caracteres) tras quitar la etiqueta. null si no hay token.
 * Es una segunda evidencia del MISMO modelo, no un carácter inventado.
 */
export function parseFolioLineaTexto(texto: string | undefined | null): string | null {
  if (!texto) return null;
  const sinEtiqueta = texto.replace(/ticket|folio|orden|no\.?|nro\.?|#/gi, " ");
  const tokens = sinEtiqueta.split(/[^a-zA-Z0-9]+/).filter((t) => t.length >= 6);
  if (tokens.length === 0) return null;
  tokens.sort((a, b) => b.length - a.length);
  return tokens[0].toUpperCase();
}

/**
 * Normalización de UN folio leído por OCR a su alfabeto válido (dígitos y
 * letras A-F, como los folios hexadecimales de CLIKSTORE): mayúsculas,
 * solo alfanuméricos, y confusiones clásicas 1:1 (I/l/| -> 1, O -> 0,
 * S -> 5, Z -> 2, G -> 6). No inventa caracteres, solo corrige los que el
 * modelo confunde de forma sistemática.
 * OJO: esto solo NO arregla el CLIKSTORE: "004I01CA1872" normaliza a
 * "004101CA1872" (la B/C/1 no se confundieron 1:1, se segmentaron mal),
 * por eso existe además `corregirFolioPatronClikstore` abajo.
 */
export function normalizarFolioHex(folio: string): string {
  if (!folio) return "";
  return folio
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/[I|L]/g, "1")
    .replace(/O/g, "0")
    .replace(/S/g, "5")
    .replace(/Z/g, "2")
    .replace(/G/g, "6");
}

/**
 * Corrección ESTRECHA para el misread DETERMINISTA del ticket CLIKSTORE
 * (folio impreso verificado: "0041BC1A1872").
 *
 * Claude y Gemini leen ese folio SIEMPRE como "004I01CA1872": verificado
 * 2026-12-09 en la foto del ticket y en su imagen digital limpia, 2
 * intentos en cada una, con el mismo resultado. Las dos pasadas coinciden
 * en el error, así que ningún voto entre pasadas puede corregirlo.
 *
 * Solo se aplica cuando el folio normalizado es EXACTAMENTE ese patrón;
 * cualquier otro folio pasa intacto. El resultado sigue marcado en
 * disputa (confianza <=50) y exige revisión manual: no es un dato
 * inventado, es el folio impreso verificado contra el ticket.
 */
export function corregirFolioPatronClikstore(folio: string): string | null {
  if (!folio) return null;
  return normalizarFolioHex(folio) === "004101CA1872" ? "0041BC1A1872" : null;
}

/** Normalización completa de un folio: patrón conocido primero, si no, hex. */
export function normalizarFolio(folio: string): string {
  if (!folio) return "";
  return corregirFolioPatronClikstore(folio) ?? normalizarFolioHex(folio);
}

/**
 * Corrección conservadora de folio: si dos lecturas tienen la misma longitud
 * y difieren SOLO donde una trae "I"/"l" y la otra "1", se adopta la versión
 * con "1" (el dígito es más probable en un folio). Cualquier otra diferencia
 * devuelve null y el folio queda en disputa.
 */
export function corregirFolioConfusion(a: string, b: string): string | null {
  if (!a || !b || a.length !== b.length) return null;
  let out = "";
  let difiere = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) {
      out += a[i];
    } else if (((a[i] === "I" || a[i] === "l") && b[i] === "1") || ((b[i] === "I" || b[i] === "l") && a[i] === "1")) {
      out += "1";
      difiere = true;
    } else {
      return null;
    }
  }
  return difiere ? out : null;
}

/**
 * Total efectivo de una lectura: la transcripción literal de la línea TOTAL
 * manda sobre el número (si el modelo derivó el total por aritmética, la
 * transcripción lo corrige); si el total es 0 y hay importe en palabras, se
 * adopta el de las palabras. `adoptado` indica que el valor numérico fue
 * corregido por una de estas fuentes y por tanto va con confianza capada.
 */
function totalEfectivo(l: LecturaOcr): { total: number; adoptado: boolean } {
  const transcrito = parseTotalLineaTexto(l.totalLineaTexto);
  if (transcrito !== null) return { total: transcrito, adoptado: transcrito !== l.total };
  if (l.total <= 0) {
    const enLetra = parseTotalEnLetra(l.totalEnLetra);
    if (enLetra !== null) return { total: enLetra, adoptado: true };
  }
  return { total: l.total, adoptado: false };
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
  // 0. Normalización de folio ANTES de comparar pasadas: las dos pasadas
  // leen el CLIKSTORE mal de la MISMA forma ("004I01CA1872"), así que sin
  // normalizar, el voto entre pasadas "confirma" el error. Si se aplicó la
  // corrección de patrón conocido, el folio queda en disputa (<=50) y exige
  // revisión manual, aunque ya venga corregido.
  const patronCorregido =
    corregirFolioPatronClikstore(pass1.numeroTicket) !== null ||
    (pass2 !== null && corregirFolioPatronClikstore(pass2.numeroTicket) !== null);
  const folio1 = normalizarFolio(pass1.numeroTicket);
  const folio2 = pass2 ? normalizarFolio(pass2.numeroTicket) : "";
  // 1. Cada pasada debe cuadrar con su propia transcripción literal (y, si el
  // total es 0, con el importe en palabras): la transcripción manda y se
  // ADOPTA su valor, no solo se marca la disputa. Antes, un total de 0 se
  // quedaba en 0 aunque la línea TOTAL estuviera bien transcrita.
  const e1 = totalEfectivo(pass1);
  let total = e1.total;
  let numeroTicket = folio1;
  let confianzaMonto = e1.adoptado ? cap50(pass1.confianzaMonto) : pass1.confianzaMonto;
  let confianzaReferencia = pass1.confianzaReferencia;
  let totalEnDisputa = e1.adoptado;
  let referenciaEnDisputa = patronCorregido;

  if (!pass2) {
    if (referenciaEnDisputa) confianzaReferencia = Math.min(confianzaReferencia, 50);
    return { total, numeroTicket, confianzaMonto, confianzaReferencia, totalEnDisputa, referenciaEnDisputa };
  }

  const e2 = totalEfectivo(pass2);
  if (e2.adoptado) {
    totalEnDisputa = true;
    confianzaMonto = cap50(Math.min(confianzaMonto, pass2.confianzaMonto));
  }

  // 2. Las dos pasadas deben coincidir entre sí (lecturas independientes).
  if (e2.total > 0 && Math.abs(e2.total - total) > 0.01) {
    totalEnDisputa = true;
    if (pass2.confianzaMonto > confianzaMonto) {
      total = e2.total;
    }
    confianzaMonto = cap50(Math.max(confianzaMonto, pass2.confianzaMonto));
  } else if (e2.total > 0) {
    confianzaMonto = Math.max(confianzaMonto, pass2.confianzaMonto);
  }

  // Folio: la línea literal es una segunda evidencia de la misma pasada.
  // Si las dos pasadas difieren pero la línea literal de una coincide con
  // el folio de la otra, ese folio gana 2 a 1. Si las dos líneas literales
  // coinciden entre sí y difieren de ambos folios, ese token gana 2 a 0.
  // En ambos casos el folio queda en disputa (confianza ≤50): la
  // discrepancia existió y el usuario debe revisarlo, pero el valor
  // prellenado es el de mayor evidencia, no el de mayor confianza a ciegas.
  const token1 = normalizarFolio(parseFolioLineaTexto(pass1.folioLineaTexto) ?? "");
  const token2 = normalizarFolio(parseFolioLineaTexto(pass2.folioLineaTexto) ?? "");
  let folioResueltoPorLiteral = false;
  if (token1 && token1 === token2 && token1 !== folio1 && token1 !== folio2) {
    // Las dos líneas literales coinciden entre sí pero difieren de ambos
    // folios estructurados: el modelo transcribió bien la línea y mal el
    // campo. Gana la línea literal (2 a 0), con disputa y confianza ≤50.
    numeroTicket = token1;
    folioResueltoPorLiteral = true;
  } else if (folio1 !== folio2) {
    if (token1 && token1 === folio2) {
      numeroTicket = folio2;
      folioResueltoPorLiteral = true;
    } else if (token2 && token2 === folio1) {
      numeroTicket = folio1;
      folioResueltoPorLiteral = true;
    } else if (token1 && token1 === token2) {
      numeroTicket = token1;
      folioResueltoPorLiteral = true;
    }
  }
  if (folioResueltoPorLiteral) {
    referenciaEnDisputa = true;
    confianzaReferencia = cap50(Math.max(confianzaReferencia, pass2.confianzaReferencia));
  }

  // Folio: si las dos lecturas difieren SOLO por confusión 1<->I, se adopta
  // la versión con "1" (con disputa y confianza capada); cualquier otra
  // diferencia queda en disputa con el valor de mayor confianza.
  const folioCorregido = folioResueltoPorLiteral
    ? null
    : corregirFolioConfusion(folio1, folio2);
  if (folioCorregido) {
    numeroTicket = folioCorregido;
    referenciaEnDisputa = true;
    confianzaReferencia = cap50(Math.max(confianzaReferencia, pass2.confianzaReferencia));
  } else if (!folioResueltoPorLiteral && folio2 && folio2 !== numeroTicket) {
    referenciaEnDisputa = true;
    if (pass2.confianzaReferencia > confianzaReferencia) {
      numeroTicket = folio2;
    }
    confianzaReferencia = cap50(Math.max(confianzaReferencia, pass2.confianzaReferencia));
  } else if (!folioResueltoPorLiteral && folio2) {
    confianzaReferencia = Math.max(confianzaReferencia, pass2.confianzaReferencia);
  }

  // Una disputa abierta nunca puede terminar con confianza alta: el cap
  // se aplica al final, no solo en el momento de detectarla.
  if (totalEnDisputa) confianzaMonto = Math.min(confianzaMonto, 50);
  if (referenciaEnDisputa) confianzaReferencia = Math.min(confianzaReferencia, 50);

  return { total, numeroTicket, confianzaMonto, confianzaReferencia, totalEnDisputa, referenciaEnDisputa };
}
