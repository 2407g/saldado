"use client";

/**
 * Franja superior de inteligencia y KPIs (5 tarjetas compactas en 1 fila):
 * 1. VOZ IA EN VIVO (2 columnas) con onda de audio y transcripción en tiempo real.
 * 2. Saldo por cobrar + mini sparkline dorado.
 * 3. Recuperado en vivo (esmeralda).
 * 4. Ahorro en comisiones CoDi 0% vs tarjeta 4.176%.
 * 5. CFDIs 4.0 timbrados (Facturapi + SAT activo).
 */
import { PhoneIcon } from "@/components/Icons";
import { mxn, type ChatItem, type Cuenta, type DetalleResponse } from "./types";

const WAVE_HEIGHTS = [
  24, 38, 26, 52, 74, 42, 86, 62, 95, 48, 72, 90, 64, 40,
  58, 82, 94, 52, 68, 88, 44, 74, 56, 36, 62, 34, 46, 26,
];

export default function KpiIntelligenceStrip({
  kpis,
  cuentas,
  facturasCount,
  activeCuenta,
  detalle,
  vapiPhase,
  chatHistory,
}: {
  kpis: {
    porCobrarCentavos: number;
    recuperadoCentavos: number;
    pagadasCount: number;
    ahorroRealCentavos: number;
    ahorroProyectadoCentavos: number;
  };
  cuentas: Cuenta[];
  facturasCount: number;
  activeCuenta: Cuenta | null;
  detalle: DetalleResponse | null;
  vapiPhase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
  chatHistory: ChatItem[];
}) {
  const cuentasConSaldo = cuentas.filter(
    (c) => c.estatus === "vencida" || c.estatus === "en_cobro",
  ).length;
  const parcialesCount = cuentas.filter(
    (c) => c.estatus !== "pagada" && Number(c.pagado_centavos ?? 0) > 0,
  ).length;

  const isCalling = vapiPhase === "dialing" || vapiPhase === "in_call";

  const statusText =
    vapiPhase === "dialing"
      ? "Marcando al cliente…"
      : vapiPhase === "in_call"
        ? "En llamada · Negociando pago"
        : vapiPhase === "cobro_enviado"
          ? "Cobro CoDi disparado en llamada"
          : vapiPhase === "dry_run"
            ? "Guion IA simulado"
            : "Listo · Agente Voz IA 24/7";

  const lastUserMsg = [...chatHistory].reverse().find((m) => m.role === "user")?.text;
  const lastBotMsg = [...chatHistory].reverse().find((m) => m.role === "bot")?.text;

  const transcriptLine = lastBotMsg
    ? `IA: "${lastBotMsg.slice(0, 72)}${lastBotMsg.length > 72 ? "…" : ""}"${
        lastUserMsg ? ` → ${activeCuenta?.cliente_nombre ?? "Cliente"}: "${lastUserMsg.slice(0, 42)}"` : ""
      }`
    : detalle?.plan
      ? `IA: "Dividimos en ${detalle.plan.parcialidades} cuotas de ${mxn(
          detalle.plan.montoParcialCentavos,
        )}…" → ${activeCuenta?.cliente_nombre ?? "Cliente"}: "Sí, de acuerdo"`
      : activeCuenta
        ? `IA lista para negociar ${mxn(
            Math.max(0, Number(activeCuenta.monto_centavos) - Number(activeCuenta.pagado_centavos ?? 0)),
          )} con ${activeCuenta.cliente_nombre}`
        : "Selecciona una cuenta para iniciar seguimiento por Voz IA o WhatsApp.";

  return (
    <section className="cc-kpi-strip" aria-label="Inteligencia de Voz y KPIs">
      {/* 1. Tarjeta ancha VOZ IA EN VIVO */}
      <div className="cc-panel cc-voice-card">
        <div className="cc-voice-head">
          <span className="cc-voice-title">
            <PhoneIcon size={13} style={{ color: "var(--cc-wave)", flexShrink: 0 }} />
            <span>
              VOZ IA EN VIVO:{" "}
              {activeCuenta
                ? `${activeCuenta.cliente_nombre}${activeCuenta.cliente_tel ? ` (${activeCuenta.cliente_tel})` : ""}`
                : "Sin cuenta"}
            </span>
          </span>
          <span className="cc-voice-status">{statusText}</span>
        </div>

        <div
          className={`cc-wave-bars ${isCalling ? "cc-wave-active" : ""}`}
          aria-hidden="true"
        >
          {WAVE_HEIGHTS.map((h, i) => (
            <span
              key={i}
              className="cc-wave-bar"
              style={{
                height: `${isCalling ? h : Math.max(22, Math.round(h * 0.72))}%`,
                animationDelay: `${(i % 7) * 90}ms`,
              }}
            />
          ))}
        </div>

        <div className="cc-voice-transcript" title={transcriptLine}>
          {transcriptLine}
        </div>
      </div>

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
          {mxn(kpis.ahorroProyectadoCentavos + kpis.ahorroRealCentavos)}
        </div>
        <div className="cc-kpi-sub">
          vs tarjeta 4.176% ({mxn(kpis.ahorroRealCentavos)} ya ahorrado)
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
