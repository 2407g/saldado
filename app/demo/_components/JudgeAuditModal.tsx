"use client";

/**
 * Modal "Ver auditoría técnica": datos saneados de
 * GET /api/cobros/[cobroId]/auditoria (firma del webhook, CFDI 4.0, kill
 * switch y bitácora relacionada). Solo lectura.
 */
import { useEffect } from "react";
import { XIcon } from "@/components/Icons";

export interface AuditoriaData {
  cobro: {
    id: string;
    estatus: string;
    metodo: string;
    numRef: string;
    montoCentavos: number;
    pagadoEl: string | null;
    creadoEl: string;
  };
  firmaWebhook: { recibido: boolean; tipoEvento: string | null; recibidoEl: string | null };
  cfdi: { uuidCfdi: string | null; timbradoEl: string; receptorRfc: string | null } | null;
  killSwitch: { pausado: boolean };
  logs: Array<{ accion: string; detalle: string | null; meta: Record<string, unknown>; creadoEl: string }>;
}

export default function JudgeAuditModal({
  open,
  onClose,
  loading,
  error,
  data,
}: {
  open: boolean;
  onClose: () => void;
  loading: boolean;
  error: string | null;
  data: AuditoriaData | null;
}) {
  useEffect(() => {
    if (!open) return;
    // Captura (no burbuja) e intercepta la propagación: este modal va anidado
    // dentro de PilotoModal, que también escucha Escape en `window`. Sin esto,
    // un solo Escape cerraba AMBOS modales a la vez en vez de solo el de encima.
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="cc-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Auditoría técnica del cobro"
      onClick={onClose}
    >
      <div className="cc-modal-card cc-judge-audit-card" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cc-modal-close" onClick={onClose} aria-label="Cerrar auditoría">
          <XIcon size={15} />
        </button>
        <div className="eyebrow" style={{ fontSize: 10 }}>
          Auditoría técnica en vivo
        </div>
        <h3 style={{ margin: "4px 0 10px", fontSize: 17 }}>Evidencia real de este cobro</h3>

        {loading && <p className="cc-judge-audit-msg">Consultando…</p>}
        {error && <p className="cc-judge-audit-msg cc-judge-audit-error">{error}</p>}

        {data && (
          <>
            <div className="cc-judge-audit-grid">
              <div>
                <span>Estatus</span>
                <strong>{data.cobro.estatus}</strong>
              </div>
              <div>
                <span>Método</span>
                <strong>{data.cobro.metodo}</strong>
              </div>
              <div>
                <span>Referencia</span>
                <strong>#{data.cobro.numRef}</strong>
              </div>
              <div>
                <span>Webhook firmado</span>
                <strong>{data.firmaWebhook.recibido ? "Recibido ✓" : "Pendiente"}</strong>
              </div>
              <div>
                <span>CFDI 4.0</span>
                <strong>{data.cfdi?.uuidCfdi ? "Timbrado ✓" : "Pendiente"}</strong>
              </div>
              <div>
                <span>Kill switch</span>
                <strong style={{ color: data.killSwitch.pausado ? "var(--cc-danger)" : "var(--cc-ok)" }}>
                  {data.killSwitch.pausado ? "Pausado" : "Activo"}
                </strong>
              </div>
            </div>
            <pre className="cc-judge-audit-json">{JSON.stringify(data, null, 2)}</pre>
          </>
        )}
      </div>
    </div>
  );
}
