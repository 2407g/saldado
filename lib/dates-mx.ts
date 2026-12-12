/**
 * Utilidades deterministas de calendario y fechas en zona horaria `America/Mexico_City`.
 * Regla AURBIT 24: prohibido calcular fechas MX con `toISOString().slice(0, 10)` en UTC.
 */

const MX_TZ = "America/Mexico_City";

/** Devuelve la fecha `YYYY-MM-DD` correspondiente a `date` en horario Ciudad de México. */
export function fechaMxIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MX_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/** Devuelve la fecha actual `YYYY-MM-DD` en Ciudad de México. */
export function hoyMxIso(): string {
  return fechaMxIso(new Date());
}

/** Suma (o resta) `dias` naturales sobre la fecha actual de Ciudad de México y retorna `YYYY-MM-DD`. */
export function sumarDiasMxIso(dias: number, baseDate: Date = new Date()): string {
  const hoyIso = fechaMxIso(baseDate);
  const [y, m, d] = hoyIso.split("-").map(Number);
  const utcMidday = new Date(Date.UTC(y, m - 1, d + dias, 12, 0, 0));
  const yy = utcMidday.getUTCFullYear();
  const mm = String(utcMidday.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(utcMidday.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Devuelve `YYYY-MM-DD` del día `diaCobro` (1-28) tras sumar `meses` meses a la
 * fecha base de Ciudad de México. Usado por el cobro recurrente mensual: el día
 * se acota a 28 para que exista en todos los meses (febrero incluido).
 */
export function proximoCobroMxIso(diaCobro: number, meses = 1, baseDate: Date = new Date()): string {
  const hoyIso = fechaMxIso(baseDate);
  const [y, m] = hoyIso.split("-").map(Number);
  const dia = Math.min(28, Math.max(1, Math.floor(diaCobro)));
  const target = new Date(Date.UTC(y, m - 1 + meses, dia, 12, 0, 0));
  const yy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(target.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Primera fecha de cobro al crear un mandato: el día `diaCobro` de ESTE mes si
 * todavía no pasó, o del mes siguiente si ya pasó (en horario Ciudad de México).
 */
export function primerCobroMxIso(diaCobro: number, baseDate: Date = new Date()): string {
  const hoyIso = fechaMxIso(baseDate);
  const [y, m, d] = hoyIso.split("-").map(Number);
  const dia = Math.min(28, Math.max(1, Math.floor(diaCobro)));
  const meses = dia >= d ? 0 : 1;
  const target = new Date(Date.UTC(y, m - 1 + meses, dia, 12, 0, 0));
  const yy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(target.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Timestamp ISO de la medianoche de HOY en Ciudad de México (para filtros "creado hoy"). */
export function inicioDiaMxIso(baseDate: Date = new Date()): string {
  const parsed = Date.parse(`${fechaMxIso(baseDate)}T00:00:00-06:00`);
  return new Date(parsed).toISOString();
}

/** Formatea `YYYY-MM-DD` en español legible largo (ej. `15 de diciembre de 2026`). */
export function fechaLargaMx(fechaIso: string): string {
  const parsed = Date.parse(`${fechaIso}T12:00:00-06:00`);
  if (!Number.isFinite(parsed)) return fechaIso;
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: MX_TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(parsed));
}

/** Día de la semana (0=domingo..6=sábado) de una fecha `YYYY-MM-DD`, sin depender de la hora local del proceso que corre el código. */
export function diaSemanaIso(fechaIso: string): number {
  const [y, m, d] = fechaIso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

/**
 * Días naturales desde `fechaIso` hasta la PRÓXIMA ocurrencia de
 * `diaSemanaObjetivo` (0=domingo..6=sábado). Nunca regresa 0: si `fechaIso`
 * ya es ese día de la semana, salta a la semana siguiente (criterio de
 * "el/este/próximo <día>" en el Cerebro de Cobranza: nunca "hoy mismo").
 */
export function diasHastaProximoDiaSemana(fechaIso: string, diaSemanaObjetivo: number): number {
  const delta = (diaSemanaObjetivo - diaSemanaIso(fechaIso) + 7) % 7;
  return delta === 0 ? 7 : delta;
}

/** Formatea una fecha `YYYY-MM-DD` en español de México legible (ej. `8 dic`). */
export function formatearFechaCortaMx(fechaIso: string): string {
  const parsed = Date.parse(`${fechaIso}T12:00:00-06:00`);
  if (!Number.isFinite(parsed)) return fechaIso;
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: MX_TZ,
    day: "numeric",
    month: "short",
  }).format(new Date(parsed));
}
