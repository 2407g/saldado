"use client";

/**
 * Modal de evidencia real liquidada (`CoDi + CFDI 4.0 + Merkle SHA-256`) para el carrusel de landing.
 */
import { CheckIcon, CopyIcon, ExternalLinkIcon, ShieldIcon, XIcon } from "@/components/Icons";

export interface CobroReciente {
  id: string;
  cuentaId: string;
  clienteNombre: string;
  concepto: string;
  metodo: string;
  montoCentavos: number;
  numRef: string;
  estatus: string;
  pagado: boolean;
  creadoEl: string;
  pagadoEl: string | null;
  peyTransactionId: string | null;
  peyChargeId: string | null;
  tieneCfdi: boolean;
  uuidCfdi: string | null;
  receptorRfc: string | null;
  pdfUrl: string | null;
  xmlUrl: string | null;
  reciboUrl: string;
  merkleRoot: string;
  banxicoCepUrl: string;
}

const METODO_LABEL: Record<string, string> = {
  qr: "QR CoDi",
  pn: "Push CoDi",
  enlace: "Enlace CoDi",
};

const mxn = (c: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);

export function formatFechaCobro(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface Props {
  selectedProof: CobroReciente;
  liveVerify: {
    loading: boolean;
    verificado?: boolean;
    tx?: string | null;
    uuid?: string | null;
    err?: string;
  };
  copiedKey: string | null;
  onClose: () => void;
  onVerificarEnVivo: (proof: CobroReciente) => Promise<void>;
  onCopiarDato: (key: string, value: string) => Promise<void>;
}

export default function CobroProofModal({
  selectedProof,
  liveVerify,
  copiedKey,
  onClose,
  onVerificarEnVivo,
  onCopiarDato,
}: Props) {
  return (
    <div
      className="proof-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Detalle de prueba real liquidada"
      onClick={onClose}
    >
      <div className="proof-modal-card" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="proof-modal-close" onClick={onClose} aria-label="Cerrar detalle">
          <XIcon size={16} />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <ShieldIcon size={16} style={{ color: "var(--ok)" }} />
          <span className="eyebrow" style={{ letterSpacing: "0.14em" }}>
            Comprobante Real Liquidado · CoDi + CFDI 4.0
          </span>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 22 }}>{selectedProof.clienteNombre}</h3>
            <div className="hint" style={{ fontSize: 13 }}>
              {selectedProof.concepto}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: "var(--ok)" }}>
              {mxn(selectedProof.montoCentavos)} MXN
            </div>
            <span className="badge badge-pagada">Pagado ✓</span>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <button
            type="button"
            className="btn"
            disabled={liveVerify.loading}
            onClick={() => void onVerificarEnVivo(selectedProof)}
          >
            <CheckIcon size={14} />
            {liveVerify.loading ? "Verificando en vivo…" : "Verificar en vivo (pey + CFDI 4.0 + SHA-256)"}
          </button>
          {selectedProof.pdfUrl && (
            <a className="btn btn-secondary" href={selectedProof.pdfUrl} target="_blank" rel="noreferrer">
              <ExternalLinkIcon size={13} />
              Ver PDF
            </a>
          )}
          {selectedProof.xmlUrl && (
            <a className="btn btn-secondary" href={selectedProof.xmlUrl} target="_blank" rel="noreferrer">
              <ExternalLinkIcon size={13} />
              Ver XML
            </a>
          )}
        </div>

        {liveVerify.verificado === true && (
          <div
            className="receipt-box"
            style={{
              marginTop: 0,
              marginBottom: 12,
              padding: "10px 14px",
              borderColor: "rgba(52, 211, 153, 0.5)",
              background: "rgba(52, 211, 153, 0.12)",
            }}
          >
            <strong style={{ color: "var(--ok)", fontSize: 13 }}>
              ✓ Verificado en vivo (pey + CFDI 4.0 + Merkle SHA-256)
            </strong>
            <div className="hint" style={{ fontSize: 11.5, marginTop: 3 }}>
              Folio CoDi confirmado contra servidor sin alteraciones · Hash íntegro en Tiempo Real.
            </div>
          </div>
        )}
        {liveVerify.err && (
          <p className="hint" style={{ color: "var(--danger)", fontSize: 12, marginTop: 0 }}>
            {liveVerify.err}
          </p>
        )}

        <div className="receipt-box" style={{ marginTop: 0 }}>
          <div className="kv">
            <span>Método CoDi</span>
            <code>{METODO_LABEL[selectedProof.metodo] ?? selectedProof.metodo.toUpperCase()}</code>
          </div>
          <div className="kv">
            <span>Fecha de liquidación</span>
            <code>{formatFechaCobro(selectedProof.pagadoEl ?? selectedProof.creadoEl)}</code>
          </div>
          <div className="kv">
            <span>Referencia CoDi</span>
            <code>#{selectedProof.numRef}</code>
          </div>
          <div className="kv">
            <span>Transacción pey / Folio</span>
            <code>{selectedProof.peyTransactionId ?? selectedProof.peyChargeId ?? selectedProof.id}</code>
          </div>
          <div className="kv">
            <span>UUID CFDI 4.0 (SAT)</span>
            <code>{selectedProof.uuidCfdi ?? "Timbrado / Pendiente"}</code>
          </div>
          <div className="kv">
            <span>Merkle Root SHA-256</span>
            <code>{selectedProof.merkleRoot}</code>
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <div className="hint" style={{ fontSize: 11, marginBottom: 6 }}>
            Datos copiables en 1 clic:
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(
              [
                { k: "fecha", label: "Copiar fecha", val: formatFechaCobro(selectedProof.pagadoEl ?? selectedProof.creadoEl) },
                { k: "ref", label: "Copiar referencia", val: selectedProof.numRef },
                { k: "monto", label: "Copiar monto", val: (selectedProof.montoCentavos / 100).toFixed(2) },
                ...(selectedProof.uuidCfdi ? [{ k: "uuid", label: "Copiar UUID", val: selectedProof.uuidCfdi }] : []),
              ] as const
            ).map((item) => (
              <button
                key={item.k}
                type="button"
                className="chip"
                onClick={() => void onCopiarDato(item.k, item.val)}
              >
                <CopyIcon size={11} style={{ marginRight: 5, verticalAlign: "middle" }} />
                {copiedKey === item.k ? "Copiado ✓" : item.label}
              </button>
            ))}
          </div>
        </div>

        <div
          style={{
            marginTop: 14,
            paddingTop: 10,
            borderTop: "1px solid var(--border-soft)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
            fontSize: 11,
            color: "var(--faint)",
          }}
        >
          <span>¿Quieres validarlo manualmente fuera del tablero?</span>
          <div style={{ display: "flex", gap: 12 }}>
            <a
              href={selectedProof.banxicoCepUrl}
              target="_blank"
              rel="noreferrer"
              style={{ color: "var(--muted)", textDecoration: "underline" }}
            >
              Verificar en Banxico CEP
            </a>
            <a
              href="https://verificacfdi.facturaelectronica.sat.gob.mx/"
              target="_blank"
              rel="noreferrer"
              style={{ color: "var(--muted)", textDecoration: "underline" }}
            >
              Portal oficial SAT
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
