"use client";

/**
 * Franja superior de inteligencia y KPIs (5 tarjetas compactas en 1 fila):
 * 1. Widget real "Pruébalo en tu celular · $1.00 MXN" (WhatsApp/SMS -> 35s -> Voz IA).
 * 2. Saldo por cobrar + mini sparkline dorado.
 * 3. Recuperado en vivo (esmeralda).
 * 4. Ahorro en comisiones CoDi 0% vs tarjeta 4.176%.
 * 5. CFDIs 4.0 timbrados (Facturapi + SAT activo).
 */
import CobrameInlineCard from "./CobrameInlineCard";
import { mxn, type AuditLogItem, type Cuenta } from "./types";

export default function KpiIntelligenceStrip({
  kpis,
  cuentas,
  logs,
  facturasCount,
  onCuentaCreada,
}: {
  kpis: {
    porCobrarCentavos: number;
    recuperadoCentavos: number;
    pagadasCount: number;
    ahorroRealCentavos: number;
    ahorroProyectadoCentavos: number;
  };
  cuentas: Cuenta[];
  logs: AuditLogItem[];
  facturasCount: number;
  onCuentaCreada: (cuenta: Cuenta) => void;
}) {
  const cuentasConSaldo = cuentas.filter(
    (c) => c.estatus === "vencida" || c.estatus === "en_cobro",
  ).length;
  const parcialesCount = cuentas.filter(
    (c) => c.estatus !== "pagada" && Number(c.pagado_centavos ?? 0) > 0,
  ).length;

  return (
    <section className="cc-kpi-strip" aria-label="Prueba rápida en vivo y KPIs">
      {/* 1. Tarjeta ancha interactiva Cóbrame ($1.00 MXN) */}
      <CobrameInlineCard
        cuentas={cuentas}
        logs={logs}
        onCuentaCreada={onCuentaCreada}
      />

      {/* 2. Saldo por cobrar + mini sparkline dorado */}
      <div className="cc-panel cc-kpi-box">
        <div>
          <div className="cc-kpi-label">Saldo por cobrar</div>
          <div className="cc-kpi-num">{mxn(kpis.porCobrarCentavos)}</div>
          <div className="cc-kpi-sub">
            {cuentasConSaldo} {cuentasConSaldo === 1 ? "cuenta con saldo" : "cuentas con saldo"}
          </div>
        </div>
        <svg
          width="100%"
          height="22"
          viewBox="0 0 120 22"
          fill="none"
          aria-hidden="true"
          style={{ marginTop: 4 }}
        >
          <path
            d="M2 19 L22 14 L42 16 L64 9 L86 12 L106 5 L118 7"
            stroke="var(--cc-gold)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="106" cy="5" r="2.5" fill="var(--cc-gold)" />
        </svg>
      </div>

      {/* 3. Recuperado en vivo */}
      <div className="cc-panel cc-kpi-box">
        <div className="cc-kpi-label">Recuperado en vivo</div>
        <div className="cc-kpi-num" style={{ color: "var(--cc-ok)" }}>
          {mxn(kpis.recuperadoCentavos)}
        </div>
        <div className="cc-kpi-sub">
          {kpis.pagadasCount} liquidadas{parcialesCount > 0 ? ` + ${parcialesCount} abono` : " + abonos"}
        </div>
      </div>

      {/* 4. Ahorro en comisiones (CoDi 0%) */}
      <div className="cc-panel cc-kpi-box">
        <div className="cc-kpi-label">Ahorro en comisiones (CoDi 0%)</div>
        <div className="cc-kpi-num" style={{ color: "var(--cc-gold)" }}>
          {mxn(kpis.ahorroRealCentavos)}
        </div>
        <div className="cc-kpi-sub" title={`+${mxn(kpis.ahorroProyectadoCentavos)} proyectado por cobrar`}>
          4.176% sobre {mxn(kpis.recuperadoCentavos)} (+{mxn(kpis.ahorroProyectadoCentavos)} proy.)
        </div>
      </div>

      {/* 5. CFDIs 4.0 timbrados */}
      <div className="cc-panel cc-kpi-box">
        <div className="cc-kpi-label">CFDIs 4.0 timbrados</div>
        <div className="cc-kpi-num">{facturasCount}</div>
        <div className="cc-kpi-sub">
          <span
            className="badge badge-pagada"
            style={{ fontSize: 9.5, padding: "2px 7px", marginTop: 2 }}
          >
            Facturapi + SAT activo
          </span>
        </div>
      </div>
    </section>
  );
}
