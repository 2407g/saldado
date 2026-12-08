/**
 * Calendario de parcialidades — Cerebro de Cobranza.
 *
 * A partir de un acuerdo (total, nº de pagos, monto del primer pago ya validado
 * por la política) genera el plan concreto: cuánto y CUÁNDO vence cada pago.
 * Es determinista (misma entrada → mismo calendario), así el agente de voz y el
 * tablero siempre dicen exactamente las mismas fechas y montos, sin confundirse.
 *
 * El primer pago es HOY (se liquida en la llamada por CoDi); los siguientes se
 * agendan cada `diasEntrePagos` (quincenal por defecto, común en PyME MX).
 * El residuo de la división se absorbe en el primer pago para que la suma cuadre
 * al centavo con el total.
 */

export interface Parcialidad {
  /** 1-indexado: 1 = pago de hoy. */
  numero: number;
  montoCentavos: number;
  /** Fecha de vencimiento en ISO (YYYY-MM-DD). */
  venceEl: string;
  esHoy: boolean;
}

export interface Calendario {
  parcialidades: Parcialidad[];
  totalCentavos: number;
  diasEntrePagos: number;
}

function isoDia(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Construye el calendario. `montoPrimeraCentavos` es el que ya fijó la política
 * (cubre el mínimo del primer pago y absorbe el residuo).
 */
export function construirCalendario(input: {
  totalCentavos: number;
  parcialidades: number;
  montoPrimeraCentavos: number;
  fechaBase?: Date;
  diasEntrePagos?: number;
}): Calendario {
  const total = Math.max(0, Math.floor(input.totalCentavos));
  const n = Math.max(1, Math.floor(input.parcialidades));
  const dias = input.diasEntrePagos ?? 14;
  const base = input.fechaBase ?? new Date();

  const primera = Math.min(total, Math.max(0, Math.floor(input.montoPrimeraCentavos)));
  const parts: Parcialidad[] = [];

  if (n === 1) {
    parts.push({ numero: 1, montoCentavos: total, venceEl: isoDia(base), esHoy: true });
    return { parcialidades: parts, totalCentavos: total, diasEntrePagos: dias };
  }

  // Reparto de lo que resta tras el primer pago entre las (n-1) parcialidades.
  const restante = total - primera;
  const baseResto = Math.floor(restante / (n - 1));
  const residuoResto = restante - baseResto * (n - 1); // se suma a la 2ª parcialidad

  parts.push({ numero: 1, montoCentavos: primera, venceEl: isoDia(base), esHoy: true });
  for (let k = 2; k <= n; k++) {
    const fecha = new Date(base.getTime());
    fecha.setUTCDate(fecha.getUTCDate() + (k - 1) * dias);
    const monto = baseResto + (k === 2 ? residuoResto : 0);
    parts.push({ numero: k, montoCentavos: monto, venceEl: isoDia(fecha), esHoy: false });
  }

  return { parcialidades: parts, totalCentavos: total, diasEntrePagos: dias };
}

/** Formatea una fecha ISO (YYYY-MM-DD) como "21 de diciembre" en español. */
export function fechaHablada(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return fecha.toLocaleDateString("es-MX", { day: "numeric", month: "long", timeZone: "UTC" });
}

export interface ParcialidadConEstado extends Parcialidad {
  fechaTexto: string;
  abonadoCentavos: number;
  pendienteCentavos: number;
  pagada: boolean;
}

/** Aplica el monto ya abonado secuencialmente sobre el calendario para saber qué cuotas quedan pendientes. */
export function evaluarCalendarioConAbonos(
  calendario: Calendario,
  pagadoCentavos: number,
): ParcialidadConEstado[] {
  let restante = Math.max(0, Math.floor(pagadoCentavos));
  return calendario.parcialidades.map((p) => {
    const abonado = Math.min(p.montoCentavos, restante);
    restante = Math.max(0, restante - abonado);
    const pendiente = Math.max(0, p.montoCentavos - abonado);
    return {
      ...p,
      fechaTexto: fechaHablada(p.venceEl),
      abonadoCentavos: abonado,
      pendienteCentavos: pendiente,
      pagada: pendiente === 0,
    };
  });
}
