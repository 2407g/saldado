"use client";

/** Historial de abonos liquidados con descarga PDF/XML del CFDI 4.0 y verificación Merkle SHA-256. */
import { CheckIcon } from "@/components/Icons";
import { mxn, type AbonoDetalle, type DetalleResponse } from "./types";

export default function ComprobantesEmitidos({
  detalle,
  verificadoMap,
  verificarMerkleAbono,
}: {
  detalle: DetalleResponse | null;
  verificadoMap: Record<string, boolean>;
  verificarMerkleAbono: (abono: AbonoDetalle) => void;
}) {
  if (!detalle || detalle.abonos.length === 0) return null;
  return (
    <div className="receipt-box">
      <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>
        Comprobantes emitidos ({detalle.abonos.length})
      </div>
      {detalle.abonos.map((abono, idx) => (
        <div
          key={abono.cobroId}
          style={{
            paddingTop: idx > 0 ? 12 : 0,
            marginTop: idx > 0 ? 12 : 0,
            borderTop: idx > 0 ? "1px solid var(--border)" : "0",
          }}
        >
          <div className="kv">
            <span>Abono #{idx + 1} ({abono.metodo.toUpperCase()})</span>
            <strong style={{ color: "var(--ok)" }}>{mxn(abono.montoCentavos)}</strong>
          </div>
          <div className="kv">
            <span>Transacción pey</span>
            <code>{abono.peyTransactionId ?? "—"}</code>
          </div>
          <div className="kv">
            <span>UUID CFDI 4.0</span>
            <code>{abono.factura?.uuidCfdi ?? "Pendiente"}</code>
          </div>
          <div className="kv">
            <span>Merkle Root</span>
            <code>{abono.merkle.root.slice(0, 24)}…</code>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            {abono.factura && (
              <>
                <a className="btn btn-sm" href={abono.factura.pdfUrl} target="_blank" rel="noreferrer">
                  PDF CFDI
                </a>
                <a className="btn btn-secondary btn-sm" href={abono.factura.xmlUrl} target="_blank" rel="noreferrer">
                  XML CFDI
                </a>
              </>
            )}
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => verificarMerkleAbono(abono)}
            >
              <CheckIcon size={13} />
              Verificar Merkle
            </button>
          </div>

          {verificadoMap[abono.cobroId] === true && (
            <p className="hint" style={{ color: "var(--ok)", marginTop: 8, marginBottom: 0, fontSize: 12 }}>
              Integridad verificada criptográficamente ({abono.merkle.algorithm}).
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
