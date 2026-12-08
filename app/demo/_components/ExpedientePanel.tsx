"use client";

/**
 * Columna 2 del Command Center:
 * 1. Tarjeta superior "Flujo de Cobranza: Etapa Actual" (stepper horizontal 5 pasos).
 * 2. Tarjeta "Expediente de Cobranza" (resumen, citas, plan de pagos, monto activo, comprobantes).
 */
import { useState, type Dispatch, type SetStateAction } from "react";
import { CalendarIcon, CheckIcon, RefreshIcon } from "@/components/Icons";
import {
  mxn,
  type AbonoDetalle,
  type ChatItem,
  type CobroActivo,
  type CronReport,
  type Cuenta,
  type DetalleResponse,
} from "./types";
import ComprobantesEmitidos from "./ComprobantesEmitidos";

interface AgendarFormState {
  dias: string;
  canal: "voz" | "whatsapp";
  motivo: string;
}

const ETAPAS = [
  "Por Contactar",
  "Negociación IA",
  "Plan Acordado",
  "CoDi Enviado",
  "Saldado & Timbrado",
] as const;

export default function ExpedientePanel({
  activeCuenta,
  detalle,
  detalleLoading,
  saldoCuentaActiva,
  montoACobrar,
  setMontoElegidoCentavos,
  setCobroActivo,
  cargarDetalle,
  showAgendarForm,
  setShowAgendarForm,
  agendarForm,
  setAgendarForm,
  agendarStatus,
  agendarSeguimiento,
  cancelarSeguimiento,
  cronState,
  correrCron,
  verificadoMap,
  verificarMerkleAbono,
  cobroActivo,
  vapiPhase,
  chatHistory,
}: {
  activeCuenta: Cuenta | null;
  detalle: DetalleResponse | null;
  detalleLoading: boolean;
  saldoCuentaActiva: number;
  montoACobrar: number;
  setMontoElegidoCentavos: Dispatch<SetStateAction<number | null>>;
  setCobroActivo: Dispatch<SetStateAction<CobroActivo | null>>;
  cargarDetalle: (cuentaId: string) => void;
  showAgendarForm: boolean;
  setShowAgendarForm: Dispatch<SetStateAction<boolean>>;
  agendarForm: AgendarFormState;
  setAgendarForm: Dispatch<SetStateAction<AgendarFormState>>;
  agendarStatus: { loading: boolean; ok?: string; err?: string };
  agendarSeguimiento: () => void;
  cancelarSeguimiento: (seguimientoId: string) => void;
  cronState: { loading: boolean; report?: CronReport; err?: string };
  correrCron: (dryRun: boolean, seguimientoId?: string) => void;
  verificadoMap: Record<string, boolean>;
  verificarMerkleAbono: (abono: AbonoDetalle) => void;
  cobroActivo: CobroActivo | null;
  vapiPhase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
  chatHistory: ChatItem[];
}) {
  const [refreshedAt, setRefreshedAt] = useState(false);

  if (!activeCuenta) {
    return (
      <div className="cc-section-card">
        <p className="hint" style={{ margin: 0 }}>
          Selecciona una cuenta de la agenda para ver su flujo, parcialidades y comprobantes.
        </p>
      </div>
    );
  }

  const abonadoCentavos = detalle?.ok
    ? Number(activeCuenta.monto_centavos) - detalle.saldoCentavos
    : Number(activeCuenta.pagado_centavos ?? 0);

  let currentStep = 0;
  if (activeCuenta.estatus === "pagada" || saldoCuentaActiva === 0) {
    currentStep = 4;
  } else if (cobroActivo || activeCuenta.estatus === "en_cobro" || vapiPhase === "cobro_enviado") {
    currentStep = 3;
  } else if (detalle?.plan || abonadoCentavos > 0) {
    currentStep = 2;
  } else if (vapiPhase === "dialing" || vapiPhase === "in_call" || chatHistory.length > 0) {
    currentStep = 1;
  }

  const stepSubLabel =
    currentStep === 1 && (vapiPhase === "in_call" || vapiPhase === "dialing")
      ? "En llamada"
      : currentStep === 4
        ? "Timbrado"
        : "Activo";

  return (
    <>
      {/* Tarjeta superior: Flujo de Cobranza (5 etapas) */}
      <div className="cc-stepper-card" id="cc-pipeline-stepper">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 13.5 }}>Flujo de Cobranza: Etapa Actual</strong>
          <span className="pill" style={{ fontSize: 10 }}>
            {ETAPAS[currentStep]}
          </span>
        </div>

        <div className="cc-stepper-track">
          {ETAPAS.map((label, idx) => {
            const done = idx < currentStep || (idx === 4 && currentStep === 4);
            const current = idx === currentStep && currentStep < 4;
            return (
              <div
                key={label}
                className={`cc-step ${done ? "cc-step-done" : current ? "cc-step-current" : ""}`}
              >
                <div className="cc-step-dot">
                  {done ? <CheckIcon size={11} /> : idx + 1}
                </div>
                <span className="cc-step-label">{label}</span>
                {(current || (idx === 4 && currentStep === 4)) && (
                  <span className="cc-step-sub">{stepSubLabel}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Tarjeta principal: Expediente de Cobranza */}
      <div className="cc-section-card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            marginBottom: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow" style={{ fontSize: 10, letterSpacing: "0.14em" }}>
              Expediente de cobranza · {activeCuenta.cliente_nombre}
            </div>
            <h2 style={{ margin: "4px 0 2px", fontSize: 18 }}>{activeCuenta.cliente_nombre}</h2>
            <div className="concepto">
              {activeCuenta.concepto}
              {activeCuenta.cliente_tel ? ` · Tel ${activeCuenta.cliente_tel}` : ""}
              {activeCuenta.origen ? ` · ${activeCuenta.origen}` : ""}
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setShowAgendarForm((v) => !v)}
            >
              <CalendarIcon size={13} />
              {showAgendarForm ? "Cerrar cita" : "+ Agendar llamada"}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              disabled={detalleLoading}
              onClick={() => {
                cargarDetalle(activeCuenta.id);
                setRefreshedAt(true);
                setTimeout(() => setRefreshedAt(false), 2200);
              }}
              title="Actualizar expediente"
            >
              <RefreshIcon size={13} />
              {detalleLoading ? "Cargando…" : refreshedAt ? "Actualizado ✓" : "Actualizar"}
            </button>
          </div>
        </div>

        {/* 3 cajas de resumen */}
        <div className="summary-grid">
          <div className="summary-cell">
            <span>Total cuenta</span>
            <strong>{mxn(activeCuenta.monto_centavos)}</strong>
          </div>
          <div
            className="summary-cell"
            style={{
              background: abonadoCentavos > 0 ? "var(--cc-ok-soft)" : undefined,
              borderColor: abonadoCentavos > 0 ? "rgba(52, 211, 153, 0.3)" : undefined,
            }}
          >
            <span>Abonado</span>
            <strong style={{ color: "var(--cc-ok)" }}>{mxn(abonadoCentavos)}</strong>
          </div>
          <div
            className="summary-cell"
            style={{
              background: saldoCuentaActiva > 0 ? "var(--cc-gold-soft)" : undefined,
              borderColor: saldoCuentaActiva > 0 ? "rgba(212, 175, 55, 0.35)" : undefined,
            }}
          >
            <span>Saldo pendiente</span>
            <strong style={{ color: saldoCuentaActiva === 0 ? "var(--cc-ok)" : "var(--cc-gold)" }}>
              {mxn(saldoCuentaActiva)}
            </strong>
          </div>
        </div>

        {detalleLoading && !detalle && (
          <p className="hint" style={{ fontSize: 12 }}>Cargando plan de pagos y comprobantes…</p>
        )}

        {/* Seguimientos programados */}
        {(showAgendarForm || (detalle?.seguimientos && detalle.seguimientos.length > 0) || agendarStatus.ok) && (
          <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                marginBottom: 6,
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 13 }}>Seguimientos y llamadas programadas</span>
              {agendarStatus.ok && (
                <span style={{ fontSize: 11.5, color: "var(--cc-ok)" }}>{agendarStatus.ok}</span>
              )}
            </div>

            {showAgendarForm && (
              <div className="form-grid" style={{ marginBottom: 10 }}>
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>En cuántos días (1–90)</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={90}
                    value={agendarForm.dias}
                    onChange={(e) => setAgendarForm((p) => ({ ...p, dias: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>Canal</label>
                  <select
                    className="select"
                    value={agendarForm.canal}
                    onChange={(e) =>
                      setAgendarForm((p) => ({ ...p, canal: e.target.value as "voz" | "whatsapp" }))
                    }
                  >
                    <option value="voz">Llamada Voz IA (Vapi)</option>
                    <option value="whatsapp">WhatsApp / SMS + CoDi</option>
                  </select>
                </div>
                <input
                  className="input"
                  style={{ gridColumn: "1 / -1" }}
                  placeholder="Motivo (ej. Cliente pide llamar en 15 días)"
                  value={agendarForm.motivo}
                  onChange={(e) => setAgendarForm((p) => ({ ...p, motivo: e.target.value }))}
                />
                <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={agendarStatus.loading}
                    onClick={agendarSeguimiento}
                  >
                    {agendarStatus.loading ? "Agendando…" : "Guardar seguimiento"}
                  </button>
                  {agendarStatus.err && (
                    <span style={{ fontSize: 11.5, color: "var(--cc-danger)" }}>{agendarStatus.err}</span>
                  )}
                </div>
              </div>
            )}

            {detalle?.seguimientos && detalle.seguimientos.length > 0 && (
              <div className="installment-list" style={{ marginTop: 4 }}>
                {detalle.seguimientos.slice(0, 5).map((s) => (
                  <div key={s.id} className="installment-row">
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {s.fechaTexto} ({s.fechaIso}) · {s.canal === "voz" ? "Voz IA" : "WhatsApp"}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--cc-muted)" }}>
                        {s.motivo ?? "Seguimiento programado"}
                        {s.resultado ? ` · ${s.resultado}` : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span
                        className={`badge ${
                          s.estatus === "ejecutado"
                            ? "badge-pagada"
                            : s.estatus === "pendiente"
                              ? "badge-vigente"
                              : "badge-cancelada"
                        }`}
                      >
                        {s.estatus}
                      </span>
                      {s.estatus === "pendiente" && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={cronState.loading}
                            onClick={() => correrCron(false, s.id)}
                          >
                            Ejecutar ahora
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => cancelarSeguimiento(s.id)}
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Plan de pagos acordado */}
        {detalle && detalle.calendario.length > 0 && (
          <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13 }}>
              <CalendarIcon size={15} />
              <span>
                Plan de pagos acordado ({detalle.plan?.parcialidades} cuotas{" "}
                {detalle.frecuenciaTexto ?? "quincenales"})
              </span>
            </div>
            <div className="installment-list">
              {detalle.calendario.map((cuota) => (
                <div
                  key={cuota.numero}
                  className={`installment-row ${cuota.pagada ? "installment-paid" : "installment-pending"}`}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>
                      Cuota {cuota.numero} · {cuota.esHoy ? "Hoy" : cuota.fechaTexto}
                      {!cuota.pagada && !cuota.esHoy && (
                        <span className="pill" style={{ marginLeft: 8 }}>Autocobro en fecha</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--cc-muted)" }}>
                      {cuota.pagada
                        ? `Liquidada (${mxn(cuota.montoCentavos)})`
                        : cuota.abonadoCentavos > 0
                          ? `Abonado ${mxn(cuota.abonadoCentavos)} · pendiente ${mxn(cuota.pendienteCentavos)}`
                          : `Vence ${cuota.venceEl}`}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong className="tabular">
                      {mxn(cuota.pagada ? cuota.montoCentavos : cuota.pendienteCentavos)}
                    </strong>
                    {cuota.pagada ? (
                      <span className="badge badge-pagada">Pagada</span>
                    ) : (
                      saldoCuentaActiva > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setMontoElegidoCentavos(cuota.pendienteCentavos);
                            setCobroActivo(null);
                          }}
                        >
                          Cobrar cuota
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Monto activo para cobro o estado liquidado */}
        {saldoCuentaActiva > 0 ? (
          <div
            className="receipt-box"
            style={{
              marginTop: 0,
              marginBottom: 12,
              padding: "10px 14px",
              background: "var(--cc-gold-soft)",
              borderColor: "rgba(212, 175, 55, 0.35)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div style={{ fontSize: 12.5 }}>
                Monto activo para cobro:{" "}
                <strong style={{ color: "var(--cc-gold)", fontSize: 15 }}>{mxn(montoACobrar)}</strong>
              </div>
              {montoACobrar !== saldoCuentaActiva && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setMontoElegidoCentavos(saldoCuentaActiva);
                    setCobroActivo(null);
                  }}
                >
                  Cobrar saldo total ({mxn(saldoCuentaActiva)})
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            className="receipt-box"
            style={{
              marginTop: 0,
              marginBottom: 12,
              borderColor: "rgba(52, 211, 153, 0.35)",
              background: "var(--cc-ok-soft)",
              textAlign: "center",
            }}
          >
            <div className="paid" style={{ fontSize: 24 }}>PAGADO ✓</div>
            <p className="hint" style={{ marginBottom: 0, fontSize: 12 }}>
              Cuenta liquidada al 100%. Sus abonos y facturas CFDI 4.0 están abajo.
            </p>
          </div>
        )}

        <ComprobantesEmitidos
          detalle={detalle}
          verificadoMap={verificadoMap}
          verificarMerkleAbono={verificarMerkleAbono}
        />
      </div>
    </>
  );
}
