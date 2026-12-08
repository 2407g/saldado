"use client";

/**
 * Modal centrado para "Ponte en los zapatos del deudor ($1.00 MXN)".
 * Mantiene montado PilotoCard cuando está oculto para conservar temporizador y logs Realtime.
 */
import { useEffect, type ReactNode } from "react";
import { XIcon } from "@/components/Icons";

export default function PilotoModal({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <div
      className="cc-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-hidden={!open}
      aria-label="Prueba real de cobranza en tu celular"
      style={{ display: open ? "flex" : "none" }}
      onClick={onClose}
    >
      <div className="cc-modal-card" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="cc-modal-close"
          onClick={onClose}
          aria-label="Cerrar ventana"
        >
          <XIcon size={15} />
        </button>
        {children}
      </div>
    </div>
  );
}
