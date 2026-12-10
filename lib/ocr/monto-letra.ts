/**
 * Conversor determinista de importes en letra en español mexicano a número con centavos.
 * Ej: "Cuatro Mil Trescientos Noventa Y Ocho Pesos 65/100 M.N" -> 4398.65
 */

const UNIDADES: Record<string, number> = {
  cero: 0,
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiun: 21,
  veintiuno: 21,
  veintiuna: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
};

const DECENAS: Record<string, number> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
};

const CENTENAS: Record<string, number> = {
  cien: 100,
  ciento: 100,
  doscientos: 200,
  doscientas: 200,
  trescientos: 300,
  trescientas: 300,
  cuatrocientos: 400,
  cuatrocientas: 400,
  quinientos: 500,
  quinientas: 500,
  seiscientos: 600,
  seiscientas: 600,
  setecientos: 700,
  setecientas: 700,
  ochocientos: 800,
  ochocientas: 800,
  novecientos: 900,
  novecientas: 900,
};

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Parsea una línea de importe con letra en español ("Cuatro Mil Trescientos Noventa Y Ocho Pesos 65/100 M.N").
 * Devuelve `null` si no contiene palabras numéricas válidas.
 */
export function parseMontoEnLetra(raw: unknown): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const norm = stripAccents(raw).toLowerCase();

  let centavos = 0;
  const fracMatch = /\b(\d{1,2})\s*\/\s*100\b/.exec(norm);
  if (fracMatch) {
    centavos = Number(fracMatch[1]);
  } else {
    const centMatch = /\bcon\s+(\d{1,2})\s+centavos?\b/.exec(norm);
    if (centMatch) centavos = Number(centMatch[1]);
  }

  const beforeCurrency = norm
    .replace(/^.*?\b(letra|importe\s+con\s+letra|son)\s*[:.-]?\s*/i, "")
    .split(/\b(?:pesos?|mn|m\.n\.?|mxn)\b/)[0] ?? norm;

  const tokens = beforeCurrency
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && t !== "y" && t !== "de");

  let totalEntero = 0;
  let grupoActual = 0;
  let reconocioPalabra = false;

  for (const tok of tokens) {
    if (tok in UNIDADES) {
      grupoActual += UNIDADES[tok];
      reconocioPalabra = true;
    } else if (tok in DECENAS) {
      grupoActual += DECENAS[tok];
      reconocioPalabra = true;
    } else if (tok in CENTENAS) {
      grupoActual += CENTENAS[tok];
      reconocioPalabra = true;
    } else if (tok === "mil") {
      totalEntero += (grupoActual === 0 ? 1 : grupoActual) * 1000;
      grupoActual = 0;
      reconocioPalabra = true;
    } else if (tok === "millon" || tok === "millones") {
      totalEntero += (grupoActual === 0 ? 1 : grupoActual) * 1_000_000;
      grupoActual = 0;
      reconocioPalabra = true;
    }
  }

  totalEntero += grupoActual;
  if (!reconocioPalabra) return null;

  const resultado = Math.round((totalEntero + centavos / 100) * 100) / 100;
  return resultado > 0 && resultado <= 10_000_000 ? resultado : null;
}
