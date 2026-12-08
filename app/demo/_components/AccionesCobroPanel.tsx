"use client";

/**
 * Expediente de cobranza de la cuenta activa: encabezado, resumen de saldo,
 * seguimientos programados, calendario de parcialidades, acciones de cobro
 * (Voz IA / WhatsApp / CoDi QR-Push-Enlace + RFC), visor del QR activo,
 * acordeón del simulador de chat y comprobantes CFDI + Merkle.
 */
import type { Dispatch, SetStateAction } from "react";
import Link from "next/link";
import {
  CalendarIcon,
  CopyIcon,
  ExternalLinkIcon,
  MessageIcon,
  PhoneIcon,
  RefreshIcon,
} from "@/components/Icons";
import { REGIMENES_SAT, mxn, type AbonoDetalle, type ChatItem, type CobroActivo, type Cuenta, type CronReport, type DetalleResponse } from "./types";
import ComprobantesEmitidos from "./ComprobantesEmitidos";

interface RfcState { tax_id: string; legal_name: string; tax_system: string; zip: string }
interface AgendarFormState { dias: string; canal: "voz" | "whatsapp"; motivo: string }
interface VapiResultState {
  phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
  callId?: string | null;
  mode?: string;
  msg?: string;
  script?: string;
  err?: string;
  cobroLive?: { cobroId: string; metodo: string; montoCentavos: number; numRef: string; paymentUrl: string | null };
}

export default function AccionesCobroPanel({
  activeCuenta,
  detalle,
  detalleLoading,
  saldoCuentaActiva,
  montoACobrar,
  setMontoElegidoCentavos,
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
  metodo,
  setMetodo,
  payerPhone,
  setPayerPhone,
  usarRfc,
  setUsarRfc,
  rfc,
  setRfc,
  loading,
  error,
  generarCobro,
  cobroActivo,
  setCobroActivo,
  copiedLink,
  setCopiedLink,
  vapiPhone,
  setVapiPhone,
  vapiPhonePreview,
  showPhoneEdit,
  setShowPhoneEdit,
  vapiResult,
  lanzarVapi,
  waState,
  enviarRecordatorioWhatsApp,
  chatInput,
  setChatInput,
  chatHistory,
  chatLoading,
  enviarNegociacion,
  verificadoMap,
  verificarMerkleAbono,
}: {
  activeCuenta: Cuenta;
  detalle: DetalleResponse | null;
  detalleLoading: boolean;
  saldoCuentaActiva: number;
  montoACobrar: number;
  setMontoElegidoCentavos: Dispatch<SetStateAction<number | null>>;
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
  metodo: "qr" | "pn" | "enlace";
  setMetodo: Dispatch<SetStateAction<"qr" | "pn" | "enlace">>;
  payerPhone: string;
  setPayerPhone: Dispatch<SetStateAction<string>>;
  usarRfc: boolean;
  setUsarRfc: Dispatch<SetStateAction<boolean>>;
  rfc: RfcState;
  setRfc: Dispatch<SetStateAction<RfcState>>;
  loading: boolean;
  error: string | null;
  generarCobro: (montoOverride?: number) => void;
  cobroActivo: CobroActivo | null;
  setCobroActivo: Dispatch<SetStateAction<CobroActivo | null>>;
  copiedLink: boolean;
  setCopiedLink: Dispatch<SetStateAction<boolean>>;
  vapiPhone: string;
  setVapiPhone: Dispatch<SetStateAction<string>>;
  vapiPhonePreview: { e164: string; local10: string } | null;
  showPhoneEdit: boolean;
  setShowPhoneEdit: Dispatch<SetStateAction<boolean>>;
  vapiResult: VapiResultState;
  lanzarVapi: () => void;
  waState: { loading: boolean; ok?: string; err?: string };
  enviarRecordatorioWhatsApp: (montoOverride?: number, nota?: string) => void;
  chatInput: string;
  setChatInput: Dispatch<SetStateAction<string>>;
  chatHistory: ChatItem[];
  chatLoading: boolean;
  enviarNegociacion: (textoOverride?: string) => void;
  verificadoMap: Record<string, boolean>;
  verificarMerkleAbono: (abono: AbonoDetalle) => void;
}) {
  return (
    <>
      {/* Encabezado del expediente */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
        <div>
          <div className="eyebrow">Expediente de cobranza</div>
          <h2 style={{ margin: "4px 0 2px", fontSize: 21 }}>{activeCuenta.cliente_nombre}</h2>
          <div className="concepto">{activeCuenta.concepto}</div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => setShowAgendarForm((v) => !v)}>
            <CalendarIcon size={13} />
            {showAgendarForm ? "Cerrar cita" : "+ Agendar llamada"}
          </button>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            onClick={() => cargarDetalle(activeCuenta.id)}
            title="Actualizar expediente"
          >
            <RefreshIcon size={13} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Resumen Total / Abonado / Saldo pendiente */}
      <div className="summary-grid">
        <div className="summary-cell">
          <span>Total cuenta</span>
          <strong>{mxn(activeCuenta.monto_centavos)}</strong>
        </div>
        <div className="summary-cell">
          <span>Abonado</span>
          <strong style={{ color: "var(--ok)" }}>
            {mxn(detalle?.ok ? Number(activeCuenta.monto_centavos) - detalle.saldoCentavos : Number(activeCuenta.pagado_centavos ?? 0))}
          </strong>
        </div>
        <div className="summary-cell">
          <span>Saldo pendiente</span>
          <strong style={{ color: saldoCuentaActiva === 0 ? "var(--ok)" : "var(--gold)" }}>
            {mxn(saldoCuentaActiva)}
          </strong>
        </div>
      </div>

      {detalleLoading && !detalle && <p className="hint">Cargando plan de pagos y comprobantes…</p>}

      {/* Seguimientos programados (callbacks reagendados) */}
      {(showAgendarForm || (detalle?.seguimientos && detalle.seguimientos.length > 0) || agendarStatus.ok) && (
        <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>Seguimientos y llamadas programadas</span>
            {agendarStatus.ok && <span style={{ fontSize: 11.5, color: "var(--ok)" }}>{agendarStatus.ok}</span>}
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
                  onChange={(e) => setAgendarForm((p) => ({ ...p, canal: e.target.value as "voz" | "whatsapp" }))}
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
                <button type="button" className="btn btn-sm" disabled={agendarStatus.loading} onClick={agendarSeguimiento}>
                  {agendarStatus.loading ? "Agendando…" : "Guardar seguimiento"}
                </button>
                {agendarStatus.err && <span style={{ fontSize: 11.5, color: "var(--danger)" }}>{agendarStatus.err}</span>}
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
                    <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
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
                        <button type="button" className="btn btn-sm" disabled={cronState.loading} onClick={() => correrCron(false, s.id)}>
                          Ejecutar ahora
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => cancelarSeguimiento(s.id)}>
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

      {/* Calendario de parcialidades acordado por la IA */}
      {detalle && detalle.calendario.length > 0 && (
        <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13.5 }}>
            <CalendarIcon size={16} />
            <span>
              Plan de pagos acordado ({detalle.plan?.parcialidades} cuotas {detalle.frecuenciaTexto ?? "quincenales"})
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
                    {!cuota.pagada && !cuota.esHoy && <span className="pill" style={{ marginLeft: 8 }}>Autocobro en fecha</span>}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    {cuota.pagada
                      ? `Liquidada (${mxn(cuota.montoCentavos)})`
                      : cuota.abonadoCentavos > 0
                        ? `Abonado ${mxn(cuota.abonadoCentavos)} · pendiente ${mxn(cuota.pendienteCentavos)}`
                        : `Vence ${cuota.venceEl}`}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong className="tabular">{mxn(cuota.pagada ? cuota.montoCentavos : cuota.pendienteCentavos)}</strong>
                  {cuota.pagada ? (
                    <span className="badge badge-pagada">Pagada</span>
                  ) : (
                    saldoCuentaActiva > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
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

      {/* Si todavía hay saldo pendiente: acciones + cobro + chat; si no, PAGADO */}
      {saldoCuentaActiva > 0 ? (
        <>
          {/* Selector de monto a cobrar */}
          <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12, padding: "11px 14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontSize: 12.5 }}>
                Monto activo para cobro:{" "}
                <strong style={{ color: "var(--gold)", fontSize: 15 }}>{mxn(montoACobrar)}</strong>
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

          {/* Acciones directas 1-clic (Llamar Vapi / Enviar WhatsApp) */}
          <div className="quick-actions">
            <button
              className="btn"
              type="button"
              disabled={vapiResult.phase === "dialing" || !vapiPhonePreview}
              onClick={lanzarVapi}
            >
              <PhoneIcon size={15} />
              {vapiResult.phase === "dialing" ? "Marcando…" : "Llamar con Voz IA"}
            </button>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={waState.loading || !vapiPhonePreview}
              onClick={() => enviarRecordatorioWhatsApp(montoACobrar)}
            >
              <MessageIcon size={15} />
              {waState.loading ? "Enviando…" : "Enviar WhatsApp / SMS"}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setShowPhoneEdit((v) => !v)}
              title="Editar el número destino antes de llamar o enviar"
            >
              {showPhoneEdit ? "Ocultar número" : "✎ Número"}
            </button>
          </div>

          {showPhoneEdit && (
            <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12, padding: "11px 14px" }}>
              <input
                className="input"
                type="tel"
                placeholder="Número destino (10 díg. ej. 5512345678)"
                value={vapiPhone}
                onChange={(e) => setVapiPhone(e.target.value)}
              />
              <p className="hint" style={{ fontSize: 11, marginTop: 6, marginBottom: 0 }}>
                {vapiPhonePreview
                  ? `Normalizado → Voz Vapi: ${vapiPhonePreview.e164} · Push CoDi: ${vapiPhonePreview.local10}`
                  : "Ingresa un celular mexicano de 10 dígitos para llamar o enviar."}
              </p>
            </div>
          )}

          {waState.ok && (
            <p className="hint" style={{ color: "var(--ok)", marginTop: 0, marginBottom: 10 }}>{waState.ok}</p>
          )}
          {waState.err && (
            <p className="hint" style={{ color: "var(--danger)", marginTop: 0, marginBottom: 10 }}>{waState.err}</p>
          )}

          {/* Estado de la llamada de voz (en línea, sin pestaña) */}
          {vapiResult.phase !== "idle" && (
            <div className="receipt-box" style={{ marginTop: 0, marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>Llamada Voz IA</div>
                {vapiResult.phase === "dialing" && <span className="badge badge-en_cobro">Marcando…</span>}
                {vapiResult.phase === "in_call" && <span className="badge badge-en_cobro">En llamada</span>}
                {vapiResult.phase === "cobro_enviado" && <span className="badge badge-pagada">Cobro enviado ✓</span>}
                {vapiResult.phase === "dry_run" && <span className="pill">Dry Run</span>}
                {vapiResult.phase === "error" && <span className="badge badge-vencida">Error</span>}
              </div>
              {vapiResult.phase === "in_call" && (
                <p className="hint" style={{ marginBottom: 0, marginTop: 6 }}>
                  En llamada {vapiResult.callId ? `(${vapiResult.callId})` : ""}. Al acordar el pago, el cobro y el calendario aparecen aquí en vivo.
                </p>
              )}
              {vapiResult.phase === "cobro_enviado" && vapiResult.cobroLive && (
                <p className="hint" style={{ color: "var(--ok)", marginBottom: 0, marginTop: 6 }}>
                  Cobro CoDi disparado en la llamada: {mxn(vapiResult.cobroLive.montoCentavos)} · Ref. #{vapiResult.cobroLive.numRef}
                </p>
              )}
              {vapiResult.phase === "dry_run" && vapiResult.msg && (
                <p className="hint" style={{ color: "var(--ok)", marginBottom: 0, marginTop: 6 }}>{vapiResult.msg}</p>
              )}
              {vapiResult.phase === "error" && vapiResult.err && (
                <p className="hint" style={{ color: "var(--danger)", marginBottom: 0, marginTop: 6 }}>{vapiResult.err}</p>
              )}
            </div>
          )}

          {/* Cobrar por CoDi — siempre visible, sin pestaña */}
          <div className="receipt-box" style={{ marginTop: 0 }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Cobrar por CoDi · {mxn(montoACobrar)}</div>
            <div className="tabs" style={{ marginBottom: 8 }}>
              {(
                [
                  { id: "qr", label: "QR CoDi" },
                  { id: "pn", label: "Push CoDi (10 díg.)" },
                  { id: "enlace", label: "Enlace de pago" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`tab ${metodo === m.id ? "tab-active" : ""}`}
                  onClick={() => setMetodo(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {metodo === "pn" && (
              <input
                className="input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="Teléfono celular a 10 dígitos para Push CoDi"
                value={payerPhone}
                onChange={(e) => setPayerPhone(e.target.value)}
                style={{ marginBottom: 8 }}
              />
            )}

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
              <input type="checkbox" checked={usarRfc} onChange={(e) => setUsarRfc(e.target.checked)} />
              <span>Facturar con RFC específico (por defecto timbra a XAXX010101000)</span>
            </label>

            {usarRfc && (
              <div className="form-grid">
                <input className="input" placeholder="RFC" value={rfc.tax_id} onChange={(e) => setRfc((p) => ({ ...p, tax_id: e.target.value }))} />
                <input className="input" placeholder="Razón social" value={rfc.legal_name} onChange={(e) => setRfc((p) => ({ ...p, legal_name: e.target.value }))} />
                <select className="select" value={rfc.tax_system} onChange={(e) => setRfc((p) => ({ ...p, tax_system: e.target.value }))}>
                  {REGIMENES_SAT.map((reg) => (
                    <option key={reg.code} value={reg.code}>{reg.label}</option>
                  ))}
                </select>
                <input className="input" placeholder="CP (5 dígitos)" maxLength={5} value={rfc.zip} onChange={(e) => setRfc((p) => ({ ...p, zip: e.target.value }))} />
              </div>
            )}

            <button
              className="btn"
              type="button"
              disabled={loading}
              style={{ width: "100%", marginTop: 10 }}
              onClick={() => generarCobro()}
            >
              {loading
                ? "Generando cobro CoDi…"
                : `Generar ${metodo === "qr" ? "QR CoDi" : metodo === "pn" ? "Push CoDi" : "Enlace"} por ${mxn(montoACobrar)}`}
            </button>
          </div>

          {/* Simulador Chat IA — acordeón secundario colapsado por defecto */}
          <details className="sim-accordion">
            <summary>Simulador de chat en pantalla (sin teléfono)</summary>
            <div className="chat-box" style={{ marginTop: 10 }}>
              <p className="hint" style={{ marginTop: 0, fontSize: 12 }}>
                Simulador web del agente de WhatsApp (negocia sobre el saldo pendiente de {mxn(saldoCuentaActiva)}).
              </p>
              <div className="chips">
                {[
                  "¿Puedo pagarlo en 2 pagos?",
                  "Si pago hoy ¿hay descuento?",
                  "Pago el total ahora",
                  "Hoy no tengo dinero, llámame en 15 días",
                ].map((preset) => (
                  <button key={preset} type="button" className="chip" disabled={chatLoading} onClick={() => enviarNegociacion(preset)}>
                    {preset}
                  </button>
                ))}
              </div>

              {chatHistory.length > 0 && (
                <div className="chat-log">
                  {chatHistory.map((m, idx) => (
                    <div key={idx} className={`msg ${m.role === "user" ? "msg-user" : "msg-bot"}`}>
                      {m.badge && (
                        <div className="pill" style={{ marginBottom: 4, display: "inline-block" }}>{m.badge}</div>
                      )}
                      <div>{m.text}</div>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="input"
                  placeholder="Escribe como el deudor…"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void enviarNegociacion();
                  }}
                />
                <button
                  className="btn"
                  type="button"
                  disabled={chatLoading || !chatInput.trim()}
                  onClick={() => enviarNegociacion()}
                >
                  {chatLoading ? "…" : "Enviar"}
                </button>
              </div>
            </div>
          </details>

          {error && <p className="hint" style={{ color: "var(--danger)" }}>Error: {error}</p>}

          {/* Cobro CoDi activo (solo si corresponde al monto activo, nunca desfasado) */}
          {cobroActivo && cobroActivo.montoCentavos === montoACobrar && (
            <div className="receipt-box" style={{ textAlign: "center" }}>
              <div className="hint" style={{ marginBottom: 8 }}>
                Cobro CoDi activo por <strong>{mxn(cobroActivo.montoCentavos)}</strong> · Ref. #{cobroActivo.numRef}
              </div>

              {cobroActivo.qrDataUrl && <img src={cobroActivo.qrDataUrl} alt="QR de cobro CoDi" />}

              {cobroActivo.metodo === "pn" && (
                <p className="hint" style={{ color: "var(--ok)" }}>
                  Notificación Push CoDi enviada al banco (folio {cobroActivo.codiId ?? cobroActivo.chargeId}).
                </p>
              )}
              {cobroActivo.smsEnviado && (
                <p className="hint" style={{ color: "var(--ok)" }}>SMS con enlace enviado vía Twilio.</p>
              )}

              {cobroActivo.paymentUrl && (
                <div style={{ marginTop: 10 }}>
                  <div className="pay-link" style={{ marginBottom: 8 }}>{cobroActivo.paymentUrl}</div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                    <Link className="btn btn-sm" href={`/pagar/${cobroActivo.cobroId}`}>
                      <ExternalLinkIcon size={13} />
                      Abrir enlace
                    </Link>
                    <button
                      className="btn btn-secondary btn-sm"
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(cobroActivo.paymentUrl ?? "");
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2000);
                      }}
                    >
                      <CopyIcon size={13} />
                      {copiedLink ? "Copiado ✓" : "Copiar enlace"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="receipt-box" style={{ borderColor: "rgba(52, 211, 153, 0.35)", textAlign: "center" }}>
          <div className="paid">PAGADO ✓</div>
          <p className="hint" style={{ marginBottom: 0 }}>
            Cuenta liquidada al 100%. Todos sus abonos y facturas CFDI 4.0 están abajo.
          </p>
        </div>
      )}

      {/* Historial de abonos pagados y CFDIs (visible en parciales y liquidadas) */}
      <ComprobantesEmitidos
        detalle={detalle}
        verificadoMap={verificadoMap}
        verificarMerkleAbono={verificarMerkleAbono}
      />
    </>
  );
}
