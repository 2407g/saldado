"use client";

/**
 * Modal amplio de QR CoDi 100% real (POST /api/cobros -> pey):
 * - Muestra QR real escaneable, monto exacto ($1.00 o $2.00 o total), detalle de parcialidad,
 *   referencia CoDi, contador regresivo de vigencia (10:00), Copiar enlace y estado en vivo
 *   vía Supabase Realtime ("Esperando transferencia CoDi real..." -> "Pagado ✓").
 * - Cero botones de "Simular pago".
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckIcon, CopyIcon, ExternalLinkIcon, QrCodeIcon, XIcon } from "@/components/Icons";
import { mxn, type CobroActivo } from "./types";

export default function QrCodiModal({
  open,
  onClose,
  cobro,
  clienteNombre,
  cuotaLabel,
  pagadoEnVivo,
  onOpenVerify,
}: {
  open: boolean;
  onClose: () => void;
  cobro: CobroActivo | null;
  clienteNombre: string;
  cuotaLabel?: string;
  pagadoEnVivo: boolean;
  onOpenVerify: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(600);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !cobro) return;
    setSecondsLeft(600);
    setCopied(false);
  }, [open, cobro]);

  useEffect(() => {
    if (!open || pagadoEnVivo || secondsLeft <= 0) return;
    const t = setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [open, pagadoEnVivo, secondsLeft]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !cobro) return null;

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");

  return (
    <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Cobro QR CoDi en vivo" onClick={onClose}>
      <div className="cc-modal-card" style={{ maxWidth: 460, padding: 24 }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cc-modal-close" onClick={onClose} aria-label="Cerrar modal QR">
          <XIcon size={15} />
        </button>

        <div className="eyebrow" style={{ fontSize: 10 }}>Cobro CoDi Real · API pey</div>
        <h3 style={{ margin: "4px 0 2px", fontSize: 20 }}>{clienteNombre}</h3>
        <div style={{ fontSize: 28, fontWeight: 800, color: pagadoEnVivo ? "var(--cc-ok)" : "var(--cc-gold)" }}>
          {mxn(cobro.montoCentavos)} MXN
        </div>
        {cuotaLabel && (
          <div style={{ fontSize: 12, color: "var(--cc-ok)", fontWeight: 600, marginTop: 2 }}>
            {cuotaLabel}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "center", margin: "16px 0" }}>
          {cobro.qrDataUrl ? (
            <img
              src={cobro.qrDataUrl}
              alt="Código QR CoDi para pago sin comisiones"
              style={{
                width: 220,
                height: 220,
                background: "#FFFFFF",
                padding: 12,
                borderRadius: 14,
                border: "1px solid var(--cc-border)",
              }}
            />
          ) : (
            <div style={{ padding: 24, borderRadius: 14, border: "1px dashed var(--cc-border)" }}>
              <QrCodeIcon size={56} />
            </div>
          )}
        </div>

        <div className="receipt-box" style={{ marginTop: 0, padding: "10px 14px" }}>
          <div className="kv">
            <span>Referencia CoDi</span>
            <code>#{cobro.numRef}</code>
          </div>
          {cuotaLabel && (
            <div className="kv">
              <span>Parcialidad</span>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{cuotaLabel}</span>
            </div>
          )}
          <div className="kv">
            <span>Vigencia QR</span>
            <code className="tabular">{mins}:{secs}</code>
          </div>
          <div className="kv">
            <span>Estado en vivo</span>
            <strong style={{ color: pagadoEnVivo ? "var(--cc-ok)" : "var(--cc-gold)" }}>
              {pagadoEnVivo ? "Pagado ✓" : "Esperando transferencia CoDi real…"}
            </strong>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          {pagadoEnVivo ? (
            <button type="button" className="btn" style={{ flex: 1 }} onClick={onOpenVerify}>
              <CheckIcon size={14} />
              Verificar CFDI 4.0 en vivo
            </button>
          ) : (
            cobro.paymentUrl && (
              <>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    await navigator.clipboard.writeText(cobro.paymentUrl ?? "");
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                >
                  <CopyIcon size={13} />
                  {copied ? "Enlace copiado ✓" : "Copiar enlace"}
                </button>
                <Link className="btn btn-secondary" href={`/pagar/${cobro.cobroId}`}>
                  <ExternalLinkIcon size={13} />
                  Abrir enlace
                </Link>
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
}
