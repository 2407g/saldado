"use client";

/**
 * Vista "Pipeline": tablero Kanban en 4 columnas alimentado en vivo por `cuentas_por_cobrar`.
 * Al hacer clic en cualquier tarjeta, selecciona la cuenta y abre su expediente en "Cobranza".
 *
 * Cuadre visual de Recuperado: el total viene de cobros CoDi pagados e
 * incluye cobros reales de prueba (piloto/MCP/Saldado AI) cuyas cuentas no
 * forman parte de la cartera demo visible. Esos cobros se muestran aparte,
 * con etiqueta genérica y sin datos personales, para que la suma de las
 * tarjetas explique el total sin maquillar cifras.
 */
import { isHistoricalSeedRow } from "./demo-kpis";
import { mxn, type CobroVistaItem, type Cuenta } from "./types";

interface ColumnSpec {
  id: string;
  title: string;
  badgeClass: string;
  items: Cuenta[];
}

const METODO_LABEL: Record<string, string> = {
  pn: "Push CoDi",
  qr: "QR CoDi",
  enlace: "Enlace CoDi",
};

export default function PipelineView({
  cuentas,
  cobros = [],
  recuperadoCentavos,
  onSelectCuenta,
}: {
  cuentas: Cuenta[];
  /** Cobros CoDi de la vista operativa; los pagados fuera de la cartera
   * visible se listan aparte para cuadrar Recuperado. */
  cobros?: CobroVistaItem[];
  /** Recuperado de la única fuente de verdad (cobros CoDi pagados); si no
   * se pasa, se calcula de las columnas como respaldo. */
  recuperadoCentavos?: number;
  onSelectCuenta: (cuentaId: string) => void;
}) {
  const vencidas: Cuenta[] = [];
  const enSeguimiento: Cuenta[] = [];
  const parciales: Cuenta[] = [];
  const pagadas: Cuenta[] = [];

  for (const c of cuentas) {
    // Las filas semilla históricas no son deudores vivos: su pago ya ocurrió
    // y se refleja en Recuperado; clasificarlas como pagadas/parciales para
    // que las columnas cuadren con el KPI (antes caían en "vencidas" o se
    // excluían y Pipeline mostraba Recuperado $0.00). En las semilla el abono
    // viene en `monto_centavos` cuando `pagado_centavos` es nulo.
    const abonado = isHistoricalSeedRow(c)
      ? Number(c.pagado_centavos ?? 0) > 0
        ? Number(c.pagado_centavos)
        : Number(c.monto_centavos)
      : Number(c.pagado_centavos ?? 0);
    if (isHistoricalSeedRow(c)) {
      // Clasifica por saldo real, no solo por el string de `origen`: una fila
      // histórica abonada al 100% es "pagada" aunque su origen no sea
      // literalmente "historial_pagado" (antes mostraba $0.00 dentro de
      // "Plan parcial activo" en vez de "Saldado & Timbrado").
      const saldoHist = Math.max(0, Number(c.monto_centavos) - abonado);
      if (saldoHist <= 0) pagadas.push(c);
      else parciales.push(c);
      continue;
    }
    if (c.estatus === "pagada") {
      pagadas.push(c);
    } else if (abonado > 0) {
      parciales.push(c);
    } else if (c.estatus === "en_cobro") {
      enSeguimiento.push(c);
    } else {
      vencidas.push(c);
    }
  }

  const columns: ColumnSpec[] = [
    { id: "vencidas", title: "Vencidas / Por contactar", badgeClass: "badge-vencida", items: vencidas },
    { id: "seguimiento", title: "CoDi enviado / Seguimiento", badgeClass: "badge-en_cobro", items: enSeguimiento },
    { id: "parciales", title: "Plan parcial activo", badgeClass: "badge-parcial", items: parciales },
    { id: "pagadas", title: "Saldado & Timbrado", badgeClass: "badge-pagada", items: pagadas },
  ];

  const sumSaldo = (arr: Cuenta[], isPaidCol: boolean) =>
    arr.reduce(
      (acc, c) =>
        acc +
        (isPaidCol
          ? Number(c.monto_centavos)
          : Math.max(0, Number(c.monto_centavos) - Number(c.pagado_centavos ?? 0))),
      0,
    );

  const totalAbonadoParciales = parciales.reduce(
    (acc, c) =>
      acc +
      (isHistoricalSeedRow(c) && Number(c.pagado_centavos ?? 0) <= 0
        ? Number(c.monto_centavos)
        : Number(c.pagado_centavos ?? 0)),
    0,
  );
  const totalSaldadoCol = sumSaldo(pagadas, true);
  const recuperadoCarteraVisible = totalSaldadoCol + totalAbonadoParciales;

  // Cobros pagados cuya cuenta no está en la cartera demo visible (pruebas
  // piloto/MCP/Saldado AI). Ya vienen con nombre/concepto alias desde el
  // servidor; aun así aquí se pintan con etiqueta genérica, sin teléfono ni
  // datos de terceros. Su suma es exactamente el tramo de Recuperado que
  // antes no tenía tarjetas.
  const cuentasVisiblesIds = new Set(cuentas.map((c) => c.id));
  const cobrosPagados = cobros.filter((c) => c.estatus === "pagado");
  const cobrosPruebaPagados = cobrosPagados.filter(
    (c) => !cuentasVisiblesIds.has(c.cuenta_id),
  );
  const totalPruebaCentavos = cobrosPruebaPagados.reduce(
    (acc, c) => acc + Number(c.monto_centavos ?? 0),
    0,
  );
  const totalPagadoVisibleCentavos = cobrosPagados
    .filter((c) => cuentasVisiblesIds.has(c.cuenta_id))
    .reduce((acc, c) => acc + Number(c.monto_centavos ?? 0), 0);
  // Abono semilla pintado en una tarjeta (p. ej. plan parcial) sin cobro CoDi
  // pagado asociado: se ve en la columna, pero NO forma parte de Recuperado
  // CoDi. Declararlo evita netearlo en silencio contra los cobros de prueba.
  const abonoSinCobroCentavos =
    cobros.length > 0
      ? Math.max(0, recuperadoCarteraVisible - totalPagadoVisibleCentavos)
      : 0;

  // Recuperado de la única fuente de verdad (cobros CoDi pagados), igual que
  // el KPI de Cobranza y el volumen de la vista CoDi.
  const recuperadoTotal =
    recuperadoCentavos ?? totalPagadoVisibleCentavos + totalPruebaCentavos;
  const recuperadoExtraCentavos =
    totalPruebaCentavos > 0
      ? totalPruebaCentavos
      : Math.max(0, recuperadoTotal - recuperadoCarteraVisible);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="cc-section-card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div className="eyebrow" style={{ fontSize: 10 }}>Pipeline de Cobranza en Vivo</div>
          <h2 style={{ margin: "2px 0 0", fontSize: 18 }}>Embudo de recuperación ({cuentas.length} cuentas de cartera demo)</h2>
        </div>
        <span className="hint" style={{ fontSize: 12, margin: 0 }}>
          Recuperado CoDi: <strong>{mxn(totalPagadoVisibleCentavos)}</strong> cobros pagados de cartera demo
          {recuperadoExtraCentavos > 0 ? (
            <>
              {" "}+ <strong>{mxn(recuperadoExtraCentavos)}</strong> cobros reales de prueba
            </>
          ) : null}
          {" "}= <strong style={{ color: "var(--cc-ok)" }}>{mxn(recuperadoTotal)}</strong>
          {abonoSinCobroCentavos > 0 ? (
            <> · El abono semilla de {mxn(abonoSinCobroCentavos)} en Plan parcial no está incluido en Recuperado CoDi</>
          ) : null}
          {" "}· Clic en una tarjeta para operar.
        </span>
      </div>

      <div className="cc-kanban">
        {columns.map((col) => {
          const isPaidCol = col.id === "pagadas";
          const totalCentavos = sumSaldo(col.items, isPaidCol);
          return (
            <div className="cc-kanban-col" key={col.id}>
              <div className="cc-kanban-head">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>{col.title}</strong>
                  <span className={`badge ${col.badgeClass}`}>{col.items.length}</span>
                </div>
                <div className="tabular" style={{ fontSize: 13, fontWeight: 700, color: isPaidCol ? "var(--cc-ok)" : "var(--cc-gold)", marginTop: 4 }}>
                  {mxn(totalCentavos)} MXN
                  {col.id === "parciales" && totalAbonadoParciales > 0 && (
                    <span style={{ fontSize: 11, fontWeight: 500, color: "var(--cc-ok)", marginLeft: 6 }}>
                      ({mxn(totalAbonadoParciales)} abonado)
                    </span>
                  )}
                </div>
              </div>

              <div className="cc-kanban-list">
                {col.items.length === 0 ? (
                  <p className="hint" style={{ fontSize: 11.5, margin: "8px 4px" }}>Sin cuentas en esta etapa.</p>
                ) : (
                  col.items.map((c) => {
                    const abonado = Number(c.pagado_centavos ?? 0);
                    const saldo = Math.max(0, Number(c.monto_centavos) - abonado);
                    const pct = Math.min(100, Math.round((abonado / Math.max(1, Number(c.monto_centavos))) * 100));
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="card cc-kanban-card"
                        onClick={() => onSelectCuenta(c.id)}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                          <div style={{ textAlign: "left", minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 13, color: "var(--cc-text)" }}>
                              {c.cliente_nombre}
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--cc-muted)", marginTop: 2 }}>
                              {c.concepto}
                            </div>
                          </div>
                          <strong className="tabular" style={{ fontSize: 13.5, color: isPaidCol ? "var(--cc-ok)" : "var(--cc-text)" }}>
                            {mxn(isPaidCol ? c.monto_centavos : saldo)}
                          </strong>
                        </div>

                        {col.id === "parciales" && (
                          <div style={{ marginTop: 8 }}>
                            <div className="progress-track" style={{ marginTop: 0 }}>
                              <div className="progress-fill" style={{ width: `${pct}%`, background: "var(--cc-gold)" }} />
                            </div>
                            <div style={{ fontSize: 10.5, color: "var(--cc-muted)", marginTop: 4, textAlign: "left" }}>
                              Abonado {mxn(abonado)} ({pct}%)
                            </div>
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {cobrosPruebaPagados.length > 0 && (
        <div className="cc-section-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div className="eyebrow" style={{ fontSize: 10 }}>Fuera de la cartera demo</div>
              <h3 style={{ margin: "2px 0 0", fontSize: 15 }}>
                Cobros reales de prueba pagados ({cobrosPruebaPagados.length})
              </h3>
            </div>
            <span className="hint" style={{ fontSize: 12, margin: 0 }}>
              {mxn(totalPagadoVisibleCentavos)} cartera demo + {mxn(totalPruebaCentavos)} pruebas ={" "}
              <strong style={{ color: "var(--cc-ok)" }}>{mxn(recuperadoTotal)} recuperado CoDi</strong>
            </span>
          </div>
          <p className="hint" style={{ fontSize: 11.5, margin: 0 }}>
            Son cobros CoDi reales ya pagados durante las pruebas; no son deudores de la cartera demo,
            por eso no aparecen en las columnas de arriba. Se muestran con etiqueta genérica, sin datos personales.
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 8,
            }}
          >
            {cobrosPruebaPagados.map((c) => (
              <div key={c.id} className="card cc-kanban-card" style={{ cursor: "default" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ textAlign: "left", minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: "var(--cc-text)" }}>
                      Cobro de prueba CoDi
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--cc-muted)", marginTop: 2 }}>
                      {METODO_LABEL[c.metodo] ?? "CoDi"} · Ref. {c.num_ref} · Pagado
                    </div>
                  </div>
                  <strong className="tabular" style={{ fontSize: 13.5, color: "var(--cc-ok)" }}>
                    {mxn(c.monto_centavos)}
                  </strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
