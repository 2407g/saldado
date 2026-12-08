"use client";

/**
 * Barra superior fija (56px) con marca, pestañas rápidas, selector Claro/Oscuro,
 * botón CTA para el modal de prueba ($1.00 MXN) y popover de canales activos.
 */
import { useState } from "react";
import { MoonIcon, SunIcon, ZapIcon } from "@/components/Icons";
import type { ChannelStatus } from "./types";

export type TopView =
  | "cobranza"
  | "pipeline"
  | "voz"
  | "codi"
  | "cfdi"
  | "integraciones"
  | "politica";

export default function CommandTopbar({
  theme,
  onToggleTheme,
  activeView,
  onSelectView,
  onOpenPiloto,
  channels,
  twilioDegraded = false,
}: {
  theme: "dark" | "light";
  onToggleTheme: () => void;
  activeView: TopView;
  onSelectView: (v: TopView) => void;
  onOpenPiloto: () => void;
  channels: ChannelStatus;
  twilioDegraded?: boolean;
}) {
  const [showPopover, setShowPopover] = useState(false);

  const items = [
    { key: "codi", label: "CoDi Producción (pey)", status: channels.codiLive ? "ok" : "standby" },
    { key: "cfdi", label: "CFDI 4.0 (Facturapi + SAT)", status: channels.cfdiFacturapi ? "ok" : "standby" },
    { key: "claude", label: "Cerebro IA (Claude)", status: channels.claudeIa ? "ok" : "standby" },
    { key: "vapi", label: "Voz IA (Vapi)", status: channels.vozVapi ? "ok" : "standby" },
    {
      key: "twilio",
      label: "WhatsApp / SMS (Twilio)",
      status: !channels.mensajeriaTwilio ? "standby" : twilioDegraded ? "limit" : "ok",
    },
  ] as const;
  const activeCount = items.filter((i) => i.status === "ok").length;

  return (
    <header className="cc-topbar">
      <div className="cc-topbar-left">
        <span className="cc-topbar-brand">Saldado</span>
        <span className="cc-topbar-divider" aria-hidden="true" />
        <span className="cc-topbar-biz">Taller Mecánico Torres</span>
      </div>

      <div className="cc-topbar-tabs" role="tablist" aria-label="Vistas del tablero">
        {(
          [
            { id: "cobranza", label: "Cobranza" },
            { id: "integraciones", label: "Integraciones & CRM" },
            { id: "politica", label: "Política & Cron" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeView === tab.id}
            onClick={() => onSelectView(tab.id)}
            className={`cc-topbar-tab ${activeView === tab.id ? "cc-topbar-tab-active" : ""}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="cc-topbar-right">
        <button
          type="button"
          className="cc-theme-btn"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
        >
          {theme === "dark" ? <SunIcon size={14} /> : <MoonIcon size={14} />}
          <span>{theme === "dark" ? "Claro" : "Oscuro"}</span>
        </button>

        <button type="button" className="cc-piloto-cta" onClick={onOpenPiloto}>
          <ZapIcon size={14} />
          <span>Probar en mi celular ($1.00 MXN)</span>
        </button>

        <div className="cc-channels-wrap">
          <button
            type="button"
            className="cc-channels-btn"
            onClick={() => setShowPopover((v) => !v)}
            aria-expanded={showPopover}
          >
            <span className="cc-channels-title">
              <span className={`dot ${activeCount > 0 ? "dot-on" : "dot-standby"}`} />
              {activeCount}/5 Canales Activos
            </span>
            <span className="cc-channels-sub">CoDi, CFDI 4.0, Claude, Vapi, Twilio</span>
          </button>

          {showPopover && (
            <div className="cc-popover" role="dialog" aria-label="Estado de canales conectados">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 8,
                  paddingBottom: 6,
                  borderBottom: "1px solid var(--cc-border)",
                }}
              >
                <strong style={{ fontSize: 12 }}>Estado de canales en producción</strong>
                <button
                  type="button"
                  onClick={() => setShowPopover(false)}
                  style={{
                    background: "transparent",
                    border: 0,
                    color: "var(--cc-muted)",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  Cerrar
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {items.map((item) => (
                  <div
                    key={item.key}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 11.5,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span className={`dot ${item.status === "ok" ? "dot-on" : "dot-standby"}`} />
                      {item.label}
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 10,
                        color: item.status === "ok" ? "var(--cc-ok)" : "var(--warn)",
                        fontWeight: 700,
                      }}
                    >
                      {item.status === "ok"
                        ? "ACTIVO"
                        : item.status === "limit"
                          ? "LÍMITE DIARIO"
                          : "STANDBY"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
