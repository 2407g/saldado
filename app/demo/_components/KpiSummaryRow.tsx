"use client";

/**
 * 3 KPIs grandes en una sola fila (grid-cols-3 gap-6):
 * 1. Saldo por cobrar ($32.00 inicial = $10 + $12 + $6 + $4)
 * 2. Recuperado ($4.30 inicial en verde esmeralda #34D399)
 * 3. Ahorro CoDi ($0.18 = 4.176% exacto sobre Recuperado, en dorado #D4AF37)
 */
import { PiggyBankIcon, TrendingUpIcon, WalletIcon } from "@/components/Icons";
import { mxn } from "./types";

export default function KpiSummaryRow({
  porCobrarCentavos,
  cuentasConSaldoCount,
  recuperadoCentavos,
  pagadasCount,
  abonosExtraCount,
  ahorroCodiCentavos,
}: {
  porCobrarCentavos: number;
  cuentasConSaldoCount: number;
  recuperadoCentavos: number;
  pagadasCount: number;
  abonosExtraCount: number;
  ahorroCodiCentavos: number;
}) {
  return (
    <section className="cc-kpi-3" aria-label="Indicadores financieros en vivo">
      <div className="cc-kpi3-card">
        <div className="cc-kpi3-head">
          <WalletIcon size={20} style={{ color: "var(--cc-text)" }} />
          <span>Saldo por cobrar</span>
        </div>
        <div className="cc-kpi3-val">{mxn(porCobrarCentavos)}</div>
        <div className="cc-kpi3-sub">
          {cuentasConSaldoCount} {cuentasConSaldoCount === 1 ? "cuenta con saldo" : "cuentas con saldo"}
        </div>
      </div>

      <div className="cc-kpi3-card">
        <div className="cc-kpi3-head">
          <TrendingUpIcon size={20} style={{ color: "var(--cc-ok)" }} />
          <span>Recuperado</span>
        </div>
        <div className="cc-kpi3-val" style={{ color: "var(--cc-ok)" }}>
          {mxn(recuperadoCentavos)}
        </div>
        <div className="cc-kpi3-sub">
          {pagadasCount} liquidadas + abonos{abonosExtraCount > 0 ? ` (${abonosExtraCount})` : ""}
        </div>
      </div>

      <div className="cc-kpi3-card">
        <div className="cc-kpi3-head">
          <PiggyBankIcon size={20} style={{ color: "var(--cc-gold)" }} />
          <span>Ahorro CoDi</span>
        </div>
        <div className="cc-kpi3-val" style={{ color: "var(--cc-gold)" }}>
          {mxn(ahorroCodiCentavos)}
        </div>
        <div className="cc-kpi3-sub">vs tarjeta (CoDi 0%)</div>
      </div>
    </section>
  );
}
