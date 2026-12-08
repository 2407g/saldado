"use client";

/** Barra ejecutiva superior (logo + estado de canales) y las 4 tarjetas KPI del CFO. */
import Link from "next/link";
import { SaldadoLogo } from "@/components/Icons";
import { mxn, type ChannelStatus, type Cuenta } from "./types";

interface Kpis {
  porCobrarCentavos: number;
  recuperadoCentavos: number;
  pagadasCount: number;
  ahorroRealCentavos: number;
  ahorroProyectadoCentavos: number;
}

export default function DemoHeaderKpis({
  channels,
  kpis,
  cuentas,
  facturasCount,
}: {
  channels: ChannelStatus;
  kpis: Kpis;
  cuentas: Cuenta[];
  facturasCount: number;
}) {
  return (
    <>
      {/* ── Barra ejecutiva superior ── */}
      <div className="channel-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Link href="/" className="nav-brand" style={{ fontSize: 16 }}>
            <SaldadoLogo size={24} />
            <span>Saldado</span>
          </Link>
          <span style={{ color: "var(--border)", fontSize: 14 }}>|</span>
          <span style={{ fontSize: 12, color: "var(--muted)" }}>Taller Mecánico Torres</span>
        </div>
        <div className="channel-list">
          <span className="channel-pill">
            <span className={`dot ${channels.codiLive ? "dot-on" : "dot-standby"}`} />
            CoDi Live {channels.codiLive ? "Activo" : "Pendiente"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.cfdiFacturapi ? "dot-on" : "dot-standby"}`} />
            CFDI 4.0
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.claudeIa ? "dot-on" : "dot-standby"}`} />
            Claude IA {channels.claudeIa ? "Live" : "Determinista"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.vozVapi ? "dot-on" : "dot-standby"}`} />
            Voz Vapi {channels.vozVapi ? "Live" : "Standby"}
          </span>
          <span className="channel-pill">
            <span className={`dot ${channels.mensajeriaTwilio ? "dot-on" : "dot-standby"}`} />
            WhatsApp / SMS {channels.mensajeriaTwilio ? "Live" : "Opcional"}
          </span>
        </div>
      </div>

      {/* ── KPIs CFO ── */}
      <header className="kpi-bar">
        <div className="kpi-card">
          <div className="kpi-label">Saldo por cobrar</div>
          <div className="kpi-value">{mxn(kpis.porCobrarCentavos)}</div>
          <div className="kpi-sub">
            {cuentas.filter((c) => c.estatus === "vencida" || c.estatus === "en_cobro").length} cuentas con saldo
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Recuperado en vivo</div>
          <div className="kpi-value" style={{ color: "var(--ok)" }}>{mxn(kpis.recuperadoCentavos)}</div>
          <div className="kpi-sub">{kpis.pagadasCount} liquidadas + abonos parciales</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Ahorro en comisiones (CoDi 0%)</div>
          <div className="kpi-value" style={{ color: "var(--gold)" }}>
            {mxn(kpis.ahorroRealCentavos + kpis.ahorroProyectadoCentavos)}
          </div>
          <div className="kpi-sub">vs tarjeta 4.176% ({mxn(kpis.ahorroRealCentavos)} ya ahorrado)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">CFDIs 4.0 timbrados</div>
          <div className="kpi-value">{facturasCount}</div>
          <div className="kpi-sub">Por cada liquidación o abono</div>
        </div>
      </header>
    </>
  );
}
