/**
 * Textos legibles para cada herramienta que ejecuta Saldado AI en el chat:
 * qué hizo, en una línea, y el enlace de pago cuando generó un cobro.
 */

export interface PasoVista {
  nombre: string;
  entrada: Record<string, unknown>;
  ok: boolean;
  resultado: unknown;
}

const ETIQUETAS: Record<string, string> = {
  saldado_listar_cartera: "Consultó la cartera",
  saldado_estatus_pago: "Revisó el estado de pago",
  saldado_generar_cobro_codi: "Generó un cobro CoDi",
  saldado_negociar_plan: "Calculó un plan de pagos",
  saldado_conciliar: "Concilió cobros y facturas",
  saldado_reporte_riesgo: "Armó el reporte de riesgo",
  saldado_cobros_recurrentes: "Revisó las mensualidades",
};

const mxn = (n: unknown) =>
  Number(n ?? 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

/** Nombre corto de la acción para el encabezado del paso. */
export function etiquetaPaso(nombre: string): string {
  return ETIQUETAS[nombre] ?? nombre;
}

/** Una línea con lo que regresó la herramienta. */
export function resumenPaso(p: PasoVista): string {
  if (!p.ok) return String(p.resultado ?? "No se pudo completar.");
  const r = (p.resultado ?? {}) as Record<string, unknown>;
  switch (p.nombre) {
    case "saldado_listar_cartera": {
      const cuentas = Array.isArray(r.cuentas) ? (r.cuentas as Record<string, unknown>[]) : [];
      const saldo = cuentas.reduce((s, c) => s + Number(c.saldoPesos ?? 0), 0);
      return `${cuentas.length} cuentas, ${mxn(saldo)} por cobrar`;
    }
    case "saldado_negociar_plan": {
      const cal = Array.isArray(r.calendario) ? r.calendario.length : 1;
      return `${String(r.clienteNombre ?? "Cuenta")}: hoy ${mxn(r.cobrarHoyPesos)}, ${cal} ${cal === 1 ? "pago" : "pagos"} en total`;
    }
    case "saldado_generar_cobro_codi":
      return `${mxn(r.montoPesos)} por ${r.metodo === "pn" ? "Push CoDi" : r.metodo === "enlace" ? "enlace" : "QR"}, referencia ${String(r.numRef ?? "—")}`;
    case "saldado_estatus_pago": {
      if (r.consultaAmbigua) {
        const candidatos = Array.isArray(r.candidatos) ? r.candidatos.length : 0;
        return `${candidatos} cobros coinciden: hay que elegir referencia`;
      }
      if (r.noEncontrado) return "Referencia no encontrada en el historial";
      const exacto = (r.cobroExacto ?? null) as Record<string, unknown> | null;
      if (exacto) {
        return `Ref. ${String(exacto.referencia ?? "—")} · ${String(exacto.metodo ?? "CoDi")} · ${mxn(exacto.montoPesos)} · ${String(exacto.estado ?? "consultado")}`;
      }
      const cuenta = (r.cuenta ?? null) as Record<string, unknown> | null;
      const cobro = (r.cobro ?? null) as Record<string, unknown> | null;
      const estado = String(cobro?.estatus ?? cuenta?.estatus ?? "consultado");
      return cuenta ? `${String(cuenta.clienteNombre ?? "Cuenta")}: ${estado}, saldo ${mxn(cuenta.saldoPesos)}` : `Estado: ${estado}`;
    }
    case "saldado_conciliar": {
      const c = (r.cobrado ?? {}) as Record<string, unknown>;
      const deben = Array.isArray(r.siguenDebiendo) ? r.siguenDebiendo.length : 0;
      return `${Number(c.cobros ?? 0)} pagos por ${mxn(c.totalPesos)}; ${deben} ${deben === 1 ? "cuenta sigue" : "cuentas siguen"} debiendo`;
    }
    case "saldado_reporte_riesgo": {
      const rec = (r.recuperacion ?? {}) as Record<string, unknown>;
      return `${Number(rec.porcentaje ?? 0)}% recuperado de ${mxn(rec.facturadoPesos)}`;
    }
    case "saldado_cobros_recurrentes": {
      const atr = Array.isArray(r.atrasados) ? r.atrasados.length : 0;
      return `${Number(r.activos ?? 0)} activas, ${atr} ${atr === 1 ? "atrasada" : "atrasadas"}`;
    }
    default:
      return "Listo";
  }
}

/** Enlace de pago real devuelto por el cobro, solo si es https. */
export function enlacePago(p: PasoVista): string | null {
  if (!p.ok || p.nombre !== "saldado_generar_cobro_codi") return null;
  const url = (p.resultado as { paymentUrl?: unknown } | null)?.paymentUrl;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}
