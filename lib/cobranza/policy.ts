/**
 * Cerebro de Cobranza — motor de política de parcialidades (TS puro).
 *
 * Decide, dentro de una política que el negocio controla, si acepta una
 * propuesta del deudor (pagar en parcialidades, o pronto pago con descuento)
 * o devuelve una contraoferta. Determinista y sin dependencias: el cobro CoDi
 * resultante es por el monto acordado, de la cuenta del PROPIO negocio (nunca
 * concentramos fondos → sin agregación).
 *
 * El monto SIEMPRE sale de la BD (monto_centavos de la cuenta), nunca del
 * deudor; aquí solo se decide cómo se fracciona.
 */

/** Intención detectada del deudor (la fija el brain a partir del texto). */
export type IntencionDeudor =
  | { tipo: "pagar_total" }
  | { tipo: "parcialidades"; cantidad?: number }
  | { tipo: "pronto_pago" } // pagar hoy a cambio de un pequeño descuento
  | { tipo: "pide_descuento"; porcentaje?: number }
  | { tipo: "reagendar"; dias?: number; fechaIso?: string; motivo?: string; ambiguo?: boolean }
  | { tipo: "confirma_pago" }
  | { tipo: "sin_intencion" };

/** Política de cobranza del negocio (configurable por tenant). */
export interface PoliticaCobranza {
  /** Máximo de parcialidades que el negocio tolera. */
  maxParcialidades: number;
  /** Fracción mínima del total que debe cubrir el primer pago (0..1). */
  minPrimerPago: number;
  /** Descuento máximo por pronto pago (0..1). 0 = no se permite. */
  maxDescuentoProntoPago: number;
  /** Días naturales entre cuotas del plan (7 semanal, 14 quincenal, 30 mensual). */
  diasEntrePagos: number;
  /** Si una cuota vence sin pagarse, el cron puede escalar automáticamente a llamada Vapi. */
  autoEscalarVoz: boolean;
  /**
   * Kill switch: si está activo, NINGÚN canal (voz, WhatsApp, demo, cron
   * recurrente) puede generar un cobro CoDi nuevo. El negocio puede apagar
   * toda la cobranza autónoma en un clic (`emitirCobroCodi` lo verifica).
   */
  cobrosPausados: boolean;
  /** Tope de seguridad por cobro individual (centavos). 0 = sin límite. */
  montoMaximoPorCobroCentavos: number;
  /** Circuit breaker: máximo de cobros NUEVOS por día por negocio. 0 = sin límite. */
  maxCobrosPorDia: number;
}

export const POLITICA_DEFAULT: PoliticaCobranza = {
  maxParcialidades: 6,
  minPrimerPago: 0.3,
  maxDescuentoProntoPago: 0.05,
  diasEntrePagos: 14,
  autoEscalarVoz: true,
  cobrosPausados: false,
  montoMaximoPorCobroCentavos: 0,
  maxCobrosPorDia: 0,
};

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizarPolitica(raw: unknown): PoliticaCobranza {
  if (!raw || typeof raw !== "object") return { ...POLITICA_DEFAULT };
  const obj = raw as Record<string, unknown>;
  return {
    maxParcialidades: Math.round(clampNum(obj.maxParcialidades, 1, 12, POLITICA_DEFAULT.maxParcialidades)),
    minPrimerPago: Number(clampNum(obj.minPrimerPago, 0.1, 1, POLITICA_DEFAULT.minPrimerPago).toFixed(2)),
    maxDescuentoProntoPago: Number(
      clampNum(obj.maxDescuentoProntoPago, 0, 0.25, POLITICA_DEFAULT.maxDescuentoProntoPago).toFixed(2),
    ),
    diasEntrePagos: Math.round(clampNum(obj.diasEntrePagos, 1, 60, POLITICA_DEFAULT.diasEntrePagos)),
    autoEscalarVoz:
      typeof obj.autoEscalarVoz === "boolean" ? obj.autoEscalarVoz : POLITICA_DEFAULT.autoEscalarVoz,
    cobrosPausados:
      typeof obj.cobrosPausados === "boolean" ? obj.cobrosPausados : POLITICA_DEFAULT.cobrosPausados,
    montoMaximoPorCobroCentavos: Math.round(
      clampNum(obj.montoMaximoPorCobroCentavos, 0, 50_000_000, POLITICA_DEFAULT.montoMaximoPorCobroCentavos),
    ),
    maxCobrosPorDia: Math.round(clampNum(obj.maxCobrosPorDia, 0, 10_000, POLITICA_DEFAULT.maxCobrosPorDia)),
  };
}

export function etiquetaFrecuencia(dias: number): string {
  if (dias === 7) return "semanales";
  if (dias === 14) return "quincenales";
  if (dias === 30) return "mensuales";
  return `cada ${dias} días`;
}

export interface ResultadoNegociacion {
  /** true si la propuesta cae dentro de política y se cierra un acuerdo. */
  aceptada: boolean;
  /** Monto a cobrar AHORA por CoDi (centavos). Siempre > 0 si aceptada. */
  montoCobroCentavos: number;
  /** Parcialidades acordadas (1 = pago único). */
  parcialidades: number;
  /** Descuento aplicado (0..1), solo en pronto pago. */
  descuento: number;
  /** Texto breve, apto para mostrar/decir, explicando el acuerdo o la contra. */
  resumen: string;
  /** Etiqueta de auditoría. */
  politica: "total" | "parcialidades" | "pronto_pago" | "contraoferta" | "reagendar";
}

/** Redondeo a centavos (entero) repartiendo el residuo en el primer pago. */
function dividirCentavos(total: number, partes: number): { primera: number; resto: number } {
  const base = Math.floor(total / partes);
  const residuo = total - base * partes;
  return { primera: base + residuo, resto: base };
}

/**
 * Evalúa la intención del deudor contra la política y la cuenta.
 * No ejecuta el cobro: solo decide monto/parcialidades. El route crea el
 * cobro CoDi por `montoCobroCentavos`.
 */
export function negociar(
  montoTotalCentavos: number,
  intencion: IntencionDeudor,
  politica: PoliticaCobranza = POLITICA_DEFAULT,
): ResultadoNegociacion {
  const total = Math.max(0, Math.floor(montoTotalCentavos));
  const mxn = (c: number) => (c / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

  switch (intencion.tipo) {
    case "pagar_total":
      return {
        aceptada: true,
        montoCobroCentavos: total,
        parcialidades: 1,
        descuento: 0,
        resumen: `Perfecto. Te genero el cobro CoDi por el total: ${mxn(total)}.`,
        politica: "total",
      };

    case "pronto_pago": {
      const desc = politica.maxDescuentoProntoPago;
      if (desc <= 0) {
        return {
          aceptada: true,
          montoCobroCentavos: total,
          parcialidades: 1,
          descuento: 0,
          resumen: `Puedo generar tu cobro hoy por ${mxn(total)}. No manejamos descuento, pero lo dejas saldado al instante.`,
          politica: "total",
        };
      }
      const monto = Math.round(total * (1 - desc));
      return {
        aceptada: true,
        montoCobroCentavos: monto,
        parcialidades: 1,
        descuento: desc,
        resumen: `Hecho: por pagar hoy te aplico ${Math.round(desc * 100)}% de pronto pago. Cobro CoDi por ${mxn(monto)} (antes ${mxn(total)}).`,
        politica: "pronto_pago",
      };
    }

    case "parcialidades": {
      if (politica.maxParcialidades <= 1) {
        return {
          aceptada: false,
          montoCobroCentavos: total,
          parcialidades: 1,
          descuento: 0,
          resumen: `Por política actual esta cuenta requiere pago en una sola exhibición por ${mxn(total)}. ¿Generamos tu cobro CoDi hoy?`,
          politica: "contraoferta",
        };
      }
      // Cuántas parcialidades se piden; si no dice, proponemos la mitad del máx.
      const pedidas = intencion.cantidad ?? Math.ceil(politica.maxParcialidades / 2);
      const n = Math.min(Math.max(2, Math.floor(pedidas)), politica.maxParcialidades);
      const { primera } = dividirCentavos(total, n);
      // Primer pago debe cubrir al menos minPrimerPago del total.
      const minInicial = Math.ceil(total * politica.minPrimerPago);
      const montoAhora = Math.max(primera, minInicial);
      const dentroDePolitica = pedidas <= politica.maxParcialidades;
      return {
        aceptada: true,
        montoCobroCentavos: montoAhora,
        parcialidades: n,
        descuento: 0,
        resumen: dentroDePolitica
          ? `De acuerdo: lo dividimos en ${n} pagos ${etiquetaFrecuencia(politica.diasEntrePagos)}. El primero, ${mxn(montoAhora)}, lo liquidas hoy con el cobro CoDi; el resto lo agendamos.`
          : `El máximo que manejo son ${politica.maxParcialidades} pagos ${etiquetaFrecuencia(politica.diasEntrePagos)}. Lo armo en ${n}: hoy cubres ${mxn(montoAhora)} y agendamos el resto.`,
        politica: dentroDePolitica ? "parcialidades" : "contraoferta",
      };
    }

    case "reagendar": {
      return {
        aceptada: false,
        montoCobroCentavos: 0,
        parcialidades: 1,
        descuento: 0,
        resumen: "Entendido, dejamos agendado el seguimiento automático para la fecha acordada.",
        politica: "reagendar",
      };
    }

    // El webhook intercepta este tipo ANTES de llegar aquí (verifica el pago
    // real contra pey y responde según el resultado); este caso solo cubre un
    // llamado directo a `negociar` fuera de ese flujo, como red de seguridad.
    case "confirma_pago":
      return {
        aceptada: false,
        montoCobroCentavos: total,
        parcialidades: 1,
        descuento: 0,
        resumen: "Voy a verificar tu pago en automático.",
        politica: "contraoferta",
      };

    case "pide_descuento": {
      // Convertimos la petición de descuento en una oferta de pronto pago acotada.
      const pedido = intencion.porcentaje ?? 0.1;
      const ofrecido = Math.min(pedido, politica.maxDescuentoProntoPago);
      if (ofrecido <= 0) {
        return {
          aceptada: false,
          montoCobroCentavos: total,
          parcialidades: 1,
          descuento: 0,
          resumen: `No puedo bajar el monto, pero sí ofrecerte parcialidades (hasta ${politica.maxParcialidades} pagos). ¿Te acomoda?`,
          politica: "contraoferta",
        };
      }
      const monto = Math.round(total * (1 - ofrecido));
      return {
        aceptada: true,
        montoCobroCentavos: monto,
        parcialidades: 1,
        descuento: ofrecido,
        resumen: `Puedo aplicarte ${Math.round(ofrecido * 100)}% solo si pagas hoy: cobro CoDi por ${mxn(monto)}. Si prefieres, también lo divido en parcialidades.`,
        politica: ofrecido < pedido ? "contraoferta" : "pronto_pago",
      };
    }

    default:
      return {
        aceptada: false,
        montoCobroCentavos: total,
        parcialidades: 1,
        descuento: 0,
        resumen: `Puedo cobrarte el total (${mxn(total)}) hoy, dividirlo en pagos, o darte pronto pago si liquidas de una vez. ¿Qué te acomoda?`,
        politica: "contraoferta",
      };
  }
}
