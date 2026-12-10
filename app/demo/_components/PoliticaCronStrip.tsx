"use client";

/** Franja de Política de cobranza configurable (PUT /api/politica) + Motor autónomo (cron). */
import type { Dispatch, SetStateAction } from "react";
import { etiquetaFrecuencia, type PoliticaCobranza } from "@/lib/cobranza/policy";
import { mxn, type CronReport } from "./types";

export interface PoliticaFormState {
  maxParcialidades: string;
  minPrimerPagoPct: string;
  maxDescuentoPct: string;
  diasEntrePagos: string;
  autoEscalarVoz: boolean;
  cobrosPausados: boolean;
  montoMaximoPorCobroPesos: string;
  maxCobrosPorDia: string;
}

export default function PoliticaCronStrip({
  politica,
  showPoliticaPanel,
  setShowPoliticaPanel,
  politicaForm,
  setPoliticaForm,
  politicaStatus,
  guardarPolitica,
  cronState,
  correrCron,
}: {
  politica: PoliticaCobranza;
  showPoliticaPanel: boolean;
  setShowPoliticaPanel: Dispatch<SetStateAction<boolean>>;
  politicaForm: PoliticaFormState;
  setPoliticaForm: Dispatch<SetStateAction<PoliticaFormState>>;
  politicaStatus: { loading: boolean; ok?: string; err?: string };
  guardarPolitica: () => void;
  cronState: { loading: boolean; report?: CronReport; err?: string };
  correrCron: (dryRun: boolean, seguimientoId?: string) => void;
}) {
  return (
    <section className="policy-strip">
      <div className="policy-head">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="eyebrow" style={{ letterSpacing: "0.12em" }}>Política &amp; Cron autónomo</span>
          <span className="channel-pill">
            Hasta {politica.maxParcialidades} pagos {etiquetaFrecuencia(politica.diasEntrePagos)} ·{" "}
            {Math.round(politica.minPrimerPago * 100)}% inicial ·{" "}
            {Math.round(politica.maxDescuentoProntoPago * 100)}% pronto pago · Cron 09:00 CDMX
          </span>
          {politica.cobrosPausados && (
            <span
              className="channel-pill"
              style={{ color: "var(--danger, #ef4444)", borderColor: "var(--danger, #ef4444)", fontWeight: 700 }}
            >
              ⏸ COBROS PAUSADOS
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setShowPoliticaPanel((v) => !v)}
        >
          {showPoliticaPanel ? "Ocultar configuración" : "Configurar política / Cron"}
        </button>
      </div>

      {showPoliticaPanel && (
        <div className="policy-grid">
          <div className="receipt-box" style={{ marginTop: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
              Política de cobranza (aplica en vivo a Voz IA, WhatsApp y calendario)
            </div>
            <div className="form-grid">
              <div>
                <label className="hint" style={{ fontSize: 11 }}>Máx. parcialidades (1–12)</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={12}
                  value={politicaForm.maxParcialidades}
                  onChange={(e) => setPoliticaForm((p) => ({ ...p, maxParcialidades: e.target.value }))}
                />
              </div>
              <div>
                <label className="hint" style={{ fontSize: 11 }}>1er pago mínimo (%)</label>
                <input
                  className="input"
                  type="number"
                  min={10}
                  max={100}
                  value={politicaForm.minPrimerPagoPct}
                  onChange={(e) => setPoliticaForm((p) => ({ ...p, minPrimerPagoPct: e.target.value }))}
                />
              </div>
              <div>
                <label className="hint" style={{ fontSize: 11 }}>Descuento pronto pago (%)</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={25}
                  value={politicaForm.maxDescuentoPct}
                  onChange={(e) => setPoliticaForm((p) => ({ ...p, maxDescuentoPct: e.target.value }))}
                />
              </div>
              <div>
                <label className="hint" style={{ fontSize: 11 }}>Frecuencia entre cuotas</label>
                <select
                  className="select"
                  value={politicaForm.diasEntrePagos}
                  onChange={(e) => setPoliticaForm((p) => ({ ...p, diasEntrePagos: e.target.value }))}
                >
                  <option value="7">Semanal (cada 7 días)</option>
                  <option value="14">Quincenal (cada 14 días)</option>
                  <option value="30">Mensual (cada 30 días)</option>
                </select>
              </div>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 10, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={politicaForm.autoEscalarVoz}
                onChange={(e) => setPoliticaForm((p) => ({ ...p, autoEscalarVoz: e.target.checked }))}
              />
              Escalar automáticamente a llamada de Voz IA si una cuota vence sin liquidar
            </label>

            <div
              style={{
                marginTop: 14,
                paddingTop: 12,
                borderTop: "1px solid var(--border, rgba(255,255,255,0.08))",
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 8 }}>
                Seguridad y límites de la cobranza autónoma
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: politicaForm.cobrosPausados ? "rgba(239,68,68,0.12)" : "transparent",
                  border: politicaForm.cobrosPausados ? "1px solid var(--danger, #ef4444)" : "1px solid transparent",
                  color: politicaForm.cobrosPausados ? "var(--danger, #ef4444)" : "inherit",
                }}
              >
                <input
                  type="checkbox"
                  checked={politicaForm.cobrosPausados}
                  onChange={(e) => setPoliticaForm((p) => ({ ...p, cobrosPausados: e.target.checked }))}
                />
                ⏸ Pausar TODA la cobranza autónoma (kill switch)
              </label>
              <p className="hint" style={{ fontSize: 11, margin: "4px 0 10px" }}>
                Con esto activo, ningún canal (Voz IA, WhatsApp, demo o cobro recurrente) puede generar un cobro
                CoDi nuevo hasta que lo desactives.
              </p>

              <div className="form-grid">
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>Monto máx. por cobro (MXN, 0 = sin límite)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="Sin límite"
                    value={politicaForm.montoMaximoPorCobroPesos}
                    onChange={(e) => setPoliticaForm((p) => ({ ...p, montoMaximoPorCobroPesos: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="hint" style={{ fontSize: 11 }}>Máx. cobros por día (0 = sin límite)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    placeholder="Sin límite"
                    value={politicaForm.maxCobrosPorDia}
                    onChange={(e) => setPoliticaForm((p) => ({ ...p, maxCobrosPorDia: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={politicaStatus.loading}
                onClick={guardarPolitica}
              >
                {politicaStatus.loading ? "Guardando…" : "Guardar política"}
              </button>
              {politicaStatus.ok && (
                <span style={{ fontSize: 12, color: "var(--ok)" }}>{politicaStatus.ok}</span>
              )}
              {politicaStatus.err && (
                <span style={{ fontSize: 12, color: "var(--danger)" }}>{politicaStatus.err}</span>
              )}
            </div>
          </div>

          <div className="receipt-box" style={{ marginTop: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 13.5 }}>Motor autónomo (cuotas 2..N + reagendamientos)</span>
              <span className="badge badge-vigente">Cron diario activo</span>
            </div>
            <p className="hint" style={{ fontSize: 12, marginTop: 0, marginBottom: 10 }}>
              Vercel Cron revisa todos los días (09:00 CDMX) promesas vencidas y cuotas futuras 2..N para emitir CoDi, enviar WhatsApp o llamar por Vapi sin supervisión.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={cronState.loading}
                onClick={() => correrCron(true)}
              >
                {cronState.loading ? "Analizando…" : "Simular barrido ahora"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={cronState.loading}
                onClick={() => correrCron(false)}
              >
                Ejecutar vencidos ahora
              </button>
            </div>
            {cronState.err && (
              <p className="hint" style={{ color: "var(--danger)", fontSize: 12, marginTop: 8, marginBottom: 0 }}>
                {cronState.err}
              </p>
            )}
            {cronState.report && (
              <div style={{ marginTop: 10, fontSize: 12 }}>
                <div className="kv">
                  <span>Modo ({cronState.report.fechaHoy})</span>
                  <strong>{cronState.report.dryRun ? "Simulación (sin cobros)" : "Ejecutado en vivo"}</strong>
                </div>
                <div className="kv">
                  <span>Callbacks vencidos / próximos</span>
                  <strong>{cronState.report.resumen.callbacksVencidos} / {cronState.report.resumen.callbacksProximos}</strong>
                </div>
                <div className="kv">
                  <span>Cuotas vencidas hoy / futuras agendadas</span>
                  <strong>{cronState.report.resumen.cuotasVencidasHoy} / {cronState.report.resumen.cuotasFuturas}</strong>
                </div>
                {cronState.report.acciones.length > 0 && (
                  <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                    {cronState.report.acciones.slice(0, 4).map((a, i) => (
                      <div key={i} style={{ color: "var(--muted)", fontSize: 11.5 }}>
                        • <strong>{a.clienteNombre}</strong>: {a.detalle}
                      </div>
                    ))}
                  </div>
                )}
                {cronState.report.proximasCuotas.length > 0 && (
                  <div style={{ marginTop: 8, color: "var(--muted)", fontSize: 11.5 }}>
                    Próxima cuota programada:{" "}
                    <strong style={{ color: "var(--text)" }}>
                      {cronState.report.proximasCuotas[0].clienteNombre}
                    </strong>{" "}
                    — Cuota {cronState.report.proximasCuotas[0].cuotaNumero}/
                    {cronState.report.proximasCuotas[0].totalCuotas} (
                    {mxn(cronState.report.proximasCuotas[0].montoCentavos)}) el{" "}
                    {cronState.report.proximasCuotas[0].fechaTexto}.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
