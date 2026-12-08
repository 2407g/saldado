"use client";

/**
 * Vista "CFDI 4.0": tabla fiscal en vivo de comprobantes timbrados en Facturapi + SAT,
 * con UUID SAT, Merkle Root SHA-256 y descarga directa PDF / XML.
 */
import { useMemo, useState } from "react";
import { CheckIcon, RefreshIcon } from "@/components/Icons";
import { mxn, type FacturaVistaItem } from "./types";

export default function CfdiView({
  facturas,
  loading,
  onRefresh,
  onSelectCuenta,
  onOpenVerify,
}: {
  facturas: FacturaVistaItem[];
  loading: boolean;
  onRefresh: () => void;
  onSelectCuenta: (cuentaId: string) => void;
  onOpenVerify: (factura: FacturaVistaItem) => void;
}) {
  const [refreshedAt, setRefreshedAt] = useState(false);

  function handleRefresh() {
    onRefresh();
    setRefreshedAt(true);
    setTimeout(() => setRefreshedAt(false), 2200);
  }
  const totalFacturado = useMemo(
    () => facturas.reduce((acc, f) => acc + Number(f.monto_centavos), 0),
    [facturas],
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="cc-metrics-4" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">CFDIs 4.0 Timbrados</div>
          <div className="cc-kpi-num">{facturas.length}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Monto Facturado</div>
          <div className="cc-kpi-num" style={{ color: "var(--cc-ok)" }}>{mxn(totalFacturado)}</div>
        </div>
        <div className="cc-panel cc-kpi-box">
          <div className="cc-kpi-label">Motor Fiscal</div>
          <div style={{ marginTop: 6 }}>
            <span className="badge badge-pagada">Facturapi + SAT activo</span>
          </div>
        </div>
      </div>

      <div className="cc-section-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <div>
            <div className="eyebrow" style={{ fontSize: 10 }}>Timbrado Automático CFDI 4.0</div>
            <h2 style={{ margin: "2px 0 0", fontSize: 17 }}>Comprobantes Fiscales Emitidos (PDF &amp; XML)</h2>
          </div>

          <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={handleRefresh}>
            <RefreshIcon size={12} />
            {loading ? "Cargando…" : refreshedAt ? "Actualizado ✓" : "Actualizar"}
          </button>
        </div>

        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead>
              <tr>
                <th>UUID SAT</th>
                <th>Cliente / Concepto</th>
                <th>RFC Receptor</th>
                <th>Monto</th>
                <th>Merkle Root</th>
                <th>Fecha timbrado</th>
                <th>Descargas</th>
              </tr>
            </thead>
            <tbody>
              {facturas.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "var(--cc-muted)", textAlign: "center", padding: 18 }}>
                    Aún no hay CFDIs timbrados registrados.
                  </td>
                </tr>
              ) : (
                facturas.map((f) => (
                  <tr key={f.id}>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                      {f.uuid_cfdi ? `${f.uuid_cfdi.slice(0, 18)}…` : "Pendiente"}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{f.cliente_nombre}</div>
                      <div style={{ fontSize: 11, color: "var(--cc-muted)" }}>{f.concepto}</div>
                    </td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 11.5 }}>{f.receptor_rfc ?? "XAXX010101000"}</td>
                    <td className="tabular" style={{ fontWeight: 700, color: "var(--cc-ok)" }}>{mxn(f.monto_centavos)}</td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--cc-muted)" }}>
                      {f.merkleRoot.slice(0, 14)}…
                    </td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--cc-muted)", whiteSpace: "nowrap" }}>
                      {f.timbrado_el
                        ? new Date(f.timbrado_el).toLocaleString("es-MX", {
                            month: "short",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button type="button" className="btn btn-sm" onClick={() => onOpenVerify(f)}>
                          <CheckIcon size={12} />
                          Verificar en vivo
                        </button>
                        <a className="btn btn-secondary btn-sm" href={f.pdfUrl} target="_blank" rel="noreferrer">
                          Ver PDF
                        </a>
                        <a className="btn btn-secondary btn-sm" href={f.xmlUrl} target="_blank" rel="noreferrer">
                          Ver XML
                        </a>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onSelectCuenta(f.cuenta_id)}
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
