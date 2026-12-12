"use client";

/**
 * Vista "Cobros CoDi": tabla en vivo de todos los cobros generados vía pey (QR / Push / Enlace).
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { CopyIcon, ExternalLinkIcon, RefreshIcon } from "@/components/Icons";
import { mxn, type CobroVistaItem } from "./types";

export default function CobrosCodiView({
  cobros,
  loading,
  onRefresh,
  onSelectCuenta,
}: {
  cobros: CobroVistaItem[];
  loading: boolean;
  onRefresh: () => void;
  onSelectCuenta: (cuentaId: string) => void;
}) {
  const [filter, setFilter] = useState<"todos" | "pagado" | "pendiente">("todos");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState(false);

  function handleRefresh() {
    onRefresh();
    setRefreshedAt(true);
    setTimeout(() => setRefreshedAt(false), 2200);
  }

  const stats = useMemo(() => {
    const pagados = cobros.filter((c) => c.estatus === "pagado");
    // "Pendientes" = de verdad en curso; un intento abandonado >24h ya se
    // reclasifica como "expirado" en el servidor y no debe inflar este número.
    const pendientes = cobros.filter((c) => c.estatus !== "pagado" && c.estatus !== "expirado");
    const volumenPagado = pagados.reduce((acc, c) => acc + Number(c.monto_centavos), 0);
    return { total: cobros.length, pagados: pagados.length, pendientes: pendientes.length, volumenPagado };
  }, [cobros]);

  const filtered = useMemo(() => {
    if (filter === "pagado") return cobros.filter((c) => c.estatus === "pagado");
    if (filter === "pendiente") return cobros.filter((c) => c.estatus !== "pagado" && c.estatus !== "expirado");
    return cobros;
  }, [cobros, filter]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="cc-metrics-4">
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Cobros emitidos</div>
          <div className="cc-kpi-num">{stats.total}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Pagados CoDi</div>
          <div className="cc-kpi-num" style={{ color: "var(--cc-ok)" }}>{stats.pagados}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Pendientes</div>
          <div className="cc-kpi-num" style={{ color: "var(--cc-gold)" }}>{stats.pendientes}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Volumen liquidado</div>
          <div className="cc-kpi-num" style={{ color: "var(--cc-ok)" }}>{mxn(stats.volumenPagado)}</div>
        </div>
      </div>

      <div className="cc-section-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <div>
            <div className="eyebrow" style={{ fontSize: 10 }}>Infraestructura CoDi 0% Comisión</div>
            <h2 style={{ margin: "2px 0 0", fontSize: 17 }}>Historial de Cobros CoDi (pey)</h2>
          </div>

          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            {(
              [
                { id: "todos", label: `Todos (${stats.total})` },
                { id: "pagado", label: `Pagados (${stats.pagados})` },
                { id: "pendiente", label: `Pendientes (${stats.pendientes})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`cc-filter-pill ${filter === f.id ? "cc-filter-pill-active" : ""}`}
              >
                {f.label}
              </button>
            ))}

            <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={handleRefresh}>
              <RefreshIcon size={12} />
              {loading ? "Cargando…" : refreshedAt ? "Actualizado ✓" : "Actualizar"}
            </button>
          </div>
        </div>

        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead>
              <tr>
                <th>Ref #</th>
                <th>Cliente / Concepto</th>
                <th>Método</th>
                <th>Monto</th>
                <th>Estatus</th>
                <th>Fecha</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "var(--cc-muted)", textAlign: "center", padding: 18 }}>
                    No hay cobros CoDi registrados en este filtro.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}>#{c.num_ref}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{c.cliente_nombre}</div>
                      <div style={{ fontSize: 11, color: "var(--cc-muted)" }}>{c.concepto}</div>
                    </td>
                    <td>
                      <span className="pill">
                        {c.metodo === "pn" ? "PUSH" : c.metodo.toUpperCase()}
                      </span>
                    </td>
                    <td className="tabular" style={{ fontWeight: 700 }}>{mxn(c.monto_centavos)}</td>
                    <td>
                      <span
                        className={`badge ${
                          c.estatus === "pagado" ? "badge-pagada" : c.estatus === "expirado" ? "badge-cancelada" : "badge-en_cobro"
                        }`}
                      >
                        {c.estatus}
                      </span>
                    </td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--cc-muted)", whiteSpace: "nowrap" }}>
                      {new Date(c.pagado_el ?? c.creado_el).toLocaleString("es-MX", {
                        month: "short",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {c.estatus !== "pagado" && c.estatus !== "expirado" && (
                          <>
                            <Link className="btn btn-secondary btn-sm" href={`/pagar/${c.id}`}>
                              <ExternalLinkIcon size={12} />
                              Pagar
                            </Link>
                            {c.payment_url && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(c.payment_url ?? "");
                                  setCopiedId(c.id);
                                  setTimeout(() => setCopiedId(null), 1800);
                                }}
                              >
                                <CopyIcon size={12} />
                                {copiedId === c.id ? "Copiado ✓" : "Copiar"}
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onSelectCuenta(c.cuenta_id)}
                        >
                          Expediente
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
