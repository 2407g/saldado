"use client";

/** Panel izquierdo: alta manual de deudores, importación de Google Sheet, +Prueba $1.00 y lista de cuentas. */
import type { Dispatch, SetStateAction } from "react";
import { PlusIcon, UploadIcon, ZapIcon } from "@/components/Icons";
import IntegracionesPanel from "./IntegracionesPanel";
import { mxn, type Cuenta } from "./types";

export interface AgendaFormState {
  clienteNombre: string;
  telefono: string;
  concepto: string;
  montoPesos: string;
}

export default function AgendaDeudores({
  cuentas,
  activeId,
  setActiveId,
  configured,
  showAgendaForm,
  setShowAgendaForm,
  showSheetBox,
  setShowSheetBox,
  showIntegracionesBox,
  setShowIntegracionesBox,
  onCuentasImportadas,
  agendaForm,
  setAgendaForm,
  agendaStatus,
  registrarDeudor,
  sheetUrl,
  setSheetUrl,
  sheetStatus,
  sincronizarCartera,
  creatingDemo,
  crearCuentaDemo,
}: {
  cuentas: Cuenta[];
  activeId: string | null;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  configured: boolean;
  showAgendaForm: boolean;
  setShowAgendaForm: Dispatch<SetStateAction<boolean>>;
  showSheetBox: boolean;
  setShowSheetBox: Dispatch<SetStateAction<boolean>>;
  showIntegracionesBox: boolean;
  setShowIntegracionesBox: Dispatch<SetStateAction<boolean>>;
  onCuentasImportadas: (nuevas: Cuenta[]) => void;
  agendaForm: AgendaFormState;
  setAgendaForm: Dispatch<SetStateAction<AgendaFormState>>;
  agendaStatus: { loading: boolean; err?: string };
  registrarDeudor: () => void;
  sheetUrl: string;
  setSheetUrl: Dispatch<SetStateAction<string>>;
  sheetStatus: { loading: boolean; msg?: string; err?: string };
  sincronizarCartera: (useDemoSheet: boolean) => void;
  creatingDemo: boolean;
  crearCuentaDemo: () => void;
}) {
  return (
    <section className="pane pane-left">
      <div className="brand">
        <h1>Agenda de deudores</h1>
        <span>clic en cualquier cuenta para operar</span>
      </div>
      <p className="subtitle">
        Registra clientes morosos, importa desde Google Sheets o selecciona una cuenta para cobrar su saldo o cuota.
      </p>

      <div className="toolbar">
        <button
          className="btn"
          type="button"
          onClick={() => {
            setShowAgendaForm((v) => !v);
            setShowSheetBox(false);
            setShowIntegracionesBox(false);
          }}
        >
          <PlusIcon size={15} />
          {showAgendaForm ? "Cerrar agenda" : "Nuevo deudor"}
        </button>
        <button
          className="btn btn-secondary"
          type="button"
          onClick={() => {
            setShowSheetBox((v) => !v);
            setShowAgendaForm(false);
            setShowIntegracionesBox(false);
          }}
        >
          <UploadIcon size={14} />
          Importar Sheet
        </button>
        <button
          className="btn btn-secondary"
          type="button"
          onClick={() => {
            setShowIntegracionesBox((v) => !v);
            setShowAgendaForm(false);
            setShowSheetBox(false);
          }}
        >
          <ZapIcon size={14} />
          {showIntegracionesBox ? "Cerrar conectores" : "Conectar CRM / ERP / MCP"}
        </button>
        <button
          className="btn btn-secondary"
          type="button"
          disabled={creatingDemo}
          onClick={crearCuentaDemo}
        >
          {creatingDemo ? "Creando…" : "+ Prueba $1.00"}
        </button>
      </div>

      {/* Formulario rápido de Agenda */}
      {showAgendaForm && (
        <div className="card" style={{ background: "var(--panel-2)", borderColor: "rgba(212,175,55,0.4)" }}>
          <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
            Registrar deudor en agenda
          </div>
          <div className="form-grid" style={{ marginTop: 0 }}>
            <input
              className="input"
              placeholder="Nombre del cliente"
              value={agendaForm.clienteNombre}
              onChange={(e) => setAgendaForm((p) => ({ ...p, clienteNombre: e.target.value }))}
            />
            <input
              className="input"
              type="tel"
              placeholder="Celular MX (10 dígitos)"
              value={agendaForm.telefono}
              onChange={(e) => setAgendaForm((p) => ({ ...p, telefono: e.target.value }))}
            />
            <input
              className="input"
              placeholder="Concepto (ej. Servicio frenos)"
              value={agendaForm.concepto}
              onChange={(e) => setAgendaForm((p) => ({ ...p, concepto: e.target.value }))}
            />
            <input
              className="input"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="Monto MXN"
              value={agendaForm.montoPesos}
              onChange={(e) => setAgendaForm((p) => ({ ...p, montoPesos: e.target.value }))}
            />
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button
              className="btn"
              type="button"
              disabled={agendaStatus.loading || !agendaForm.clienteNombre.trim() || !agendaForm.concepto.trim()}
              onClick={registrarDeudor}
            >
              {agendaStatus.loading ? "Guardando…" : "Guardar y cobrar"}
            </button>
            {agendaStatus.err && (
              <span className="hint" style={{ color: "var(--danger)", alignSelf: "center" }}>
                {agendaStatus.err}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Importar Google Sheet */}
      {showSheetBox && (
        <div className="card" style={{ background: "var(--panel-2)" }}>
          <div className="concepto" style={{ marginBottom: 8 }}>
            Importa cuentas reales desde un Google Sheet público (CSV) o prueba con el Sheet demo:
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <input
              className="input"
              placeholder="https://docs.google.com/spreadsheets/d/..."
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
            />
            <button
              className="btn"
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
            {sheetStatus.loading ? "Sincronizando…" : "Sincronizar Sheet Demo (3 cuentas)"}
          </button>
          {sheetStatus.msg && <p className="hint" style={{ color: "var(--ok)", marginBottom: 0 }}>{sheetStatus.msg}</p>}
          {sheetStatus.err && <p className="hint" style={{ color: "var(--danger)", marginBottom: 0 }}>{sheetStatus.err}</p>}
        </div>
      )}

      {showIntegracionesBox && (
        <IntegracionesPanel onCuentasImportadas={onCuentasImportadas} />
      )}

      {!configured && (
        <div className="card">
          <p className="hint">
            Supabase aún no está configurado. Carga las llaves en <code>.env.local</code>.
          </p>
        </div>
      )}

      {/* Lista limpia de cuentas: clic en toda la tarjeta para seleccionar */}
      {cuentas.map((c) => {
        const isActive = c.id === activeId;
        const abonado = Number(c.pagado_centavos ?? 0);
        const saldo = Math.max(0, Number(c.monto_centavos) - abonado);
        const esParcial = c.estatus !== "pagada" && abonado > 0;
        const pct = Math.min(100, Math.round((abonado / Math.max(1, Number(c.monto_centavos))) * 100));
        return (
          <div
            className={`card ${isActive ? "card-active" : ""}`}
            key={c.id}
            onClick={() => setActiveId(c.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setActiveId(c.id);
            }}
            style={{ cursor: "pointer" }}
          >
            <div className="card-row">
              <div>
                <div className="cliente">
                  {c.cliente_nombre}
                  {c.origen && <span className="pill">{c.origen}</span>}
                </div>
                <div className="concepto">{c.concepto}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="monto">{mxn(esParcial ? saldo : c.monto_centavos)}</div>
                <span className={`badge badge-${esParcial ? "parcial" : c.estatus}`}>
                  {esParcial ? "parcial" : c.estatus.replace(/_/g, " ")}
                </span>
              </div>
            </div>

            {esParcial && (
              <div style={{ marginTop: 8 }}>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="hint" style={{ margin: "5px 0 0", fontSize: 11.5 }}>
                  Abonado <strong style={{ color: "var(--ok)" }}>{mxn(abonado)}</strong> de {mxn(c.monto_centavos)} · saldo{" "}
                  <strong style={{ color: "var(--warn)" }}>{mxn(saldo)}</strong>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
