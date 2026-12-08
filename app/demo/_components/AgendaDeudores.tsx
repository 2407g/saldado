"use client";

/**
 * Columna 1 del Command Center (340px):
 * Buscador por nombre/concepto, botones "+ Nuevo" e "Importar Sheet",
 * píldoras de filtro ("Todos", "Vencidos", "Parciales", "Pagados") y lista de cuentas.
 */
import { useMemo, type Dispatch, type SetStateAction } from "react";
import { PlusIcon, SearchIcon, UploadIcon } from "@/components/Icons";
import { mxn, type Cuenta } from "./types";

export interface AgendaFormState {
  clienteNombre: string;
  telefono: string;
  concepto: string;
  montoPesos: string;
}

export type AgendaFilter = "todos" | "vencidos" | "parciales" | "pagados";

export default function AgendaDeudores({
  cuentas,
  activeId,
  setActiveId,
  configured,
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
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
  creatingDemo,
  crearCuentaDemo,
}: {
  cuentas: Cuenta[];
  activeId: string | null;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  configured: boolean;
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  statusFilter: AgendaFilter;
  setStatusFilter: Dispatch<SetStateAction<AgendaFilter>>;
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
  creatingDemo: boolean;
  crearCuentaDemo: () => void;
}) {
  const counts = useMemo(() => {
    let vencidos = 0;
    let parciales = 0;
    let pagados = 0;
    for (const c of cuentas) {
      const abonado = Number(c.pagado_centavos ?? 0);
      const esParcial = c.estatus !== "pagada" && abonado > 0;
      if (c.estatus === "pagada") pagados += 1;
      else if (esParcial) parciales += 1;
      else if (c.estatus === "vencida" || c.estatus === "en_cobro") vencidos += 1;
    }
    return {
      todos: cuentas.length,
      vencidos,
      parciales,
      pagados,
      pendientes: vencidos + parciales,
    };
  }, [cuentas]);

  const filtradas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cuentas.filter((c) => {
      const abonado = Number(c.pagado_centavos ?? 0);
      const esParcial = c.estatus !== "pagada" && abonado > 0;

      if (statusFilter === "pagados" && c.estatus !== "pagada") return false;
      if (statusFilter === "parciales" && !esParcial) return false;
      if (
        statusFilter === "vencidos" &&
        (c.estatus === "pagada" || esParcial || (c.estatus !== "vencida" && c.estatus !== "en_cobro"))
      ) {
        return false;
      }

      if (!q) return true;
      return (
        c.cliente_nombre.toLowerCase().includes(q) ||
        c.concepto.toLowerCase().includes(q)
      );
    });
  }, [cuentas, searchQuery, statusFilter]);

  return (
    <div className="cc-agenda-card">
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <h1 style={{ fontSize: 16, margin: 0 }}>Agenda de Deudores</h1>
          <span style={{ fontSize: 11, color: "var(--cc-muted)" }}>
            {counts.pendientes} cuentas pendientes
          </span>
        </div>
      </div>

      {/* Buscador + Botones + Nuevo e Importar Sheet */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="cc-search-wrap">
          <SearchIcon size={13} className="cc-search-ico" />
          <input
            className="cc-search-input"
            placeholder="Buscar deudor o concepto…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Buscar deudor por nombre o concepto"
          />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => {
              setShowAgendaForm((v) => !v);
              setShowSheetBox(false);
            }}
          >
            <PlusIcon size={13} />
            Nuevo
          </button>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            onClick={() => {
              setShowSheetBox((v) => !v);
              setShowAgendaForm(false);
            }}
          >
            <UploadIcon size={13} />
            Importar Sheet
          </button>
        </div>
      </div>

      {/* Filtros tipo píldora */}
      <div className="cc-filter-pills" role="group" aria-label="Filtrar por estado">
        {(
          [
            { id: "todos", label: `Todos ${counts.todos}` },
            { id: "vencidos", label: `Vencidos ${counts.vencidos}` },
            { id: "parciales", label: `Parciales ${counts.parciales}` },
            { id: "pagados", label: `Pagados ${counts.pagados}` },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setStatusFilter(pill.id)}
            className={`cc-filter-pill ${statusFilter === pill.id ? "cc-filter-pill-active" : ""}`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {/* Formulario rápido "+ Nuevo" (incluye acceso rápido + Prueba $1.00) */}
      {showAgendaForm && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 11 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 8 }}>
            <strong style={{ fontSize: 12.5 }}>Registrar deudor en agenda</strong>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              disabled={creatingDemo}
              onClick={crearCuentaDemo}
            >
              {creatingDemo ? "Creando…" : "+ Demo $1.00"}
            </button>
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
          <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
            <button
              className="btn btn-sm"
              type="button"
              disabled={agendaStatus.loading || !agendaForm.clienteNombre.trim() || !agendaForm.concepto.trim()}
              onClick={registrarDeudor}
            >
              {agendaStatus.loading ? "Guardando…" : "Guardar y cobrar"}
            </button>
            {agendaStatus.err && (
              <span style={{ fontSize: 11, color: "var(--cc-danger)" }}>{agendaStatus.err}</span>
            )}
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
            {sheetStatus.loading ? "Sincronizando…" : "Sincronizar Sheet Demo (3 cuentas)"}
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
          <p className="hint" style={{ margin: 0, fontSize: 12 }}>
            Supabase aún no está configurado en el entorno.
          </p>
        </div>
      )}

      {/* Lista de cuentas */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {filtradas.length === 0 ? (
          <p className="hint" style={{ fontSize: 12, margin: "8px 0" }}>
            No hay cuentas que coincidan con el filtro o búsqueda.
          </p>
        ) : (
          filtradas.map((c) => {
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
                style={{ cursor: "pointer", marginBottom: 0, padding: "11px 13px" }}
              >
                <div className="card-row" style={{ alignItems: "flex-start" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="cliente" style={{ fontSize: 13.5 }}>
                      <span>{c.cliente_nombre}</span>
                      {c.origen && c.origen !== "demo" && (
                        <span className="pill" style={{ fontSize: 9 }}>{c.origen}</span>
                      )}
                    </div>
                    <div className="concepto" style={{ fontSize: 11.5 }}>
                      {c.concepto}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <span className={`badge badge-${esParcial ? "parcial" : c.estatus}`} style={{ fontSize: 9.5 }}>
                      {esParcial ? "parcial" : c.estatus.replace(/_/g, " ")}
                    </span>
                    <div
                      className="monto"
                      style={{
                        fontSize: 15,
                        marginTop: 4,
                        color: c.estatus === "pagada" ? "var(--cc-ok)" : undefined,
                      }}
                    >
                      {c.estatus === "pagada" ? mxn(0) : mxn(esParcial ? saldo : c.monto_centavos)}
                    </div>
                    {c.estatus === "pagada" && (
                      <div style={{ fontSize: 10, color: "var(--cc-muted)" }}>
                        Liquidado · {mxn(c.monto_centavos)}
                      </div>
                    )}
                  </div>
                </div>

                {esParcial && (
                  <div style={{ marginTop: 7 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div className="progress-track" style={{ flex: 1, marginTop: 0 }}>
                        <div className="progress-fill" style={{ width: `${pct}%`, background: "var(--cc-gold)" }} />
                      </div>
                      <span style={{ fontSize: 10.5, fontFamily: "var(--font-mono)", color: "var(--cc-muted)" }}>
                        {pct}%
                      </span>
                    </div>
                    <div className="hint" style={{ margin: "4px 0 0", fontSize: 10.5 }}>
                      Abonado <strong style={{ color: "var(--cc-ok)" }}>{mxn(abonado)}</strong> de{" "}
                      {mxn(c.monto_centavos)} · saldo{" "}
                      <strong style={{ color: "var(--cc-gold)" }}>{mxn(saldo)}</strong>
                    </div>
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
