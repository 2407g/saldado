"use client";

/**
 * Columna derecha ("Flujo de cobro"):
 * - Stepper horizontal 5 etapas: Agenda -> Negociación -> Cobro -> Verificación -> Timbrado
 * - Cobrar por CoDi con exactamente 5 botones horizontales:
 *     1) Push CoDi | 2) Enlace de pago | 3) QR CoDi (abre modal) | 4) Llamar con Voz IA (dorado) | 5) Enviar WhatsApp
 * - Cuentas pagadas ocultan botones de cobro y ofrecen "Verificar en vivo", "Ver PDF" y "Ver XML"
 * - Simulador de chat sin teléfono abierto abajo (historial persistente por cuenta + indicador de escribiendo)
 */
import { useState, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  CalendarIcon,
  CheckIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  MessageIcon,
  PhoneIcon,
  QrCodeIcon,
  RefreshIcon,
  WalletIcon,
} from "@/components/Icons";
import {
  REGIMENES_SAT,
  mxn,
  type AbonoDetalle,
  type ChatItem,
  type CobroActivo,
  type CronReport,
  type Cuenta,
  type DetalleResponse,
} from "./types";

interface RfcState {
  tax_id: string;
  legal_name: string;
  tax_system: string;
  zip: string;
}

interface AgendarFormState {
  dias: string;
  canal: "voz" | "whatsapp";
  motivo: string;
}

interface VapiResultState {
  phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
  callId?: string | null;
  mode?: string;
  msg?: string;
  script?: string;
  err?: string;
  cobroLive?: {
    cobroId: string;
    metodo: string;
    montoCentavos: number;
    numRef: string;
    paymentUrl: string | null;
  };
}

const ETAPAS = ["Agenda", "Negociación", "Cobro", "Verificación", "Timbrado"] as const;

export default function FlujoCobroPanel({
  activeCuenta,
  detalle,
  detalleLoading,
  saldoCuentaActiva,
  montoACobrar,
  prontoPagoPct,
  onToggleProntoPago,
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
  generarCobroMetodo,
  loadingCobro,
  cobroError,
  cobroActivo,
  onOpenQrModal,
  onOpenVerifyModal,
  payerPhone,
  setPayerPhone,
  usarRfc,
  setUsarRfc,
  rfc,
  setRfc,
  vapiPhone,
  setVapiPhone,
  vapiPhonePreview,
  vapiResult,
  lanzarVapi,
  waState,
  enviarRecordatorioWhatsApp,
  chatInput,
  setChatInput,
  chatHistory,
  chatLoading,
  enviarNegociacion,
}: {
  activeCuenta: Cuenta | null;
  detalle: DetalleResponse | null;
  detalleLoading: boolean;
  saldoCuentaActiva: number;
  montoACobrar: number;
  prontoPagoPct: number;
  onToggleProntoPago: () => void;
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
  generarCobroMetodo: (metodo: "qr" | "pn" | "enlace", montoOverride?: number) => Promise<void>;
  loadingCobro: boolean;
  cobroError: string | null;
  cobroActivo: CobroActivo | null;
  onOpenQrModal: () => void;
  onOpenVerifyModal: (abono?: AbonoDetalle) => void;
  payerPhone: string;
  setPayerPhone: Dispatch<SetStateAction<string>>;
  usarRfc: boolean;
  setUsarRfc: Dispatch<SetStateAction<boolean>>;
  rfc: RfcState;
  setRfc: Dispatch<SetStateAction<RfcState>>;
  vapiPhone: string;
  setVapiPhone: Dispatch<SetStateAction<string>>;
  vapiPhonePreview: { e164: string; local10: string } | null;
  vapiResult: VapiResultState;
  lanzarVapi: () => void;
  waState: { loading: boolean; ok?: string; err?: string };
  enviarRecordatorioWhatsApp: (montoOverride?: number, nota?: string) => void;
  chatInput: string;
  setChatInput: Dispatch<SetStateAction<string>>;
  chatHistory: ChatItem[];
  chatLoading: boolean;
  enviarNegociacion: (textoOverride?: string) => void;
}) {
  const [refreshedAt, setRefreshedAt] = useState(false);
  const [showPushInput, setShowPushInput] = useState(false);
  const [showPhoneEdit, setShowPhoneEdit] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!activeCuenta) {
    return (
      <div className="cc-section-card">
        <p className="hint" style={{ margin: 0 }}>
          Selecciona un deudor de la izquierda para operar su flujo de cobro y verificación.
        </p>
      </div>
    );
  }

  const isPagada = activeCuenta.estatus === "pagada" || saldoCuentaActiva === 0;
  const abonadoCentavos = detalle?.ok
    ? Number(activeCuenta.monto_centavos) - detalle.saldoCentavos
    : Number(activeCuenta.pagado_centavos ?? 0);
  const primerAbono = detalle?.abonos?.[0] ?? null;

  // Etapa del flujo: 0 Agenda -> 1 Negociación -> 2 Cobro -> 3 Verificación -> 4 Timbrado
  let currentStep = 0;
  if (isPagada) {
    currentStep = primerAbono?.factura ? 4 : 3;
  } else if (cobroActivo || activeCuenta.estatus === "en_cobro" || vapiResult.phase === "cobro_enviado") {
    currentStep = 2;
  } else if (
    detalle?.plan ||
    abonadoCentavos > 0 ||
    prontoPagoPct > 0 ||
    chatHistory.length > 0 ||
    vapiResult.phase === "in_call" ||
    vapiResult.phase === "dialing"
  ) {
    currentStep = 1;
  }

  const canContact = Boolean(vapiPhonePreview || activeCuenta.has_phone);
  const maskedPhone = vapiPhonePreview
    ? `••• ••• ${vapiPhonePreview.local10.slice(-4)}`
    : activeCuenta.cliente_tel ?? null;

  return (
    <div className="cc-section-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Encabezado limpio estilo mockup */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19 }}>Flujo de cobro — {activeCuenta.cliente_nombre}</h2>
          <div className="concepto" style={{ marginTop: 3 }}>
            <strong className="tabular" style={{ color: isPagada ? "var(--cc-ok)" : "var(--cc-gold)" }}>
              {isPagada ? mxn(0) : mxn(montoACobrar)}
            </strong>{" "}
            · {activeCuenta.concepto}
            {maskedPhone ? ` · Tel ${maskedPhone}` : ""}
            {prontoPagoPct > 0 && !isPagada ? ` · ${Math.round(prontoPagoPct * 100)}% pronto pago` : ""}
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {primerAbono ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ borderColor: "rgba(52, 211, 153, 0.45)", color: "var(--cc-ok)" }}
              onClick={() => onOpenVerifyModal(primerAbono)}
            >
              <CheckIcon size={12} />
              CFDI 4.0 + Merkle ✓
            </button>
          ) : (
            <span className="pill">CFDI 4.0 + Merkle</span>
          )}

          <button
            className="btn btn-secondary btn-sm"
            type="button"
            disabled={detalleLoading}
            onClick={() => {
              cargarDetalle(activeCuenta.id);
              setRefreshedAt(true);
              setTimeout(() => setRefreshedAt(false), 2200);
            }}
          >
            <RefreshIcon size={12} />
            {detalleLoading ? "Cargando…" : refreshedAt ? "Actualizado ✓" : "Actualizar"}
          </button>
        </div>
      </div>

      {/* Stepper horizontal 5 pasos */}
      <div className="cc-stepper-track" id="cc-pipeline-stepper" style={{ marginTop: 0 }}>
        {ETAPAS.map((label, idx) => {
          const done = idx < currentStep || (idx === 4 && currentStep === 4);
          const current = idx === currentStep && currentStep < 4;
          return (
            <div key={label} className={`cc-step ${done ? "cc-step-done" : current ? "cc-step-current" : ""}`}>
              <div className="cc-step-dot">{done ? <CheckIcon size={11} /> : idx + 1}</div>
              <span className="cc-step-label">{label}</span>
              <span className="cc-step-sub" style={{ color: done ? "var(--cc-ok)" : undefined }}>
                {done ? "Completado" : current ? "En curso" : "Pendiente"}
              </span>
            </div>
          );
        })}
      </div>

      {/* Calendario / parcialidades si existen */}
      {detalle && detalle.calendario.length > 0 && (
        <div className="receipt-box" style={{ marginTop: 0, padding: "10px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <strong style={{ fontSize: 12.5 }}>
              Plan de pagos acordado ({detalle.plan?.parcialidades} cuotas {detalle.frecuenciaTexto ?? "quincenales"})
            </strong>
            <span className="tabular" style={{ fontSize: 11.5, color: "var(--cc-muted)" }}>
              Abonado {mxn(abonadoCentavos)} de {mxn(activeCuenta.monto_centavos)}
            </span>
          </div>
          <div className="installment-list" style={{ marginTop: 0 }}>
            {detalle.calendario.map((cuota) => (
              <div
                key={cuota.numero}
                className={`installment-row ${cuota.pagada ? "installment-paid" : "installment-pending"}`}
              >
                <div>
                  <span style={{ fontWeight: 600 }}>Cuota {cuota.numero}</span> ·{" "}
                  <span style={{ color: "var(--cc-muted)" }}>{cuota.esHoy ? "Hoy" : cuota.fechaTexto}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong className="tabular">{mxn(cuota.pagada ? cuota.montoCentavos : cuota.pendienteCentavos)}</strong>
                  {cuota.pagada ? (
                    <span className="badge badge-pagada">Pagada</span>
                  ) : (
                    !isPagada && (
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

      {/* Rama pagada vs pendiente */}
      {isPagada ? (
        <div
          className="receipt-box"
          style={{
            marginTop: 0,
            borderColor: "rgba(52, 211, 153, 0.4)",
            background: "var(--cc-ok-soft)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 800, fontSize: 18, color: "var(--cc-ok)" }}>
              PAGADO · $0.00 pendiente ✓
            </div>
            <div className="hint" style={{ fontSize: 12, marginTop: 3 }}>
              Cuenta liquidada ({mxn(activeCuenta.monto_centavos)}). Verifica en 1 clic sin captcha o descarga PDF/XML.
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onOpenVerifyModal(primerAbono ?? undefined)}
            >
              <CheckIcon size={13} />
              Verificar en vivo
            </button>
            {primerAbono?.factura && (
              <>
                <a className="btn btn-secondary btn-sm" href={primerAbono.factura.pdfUrl} target="_blank" rel="noreferrer">
                  Ver PDF
                </a>
                <a className="btn btn-secondary btn-sm" href={primerAbono.factura.xmlUrl} target="_blank" rel="noreferrer">
                  Ver XML
                </a>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Barra compacta de monto activo + 5% pronto pago + RFC / Agendar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div>
              <strong style={{ fontSize: 13.5 }}>Cobrar por CoDi</strong>
              <div style={{ fontSize: 11.5, color: "var(--cc-muted)" }}>
                Monto activo: <strong style={{ color: "var(--cc-gold)" }}>{mxn(montoACobrar)} MXN</strong>
                {montoACobrar !== saldoCuentaActiva && prontoPagoPct === 0 && (
                  <button
                    type="button"
                    className="chip"
                    style={{ marginLeft: 8, padding: "2px 8px", fontSize: 10.5 }}
                    onClick={() => setMontoElegidoCentavos(saldoCuentaActiva)}
                  >
                    Cobrar total ({mxn(saldoCuentaActiva)})
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`chip ${prontoPagoPct > 0 ? "tab-active" : ""}`}
                onClick={onToggleProntoPago}
              >
                {prontoPagoPct > 0 ? "5% pronto pago ✓" : "Aplicar 5% pronto pago"}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setShowPhoneEdit((v) => !v)}
              >
                <EditIcon size={11} style={{ marginRight: 4, verticalAlign: "middle" }} />
                {showPhoneEdit ? "Ocultar tel" : "Tel prueba"}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setUsarRfc((v) => !v)}
              >
                {usarRfc ? "RFC ✓" : "+ RFC"}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setShowAgendarForm((v) => !v)}
              >
                <CalendarIcon size={11} style={{ marginRight: 4, verticalAlign: "middle" }} />
                Agendar
              </button>
            </div>
          </div>

          {/* EXACTAMENTE 5 BOTONES HORIZONTALES */}
          <div className="cc-codi-5grid" id="cc-central-codi">
            <button
              type="button"
              className={`cc-codi-5btn ${showPushInput ? "cc-codi-5btn-active" : ""}`}
              disabled={loadingCobro}
              onClick={() => {
                const digits = payerPhone.replace(/\D/g, "");
                if (/^\d{10}$/.test(digits)) {
                  void generarCobroMetodo("pn");
                } else {
                  setShowPushInput((v) => !v);
                }
              }}
            >
              <WalletIcon size={15} style={{ color: "var(--cc-gold)" }} />
              <span className="cc-codi-5btn-title">Push CoDi</span>
              <span className="cc-codi-5btn-sub">Notificación inmediata</span>
            </button>

            <button
              type="button"
              className="cc-codi-5btn"
              disabled={loadingCobro}
              onClick={() => void generarCobroMetodo("enlace")}
            >
              <ExternalLinkIcon size={15} style={{ color: "var(--cc-gold)" }} />
              <span className="cc-codi-5btn-title">Enlace de pago</span>
              <span className="cc-codi-5btn-sub">Generar enlace seguro</span>
            </button>

            <button
              type="button"
              className="cc-codi-5btn"
              disabled={loadingCobro}
              onClick={() => {
                void generarCobroMetodo("qr").then(() => onOpenQrModal());
              }}
            >
              <QrCodeIcon size={15} style={{ color: "var(--cc-gold)" }} />
              <span className="cc-codi-5btn-title">{loadingCobro ? "Generando…" : "QR CoDi"}</span>
              <span className="cc-codi-5btn-sub">Código QR en vivo</span>
            </button>

            <button
              type="button"
              className="cc-codi-5btn cc-codi-5btn-gold"
              disabled={vapiResult.phase === "dialing"}
              onClick={() => {
                if (!canContact) {
                  setShowPhoneEdit(true);
                  return;
                }
                lanzarVapi();
              }}
            >
              <PhoneIcon size={15} />
              <span className="cc-codi-5btn-title">
                {vapiResult.phase === "dialing" ? "Marcando…" : "Llamar con Voz IA"}
              </span>
              <span className="cc-codi-5btn-sub">Agente de voz real</span>
            </button>

            <button
              type="button"
              className="cc-codi-5btn"
              disabled={waState.loading}
              onClick={() => {
                if (!canContact) {
                  setShowPhoneEdit(true);
                  return;
                }
                enviarRecordatorioWhatsApp(montoACobrar);
              }}
            >
              <MessageIcon size={15} style={{ color: "var(--cc-ok)" }} />
              <span className="cc-codi-5btn-title">
                {waState.loading ? "Enviando…" : "Enviar WhatsApp"}
              </span>
              <span className="cc-codi-5btn-sub">WhatsApp / SMS CoDi</span>
            </button>
          </div>

          {/* Inputs condicionales compactos */}
          {showPushInput && (
            <div className="receipt-box" style={{ marginTop: 0, padding: 10, display: "flex", gap: 8, alignItems: "center" }}>
              <input
                className="input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="Celular 10 dígitos para Push CoDi"
                value={payerPhone}
                onChange={(e) => setPayerPhone(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={loadingCobro || payerPhone.replace(/\D/g, "").length !== 10}
                onClick={() => void generarCobroMetodo("pn")}
              >
                Enviar Push
              </button>
            </div>
          )}

          {showPhoneEdit && (
            <div className="receipt-box" style={{ marginTop: 0, padding: 10 }}>
              <input
                className="input"
                type="tel"
                placeholder="Celular de prueba (10 dígitos MX para Voz IA / WhatsApp)"
                value={vapiPhone}
                onChange={(e) => setVapiPhone(e.target.value)}
              />
              <div style={{ fontSize: 10.5, color: "var(--cc-muted)", marginTop: 4 }}>
                Solo se usa en memoria para probar llamada o WhatsApp; nunca se guarda en público.
              </div>
            </div>
          )}

          {usarRfc && (
            <div className="form-grid" style={{ marginTop: 0 }}>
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

          {showAgendarForm && (
            <div className="receipt-box" style={{ marginTop: 0, padding: 11 }}>
              <div className="form-grid" style={{ marginTop: 0 }}>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={90}
                  value={agendarForm.dias}
                  onChange={(e) => setAgendarForm((p) => ({ ...p, dias: e.target.value }))}
                  placeholder="Días (1–90)"
                />
                <select
                  className="select"
                  value={agendarForm.canal}
                  onChange={(e) => setAgendarForm((p) => ({ ...p, canal: e.target.value as "voz" | "whatsapp" }))}
                >
                  <option value="voz">Llamada Voz IA (Vapi)</option>
                  <option value="whatsapp">WhatsApp / SMS</option>
                </select>
                <input
                  className="input"
                  style={{ gridColumn: "1 / -1" }}
                  value={agendarForm.motivo}
                  onChange={(e) => setAgendarForm((p) => ({ ...p, motivo: e.target.value }))}
                  placeholder="Motivo del seguimiento"
                />
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                <button type="button" className="btn btn-sm" disabled={agendarStatus.loading} onClick={agendarSeguimiento}>
                  {agendarStatus.loading ? "Agendando…" : "Guardar cita"}
                </button>
                {agendarStatus.ok && <span style={{ fontSize: 11.5, color: "var(--cc-ok)" }}>{agendarStatus.ok}</span>}
                {agendarStatus.err && <span style={{ fontSize: 11.5, color: "var(--cc-danger)" }}>{agendarStatus.err}</span>}
              </div>
            </div>
          )}

          {detalle?.seguimientos && detalle.seguimientos.length > 0 && (
            <div className="receipt-box" style={{ marginTop: 0, padding: 10 }}>
              <strong style={{ fontSize: 12 }}>Seguimientos programados</strong>
              <div className="installment-list" style={{ marginTop: 6 }}>
                {detalle.seguimientos.slice(0, 3).map((s) => (
                  <div key={s.id} className="installment-row">
                    <span style={{ fontSize: 11.5 }}>
                      {s.fechaTexto} · {s.canal === "voz" ? "Voz IA" : "WhatsApp"} — {s.motivo ?? "Cita"}
                    </span>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <span className="badge badge-vigente">{s.estatus}</span>
                      {s.estatus === "pendiente" && (
                        <>
                          <button type="button" className="btn btn-sm" disabled={cronState.loading} onClick={() => correrCron(false, s.id)}>
                            Ejecutar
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
            </div>
          )}

          {/* Feedback de cobro / enlace / Push / Vapi / WhatsApp */}
          {cobroError && <p className="hint" style={{ color: "var(--cc-danger)", margin: 0 }}>{cobroError}</p>}
          {waState.ok && <p className="hint" style={{ color: "var(--cc-ok)", margin: 0, fontSize: 12 }}>{waState.ok}</p>}
          {waState.err && <p className="hint" style={{ color: "var(--cc-danger)", margin: 0, fontSize: 12 }}>{waState.err}</p>}

          {vapiResult.phase !== "idle" && (
            <div className="receipt-box" style={{ marginTop: 0, padding: "9px 12px" }}>
              <strong style={{ fontSize: 12 }}>Voz IA: </strong>
              <span style={{ fontSize: 12, color: vapiResult.phase === "error" ? "var(--cc-danger)" : "var(--cc-ok)" }}>
                {vapiResult.phase === "dialing"
                  ? "Marcando al cliente…"
                  : vapiResult.phase === "in_call"
                    ? `En llamada (${vapiResult.callId ?? "en curso"})`
                    : vapiResult.phase === "cobro_enviado"
                      ? `Cobro CoDi disparado en llamada (#${vapiResult.cobroLive?.numRef ?? ""})`
                      : vapiResult.msg ?? vapiResult.err}
              </span>
            </div>
          )}

          {cobroActivo && cobroActivo.montoCentavos === montoACobrar && (
            <div className="receipt-box" style={{ marginTop: 0, padding: "10px 13px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div>
                <strong style={{ fontSize: 12.5 }}>
                  Cobro {cobroActivo.metodo === "pn" ? "Push CoDi" : cobroActivo.metodo === "qr" ? "QR CoDi" : "Enlace"} activo: {mxn(cobroActivo.montoCentavos)}
                </strong>
                <div style={{ fontSize: 11, color: "var(--cc-muted)", fontFamily: "var(--font-mono)" }}>
                  Ref #{cobroActivo.numRef}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {cobroActivo.qrDataUrl && (
                  <button type="button" className="btn btn-sm" onClick={onOpenQrModal}>
                    <QrCodeIcon size={12} />
                    Ver QR modal
                  </button>
                )}
                {cobroActivo.paymentUrl && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        await navigator.clipboard.writeText(cobroActivo.paymentUrl ?? "");
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 1800);
                      }}
                    >
                      <CopyIcon size={12} />
                      {copiedLink ? "Copiado ✓" : "Copiar enlace"}
                    </button>
                    <Link className="btn btn-secondary btn-sm" href={`/pagar/${cobroActivo.cobroId}`}>
                      <ExternalLinkIcon size={12} />
                      Abrir
                    </Link>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Abonos previos en cuentas parciales */}
          {detalle && detalle.abonos.length > 0 && (
            <div className="receipt-box" style={{ marginTop: 0, padding: "10px 13px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 12.5 }}>Abonos liquidados ({detalle.abonos.length})</strong>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenVerifyModal(detalle.abonos[0])}>
                    <CheckIcon size={12} />
                    Verificar en vivo
                  </button>
                  {detalle.abonos[0]?.factura && (
                    <>
                      <a className="btn btn-secondary btn-sm" href={detalle.abonos[0].factura.pdfUrl} target="_blank" rel="noreferrer">
                        Ver PDF
                      </a>
                      <a className="btn btn-secondary btn-sm" href={detalle.abonos[0].factura.xmlUrl} target="_blank" rel="noreferrer">
                        Ver XML
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Simulador de chat sin teléfono (abierto debajo, estilo mockup) */}
      <div className="cc-chat-open">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>Simulador de chat sin teléfono</strong>
            <div style={{ fontSize: 11.5, color: "var(--cc-muted)" }}>
              Previsualiza la conversación con el deudor (historial guardado por cuenta)
            </div>
          </div>
          {!isPagada && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {["Si pago hoy ¿hay descuento?", "¿Puedo pagarlo en 2 pagos?"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="chip"
                  disabled={chatLoading}
                  onClick={() => enviarNegociacion(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="chat-log" style={{ maxHeight: 210, marginBottom: 0 }}>
          <div className="cc-msg-assistant">
            <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.85, marginBottom: 3 }}>
              Saldado · Asistente
            </div>
            <div>
              {isPagada
                ? `Hola ${activeCuenta.cliente_nombre}, confirmamos tu pago de ${mxn(activeCuenta.monto_centavos)}. Tu CFDI 4.0 y recibo Merkle están listos.`
                : `Hola ${activeCuenta.cliente_nombre}, tienes un saldo pendiente de ${mxn(montoACobrar)} por ${activeCuenta.concepto}. ¿Te gustaría liquidarlo ahora con CoDi sin comisiones?`}
            </div>
          </div>

          {chatHistory.map((m, idx) => (
            <div key={idx} className={m.role === "user" ? "cc-msg-client" : "cc-msg-assistant"}>
              {m.badge && (
                <div className="pill" style={{ marginBottom: 4, display: "inline-block", fontSize: 9.5 }}>
                  {m.badge}
                </div>
              )}
              <div>{m.text}</div>
            </div>
          ))}

          {chatLoading && (
            <div className="cc-msg-assistant" style={{ fontStyle: "italic", opacity: 0.85 }}>
              Agente IA consultando política y redactando…
            </div>
          )}
        </div>

        {!isPagada && (
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              placeholder="Escribe una respuesta como el deudor…"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void enviarNegociacion();
              }}
            />
            <button
              className="btn btn-sm"
              type="button"
              disabled={chatLoading || !chatInput.trim()}
              onClick={() => enviarNegociacion()}
              style={{ whiteSpace: "nowrap" }}
            >
              {chatLoading ? "…" : "Enviar"}
              <ArrowRightIcon size={13} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
