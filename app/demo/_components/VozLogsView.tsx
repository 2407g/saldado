"use client";

/**
 * Vista "Voz IA Logs": bitácora en tiempo real sobre `logs_auditoria` con filtros por canal,
 * conteo exacto de envíos vs fallidos (causa real, no asumida), detalles sanitizados y feedback visual.
 */
import { useMemo, useState } from "react";
import { RefreshIcon } from "@/components/Icons";
import type { AuditLogItem } from "./types";

type LogFilter = "cobranza" | "todos" | "voz" | "mensajeria" | "ia" | "codi_cfdi" | "sistema";

export function isFailedMessageLog(item: Pick<AuditLogItem, "accion" | "detalle">): boolean {
  if (item.accion === "mensaje.fallido") return true;
  if (item.accion !== "mensaje.proactivo") return false;
  return /(canal=ninguno|exceeded|limit|fallo|error)/i.test(item.detalle ?? "");
}

const ETIQUETAS: Record<string, { canal: string; cat: Exclude<LogFilter, "todos" | "cobranza">; desc: string }> = {
  "vapi.llamada": { canal: "VOZ VAPI", cat: "voz", desc: "Llamada Voz IA iniciada" },
  "vapi.tool_cobro": { canal: "VOZ VAPI", cat: "voz", desc: "Cobro CoDi disparado durante llamada" },
  "vapi.reporte": { canal: "VOZ VAPI", cat: "voz", desc: "Reporte de cierre de llamada Vapi" },
  "twilio.mensaje": { canal: "WA / SMS", cat: "mensajeria", desc: "Respuesta entrante del cliente" },
  "mensaje.proactivo": { canal: "WA / SMS", cat: "mensajeria", desc: "Recordatorio proactivo enviado" },
  "mensaje.fallido": { canal: "WA / SMS", cat: "mensajeria", desc: "Envío WA / SMS fallido" },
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
  "seguimiento.completado": { canal: "CITA", cat: "sistema", desc: "Seguimiento ejecutado" },
  "seguimiento.cancelado": { canal: "CITA", cat: "sistema", desc: "Seguimiento cancelado" },
  "cartera.sincronizada": { canal: "CARTERA", cat: "sistema", desc: "Sincronización de cartera" },
  "cartera.vinculo": { canal: "CARTERA", cat: "sistema", desc: "Vínculo de cartera CRM/ERP" },
  "cartera.webhook": { canal: "CARTERA", cat: "sistema", desc: "Cartera recibida por webhook" },
  "integracion.conectada": { canal: "CONECTOR", cat: "sistema", desc: "Integración conectada y cifrada" },
  "integracion.desconectada": { canal: "CONECTOR", cat: "sistema", desc: "Integración desconectada" },
  "integracion.push_estatus": { canal: "CONECTOR", cat: "sistema", desc: "Estatus sincronizado a CRM/ERP" },
  "cuenta.creada": { canal: "AGENDA", cat: "sistema", desc: "Cuenta registrada en agenda" },
  "cuenta.demo_creada": { canal: "AGENDA", cat: "sistema", desc: "Cuenta demo $1.00 creada" },
};

function describe(item: AuditLogItem) {
  if (isFailedMessageLog(item)) {
    return { canal: "WA / SMS", cat: "mensajeria" as const, desc: "Envío WA / SMS fallido", failed: true };
  }
  const base = ETIQUETAS[item.accion] ?? { canal: "EVENTO", cat: "sistema" as const, desc: item.accion };
  if (item.accion === "agente.negociacion") {
    // El motor real varía por mensaje (Claude vs. el parser determinista de
    // respaldo cuando no hay ANTHROPIC_API_KEY o Claude falla) — mostrar
    // "procesada por Claude" fijo mentía sobre qué decidió cada negociación.
    const motor = (item.meta as { motor?: string } | null)?.motor;
    const desc =
      motor === "anthropic"
        ? "Negociación procesada por Claude"
        : motor === "determinista"
          ? "Negociación procesada por reglas deterministas"
          : base.desc;
    return { ...base, desc, failed: false };
  }
  return { ...base, failed: false };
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
  const [filter, setFilter] = useState<LogFilter>("cobranza");
  const [refreshedAt, setRefreshedAt] = useState(false);

  const visibleLogs = useMemo(
    () => logs.filter((l) => l.accion !== "integracion.desconectada"),
    [logs],
  );

  const stats = useMemo(() => {
    let llamadas = 0;
    let cobrosVoz = 0;
    let mensajesOk = 0;
    let mensajesFallidos = 0;
    let mensajesFallidosPorLimite = 0;
    let cfdis = 0;
    for (const l of visibleLogs) {
      if (l.accion === "vapi.llamada" || l.accion === "vapi.reporte") llamadas += 1;
      if (l.accion === "vapi.tool_cobro") cobrosVoz += 1;
      if (l.accion === "twilio.mensaje") {
        mensajesOk += 1;
      } else if (l.accion === "mensaje.proactivo" || l.accion === "mensaje.fallido") {
        if (isFailedMessageLog(l)) {
          mensajesFallidos += 1;
          // "limit"/"exceeded" son las únicas palabras del detalle que de
          // verdad indican el límite diario de Twilio; "canal=ninguno" o un
          // "error"/"fallo" genérico son otra causa (número inválido,
          // proveedor caído, etc.) y no deben etiquetarse como límite.
          if (/(exceeded|limit)/i.test(l.detalle ?? "")) mensajesFallidosPorLimite += 1;
        } else {
          mensajesOk += 1;
        }
      }
      if (l.accion === "cfdi.timbrado") cfdis += 1;
    }
    return { llamadas, cobrosVoz, mensajesOk, mensajesFallidos, mensajesFallidosPorLimite, cfdis };
  }, [visibleLogs]);

  const filtered = useMemo(() => {
    if (filter === "todos") return visibleLogs;
    if (filter === "cobranza") return visibleLogs.filter((l) => describe(l).cat !== "sistema");
    return visibleLogs.filter((l) => describe(l).cat === filter);
  }, [visibleLogs, filter]);

  function handleRefresh() {
    onRefresh();
    setRefreshedAt(true);
    setTimeout(() => setRefreshedAt(false), 2200);
  }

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
          <div className="cc-kpi-label">WA / SMS enviados</div>
          <div className="cc-kpi-num">{stats.mensajesOk}</div>
          {stats.mensajesFallidos > 0 && (
            <div className="cc-kpi-sub" style={{ color: "var(--cc-danger)" }}>
              {stats.mensajesFallidos} fallido{stats.mensajesFallidos === 1 ? "" : "s"}{" "}
              {stats.mensajesFallidosPorLimite === stats.mensajesFallidos
                ? "(límite Twilio)"
                : stats.mensajesFallidosPorLimite > 0
                  ? "(algunos por límite Twilio)"
                  : "(ver detalle)"}
            </div>
          )}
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
                { id: "cobranza", label: "Cobranza en vivo" },
                { id: "voz", label: "Voz Vapi" },
                { id: "mensajeria", label: "WhatsApp / SMS" },
                { id: "ia", label: "Cerebro IA" },
                { id: "codi_cfdi", label: "CoDi & CFDI" },
                { id: "sistema", label: "Conectores / Cron" },
                { id: "todos", label: `Todos (${visibleLogs.length})` },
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

            <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={handleRefresh}>
              <RefreshIcon size={12} />
              {loading ? "Cargando…" : refreshedAt ? "Actualizado ✓" : "Actualizar"}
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
                  const info = describe(item);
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
                        <span className="pill" style={{ whiteSpace: "nowrap" }}>{info.canal}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {info.failed ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--cc-danger)" }}>
                            {info.desc}
                            <span className="badge badge-vencida" style={{ fontSize: 9 }}>FALLIDO</span>
                          </span>
                        ) : (
                          info.desc
                        )}
                      </td>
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
