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
import { CalendarIcon, EditIcon } from "@/components/Icons";
import FlujoCobroControlesExtra from "./FlujoCobroControlesExtra";
import FlujoCodiActionsRow from "./FlujoCodiActionsRow";
import FlujoStepperHeader from "./FlujoStepperHeader";
import SimuladorChatBox from "./SimuladorChatBox";
import {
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

export default function FlujoCobroPanel({
  activeCuenta,
  activePlan,
  detalle,
  detalleLoading,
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
  const primerNombre = activeCuenta.cliente_nombre.trim().split(/\s+/)[0] || activeCuenta.cliente_nombre;

  const hasPlan = totalCuotasPlan > 1 && cuotaActivaCentavos > 0 && cuotaActivaCentavos < saldoCuentaActiva;
  const isChargingCuota = hasPlan && montoACobrar === cuotaActivaCentavos;
  // El saldo restante se reparte en las cuotas que FALTAN, no en el total
  // del plan: con la cuota 2 de 3 en curso (cuota 1 ya pagada), "$2.00 en 3
  // pagos de $1.00" no reconciliaba (3×$1 = $3, no $2). Son las 2 que faltan.
  const cuotasRestantes = Math.max(1, totalCuotasPlan - cuotaNumeroActual + 1);

  const canContact = Boolean(vapiPhonePreview || activeCuenta.has_phone);

  const assistantGreeting = isPagada
    ? `Hola ${primerNombre}, confirmamos tu pago total de ${mxn(activeCuenta.monto_centavos)}. Tu CFDI 4.0 y recibo Merkle están listos.`
    : hasPlan
      ? `Hola ${primerNombre}, te quedan ${cuotasRestantes} de ${totalCuotasPlan} pagos de ${mxn(cuotaActivaCentavos)} (saldo ${mxn(saldoCuentaActiva)}). ¿Quieres liquidar ${cuotaNumeroActual === 1 ? "tu primera cuota" : `tu cuota ${cuotaNumeroActual}`} de ${mxn(cuotaActivaCentavos)} hoy con CoDi?`
      : `Hola ${primerNombre}, tienes un saldo pendiente de ${mxn(montoACobrar)} por ${activeCuenta.concepto}. ¿Te gustaría liquidarlo ahora con CoDi sin comisiones?`;

  const initialClientReply = `Sí, envíame el QR o enlace para pagar los ${mxn(montoACobrar)}`;

  return (
    <div className="cc-section-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <FlujoStepperHeader
        activeCuenta={activeCuenta}
        detalle={detalle}
        detalleLoading={Boolean(detalleLoading)}
        saldoCuentaActiva={saldoCuentaActiva}
        prontoPagoPct={prontoPagoPct}
        isPagada={isPagada}
        onOpenVerifyModal={onOpenVerifyModal}
      />

      {!isPagada && (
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
          <FlujoCodiActionsRow
            loadingCobro={loadingCobro}
            showPushInput={showPushInput}
            payerPhone={payerPhone}
            onTogglePushInput={() => setShowPushInput((v) => !v)}
            generarCobroMetodo={generarCobroMetodo}
            onOpenQrModal={onOpenQrModal}
            vapiDialing={vapiResult.phase === "dialing"}
            waLoading={waState.loading}
            canContact={canContact}
            onRequirePhone={() => setShowPhoneEdit(true)}
            lanzarVapi={lanzarVapi}
            onEnviarWhatsApp={() => enviarRecordatorioWhatsApp(montoACobrar)}
          />

          <FlujoCobroControlesExtra
            showPushInput={showPushInput}
            payerPhone={payerPhone}
            setPayerPhone={setPayerPhone}
            loadingCobro={loadingCobro}
            generarCobroMetodo={generarCobroMetodo}
            showPhoneEdit={showPhoneEdit}
            vapiPhone={vapiPhone}
            setVapiPhone={setVapiPhone}
            usarRfc={usarRfc}
            rfc={rfc}
            setRfc={setRfc}
            showAgendarForm={showAgendarForm}
            agendarForm={agendarForm}
            setAgendarForm={setAgendarForm}
            agendarStatus={agendarStatus}
            agendarSeguimiento={agendarSeguimiento}
            detalle={detalle}
            cronState={cronState}
            correrCron={correrCron}
            cancelarSeguimiento={cancelarSeguimiento}
            cobroError={cobroError}
            waState={waState}
            vapiResult={vapiResult}
            cobroActivo={cobroActivo}
            onOpenQrModal={onOpenQrModal}
            copiedLink={copiedLink}
            onCopyPaymentUrl={async (url) => {
              await navigator.clipboard.writeText(url);
              setCopiedLink(true);
              setTimeout(() => setCopiedLink(false), 1800);
            }}
          />
        </div>
      )}

      {/* Banda inferior abierta: Simulador de chat sin teléfono */}
      <SimuladorChatBox
        assistantGreeting={assistantGreeting}
        initialClientReply={initialClientReply}
        chatHistory={chatHistory}
        chatLoading={chatLoading}
        isPagada={isPagada}
        chatInput={chatInput}
        setChatInput={setChatInput}
        enviarNegociacion={enviarNegociacion}
      />
    </div>
  );
}
