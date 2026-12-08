"use client";

/**
 * Vista "Voz IA Logs": bitácora en tiempo real sobre `logs_auditoria` con filtros por canal,
 * conteos reales y detalles sanitizados sin teléfonos expuestos.
 */
import { useMemo, useState } from "react";
import { RefreshIcon } from "@/components/Icons";
import type { AuditLogItem } from "./types";

type LogFilter = "todos" | "voz" | "mensajeria" | "ia" | "codi_cfdi" | "sistema";

const ETIQUETAS: Record<string, { canal: string; cat: Exclude<LogFilter, "todos">; desc: string }> = {
  "vapi.llamada": { canal: "VOZ VAPI", cat: "voz", desc: "Llamada Voz IA iniciada" },
  "vapi.tool_cobro": { canal: "VOZ VAPI", cat: "voz", desc: "Cobro CoDi disparado durante llamada" },
  "vapi.reporte": { canal: "VOZ VAPI", cat: "voz", desc: "Reporte de cierre de llamada Vapi" },
  "twilio.mensaje": { canal: "WA / SMS", cat: "mensajeria", desc: "Respuesta entrante del cliente" },
  "mensaje.proactivo": { canal: "WA / SMS", cat: "mensajeria", desc: "Recordatorio proactivo enviado" },
  "piloto.iniciado": { canal: "WA / SMS", cat: "mensajeria", desc: "Flujo prueba real ($1.00 MXN) iniciado" },
  "agente.decision": { canal: "CEREBRO IA", cat: "ia", desc: "Decisión de negociación IA" },
  "agente.negociacion": { canal: "CEREBRO IA", cat: "ia", desc: "Negociación procesada por Claude" },
  "cobro.creado": { canal: "CODI", cat: "codi_cfdi", desc: "Cobro CoDi emitido en pey" },
  "cobro.pagado": { canal: "CODI", cat: "codi_cfdi", desc: "Pago CoDi liquidado" },
  "cobro.parcial": { canal: "CODI", cat: "codi_cfdi", desc: "Abono parcial acreditado" },
  "cfdi.timbrado": { canal: "CFDI 4.0", cat: "codi_cfdi", desc: "Factura timbrada ante SAT" },
  "cfdi.error": { canal: "CFDI 4.0", cat: "codi_cfdi", desc: "Incidencia de timbrado CFDI" },
  "webhook.recibido": { canal: "WEBHOOK", cat: "codi_cfdi", desc: "Webhook de pago verificado" },
  "cron.ejecutado": { canal: "CRON", cat: "sistema", desc: "Barrido autónomo ejecutado" },
  "mcp.tool_call": { canal: "MCP", cat: "sistema", desc: "Herramienta invocada por agente MCP" },
  "politica.actualizada": { canal: "POLÍTICA", cat: "sistema", desc: "Política de cobranza actualizada" },
  "seguimiento.programado": { canal: "CITA", cat: "sistema", desc: "Seguimiento reagendado" },
  "cartera.sincronizada": { canal: "CARTERA", cat: "sistema", desc: "Sincronización de cartera" },
};

function describe(accion: string) {
  return ETIQUETAS[accion] ?? { canal: "EVENTO", cat: "sistema" as const, desc: accion };
}

export default function VozLogsView({
  logs,
  loading,
  onRefresh,
}: {
  logs: AuditLogItem[];
  loading: boolean;
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<LogFilter>("todos");

  const stats = useMemo(() => {
    let llamadas = 0;
    let cobrosVoz = 0;
    let mensajes = 0;
    let cfdis = 0;
    for (const l of logs) {
      if (l.accion === "vapi.llamada" || l.accion === "vapi.reporte") llamadas += 1;
      if (l.accion === "vapi.tool_cobro") cobrosVoz += 1;
      if (l.accion === "twilio.mensaje" || l.accion === "mensaje.proactivo") mensajes += 1;
      if (l.accion === "cfdi.timbrado") cfdis += 1;
    }
    return { llamadas, cobrosVoz, mensajes, cfdis };
  }, [logs]);

  const filtered = useMemo(() => {
    if (filter === "todos") return logs;
    return logs.filter((l) => describe(l.accion).cat === filter);
  }, [logs, filter]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="cc-metrics-4">
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Eventos Voz Vapi</div>
          <div className="cc-kpi-num">{stats.llamadas}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Cobros desde Voz</div>
          <div className="cc-kpi-num" style={{ color: "var(--cc-gold)" }}>{stats.cobrosVoz}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Mensajes WA / SMS</div>
          <div className="cc-kpi-num">{stats.mensajes}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">CFDIs Timbrados</div>
          <div className="cc-kpi-num" style={{ color: "var(--cc-ok)" }}>{stats.cfdis}</div>
        </div>
      </div>

      <div className="cc-section-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <div>
            <div className="eyebrow" style={{ fontSize: 10 }}>Bitácora de Auditoría en Vivo</div>
            <h2 style={{ margin: "2px 0 0", fontSize: 17 }}>Actividad de Voz IA, WhatsApp y Motor Autónomo</h2>
          </div>

          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            {(
              [
                { id: "todos", label: `Todos (${logs.length})` },
                { id: "voz", label: "Voz Vapi" },
                { id: "mensajeria", label: "WhatsApp / SMS" },
                { id: "ia", label: "Cerebro IA" },
                { id: "codi_cfdi", label: "CoDi & CFDI" },
                { id: "sistema", label: "Cron / MCP" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`cc-filter-pill ${filter === f.id ? "cc-filter-pill-active" : ""}`}
              >
                {f.label}
              </button>
            ))}

            <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={onRefresh}>
              <RefreshIcon size={12} />
              {loading ? "Cargando…" : "Actualizar"}
            </button>
          </div>
        </div>

        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead>
              <tr>
                <th>Hora</th>
                <th>Canal</th>
                <th>Acción</th>
                <th>Detalle sanitizado</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ color: "var(--cc-muted)", textAlign: "center", padding: 18 }}>
                    No hay eventos en esta categoría todavía.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const info = describe(item.accion);
                  return (
                    <tr key={item.id}>
                      <td className="tabular" style={{ whiteSpace: "nowrap", fontFamily: "var(--font-mono)", fontSize: 11.5 }}>
                        {item.creado_el
                          ? new Date(item.creado_el).toLocaleString("es-MX", {
                              month: "short",
                              day: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                              second: "2-digit",
                            })
                          : "—"}
                      </td>
                      <td>
                        <span className="pill">{info.canal}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{info.desc}</td>
                      <td style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--cc-muted)" }}>
                        {item.detalle ?? "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
