"use client";

/**
 * Fila horizontal de 5 botones de acción de cobro CoDi / Voz IA / WhatsApp
 * para la columna derecha del dashboard Saldado.
 */
import { BellIcon, LinkIcon, PhoneIcon, QrCodeIcon, WhatsAppIcon } from "@/components/Icons";

interface FlujoCodiActionsRowProps {
  loadingCobro: boolean;
  showPushInput: boolean;
  payerPhone: string;
  onTogglePushInput: () => void;
  generarCobroMetodo: (metodo: "qr" | "pn" | "enlace", montoOverride?: number) => Promise<void>;
  onOpenQrModal: () => void;
  vapiDialing: boolean;
  waLoading: boolean;
  canContact: boolean;
  onRequirePhone: () => void;
  lanzarVapi: () => void;
  onEnviarWhatsApp: () => void;
}

export default function FlujoCodiActionsRow({
  loadingCobro,
  showPushInput,
  payerPhone,
  onTogglePushInput,
  generarCobroMetodo,
  onOpenQrModal,
  vapiDialing,
  waLoading,
  canContact,
  onRequirePhone,
  lanzarVapi,
  onEnviarWhatsApp,
}: FlujoCodiActionsRowProps) {
  return (
    <div className="cc-codi-5row">
      <button
        type="button"
        className={`cc-codi-rowbtn ${showPushInput ? "cc-codi-5btn-active" : ""}`}
        disabled={loadingCobro}
        onClick={() => {
          const digits = payerPhone.replace(/\D/g, "");
          if (/^\d{10}$/.test(digits)) {
            void generarCobroMetodo("pn");
          } else {
            onTogglePushInput();
          }
        }}
      >
        <BellIcon size={17} style={{ color: "var(--cc-muted)", flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div className="cc-codi-5btn-title">Push CoDi</div>
          <div className="cc-codi-5btn-sub">Notificación inmediata</div>
        </div>
      </button>

      <button
        type="button"
        className="cc-codi-rowbtn"
        disabled={loadingCobro}
        onClick={() => void generarCobroMetodo("enlace")}
      >
        <LinkIcon size={17} style={{ color: "var(--cc-muted)", flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div className="cc-codi-5btn-title">Enlace de pago</div>
          <div className="cc-codi-5btn-sub">Generar enlace seguro</div>
        </div>
      </button>

      <button
        type="button"
        className="cc-codi-rowbtn"
        disabled={loadingCobro}
        onClick={() => {
          void generarCobroMetodo("qr").then(() => onOpenQrModal());
        }}
      >
        <QrCodeIcon size={17} style={{ color: "var(--cc-muted)", flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div className="cc-codi-5btn-title">{loadingCobro ? "Generando…" : "QR CoDi"}</div>
          <div className="cc-codi-5btn-sub">Código QR para escanear</div>
        </div>
      </button>

      <button
        type="button"
        className="cc-codi-rowbtn cc-codi-rowbtn-gold"
        disabled={vapiDialing}
        onClick={() => {
          if (!canContact) {
            onRequirePhone();
            return;
          }
          lanzarVapi();
        }}
      >
        <PhoneIcon size={17} style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div className="cc-codi-5btn-title">{vapiDialing ? "Marcando…" : "Llamar con Voz IA"}</div>
          <div className="cc-codi-5btn-sub">Llamada con agente de voz</div>
        </div>
      </button>

      <button
        type="button"
        className="cc-codi-rowbtn"
        disabled={waLoading}
        onClick={() => {
          if (!canContact) {
            onRequirePhone();
            return;
          }
          onEnviarWhatsApp();
        }}
      >
        <WhatsAppIcon size={17} style={{ color: "var(--cc-ok)", flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <div className="cc-codi-5btn-title">{waLoading ? "Enviando…" : "Enviar WhatsApp"}</div>
          <div className="cc-codi-5btn-sub">Enviar por WhatsApp</div>
        </div>
      </button>
    </div>
  );
}
