"use client";

/**
 * Columna izquierda minimalista ("Deudores"):
 * - Buscador por nombre o concepto, filtros Todos/Pendientes/Pagados y + Nuevo / Importar Sheet.
 * - Tarjetas espaciadas con avatar circular de iniciales (ML, JP, RN...), concepto, estado y monto exacto.
 * - Cuentas pagadas muestran $0.00 sin botones de pago; Refaccionaria Norte muestra $1.90 si aplica 5% pronto pago.
 * - Nunca muestra teléfonos completos.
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

export type AgendaFilter = "todos" | "pendientes" | "pagados";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function AgendaDeudores({
  cuentas,
  activeId,
  setActiveId,
  configured,
  descuentoPctByCuenta,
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
  descuentoPctByCuenta: Record<string, number>;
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
    let pendientes = 0;
    let pagados = 0;
    for (const c of cuentas) {
      if (c.estatus === "pagada") pagados += 1;
      else pendientes += 1;
    }
    return { todos: cuentas.length, pendientes, pagados };
  }, [cuentas]);

  const filtradas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cuentas.filter((c) => {
      if (statusFilter === "pagados" && c.estatus !== "pagada") return false;
      if (statusFilter === "pendientes" && c.estatus === "pagada") return false;
      if (!q) return true;
      return c.cliente_nombre.toLowerCase().includes(q) || c.concepto.toLowerCase().includes(q);
    });
  }, [cuentas, searchQuery, statusFilter]);

  return (
    <div className="cc-agenda-card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h1 style={{ fontSize: 18, margin: 0 }}>Deudores</h1>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, color: "var(--cc-ok)", fontWeight: 600 }}>
            <span className="dot dot-on" />
            {counts.todos} deudores
          </span>
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          <button
            className="btn btn-sm"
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
          >
            <UploadIcon size={12} />
            Sheet
          </button>
        </div>
      </div>

      {/* Buscador */}
      <div className="cc-search-wrap">
        <SearchIcon size={13} className="cc-search-ico" />
        <input
          className="cc-search-input"
          placeholder="Buscar deudor…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Buscar deudor por nombre o concepto"
        />
      </div>

      {/* Filtros */}
      <div className="cc-filter-pills" role="group" aria-label="Filtrar por estado">
        {(
          [
            { id: "todos", label: `Todos ${counts.todos}` },
            { id: "pendientes", label: `Pendientes ${counts.pendientes}` },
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

      {/* Alta manual */}
      {showAgendaForm && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 11 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 8 }}>
            <strong style={{ fontSize: 12.5 }}>Registrar deudor</strong>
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
              placeholder="Concepto"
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
              {agendaStatus.loading ? "Guardando…" : "Guardar"}
            </button>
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

      {/* Lista de deudores con avatar circular */}
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        {filtradas.length === 0 ? (
          <p className="hint" style={{ fontSize: 12, margin: "8px 0" }}>
            No hay deudores en este filtro.
          </p>
        ) : (
          filtradas.map((c) => {
            const isActive = c.id === activeId;
            const abonado = Number(c.pagado_centavos ?? 0);
            const saldoRaw = Math.max(0, Number(c.monto_centavos) - abonado);
            const discPct = descuentoPctByCuenta[c.id] ?? 0;
            const saldoEfectivo =
              c.estatus === "pagada"
                ? 0
                : discPct > 0
                  ? Math.max(1, Math.round(saldoRaw * (1 - discPct)))
                  : saldoRaw;
            const esParcial = c.estatus !== "pagada" && abonado > 0;
            const pct = Math.min(100, Math.round((abonado / Math.max(1, Number(c.monto_centavos))) * 100));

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
                <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                  <div className="cc-avatar">{getInitials(c.cliente_nombre)}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: "var(--cc-text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {c.cliente_nombre}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--cc-muted)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      <strong className="tabular" style={{ color: c.estatus === "pagada" ? "var(--cc-ok)" : "var(--cc-text)" }}>
                        {mxn(saldoEfectivo)}
                      </strong>{" "}
                      · {c.concepto}
                    </div>
                    {discPct > 0 && c.estatus !== "pagada" && (
                      <div style={{ fontSize: 10, color: "var(--cc-gold)", fontWeight: 600, marginTop: 1 }}>
                        5% pronto pago aplicado (base {mxn(saldoRaw)})
                      </div>
                    )}
                    {esParcial && (
                      <div style={{ fontSize: 10, color: "var(--cc-ok)", fontWeight: 600, marginTop: 1 }}>
                        Abonado {mxn(abonado)} ({pct}%)
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ flexShrink: 0, textAlign: "right" }}>
                  {isActive ? (
                    <span className="badge badge-pagada" style={{ fontSize: 10 }}>Seleccionado</span>
                  ) : (
                    <span className={`badge badge-${esParcial ? "parcial" : c.estatus}`} style={{ fontSize: 9.5 }}>
                      {c.estatus === "pagada"
                        ? "Pagado"
                        : esParcial
                          ? "Parcial"
                          : c.estatus.replace(/_/g, " ")}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
