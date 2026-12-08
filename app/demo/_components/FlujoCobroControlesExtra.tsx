"use client";

/**
 * Controles desplegables y estado en vivo de CoDi / Voz IA / RFC / Seguimientos dentro de FlujoCobroPanel.
 */
import type { Dispatch, SetStateAction } from "react";
import Link from "next/link";
import { CopyIcon, ExternalLinkIcon, QrCodeIcon } from "@/components/Icons";
import {
  REGIMENES_SAT,
  mxn,
  type CobroActivo,
  type CronReport,
  type DetalleResponse,
} from "./types";

interface Props {
  showPushInput: boolean;
  payerPhone: string;
  setPayerPhone: Dispatch<SetStateAction<string>>;
  loadingCobro: boolean;
  generarCobroMetodo: (metodo: "qr" | "pn" | "enlace", montoOverride?: number) => Promise<void>;
  showPhoneEdit: boolean;
  vapiPhone: string;
  setVapiPhone: Dispatch<SetStateAction<string>>;
  usarRfc: boolean;
  rfc: { tax_id: string; legal_name: string; tax_system: string; zip: string };
  setRfc: Dispatch<SetStateAction<{ tax_id: string; legal_name: string; tax_system: string; zip: string }>>;
  showAgendarForm: boolean;
  agendarForm: { dias: string; canal: "voz" | "whatsapp"; motivo: string };
  setAgendarForm: Dispatch<SetStateAction<{ dias: string; canal: "voz" | "whatsapp"; motivo: string }>>;
  agendarStatus: { loading: boolean; ok?: string; err?: string };
  agendarSeguimiento: () => void;
  detalle: DetalleResponse | null;
  cronState: { loading: boolean; report?: CronReport; err?: string };
  correrCron: (dryRun: boolean, seguimientoId?: string) => void;
  cancelarSeguimiento: (seguimientoId: string) => void;
  cobroError: string | null;
  waState: { loading: boolean; ok?: string; err?: string };
  vapiResult: {
    phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
    callId?: string | null;
    msg?: string;
    err?: string;
    cobroLive?: { numRef: string };
  };
  cobroActivo: CobroActivo | null;
  onOpenQrModal: () => void;
  copiedLink: boolean;
  onCopyPaymentUrl: (url: string) => Promise<void>;
}

export default function FlujoCobroControlesExtra({
  showPushInput,
  payerPhone,
  setPayerPhone,
  loadingCobro,
  generarCobroMetodo,
  showPhoneEdit,
  vapiPhone,
  setVapiPhone,
  usarRfc,
  rfc,
  setRfc,
  showAgendarForm,
  agendarForm,
  setAgendarForm,
  agendarStatus,
  agendarSeguimiento,
  detalle,
  cronState,
  correrCron,
  cancelarSeguimiento,
  cobroError,
  waState,
  vapiResult,
  cobroActivo,
  onOpenQrModal,
  copiedLink,
  onCopyPaymentUrl,
}: Props) {
  return (
    <>
      {showPushInput && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 10, display: "flex", gap: 8, alignItems: "center" }}>
          <input
            className="input"
            type="tel"
            inputMode="numeric"
            maxLength={10}
            placeholder="Celular 10 dígitos para Push CoDi"
            value={payerPhone}
            onChange={(e) => setPayerPhone(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-sm"
            disabled={loadingCobro || payerPhone.replace(/\D/g, "").length !== 10}
            onClick={() => void generarCobroMetodo("pn")}
          >
            Enviar Push
          </button>
        </div>
      )}

      {showPhoneEdit && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 10 }}>
          <input
            className="input"
            type="tel"
            placeholder="Celular de prueba (10 dígitos MX para Voz IA / WhatsApp)"
            value={vapiPhone}
            onChange={(e) => setVapiPhone(e.target.value)}
          />
          <div style={{ fontSize: 10.5, color: "var(--cc-muted)", marginTop: 4 }}>
            Solo en memoria de esta sesión para probar llamada o WhatsApp; nunca se guarda en público.
          </div>
        </div>
      )}

      {usarRfc && (
        <div className="form-grid" style={{ marginTop: 0 }}>
          <input className="input" placeholder="RFC" value={rfc.tax_id} onChange={(e) => setRfc((p) => ({ ...p, tax_id: e.target.value }))} />
          <input className="input" placeholder="Razón social" value={rfc.legal_name} onChange={(e) => setRfc((p) => ({ ...p, legal_name: e.target.value }))} />
          <select className="select" value={rfc.tax_system} onChange={(e) => setRfc((p) => ({ ...p, tax_system: e.target.value }))}>
            {REGIMENES_SAT.map((reg) => (
              <option key={reg.code} value={reg.code}>
                {reg.label}
              </option>
            ))}
          </select>
          <input className="input" placeholder="CP (5 dígitos)" maxLength={5} value={rfc.zip} onChange={(e) => setRfc((p) => ({ ...p, zip: e.target.value }))} />
        </div>
      )}

      {showAgendarForm && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 11 }}>
          <div className="form-grid" style={{ marginTop: 0 }}>
            <input
              className="input"
              type="number"
              min={1}
              max={90}
              value={agendarForm.dias}
              onChange={(e) => setAgendarForm((p) => ({ ...p, dias: e.target.value }))}
              placeholder="Días (1–90)"
            />
            <select
              className="select"
              value={agendarForm.canal}
              onChange={(e) => setAgendarForm((p) => ({ ...p, canal: e.target.value as "voz" | "whatsapp" }))}
            >
              <option value="voz">Llamada Voz IA (Vapi)</option>
              <option value="whatsapp">WhatsApp / SMS</option>
            </select>
            <input
              className="input"
              style={{ gridColumn: "1 / -1" }}
              value={agendarForm.motivo}
              onChange={(e) => setAgendarForm((p) => ({ ...p, motivo: e.target.value }))}
              placeholder="Motivo del seguimiento"
            />
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
            <button type="button" className="btn btn-sm" disabled={agendarStatus.loading} onClick={agendarSeguimiento}>
              {agendarStatus.loading ? "Agendando…" : "Guardar cita"}
            </button>
            {agendarStatus.ok && <span style={{ fontSize: 11.5, color: "var(--cc-ok)" }}>{agendarStatus.ok}</span>}
            {agendarStatus.err && <span style={{ fontSize: 11.5, color: "var(--cc-danger)" }}>{agendarStatus.err}</span>}
          </div>
        </div>
      )}

      {detalle?.seguimientos && detalle.seguimientos.length > 0 && (
        <div className="receipt-box" style={{ marginTop: 0, padding: 10 }}>
          <strong style={{ fontSize: 12 }}>Seguimientos programados</strong>
          <div className="installment-list" style={{ marginTop: 6 }}>
            {detalle.seguimientos.slice(0, 3).map((s) => (
              <div key={s.id} className="installment-row">
                <span style={{ fontSize: 11.5 }}>
                  {s.fechaTexto} · {s.canal === "voz" ? "Voz IA" : "WhatsApp"} — {s.motivo ?? "Cita"}
                </span>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span className="badge badge-vigente">{s.estatus}</span>
                  {s.estatus === "pendiente" && (
                    <>
                      <button type="button" className="btn btn-sm" disabled={cronState.loading} onClick={() => correrCron(false, s.id)}>
                        Ejecutar
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => cancelarSeguimiento(s.id)}>
                        Cancelar
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {cobroError && <p className="hint" style={{ color: "var(--cc-danger)", margin: 0 }}>{cobroError}</p>}
      {waState.ok && <p className="hint" style={{ color: "var(--cc-ok)", margin: 0, fontSize: 12 }}>{waState.ok}</p>}
      {waState.err && <p className="hint" style={{ color: "var(--cc-danger)", margin: 0, fontSize: 12 }}>{waState.err}</p>}

      {vapiResult.phase !== "idle" && (
        <div className="receipt-box" style={{ marginTop: 0, padding: "9px 12px" }}>
          <strong style={{ fontSize: 12 }}>Voz IA: </strong>
          <span style={{ fontSize: 12, color: vapiResult.phase === "error" ? "var(--cc-danger)" : "var(--cc-ok)" }}>
            {vapiResult.phase === "dialing"
              ? "Marcando al cliente…"
              : vapiResult.phase === "in_call"
                ? `En llamada (${vapiResult.callId ?? "en curso"})`
                : vapiResult.phase === "cobro_enviado"
                  ? `Cobro CoDi disparado en llamada (#${vapiResult.cobroLive?.numRef ?? ""})`
                  : vapiResult.msg ?? vapiResult.err}
          </span>
        </div>
      )}

      {cobroActivo && (
        <div
          className="receipt-box"
          style={{ marginTop: 0, padding: "10px 13px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}
        >
          <div>
            <strong style={{ fontSize: 12.5 }}>
              Cobro {cobroActivo.metodo === "pn" ? "Push CoDi" : cobroActivo.metodo === "qr" ? "QR CoDi" : "Enlace"} activo: {mxn(cobroActivo.montoCentavos)}
            </strong>
            <div style={{ fontSize: 11, color: "var(--cc-muted)", fontFamily: "var(--font-mono)" }}>
              Ref #{cobroActivo.numRef}
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {cobroActivo.qrDataUrl && (
              <button type="button" className="btn btn-sm" onClick={onOpenQrModal}>
                <QrCodeIcon size={12} />
                Abrir QR modal
              </button>
            )}
            {cobroActivo.paymentUrl && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void onCopyPaymentUrl(cobroActivo.paymentUrl ?? "")}
                >
                  <CopyIcon size={12} />
                  {copiedLink ? "Copiado ✓" : "Copiar enlace"}
                </button>
                <Link className="btn btn-secondary btn-sm" href={`/pagar/${cobroActivo.cobroId}`}>
                  <ExternalLinkIcon size={12} />
                  Abrir
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
