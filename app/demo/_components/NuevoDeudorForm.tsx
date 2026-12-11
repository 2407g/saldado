"use client";

/**
 * Formulario colapsable de alta de deudor con prellenado asistido OCR e importación Google Sheet.
 */
import type { Dispatch, RefObject, SetStateAction } from "react";
import { CameraIcon } from "@/components/Icons";
import { MAX_OCR_PER_SESSION, type AgendaFormState, type OcrAssistState } from "../_hooks/useTicketOcr";

interface Props {
  showAgendaForm: boolean;
  showSheetBox: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  ocrState: OcrAssistState;
  setOcrState: Dispatch<SetStateAction<OcrAssistState>>;
  remainingOcr: number;
  agendaForm: AgendaFormState;
  setAgendaForm: Dispatch<SetStateAction<AgendaFormState>>;
  agendaStatus: { loading: boolean; ok?: string; err?: string };
  canSaveDeudor: boolean;
  registrarDeudor: () => void;
  sheetUrl: string;
  setSheetUrl: Dispatch<SetStateAction<string>>;
  sheetStatus: { loading: boolean; msg?: string; err?: string };
  sincronizarCartera: (useDemoSheet: boolean) => void;
}

export default function NuevoDeudorForm({
  showAgendaForm,
  showSheetBox,
  fileInputRef,
  ocrState,
  setOcrState,
  remainingOcr,
  agendaForm,
  setAgendaForm,
  agendaStatus,
  canSaveDeudor,
  registrarDeudor,
  sheetUrl,
  setSheetUrl,
  sheetStatus,
  sincronizarCartera,
}: Props) {
  const montoNum = Number(agendaForm.montoPesos);
  const faltantes: string[] = [];
  if (agendaForm.clienteNombre.trim().length < 2) faltantes.push("nombre");
  if (agendaForm.concepto.trim().length < 2) faltantes.push("concepto");
  if (!Number.isFinite(montoNum) || montoNum < 0.01) faltantes.push("monto válido");

  return (
    <>
      {showAgendaForm && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 8 }}>
            <strong style={{ fontSize: 12.5 }}>
              {ocrState.fromOcr ? "Revisar deuda desde ticket" : "Registrar deudor"}
            </strong>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ fontSize: 10, color: "var(--cc-muted)", fontFamily: "var(--font-mono)" }}>
                OCR {remainingOcr}/{MAX_OCR_PER_SESSION}
              </span>
              <button
                className="btn btn-secondary btn-sm cc-ocr-btn"
                type="button"
                disabled={ocrState.loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <CameraIcon size={12} />
                {ocrState.loading ? "Leyendo…" : ocrState.fromOcr ? "Otro ticket" : "Desde ticket"}
              </button>
            </div>
          </div>

          {ocrState.loading && (
            <div className="cc-ocr-banner cc-ocr-banner-loading" role="status">
              <strong>Analizando ticket con Visión IA...</strong>
              <span style={{ color: "var(--cc-muted)" }}>
                Extrayendo comercio, monto exacto al centavo, fecha y folio de {ocrState.fileName ?? "tu foto"}. Jamás se guarda sin tu confirmación.
              </span>
            </div>
          )}

          {!ocrState.loading && ocrState.fromOcr && (
            <div className="cc-ocr-banner cc-ocr-banner-ok" role="status">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <strong style={{ color: "var(--cc-ok)" }}>Ticket leído · Revisa y confirma antes de guardar</strong>
                {ocrState.segundaPasada && <span className="cc-ocr-chip">2 pasadas ✓</span>}
              </div>
              <div className="cc-ocr-chips">
                <span className="cc-ocr-chip">General: {ocrState.confianzaGeneral ?? 0}%</span>
                <span className="cc-ocr-chip">Monto: {ocrState.confianzaMonto ?? 0}%</span>
                <span className="cc-ocr-chip">Referencia: {ocrState.confianzaReferencia ?? 0}%</span>
                {ocrState.rfc && <span className="cc-ocr-chip">RFC: {ocrState.rfc}</span>}
              </div>
              {ocrState.desglosaImpuestos && typeof ocrState.calculado === "number" && (
                <div style={{ fontSize: 10.5, color: "var(--cc-muted)", marginTop: 2 }}>
                  Desglose: Sub ${ocrState.subtotal?.toFixed(2)} + IVA ${ocrState.iva?.toFixed(2)}
                  {ocrState.descuento ? ` − Desc $${ocrState.descuento.toFixed(2)}` : ""} = ${ocrState.calculado.toFixed(2)}
                </div>
              )}
            </div>
          )}

          {!ocrState.loading && ocrState.warn && (
            <div className="cc-ocr-banner cc-ocr-banner-warn" role="alert">
              <strong>Revisión manual requerida</strong>
              <span>{ocrState.warn}</span>
            </div>
          )}

          <div className="form-grid" style={{ marginTop: 0 }}>
            <input
              className="input"
              placeholder="Nombre / comercio"
              value={agendaForm.clienteNombre}
              onChange={(e) => setAgendaForm((p) => ({ ...p, clienteNombre: e.target.value }))}
            />
            <input
              className="input"
              type="tel"
              placeholder="Celular MX (10 dígitos, opcional)"
              value={agendaForm.telefono}
              onChange={(e) => setAgendaForm((p) => ({ ...p, telefono: e.target.value }))}
            />
            <input
              className="input"
              placeholder="Concepto"
              value={agendaForm.concepto}
              onChange={(e) => setAgendaForm((p) => ({ ...p, concepto: e.target.value }))}
            />

            <div style={{ display: "flex", flexDirection: "column" }}>
              <input
                className={`input ${ocrState.alertaReferencia ? "cc-input-amber" : ""}`}
                placeholder="No. ticket / referencia"
                value={agendaForm.referencia ?? ""}
                onChange={(e) =>
                  setAgendaForm((p) => ({
                    ...p,
                    referencia: e.target.value.replace(/[^a-zA-Z0-9]/g, ""),
                  }))
                }
              />
              {ocrState.fromOcr && ocrState.alertaReferencia && <span className="cc-amber-hint">revisa este dato</span>}
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              <input
                className={`input ${ocrState.alertaMatematica || ocrState.totalEnDisputa ? "cc-input-amber" : ""}`}
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Monto MXN"
                value={agendaForm.montoPesos}
                onChange={(e) => setAgendaForm((p) => ({ ...p, montoPesos: e.target.value }))}
              />
              {ocrState.fromOcr && ocrState.alertaMatematica && (
                <span className="cc-amber-hint">Desglose no cuadra · revisa el total</span>
              )}
              {ocrState.fromOcr && !ocrState.alertaMatematica && ocrState.totalEnDisputa && (
                <span className="cc-amber-hint">Total en disputa · revisa el monto en la foto</span>
              )}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <input
                className="input"
                type="date"
                aria-label="Fecha de vencimiento"
                value={agendaForm.venceEl ?? ""}
                onChange={(e) => setAgendaForm((p) => ({ ...p, venceEl: e.target.value }))}
              />
              <span className="hint" style={{ fontSize: 10 }}>
                {agendaForm.venceEl ? "Fecha de vencimiento" : "Vacío = vencida desde ayer (default)"}
              </span>
            </div>
          </div>

          {ocrState.fromOcr && Number.isFinite(montoNum) && montoNum >= 2 && (
            <div style={{ fontSize: 10.5, color: "var(--cc-ok)", marginTop: 6 }}>
              Sugerencia: tras guardar podrás dividir en cuotas CoDi reales (p. ej. pagos de $2.00 o $1.00 MXN).
            </div>
          )}

          <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button
              className="btn btn-sm"
              type="button"
              disabled={!canSaveDeudor}
              onClick={() => {
                setOcrState({ loading: false, fromOcr: false });
                registrarDeudor();
              }}
            >
              {agendaStatus.loading ? "Guardando…" : ocrState.fromOcr ? "Confirmar y guardar deuda" : "Guardar"}
            </button>
            {(ocrState.fromOcr || ocrState.warn) && (
              <button
                className="btn btn-secondary btn-sm"
                type="button"
                onClick={() => {
                  setOcrState({ loading: false, fromOcr: false });
                  setAgendaForm({
                    clienteNombre: "",
                    telefono: "",
                    concepto: "",
                    referencia: "",
                    montoPesos: "",
                    venceEl: "",
                  });
                }}
              >
                Limpiar
              </button>
            )}
            {!canSaveDeudor && !agendaStatus.loading && (
              <span className="hint" style={{ fontSize: 11 }}>Falta: {faltantes.join(", ")}</span>
            )}
            {agendaStatus.err && <span style={{ fontSize: 11, color: "var(--cc-danger)" }}>{agendaStatus.err}</span>}
          </div>
          {agendaStatus.ok && (
            <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, marginTop: 6, marginBottom: 0 }}>
              {agendaStatus.ok}
            </p>
          )}
        </div>
      )}

      {showSheetBox && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 11 }}>
          <div style={{ fontSize: 11.5, color: "var(--cc-muted)", marginBottom: 6 }}>
            Importa cartera desde un Google Sheet público (CSV):
          </div>
          <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            <input
              className="input"
              placeholder="https://docs.google.com/spreadsheets/d/..."
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
            />
            <button
              className="btn btn-sm"
              type="button"
              disabled={sheetStatus.loading || !sheetUrl.trim()}
              onClick={() => sincronizarCartera(false)}
            >
              Importar
            </button>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            disabled={sheetStatus.loading}
            onClick={() => sincronizarCartera(true)}
          >
            {sheetStatus.loading ? "Sincronizando…" : "Sincronizar Sheet Demo"}
          </button>
          {sheetStatus.msg && (
            <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, marginBottom: 0, marginTop: 6 }}>
              {sheetStatus.msg}
            </p>
          )}
          {sheetStatus.err && (
            <p className="hint" style={{ color: "var(--cc-danger)", fontSize: 11.5, marginBottom: 0, marginTop: 6 }}>
              {sheetStatus.err}
            </p>
          )}
        </div>
      )}
    </>
  );
}
