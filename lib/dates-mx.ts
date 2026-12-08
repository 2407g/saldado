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
