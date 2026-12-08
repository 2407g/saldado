"use client";

/**
 * 3 KPIs grandes arriba de la vista Cobranza (con aire entre tarjetas):
 * 1. Saldo por cobrar (suma real de saldos pendientes; pagadas = $0.00).
 * 2. Recuperado en esmeralda #34D399 (ej. $4.30).
 * 3. Ahorro CoDi en dorado #D4AF37 (exactamente 4.176% sobre Recuperado -> $0.18 sobre $4.30).
 */
import { ActivityIcon, WalletIcon, ZapIcon } from "@/components/Icons";
import { mxn } from "./types";

export default function KpiSummaryRow({
  porCobrarCentavos,
  cuentasConSaldoCount,
  recuperadoCentavos,
  pagadasCount,
  parcialesCount,
  ahorroCodiCentavos,
}: {
  porCobrarCentavos: number;
  cuentasConSaldoCount: number;
  recuperadoCentavos: number;
  pagadasCount: number;
  parcialesCount: number;
  ahorroCodiCentavos: number;
}) {
  return (
    <section className="cc-kpi-3" aria-label="Indicadores financieros en vivo">
      <div className="cc-kpi3-card">
        <div className="cc-kpi3-head">
          <WalletIcon size={15} style={{ color: "var(--cc-gold)" }} />
          <span>Saldo por cobrar</span>
        </div>
        <div className="cc-kpi3-val">{mxn(porCobrarCentavos)}</div>
        <div className="cc-kpi3-sub">
          {cuentasConSaldoCount} {cuentasConSaldoCount === 1 ? "cuenta con saldo" : "cuentas con saldo"}
        </div>
      </div>

      <div className="cc-kpi3-card">
        <div className="cc-kpi3-head">
          <ActivityIcon size={15} style={{ color: "var(--cc-ok)" }} />
          <span>Recuperado</span>
        </div>
        <div className="cc-kpi3-val" style={{ color: "var(--cc-ok)" }}>
          {mxn(recuperadoCentavos)}
        </div>
        <div className="cc-kpi3-sub">
          {pagadasCount} liquidadas{parcialesCount > 0 ? ` + ${parcialesCount} abono` : " + abonos"}
        </div>
      </div>

      <div className="cc-kpi3-card">
        <div className="cc-kpi3-head">
          <ZapIcon size={15} style={{ color: "var(--cc-gold)" }} />
          <span>Ahorro CoDi</span>
        </div>
        <div className="cc-kpi3-val" style={{ color: "var(--cc-gold)" }}>
          {mxn(ahorroCodiCentavos)}
        </div>
        <div className="cc-kpi3-sub">4.176% vs tarjeta (CoDi 0%)</div>
      </div>
    </section>
  );
}
