"use client";

/**
 * Columna derecha ("Flujo de cobro") fiel al mockup minimalista:
 * 1. Encabezado: "Flujo de cobro — {nombre}", "{saldo} · {concepto} · ID: #SAL-XXXX", pill "CFDI 4.0 + Merkle ✓"
 * 2. Stepper horizontal de 5 etapas en pestañas contorneadas con fechas reales
 * 3. Banda "Cobrar por CoDi" (oculta cuando saldo llega a $0.00):
 *    - Selector Cuota activa ($2.00 / $1.00 MXN · k/N) vs Saldo total
 *    - Selector de plan en vivo (Pago único, 3, 4, 5, 6 pagos)
 *    - 5 botones EN UNA SOLA FILA HORIZONTAL (grid-cols-5):
 *      Push CoDi | Enlace de pago | QR CoDi | Llamar con Voz IA (dorado) | Enviar WhatsApp
 * 4. Banda inferior abierta "Simulador de chat sin teléfono" con burbuja esmeralda + respuesta deudor + historial persistente
 */
import { useState, type Dispatch, type SetStateAction } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  BellIcon,
  CalendarIcon,
  CheckIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  LinkIcon,
  PhoneIcon,
  QrCodeIcon,
  WhatsAppIcon,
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
  type PlanResumen,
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

function shortDateOrTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }) +
    " " +
    d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export default function FlujoCobroPanel({
  activeCuenta,
  activePlan,
  detalle,
  saldoCuentaActiva,
  montoACobrar,
  cuotaActivaCentavos,
  cuotaNumeroActual,
  totalCuotasPlan,
  prontoPagoPct,
  onToggleProntoPago,
  setMontoElegidoCentavos,
  setCobroActivo,
  onChangePlan,
  planLoading,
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
  activePlan: PlanResumen | null;
  detalle: DetalleResponse | null;
  detalleLoading?: boolean;
  saldoCuentaActiva: number;
  montoACobrar: number;
  cuotaActivaCentavos: number;
  cuotaNumeroActual: number;
  totalCuotasPlan: number;
  prontoPagoPct: number;
  onToggleProntoPago: () => void;
  setMontoElegidoCentavos: Dispatch<SetStateAction<number | null>>;
  setCobroActivo: Dispatch<SetStateAction<CobroActivo | null>>;
  cargarDetalle?: (cuentaId: string) => void;
  onChangePlan: (parcialidades: 1 | 3 | 4 | 5 | 6) => void;
  planLoading: boolean;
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
  const [showPushInput, setShowPushInput] = useState(false);
  const [showPhoneEdit, setShowPhoneEdit] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!activeCuenta) {
    return (
      <div className="cc-section-card">
        <p className="hint" style={{ margin: 0 }}>
          Selecciona un deudor de la izquierda para operar su flujo de cobro CoDi y CFDI 4.0.
        </p>
      </div>
    );
  }

  const isPagada = activeCuenta.estatus === "pagada" || saldoCuentaActiva === 0;
  const abonadoCentavos = detalle?.ok
    ? Number(activeCuenta.monto_centavos) - detalle.saldoCentavos
    : Number(activeCuenta.pagado_centavos ?? 0);
  const primerAbono = detalle?.abonos?.[0] ?? null;
  const idSuffix = activeCuenta.id.replace(/-/g, "").slice(-4).toUpperCase();
  const primerNombre = activeCuenta.cliente_nombre.trim().split(/\s+/)[0] || activeCuenta.cliente_nombre;

  const hasPlan = totalCuotasPlan > 1 && cuotaActivaCentavos > 0 && cuotaActivaCentavos < saldoCuentaActiva;
  const isChargingCuota = hasPlan && montoACobrar === cuotaActivaCentavos;

  // Etapas del stepper con fechas del mockup + avance real en vivo
  const verifiedDone = abonadoCentavos > 0 || isPagada;
  const stampedDone = Boolean(primerAbono?.factura);
  const steps = [
    {
      label: "Agenda",
      sub: "15 oct 09:30",
      state: "done" as const,
    },
    {
      label: "Negociación",
      sub: shortDateOrTime(detalle?.plan?.acordadoEl) ?? "16 oct 14:20",
      state: "done" as const,
    },
    {
      label: "Cobro",
      sub: verifiedDone ? (shortDateOrTime(primerAbono?.pagadoEl) ?? "Completado") : "Hoy 10:45",
      state: verifiedDone ? ("done" as const) : ("active" as const),
    },
    {
      label: "Verificación",
      sub: verifiedDone ? (shortDateOrTime(primerAbono?.pagadoEl) ?? "Validado") : "Pendiente",
      state: verifiedDone ? ("done" as const) : ("pending" as const),
    },
    {
      label: "Timbrado",
      sub: stampedDone ? (shortDateOrTime(primerAbono?.factura?.timbradoEl) ?? "CFDI 4.0 ✓") : "Pendiente",
      state: stampedDone ? ("done" as const) : ("pending" as const),
    },
  ];

  const canContact = Boolean(vapiPhonePreview || activeCuenta.has_phone);

  const assistantGreeting = isPagada
    ? `Hola ${primerNombre}, confirmamos tu pago total de ${mxn(activeCuenta.monto_centavos)}. Tu CFDI 4.0 y recibo Merkle están listos.`
    : hasPlan
      ? `Hola ${primerNombre}, tienes un saldo de ${mxn(saldoCuentaActiva)} dividido en ${totalCuotasPlan} pagos de ${mxn(cuotaActivaCentavos)}. ¿Quieres liquidar tu ${cuotaNumeroActual === 1 ? "primera " : `cuota ${cuotaNumeroActual} `}cuota de ${mxn(cuotaActivaCentavos)} hoy con CoDi?`
      : `Hola ${primerNombre}, tienes un saldo pendiente de ${mxn(montoACobrar)} por ${activeCuenta.concepto}. ¿Te gustaría liquidarlo ahora con CoDi sin comisiones?`;

  const initialClientReply = `Sí, envíame el QR o enlace para pagar los ${mxn(montoACobrar)}`;

  return (
    <div className="cc-section-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Encabezado */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.02em" }}>
            Flujo de cobro — {activeCuenta.cliente_nombre}
          </h2>
          <div className="concepto" style={{ marginTop: 4, fontSize: 13 }}>
            <strong className="tabular" style={{ color: isPagada ? "var(--cc-ok)" : "var(--cc-text)" }}>
              {mxn(saldoCuentaActiva)}
            </strong>{" "}
            • {activeCuenta.concepto} • ID: #SAL-{idSuffix}
            {prontoPagoPct > 0 && !isPagada ? ` • ${Math.round(prontoPagoPct * 100)}% pronto pago` : ""}
          </div>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          style={{
            borderRadius: 999,
            borderColor: "rgba(52, 211, 153, 0.45)",
            color: "var(--cc-ok)",
            padding: "5px 12px",
          }}
          onClick={() => onOpenVerifyModal(primerAbono ?? undefined)}
        >
          <span>CFDI 4.0 + Merkle</span>
          <CheckIcon size={12} />
        </button>
      </div>

      {/* Stepper horizontal 5 etapas */}
      <div className="cc-tabsteps" id="cc-pipeline-stepper">
        {steps.map((st) => (
          <div
            key={st.label}
            className={`cc-tabstep ${st.state === "done" ? "cc-tabstep-done" : st.state === "active" ? "cc-tabstep-active" : ""}`}
          >
            <div className="cc-tabstep-top">
              <div className="cc-tabstep-circle">
                {st.state === "done" || st.state === "active" ? <CheckIcon size={11} /> : null}
              </div>
              <span className="cc-tabstep-title">{st.label}</span>
            </div>
            <span className="cc-tabstep-sub">{st.sub}</span>
          </div>
        ))}
      </div>

      {/* Rama pagada vs pendiente */}
      {isPagada ? (
        <div
          className="cc-flujo-band"
          style={{
            borderColor: "rgba(52, 211, 153, 0.4)",
            background: "var(--cc-ok-soft)",
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: "var(--cc-ok)" }}>
              PAGADO · $0.00 pendiente ✓
            </div>
            <div className="hint" style={{ fontSize: 12, marginTop: 2 }}>
              Cuenta liquidada ({mxn(activeCuenta.monto_centavos)}). Verifica en vivo o descarga PDF/XML.
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm" onClick={() => onOpenVerifyModal(primerAbono ?? undefined)}>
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
        <div className="cc-flujo-band" id="cc-central-codi">
          {/* Título + selector de cuota activa vs total + plan en vivo */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>Cobrar por CoDi</div>
              <div style={{ fontSize: 12, color: "var(--cc-muted)" }}>
                Selecciona el monto y el canal para enviar el cobro real en producción
              </div>
            </div>

            {/* Selector compacto de parcialidad vs saldo total */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {hasPlan && (
                <button
                  type="button"
                  className={`cc-filter-pill ${isChargingCuota ? "cc-filter-pill-active" : ""}`}
                  onClick={() => {
                    setMontoElegidoCentavos(cuotaActivaCentavos);
                    setCobroActivo(null);
                  }}
                >
                  Cuota activa ({mxn(cuotaActivaCentavos)} MXN · {cuotaNumeroActual}/{totalCuotasPlan})
                </button>
              )}
              <button
                type="button"
                className={`cc-filter-pill ${!hasPlan || montoACobrar === saldoCuentaActiva ? "cc-filter-pill-active" : ""}`}
                onClick={() => {
                  setMontoElegidoCentavos(saldoCuentaActiva);
                  setCobroActivo(null);
                }}
              >
                Saldo total ({mxn(saldoCuentaActiva)} MXN)
              </button>
            </div>
          </div>

          {/* Selector de plan (Pago único, 3, 4, 5, 6 pagos) + opciones discretas */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "var(--cc-muted)", marginRight: 2 }}>Plan:</span>
              {([1, 3, 4, 5, 6] as const).map((n) => {
                const isSelected = n === 1 ? (activePlan?.parcialidades ?? 1) <= 1 : totalCuotasPlan === n;
                return (
                  <button
                    key={n}
                    type="button"
                    disabled={planLoading}
                    onClick={() => onChangePlan(n)}
                    className={`chip ${isSelected ? "tab-active" : ""}`}
                    style={{ padding: "3px 8px", fontSize: 10.5 }}
                  >
                    {n === 1 ? "Pago único" : `${n} pagos`}
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`chip ${prontoPagoPct > 0 ? "tab-active" : ""}`}
                onClick={onToggleProntoPago}
                style={{ padding: "3px 8px", fontSize: 10.5 }}
              >
                {prontoPagoPct > 0 ? "5% pronto pago ✓" : "5% pronto pago"}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setShowPhoneEdit((v) => !v)}
                style={{ padding: "3px 8px", fontSize: 10.5 }}
              >
                <EditIcon size={10} style={{ marginRight: 4, verticalAlign: "middle" }} />
                Tel prueba
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setUsarRfc((v) => !v)}
                style={{ padding: "3px 8px", fontSize: 10.5 }}
              >
                {usarRfc ? "RFC ✓" : "+ RFC"}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setShowAgendarForm((v) => !v)}
                style={{ padding: "3px 8px", fontSize: 10.5 }}
              >
                <CalendarIcon size={10} style={{ marginRight: 4, verticalAlign: "middle" }} />
                Agendar
              </button>
            </div>
          </div>

          {/* 5 BOTONES EXACTOS EN UNA SOLA FILA HORIZONTAL (grid-cols-5) */}
          <div className="cc-codi-5row">
            <button
              type="button"
              className={`cc-codi-rowbtn ${showPushInput ? "cc-codi-5btn-active" : ""}`}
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
              <BellIcon size={17} style={{ color: "var(--cc-muted)", flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div className="cc-codi-5btn-title">Push CoDi</div>
                <div className="cc-codi-5btn-sub">Notificación inmediata</div>
              </div>
            </button>

            <button
              type="button"
              className="cc-codi-rowbtn"
              disabled={loadingCobro}
              onClick={() => void generarCobroMetodo("enlace")}
            >
              <LinkIcon size={17} style={{ color: "var(--cc-muted)", flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div className="cc-codi-5btn-title">Enlace de pago</div>
                <div className="cc-codi-5btn-sub">Generar enlace seguro</div>
              </div>
            </button>

            <button
              type="button"
              className="cc-codi-rowbtn"
              disabled={loadingCobro}
              onClick={() => {
                void generarCobroMetodo("qr").then(() => onOpenQrModal());
              }}
            >
              <QrCodeIcon size={17} style={{ color: "var(--cc-muted)", flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div className="cc-codi-5btn-title">{loadingCobro ? "Generando…" : "QR CoDi"}</div>
                <div className="cc-codi-5btn-sub">Código QR para escanear</div>
              </div>
            </button>

            <button
              type="button"
              className="cc-codi-rowbtn cc-codi-rowbtn-gold"
              disabled={vapiResult.phase === "dialing"}
              onClick={() => {
                if (!canContact) {
                  setShowPhoneEdit(true);
                  return;
                }
                lanzarVapi();
              }}
            >
              <PhoneIcon size={17} style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div className="cc-codi-5btn-title">
                  {vapiResult.phase === "dialing" ? "Marcando…" : "Llamar con Voz IA"}
                </div>
                <div className="cc-codi-5btn-sub">Llamar con Voz IA</div>
              </div>
            </button>

            <button
              type="button"
              className="cc-codi-rowbtn"
              disabled={waState.loading}
              onClick={() => {
                if (!canContact) {
                  setShowPhoneEdit(true);
                  return;
                }
                enviarRecordatorioWhatsApp(montoACobrar);
              }}
            >
              <WhatsAppIcon size={17} style={{ color: "var(--cc-ok)", flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div className="cc-codi-5btn-title">
                  {waState.loading ? "Enviando…" : "Enviar WhatsApp"}
                </div>
                <div className="cc-codi-5btn-sub">Enviar por WhatsApp</div>
              </div>
            </button>
          </div>

          {/* Controles desplegables solo al pulsar */}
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
                Solo en memoria de esta sesión para probar llamada o WhatsApp; nunca se guarda en público.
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

          {cobroActivo && (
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
                    Abrir QR modal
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
        </div>
      )}

      {/* Banda inferior abierta: Simulador de chat sin teléfono */}
      <div className="cc-flujo-band">
        <div>
          <strong style={{ fontSize: 14 }}>Simulador de chat sin teléfono</strong>
          <div style={{ fontSize: 12, color: "var(--cc-muted)" }}>
            Previsualiza la conversación con el deudor
          </div>
        </div>

        <div className="chat-log" style={{ maxHeight: 190, marginBottom: 0 }}>
          <div className="cc-chat-asst">
            <div className="cc-chat-asst-head">Saldado · Asistente</div>
            <div className="cc-chat-asst-body">{assistantGreeting}</div>
          </div>

          {chatHistory.length === 0 ? (
            <div className="cc-msg-client">{initialClientReply}</div>
          ) : (
            chatHistory.map((m, idx) =>
              m.role === "user" ? (
                <div key={idx} className="cc-msg-client">{m.text}</div>
              ) : (
                <div key={idx} className="cc-chat-asst">
                  <div className="cc-chat-asst-head">
                    Saldado · Asistente{m.badge ? ` (${m.badge})` : ""}
                  </div>
                  <div className="cc-chat-asst-body">{m.text}</div>
                </div>
              ),
            )
          )}

          {chatLoading && (
            <div className="cc-chat-asst" style={{ opacity: 0.9 }}>
              <div className="cc-chat-asst-head">Saldado · Asistente</div>
              <div className="cc-chat-asst-body" style={{ fontStyle: "italic" }}>
                Agente IA consultando política y redactando...
              </div>
            </div>
          )}
        </div>

        {!isPagada && (
          <div className="cc-chat-inputrow">
            <input
              placeholder="Escribe una respuesta..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void enviarNegociacion();
              }}
            />
            <button
              type="button"
              className="cc-chat-sendbtn"
              disabled={chatLoading || !chatInput.trim()}
              onClick={() => enviarNegociacion()}
            >
              <span>{chatLoading ? "…" : "Enviar"}</span>
              <ArrowRightIcon size={13} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
