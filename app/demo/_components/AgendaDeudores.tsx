"use client";

/**
 * Columna izquierda minimalista ("Deudores"):
 * - Título "Deudores" + pill "• N deudores" + botón "Crear deuda desde ticket" + "+ Nuevo"
 * - Buscador "Buscar deudor..."
 * - Tarjetas con avatar circular (ML, JP, CR, AT), "$10.00 · Vence 18 oct", resumen de cuotas ($1/$2) y pill verde "Seleccionado"
 * - Prellenado OCR asistido con cuota de 5 lecturas/sesión, badges de confianza y banderas ámbar de revisión (jamás guarda sin confirmar)
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";
import { CameraIcon, PlusIcon, SearchIcon, UploadIcon } from "@/components/Icons";
import { mxn, type Cuenta, type PlanResumen } from "./types";

export interface AgendaFormState {
  clienteNombre: string;
  telefono: string;
  concepto: string;
  referencia?: string;
  montoPesos: string;
  venceEl?: string;
}

export type AgendaFilter = "todos" | "pendientes" | "pagados";

interface OcrAssistState {
  loading: boolean;
  fromOcr: boolean;
  fileName?: string;
  rfc?: string;
  fecha?: string;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  calculado?: number;
  desglosaImpuestos?: boolean;
  confianzaGeneral?: number;
  confianzaMonto?: number;
  confianzaReferencia?: number;
  alertaMatematica?: boolean;
  alertaReferencia?: boolean;
  segundaPasada?: boolean;
  warn?: string;
}

const MAX_OCR_PER_SESSION = 5;
const OCR_USED_KEY = "saldado_ocr_used_v1";
const OCR_SID_KEY = "saldado_ocr_sid_v1";
const OCR_ALLOWED_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getOrCreateOcrSessionId(): string {
  try {
    let sid = window.sessionStorage.getItem(OCR_SID_KEY);
    if (!sid) {
      sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      window.sessionStorage.setItem(OCR_SID_KEY, sid);
    }
    return sid;
  } catch {
    return "anon";
  }
}

async function prepareTicketDataUrl(file: File): Promise<string> {
  if (!OCR_ALLOWED_MIME.has(file.type.toLowerCase())) {
    throw new Error("Sube una imagen JPG, PNG o WebP del ticket.");
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
    reader.readAsDataURL(file);
  });

  if (file.size <= 1_400_000) return rawDataUrl;

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.86));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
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
  agendaStatus: { loading: boolean; err?: string };
  registrarDeudor: () => void;
  sheetUrl: string;
  setSheetUrl: Dispatch<SetStateAction<string>>;
  sheetStatus: { loading: boolean; msg?: string; err?: string };
  sincronizarCartera: (useDemoSheet: boolean) => void;
  creatingDemo?: boolean;
  crearCuentaDemo?: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ocrState, setOcrState] = useState<OcrAssistState>({ loading: false, fromOcr: false });
  const [ocrUsed, setOcrUsed] = useState<number>(0);

  useEffect(() => {
    try {
      const saved = Number(window.sessionStorage.getItem(OCR_USED_KEY) ?? "0");
      if (Number.isFinite(saved) && saved >= 0) {
        setOcrUsed(Math.min(MAX_OCR_PER_SESSION, saved));
      }
    } catch {
      /* sessionStorage bloqueado */
    }
  }, []);

  function bumpOcrUsage(serverRemaining?: number) {
    setOcrUsed((prev) => {
      const next =
        typeof serverRemaining === "number" && Number.isFinite(serverRemaining)
          ? Math.min(MAX_OCR_PER_SESSION, Math.max(prev + 1, MAX_OCR_PER_SESSION - serverRemaining))
          : Math.min(MAX_OCR_PER_SESSION, prev + 1);
      try {
        window.sessionStorage.setItem(OCR_USED_KEY, String(next));
      } catch {
        /* bloqueado */
      }
      return next;
    });
  }

  async function handleTicketFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setShowAgendaForm(true);
    setShowSheetBox(false);

    if (ocrUsed >= MAX_OCR_PER_SESSION) {
      setAgendaForm({
        clienteNombre: "",
        telefono: "",
        concepto: "",
        referencia: "",
        montoPesos: "",
        venceEl: "",
      });
      setOcrState({
        loading: false,
        fromOcr: false,
        fileName: file.name,
        warn: `Usaste tus ${MAX_OCR_PER_SESSION} lecturas OCR de esta sesión. Puedes capturar la deuda manualmente sin límite.`,
      });
      return;
    }

    setOcrState({ loading: true, fromOcr: false, fileName: file.name });

    try {
      const image = await prepareTicketDataUrl(file);
      const sid = getOrCreateOcrSessionId();
      const res = await fetch("/api/ocr/ticket", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ocr-session-id": sid,
        },
        body: JSON.stringify({ image }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        remaining?: number;
        datos?: {
          negocio: string;
          rfc: string;
          fecha: string;
          numero_ticket: string;
          concepto: string;
          subtotal: number;
          iva: number;
          descuento: number;
          total: number;
          celular: string;
          confianza_general: number;
          confianza_campos: { monto: number; referencia: number };
          calculado: number;
          desglosa_impuestos: boolean;
          alerta_matematica: boolean;
          alerta_referencia: boolean;
          segunda_pasada: boolean;
        };
      };

      if (res.status === 429) {
        bumpOcrUsage(0);
        throw new Error(data.detail ?? `Límite de ${MAX_OCR_PER_SESSION} lecturas por sesión alcanzado. Captura manualmente.`);
      }

      bumpOcrUsage(data.remaining);

      if (!res.ok || !data.ok || !data.datos) {
        throw new Error(data.detail ?? "No pudimos leer el ticket. Captura los datos manualmente.");
      }

      const d = data.datos;
      const cleanRef = (d.numero_ticket ?? "").replace(/[^a-zA-Z0-9]/g, "");

      setAgendaForm({
        clienteNombre: d.negocio ?? "",
        telefono: d.celular ?? "",
        concepto: d.concepto ?? (cleanRef ? `Ticket ${cleanRef}` : ""),
        referencia: cleanRef,
        montoPesos: d.total >= 0.01 ? d.total.toFixed(2) : "",
        venceEl: d.fecha ?? "",
      });

      const warnParts: string[] = [];
      if (d.alerta_matematica && d.desglosa_impuestos) {
        warnParts.push(
          `El desglose calculado ($${d.calculado.toFixed(2)}) difiere del TOTAL impreso ($${d.total.toFixed(2)}). Revisa el monto antes de guardar.`,
        );
      }
      if (!d.negocio || d.total < 0.01) {
        warnParts.push("Faltó leer algún dato obligatorio en el ticket. Complétalo antes de guardar.");
      }

      setOcrState({
        loading: false,
        fromOcr: true,
        fileName: file.name,
        rfc: d.rfc,
        fecha: d.fecha,
        subtotal: d.subtotal,
        iva: d.iva,
        descuento: d.descuento,
        calculado: d.calculado,
        desglosaImpuestos: d.desglosa_impuestos,
        confianzaGeneral: d.confianza_general,
        confianzaMonto: d.confianza_campos.monto,
        confianzaReferencia: d.confianza_campos.referencia,
        alertaMatematica: d.alerta_matematica,
        alertaReferencia: d.alerta_referencia,
        segundaPasada: d.segunda_pasada,
        warn: warnParts.length > 0 ? warnParts.join(" ") : undefined,
      });
    } catch (err) {
      setAgendaForm({
        clienteNombre: "",
        telefono: "",
        concepto: "",
        referencia: "",
        montoPesos: "",
        venceEl: "",
      });
      setOcrState({
        loading: false,
        fromOcr: false,
        fileName: file.name,
        warn: err instanceof Error ? err.message : "No pudimos leer el ticket. Captura los datos manualmente.",
      });
    }
  }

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

  const remainingOcr = Math.max(0, MAX_OCR_PER_SESSION - ocrUsed);

  return (
    <div className="cc-agenda-card">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: "none" }}
        aria-label="Subir foto de ticket o nota para prellenar deuda"
        onChange={handleTicketFile}
      />

      {/* Encabezado limpio estilo mockup */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h1 style={{ fontSize: 22, margin: 0, letterSpacing: "-0.02em" }}>Deudores</h1>
        <span className="cc-count-pill">
          <span className="dot dot-on" />
          {cuentas.length} deudores
        </span>
      </div>

      {/* Acciones compactas: Crear deuda desde ticket (OCR) + Nuevo + Sheet */}
      <div className="cc-agenda-actions" style={{ justifyContent: "flex-start" }}>
        <button
          className="btn btn-secondary btn-sm cc-ocr-btn"
          type="button"
          disabled={ocrState.loading}
          onClick={() => fileInputRef.current?.click()}
          title={`Prellenar desde foto de ticket (${remainingOcr}/${MAX_OCR_PER_SESSION} disponibles en esta sesión)`}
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
      </div>

      {/* Buscador */}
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

      {/* Alta manual / prellenado asistido OCR */}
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
                {ocrState.segundaPasada && (
                  <span className="cc-ocr-chip">2 pasadas ✓</span>
                )}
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
              {ocrState.fromOcr && ocrState.alertaReferencia && (
                <span className="cc-amber-hint">revisa este dato</span>
              )}
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              <input
                className={`input ${ocrState.alertaMatematica ? "cc-input-amber" : ""}`}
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
            </div>

            {(ocrState.fromOcr || Boolean(agendaForm.venceEl)) && (
              <input
                className="input"
                type="date"
                aria-label="Fecha del ticket"
                value={agendaForm.venceEl ?? ""}
                onChange={(e) => setAgendaForm((p) => ({ ...p, venceEl: e.target.value }))}
              />
            )}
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
              {agendaStatus.loading
                ? "Guardando…"
                : ocrState.fromOcr
                  ? "Confirmar y guardar deuda"
                  : "Guardar"}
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
            {agendaStatus.err && <span style={{ fontSize: 11, color: "var(--cc-danger)" }}>{agendaStatus.err}</span>}
          </div>
        </div>
      )}

      {/* Importar Google Sheet */}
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

      {!configured && (
        <div className="receipt-box" style={{ marginTop: 0 }}>
          <p className="hint" style={{ margin: 0, fontSize: 12 }}>Supabase no está configurado en este entorno.</p>
        </div>
      )}

      {/* Lista exacta de deudores con avatar circular */}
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
            const cuotaTexto =
              saldoEfectivo === 0
                ? "Liquidado"
                : plan && plan.parcialidades > 1
                  ? `${Math.max(1, Math.ceil(saldoEfectivo / Math.max(100, plan.montoParcialCentavos)))} pagos de ${mxn(plan.montoParcialCentavos)}`
                  : "Pago único";

            const venceTexto =
              c.vence_el && saldoEfectivo > 0
                ? new Date(`${c.vence_el}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" })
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
                    <div style={{ fontWeight: 700, fontSize: 15, color: "var(--cc-text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {c.cliente_nombre}
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--cc-muted)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      <strong className="tabular" style={{ color: saldoEfectivo === 0 ? "var(--cc-ok)" : "var(--cc-text)" }}>
                        {mxn(saldoEfectivo)}
                      </strong>
                      {venceTexto ? ` • Vence ${venceTexto}` : " • Liquidado"}
                    </div>
                    <div style={{ fontSize: 11, color: saldoEfectivo === 0 ? "var(--cc-ok)" : "var(--cc-muted)", marginTop: 2 }}>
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
