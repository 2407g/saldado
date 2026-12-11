"use client";

/**
 * Columna izquierda minimalista ("Deudores"): búsqueda, alta/OCR y tarjetas con avatar e indicadores.
 */
import { useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { CameraIcon, PlusIcon, SearchIcon, UploadIcon, ZapIcon } from "@/components/Icons";
import { useTicketOcr, type AgendaFormState } from "../_hooks/useTicketOcr";
import NuevoDeudorForm from "./NuevoDeudorForm";
import { mxn, type Cuenta, type PlanResumen } from "./types";

export type { AgendaFormState };
export type AgendaFilter = "todos" | "pendientes" | "pagados";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AgendaDeudores({
  cuentas,
  planesByCuenta,
  activeId,
  setActiveId,
  configured,
  descuentoPctByCuenta,
  searchQuery,
  setSearchQuery,
  showAgendaForm,
  setShowAgendaForm,
  showSheetBox,
  setShowSheetBox,
  agendaForm,
  setAgendaForm,
  agendaStatus,
  registrarDeudor,
  sheetUrl,
  setSheetUrl,
  sheetStatus,
  sincronizarCartera,
  onOpenPiloto,
}: {
  cuentas: Cuenta[];
  planesByCuenta: Record<string, PlanResumen>;
  activeId: string | null;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  configured: boolean;
  descuentoPctByCuenta: Record<string, number>;
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  statusFilter?: AgendaFilter;
  setStatusFilter?: Dispatch<SetStateAction<AgendaFilter>>;
  showAgendaForm: boolean;
  setShowAgendaForm: Dispatch<SetStateAction<boolean>>;
  showSheetBox: boolean;
  setShowSheetBox: Dispatch<SetStateAction<boolean>>;
  agendaForm: AgendaFormState;
  setAgendaForm: Dispatch<SetStateAction<AgendaFormState>>;
  agendaStatus: { loading: boolean; ok?: string; err?: string };
  registrarDeudor: () => void;
  sheetUrl: string;
  setSheetUrl: Dispatch<SetStateAction<string>>;
  sheetStatus: { loading: boolean; msg?: string; err?: string };
  sincronizarCartera: (useDemoSheet: boolean) => void;
  creatingDemo?: boolean;
  crearCuentaDemo?: () => void;
  onOpenPiloto: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { ocrState, setOcrState, remainingOcr, handleTicketFile } = useTicketOcr({
    setShowAgendaForm,
    setShowSheetBox,
    setAgendaForm,
  });

  const filtradas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return cuentas;
    return cuentas.filter(
      (c) => c.cliente_nombre.toLowerCase().includes(q) || c.concepto.toLowerCase().includes(q),
    );
  }, [cuentas, searchQuery]);

  const montoNum = Number(agendaForm.montoPesos);
  const canSaveDeudor =
    !agendaStatus.loading &&
    !ocrState.loading &&
    agendaForm.clienteNombre.trim().length >= 2 &&
    agendaForm.concepto.trim().length >= 2 &&
    Number.isFinite(montoNum) &&
    montoNum >= 0.01;

  return (
    <div className="cc-agenda-card">
      {/* Input de archivo "visually-hidden" (NO display:none): iOS Safari y
          varios webviews Android bloquean `.click()` programático sobre un
          input con display:none, así que el selector no abría en el celular.
          `accept="image/*"` permite también fotos HEIC de iPhone y ofrece la
          cámara; el formato se normaliza a JPEG en el cliente antes de subir. */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
        aria-label="Subir foto de ticket o nota para prellenar deuda"
        onChange={handleTicketFile}
      />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h1 style={{ fontSize: 22, margin: 0, letterSpacing: "-0.02em" }}>Deudores</h1>
        <span className="cc-count-pill">
          <span className="dot dot-on" />
          {cuentas.length} deudores
        </span>
      </div>

      <div className="cc-agenda-actions" style={{ justifyContent: "flex-start" }}>
        <button
          className="btn btn-secondary btn-sm cc-ocr-btn"
          type="button"
          disabled={ocrState.loading}
          onClick={() => fileInputRef.current?.click()}
          title={`Prellenar desde foto de ticket (${remainingOcr}/5 disponibles en esta sesión)`}
        >
          <CameraIcon size={13} />
          {ocrState.loading ? "Leyendo ticket…" : "Crear deuda desde ticket"}
        </button>

        <button
          className="btn btn-secondary btn-sm"
          type="button"
          onClick={() => {
            setShowAgendaForm((v) => !v);
            setShowSheetBox(false);
          }}
        >
          <PlusIcon size={12} />
          Nuevo
        </button>

        <button
          className="btn btn-secondary btn-sm"
          type="button"
          onClick={() => {
            setShowSheetBox((v) => !v);
            setShowAgendaForm(false);
          }}
          title="Importar cartera CSV / Sheet"
        >
          <UploadIcon size={12} />
          Sheet
        </button>

        <button
          className="btn btn-sm"
          type="button"
          onClick={onOpenPiloto}
          title="Cobro CoDi real de $1.00 a tu propio celular, sin llenar este formulario"
        >
          <ZapIcon size={12} />
          Probar con $1.00
        </button>
      </div>

      <div className="cc-search-wrap">
        <SearchIcon size={14} className="cc-search-ico" />
        <input
          className="cc-search-input"
          placeholder="Buscar deudor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Buscar deudor por nombre o concepto"
        />
      </div>

      <NuevoDeudorForm
        showAgendaForm={showAgendaForm}
        showSheetBox={showSheetBox}
        fileInputRef={fileInputRef}
        ocrState={ocrState}
        setOcrState={setOcrState}
        remainingOcr={remainingOcr}
        agendaForm={agendaForm}
        setAgendaForm={setAgendaForm}
        agendaStatus={agendaStatus}
        canSaveDeudor={canSaveDeudor}
        registrarDeudor={registrarDeudor}
        sheetUrl={sheetUrl}
        setSheetUrl={setSheetUrl}
        sheetStatus={sheetStatus}
        sincronizarCartera={sincronizarCartera}
      />

      {!configured && (
        <div className="receipt-box" style={{ marginTop: 0 }}>
          <p className="hint" style={{ margin: 0, fontSize: 12 }}>
            Supabase no está configurado en este entorno.
          </p>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {filtradas.length === 0 ? (
          <p className="hint" style={{ fontSize: 12, margin: "8px 0" }}>
            No hay deudores para esta búsqueda.
          </p>
        ) : (
          filtradas.map((c) => {
            const isActive = c.id === activeId;
            const abonado = Number(c.pagado_centavos ?? 0);
            const saldoRaw = Math.max(0, Number(c.monto_centavos) - abonado);
            const discPct = descuentoPctByCuenta[c.id] ?? 0;
            const saldoEfectivo =
              c.estatus === "pagada" || saldoRaw === 0
                ? 0
                : discPct > 0
                  ? Math.max(100, Math.round(saldoRaw * (1 - discPct)))
                  : saldoRaw;

            const plan = planesByCuenta[c.id];
            const pagosRestantes = plan
              ? Math.max(1, Math.ceil(saldoEfectivo / Math.max(100, plan.montoParcialCentavos)))
              : 0;
            const cuotaTexto =
              saldoEfectivo === 0
                ? "Liquidado"
                : plan && plan.parcialidades > 1
                  ? `${pagosRestantes} ${pagosRestantes === 1 ? "pago restante" : "pagos restantes"} de ${mxn(plan.montoParcialCentavos)}`
                  : "Pago único";

            // timeZone fijo: esta tarjeta se renderiza en SSR (SSR en Vercel
            // usa UTC) y vuelve a renderizarse al hidratar en el navegador
            // del visitante; sin un huso explícito, los dos textos pueden no
            // coincidir y React tira error de hidratación (#418).
            const venceTexto =
              c.vence_el && saldoEfectivo > 0
                ? new Date(`${c.vence_el}T12:00:00`).toLocaleDateString("es-MX", {
                    day: "numeric",
                    month: "short",
                    timeZone: "America/Mexico_City",
                  })
                : null;

            return (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveId(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveId(c.id);
                }}
                className={`cc-debtor-card ${isActive ? "cc-debtor-card-active" : ""}`}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 13, minWidth: 0 }}>
                  <div className="cc-avatar">{getInitials(c.cliente_nombre)}</div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 15,
                        color: "var(--cc-text)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {c.cliente_nombre}
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        color: "var(--cc-muted)",
                        marginTop: 2,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      <strong className="tabular" style={{ color: saldoEfectivo === 0 ? "var(--cc-ok)" : "var(--cc-text)" }}>
                        {mxn(saldoEfectivo)}
                      </strong>
                      {venceTexto ? ` • Vence ${venceTexto}` : " • Liquidado"}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: saldoEfectivo === 0 ? "var(--cc-ok)" : "var(--cc-muted)",
                        marginTop: 2,
                      }}
                    >
                      {cuotaTexto}
                      {abonado > 0 && saldoEfectivo > 0 ? ` · Abonado ${mxn(abonado)}` : ""}
                    </div>
                  </div>
                </div>

                {isActive && (
                  <div style={{ flexShrink: 0 }}>
                    <span className="cc-selected-pill">Seleccionado</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
