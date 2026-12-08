/**
 * Cálculo puro de KPIs del tablero `/demo` (saldo por cobrar, recuperado y ahorro CoDi)
 * y helpers de vista previa telefónica en memoria.
 */
import { TARJETA_FEE_RATE, type Cuenta } from "./types";

export function isHistoricalSeedRow(c: Cuenta): boolean {
  return c.origen === "historial_pagado" || c.origen === "historial_abono";
}

/**
 * Única fuente de verdad de Recuperado: suma de cobros CoDi con estatus
 * "pagado" de la tabla `cobros` (la misma que alimenta la vista CoDi).
 * Las filas semilla `historial_pagado/abono` de `cuentas` son un espejo
 * histórico de esos mismos pagos y NO deben sumarse aparte (doble conteo).
 * Incluye el $1.00 piloto, cuya cuenta origen=piloto no está en la cartera
 * visible pero cuyo cobro sí está en `cobros`.
 */
export function recuperadoFromCobrosPagados(
  cobros: Array<{ estatus: string; monto_centavos: number | string }>,
): number {
  return cobros
    .filter((c) => c.estatus === "pagado")
    .reduce((acc, c) => acc + Number(c.monto_centavos ?? 0), 0);
}

export function computeDemoKpis(cuentas: Cuenta[], descuentoPctByCuenta: Record<string, number>) {
  let porCobrarCentavos = 0;
  let cuentasConSaldoCount = 0;
  let recuperadoCentavos = 0;
  let pagadasCount = 0;
  let abonosExtraCount = 0;

  for (const c of cuentas) {
    const abonado = Number(c.pagado_centavos ?? 0);
    if (isHistoricalSeedRow(c)) {
      recuperadoCentavos += abonado > 0 ? abonado : Number(c.monto_centavos);
      if (c.origen === "historial_pagado") pagadasCount += 1;
      else abonosExtraCount += 1;
      continue;
    }

    if (c.estatus === "pagada") {
      pagadasCount += 1;
      recuperadoCentavos += Number(c.monto_centavos);
    } else {
      if (abonado > 0) {
        abonosExtraCount += 1;
        recuperadoCentavos += abonado;
      }
      const rawSaldo = Math.max(0, Number(c.monto_centavos) - abonado);
      const disc = descuentoPctByCuenta[c.id] ?? 0;
      const saldoEfectivo = disc > 0 ? Math.max(100, Math.round(rawSaldo * (1 - disc))) : rawSaldo;
      if (saldoEfectivo > 0) {
        porCobrarCentavos += saldoEfectivo;
        cuentasConSaldoCount += 1;
      }
    }
  }

  return {
    porCobrarCentavos,
    cuentasConSaldoCount,
    recuperadoCentavos,
    pagadasCount,
    abonosExtraCount,
    ahorroCodiCentavos: Math.round(recuperadoCentavos * TARJETA_FEE_RATE),
  };
}

export function parseMxPhonePreview(raw: string): { e164: string; local10: string } | null {
  const digits = raw.replace(/\D/g, "");
  const local10 =
    digits.length === 10
      ? digits
      : digits.length === 12 && digits.startsWith("52")
        ? digits.slice(2)
        : digits.length === 13 && digits.startsWith("521")
          ? digits.slice(3)
          : null;
  return local10 ? { e164: `+52${local10}`, local10 } : null;
}
