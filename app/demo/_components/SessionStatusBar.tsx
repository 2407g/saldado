"use client";

/**
 * Sub-barra de estado de sesión debajo del header:
 * - Aviso "Sesión de prueba, tus claves no se guardan" + enlace Aviso de Privacidad
 * - Botón "Reiniciar demo"
 * - Badge compacto "● 4/5 Canales Activos" indicando Twilio: LÍMITE DIARIO en ámbar
 */
import { useState } from "react";
import Link from "next/link";
import { RefreshIcon, ShieldIcon } from "@/components/Icons";
import type { ChannelStatus } from "./types";

export default function SessionStatusBar({
  channels,
  twilioDegraded,
  onResetDemo,
}: {
  channels: ChannelStatus;
  twilioDegraded: boolean;
  onResetDemo: () => void;
}) {
  const [showPopover, setShowPopover] = useState(false);
  const [resetOk, setResetOk] = useState(false);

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
    <div className="cc-session-bar">
      <div className="cc-session-left">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--cc-text)", fontWeight: 600 }}>
          <ShieldIcon size={13} style={{ color: "var(--cc-gold)" }} />
          Sesión de prueba, tus claves no se guardan
        </span>
        <Link href="/privacidad" target="_blank" style={{ color: "var(--cc-gold)", textDecoration: "underline", fontSize: 11 }}>
          Aviso de Privacidad
        </Link>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{ padding: "3px 9px", fontSize: 11 }}
          onClick={() => {
            onResetDemo();
            setResetOk(true);
            setTimeout(() => setResetOk(false), 2000);
          }}
        >
          <RefreshIcon size={11} />
          {resetOk ? "Sesión reiniciada ✓" : "Reiniciar demo"}
        </button>
      </div>

      <div className="cc-channels-wrap">
        <button
          type="button"
          className="cc-channels-btn"
          style={{ height: 28, flexDirection: "row", alignItems: "center", gap: 8, padding: "0 10px" }}
          onClick={() => setShowPopover((v) => !v)}
          aria-expanded={showPopover}
        >
          <span className="cc-channels-title">
            <span className={`dot ${activeCount === 5 ? "dot-on" : "dot-standby"}`} />
            {activeCount}/5 Canales Activos
          </span>
          {twilioDegraded && (
            <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", fontWeight: 700, color: "var(--warn)" }}>
              · Twilio: LÍMITE DIARIO
            </span>
          )}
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
                style={{ background: "transparent", border: 0, color: "var(--cc-muted)", cursor: "pointer", fontSize: 12 }}
              >
                Cerrar
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {items.map((item) => (
                <div
                  key={item.key}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5 }}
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
                    {item.status === "ok" ? "ACTIVO" : item.status === "limit" ? "LÍMITE DIARIO" : "STANDBY"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
