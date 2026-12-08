"use client";

/**
 * Columna 3 del Command Center: Central de Cobros CoDi & Acciones.
 * - Selector de método CoDi (QR / Push 10 díg. / Enlace) + visor QR + RFC opcional.
 * - Botones de contacto directo: Llamar con Voz IA + Enviar WhatsApp/SMS + edición de número.
 * - Acordeón colapsado al pie: Simulador de chat en pantalla (sin teléfono).
 */
import type { Dispatch, SetStateAction } from "react";
import Link from "next/link";
import {
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  MessageIcon,
  PhoneIcon,
  QrCodeIcon,
} from "@/components/Icons";
import { REGIMENES_SAT, mxn, type ChatItem, type CobroActivo, type Cuenta } from "./types";

interface RfcState {
  tax_id: string;
  legal_name: string;
  tax_system: string;
  zip: string;
}

interface VapiResultState {
  phase: "idle" | "dialing" | "in_call" | "cobro_enviado" | "dry_run" | "error";
  callId?: string | null;
  mode?: string;
  msg?: string;
  script?: string;
  err?: string;
  cobroLive?: {
    cobroId: string;
    metodo: string;
    montoCentavos: number;
    numRef: string;
    paymentUrl: string | null;
  };
}

export default function CentralCobroPanel({
  activeCuenta,
  saldoCuentaActiva,
  montoACobrar,
  metodo,
  setMetodo,
  payerPhone,
  setPayerPhone,
  usarRfc,
  setUsarRfc,
  rfc,
  setRfc,
  loading,
  error,
  generarCobro,
  cobroActivo,
  copiedLink,
  setCopiedLink,
  vapiPhone,
  setVapiPhone,
  vapiPhonePreview,
  showPhoneEdit,
  setShowPhoneEdit,
  vapiResult,
  lanzarVapi,
  waState,
  enviarRecordatorioWhatsApp,
  chatInput,
  setChatInput,
  chatHistory,
  chatLoading,
  enviarNegociacion,
}: {
  activeCuenta: Cuenta | null;
  saldoCuentaActiva: number;
  montoACobrar: number;
  metodo: "qr" | "pn" | "enlace";
  setMetodo: Dispatch<SetStateAction<"qr" | "pn" | "enlace">>;
  payerPhone: string;
  setPayerPhone: Dispatch<SetStateAction<string>>;
  usarRfc: boolean;
  setUsarRfc: Dispatch<SetStateAction<boolean>>;
  rfc: RfcState;
  setRfc: Dispatch<SetStateAction<RfcState>>;
  loading: boolean;
  error: string | null;
  generarCobro: (montoOverride?: number) => void;
  cobroActivo: CobroActivo | null;
  copiedLink: boolean;
  setCopiedLink: Dispatch<SetStateAction<boolean>>;
  vapiPhone: string;
  setVapiPhone: Dispatch<SetStateAction<string>>;
  vapiPhonePreview: { e164: string; local10: string } | null;
  showPhoneEdit: boolean;
  setShowPhoneEdit: Dispatch<SetStateAction<boolean>>;
  vapiResult: VapiResultState;
  lanzarVapi: () => void;
  waState: { loading: boolean; ok?: string; err?: string };
  enviarRecordatorioWhatsApp: (montoOverride?: number, nota?: string) => void;
  chatInput: string;
  setChatInput: Dispatch<SetStateAction<string>>;
  chatHistory: ChatItem[];
  chatLoading: boolean;
  enviarNegociacion: (textoOverride?: string) => void;
}) {
  if (!activeCuenta) {
    return (
      <div className="cc-section-card">
        <p className="hint" style={{ margin: 0 }}>
          Selecciona una cuenta para generar su cobro CoDi o iniciar seguimiento.
        </p>
      </div>
    );
  }

  const cobroVisible = cobroActivo && cobroActivo.montoCentavos === montoACobrar ? cobroActivo : null;
  const canContact = Boolean(vapiPhonePreview || activeCuenta.has_phone);
  const maskedPhoneDisplay = vapiPhonePreview
    ? `••• ••• ${vapiPhonePreview.local10.slice(-4)}`
    : activeCuenta.cliente_tel ?? null;

  return (
    <>
      {/* Tarjeta principal: Central de Cobros CoDi */}
      <div className="cc-section-card" id="cc-central-codi">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            marginBottom: 10,
          }}
        >
          <strong style={{ fontSize: 13.5 }}>
            Cobrar por CoDi · <span className="tabular">{mxn(montoACobrar)}</span>
          </strong>
          <span className="pill" style={{ fontSize: 9.5 }}>0% comisión</span>
        </div>

        {saldoCuentaActiva > 0 ? (
          <>
            {/* Selector método CoDi */}
            <div className="tabs" style={{ marginBottom: 8 }}>
              {(
                [
                  { id: "qr", label: "QR CoDi" },
                  { id: "pn", label: "Push CoDi (10 díg.)" },
                  { id: "enlace", label: "Enlace de pago" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`tab ${metodo === m.id ? "tab-active" : ""}`}
                  style={{ flex: 1, justifyContent: "center", fontSize: 11, padding: "6px 7px" }}
                  onClick={() => setMetodo(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {metodo === "pn" && (
              <input
                className="input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="Celular 10 dígitos para Push CoDi"
                value={payerPhone}
                onChange={(e) => setPayerPhone(e.target.value)}
                style={{ marginBottom: 8 }}
              />
            )}

            {/* Visor QR / Cobro activo */}
            {cobroVisible ? (
              <div className="cc-qr-box">
                {cobroVisible.qrDataUrl ? (
                  <img src={cobroVisible.qrDataUrl} alt="QR de cobro CoDi" />
                ) : (
                  <div
                    style={{
                      width: 78,
                      height: 78,
                      borderRadius: 8,
                      display: "grid",
                      placeItems: "center",
                      background: "var(--cc-card)",
                      border: "1px solid var(--cc-border)",
                      color: "var(--cc-gold)",
                      flexShrink: 0,
                    }}
                  >
                    <QrCodeIcon size={32} />
                  </div>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>Escanea para pagar</div>
                  <div
                    style={{
                      fontSize: 11,
                      color: "var(--cc-muted)",
                      fontFamily: "var(--font-mono)",
                      marginTop: 2,
                    }}
                  >
                    {mxn(cobroVisible.montoCentavos)} · Ref #{cobroVisible.numRef}
                  </div>
                  {cobroVisible.paymentUrl && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(cobroVisible.paymentUrl ?? "");
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 2000);
                        }}
                      >
                        <CopyIcon size={12} />
                        {copiedLink ? "Copiado ✓" : "Copiar enlace"}
                      </button>
                      <Link className="btn btn-secondary btn-sm" href={`/pagar/${cobroVisible.cobroId}`}>
                        <ExternalLinkIcon size={12} />
                        Abrir
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="cc-qr-box">
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 8,
                    display: "grid",
                    placeItems: "center",
                    background: "var(--cc-card)",
                    border: "1px dashed var(--cc-border-strong)",
                    color: "var(--cc-muted)",
                    flexShrink: 0,
                  }}
                >
                  <QrCodeIcon size={28} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Cobro CoDi listo para emitir</div>
                  <div style={{ fontSize: 11, color: "var(--cc-muted)", marginTop: 2 }}>
                    Genera un QR CoDi, Push bancario o enlace SPEI por{" "}
                    <strong style={{ color: "var(--cc-text)" }}>{mxn(montoACobrar)}</strong>.
                  </div>
                </div>
              </div>
            )}

            {cobroVisible?.metodo === "pn" && (
              <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, margin: "4px 0 8px" }}>
                Push CoDi enviado al banco (folio {cobroVisible.codiId ?? cobroVisible.chargeId}).
              </p>
            )}
            {cobroVisible?.smsEnviado && (
              <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, margin: "4px 0 8px" }}>
                SMS con enlace enviado vía Twilio.
              </p>
            )}

            {/* RFC específico */}
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                fontSize: 11.5,
                color: "var(--cc-muted)",
                cursor: "pointer",
                marginTop: 6,
              }}
            >
              <input
                type="checkbox"
                checked={usarRfc}
                onChange={(e) => setUsarRfc(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>Facturar con RFC específico (timbra a XAXX010101000 por defecto)</span>
            </label>

            {usarRfc && (
              <div className="form-grid" style={{ marginTop: 8 }}>
                <input
                  className="input"
                  placeholder="RFC"
                  value={rfc.tax_id}
                  onChange={(e) => setRfc((p) => ({ ...p, tax_id: e.target.value }))}
                />
                <input
                  className="input"
                  placeholder="Razón social"
                  value={rfc.legal_name}
                  onChange={(e) => setRfc((p) => ({ ...p, legal_name: e.target.value }))}
                />
                <select
                  className="select"
                  value={rfc.tax_system}
                  onChange={(e) => setRfc((p) => ({ ...p, tax_system: e.target.value }))}
                >
                  {REGIMENES_SAT.map((reg) => (
                    <option key={reg.code} value={reg.code}>
                      {reg.label}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  placeholder="CP (5 dígitos)"
                  maxLength={5}
                  value={rfc.zip}
                  onChange={(e) => setRfc((p) => ({ ...p, zip: e.target.value }))}
                />
              </div>
            )}

            <button
              className="btn"
              type="button"
              disabled={loading}
              style={{ width: "100%", marginTop: 10, padding: "10px 14px" }}
              onClick={() => generarCobro()}
            >
              {loading
                ? "Generando cobro CoDi…"
                : `Generar ${
                    metodo === "qr" ? "QR CoDi" : metodo === "pn" ? "Push CoDi" : "Enlace"
                  } por ${mxn(montoACobrar)}`}
            </button>

            {error && (
              <p className="hint" style={{ color: "var(--cc-danger)", fontSize: 12, marginTop: 8, marginBottom: 0 }}>
                Error: {error}
              </p>
            )}
          </>
        ) : (
          <p className="hint" style={{ fontSize: 12, margin: 0 }}>
            Esta cuenta no tiene saldo pendiente por cobrar.
          </p>
        )}
      </div>

      {/* Tarjeta de Contacto Directo: Llamar Voz IA / WhatsApp + Editar Número */}
      {saldoCuentaActiva > 0 && (
        <div className="cc-section-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <button
            className="btn"
            type="button"
            disabled={vapiResult.phase === "dialing" || !canContact}
            onClick={lanzarVapi}
            style={{ width: "100%", padding: "10px 14px" }}
          >
            <PhoneIcon size={15} />
            {vapiResult.phase === "dialing" ? "Marcando…" : "Llamar con Voz IA"}
          </button>

          <button
            className="btn btn-secondary"
            type="button"
            disabled={waState.loading || !canContact}
            onClick={() => enviarRecordatorioWhatsApp(montoACobrar)}
            style={{ width: "100%", padding: "9px 14px" }}
          >
            <MessageIcon size={15} />
            {waState.loading ? "Enviando…" : "Enviar WhatsApp / SMS"}
          </button>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "var(--cc-muted)", fontFamily: "var(--font-mono)" }}>
              {maskedPhoneDisplay ? `Tel registrado (${maskedPhoneDisplay})` : "Sin teléfono — ingresa uno para probar"}
            </span>
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={() => setShowPhoneEdit((v) => !v)}
            >
              <EditIcon size={12} />
              {showPhoneEdit ? "Listo" : "Usar otro número"}
            </button>
          </div>

          {showPhoneEdit && (
            <div>
              <input
                className="input"
                type="tel"
                placeholder="Celular destino (10 dígitos MX)"
                value={vapiPhone}
                onChange={(e) => setVapiPhone(e.target.value)}
              />
              <p className="hint" style={{ fontSize: 10.5, marginTop: 5, marginBottom: 0 }}>
                {vapiPhonePreview
                  ? `Listo para llamar o enviar a ••• ••• ${vapiPhonePreview.local10.slice(-4)}`
                  : "Ingresa un celular mexicano de 10 dígitos (nunca se muestra completo en público)."}
              </p>
            </div>
          )}

          {waState.ok && (
            <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, margin: 0 }}>
              {waState.ok}
            </p>
          )}
          {waState.err && (
            <p className="hint" style={{ color: "var(--cc-danger)", fontSize: 11.5, margin: 0 }}>
              {waState.err}
            </p>
          )}

          {vapiResult.phase !== "idle" && (
            <div className="receipt-box" style={{ marginTop: 2, padding: "9px 11px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 12 }}>Estado Llamada Voz IA</strong>
                {vapiResult.phase === "dialing" && <span className="badge badge-en_cobro">Marcando…</span>}
                {vapiResult.phase === "in_call" && <span className="badge badge-en_cobro">En llamada</span>}
                {vapiResult.phase === "cobro_enviado" && <span className="badge badge-pagada">Cobro enviado ✓</span>}
                {vapiResult.phase === "dry_run" && <span className="pill">Dry Run</span>}
                {vapiResult.phase === "error" && <span className="badge badge-vencida">Error</span>}
              </div>
              {vapiResult.phase === "in_call" && (
                <p className="hint" style={{ fontSize: 11.5, marginBottom: 0, marginTop: 5 }}>
                  En llamada {vapiResult.callId ? `(${vapiResult.callId})` : ""}. Al acordar pago, el cobro aparece en vivo.
                </p>
              )}
              {vapiResult.phase === "cobro_enviado" && vapiResult.cobroLive && (
                <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, marginBottom: 0, marginTop: 5 }}>
                  CoDi disparado en llamada: {mxn(vapiResult.cobroLive.montoCentavos)} · Ref #{vapiResult.cobroLive.numRef}
                </p>
              )}
              {vapiResult.phase === "dry_run" && vapiResult.msg && (
                <p className="hint" style={{ color: "var(--cc-ok)", fontSize: 11.5, marginBottom: 0, marginTop: 5 }}>
                  {vapiResult.msg}
                </p>
              )}
              {vapiResult.phase === "error" && vapiResult.err && (
                <p className="hint" style={{ color: "var(--cc-danger)", fontSize: 11.5, marginBottom: 0, marginTop: 5 }}>
                  {vapiResult.err}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Acordeón colapsado al pie: Simulador de chat en pantalla (persistente por cuenta) */}
      {saldoCuentaActiva > 0 && (
        <details
          className="sim-accordion"
          style={{ marginTop: 0 }}
          open={chatHistory.length > 0 || chatLoading ? true : undefined}
        >
          <summary>
            Simulador de chat en pantalla {chatHistory.length > 0 ? `(${chatHistory.length})` : "(sin teléfono)"}
          </summary>
          <div className="chat-box" style={{ border: 0, borderRadius: 0 }}>
            <p className="hint" style={{ marginTop: 0, fontSize: 11.5 }}>
              Simulador web de WhatsApp (negocia sobre {mxn(saldoCuentaActiva)}).
            </p>
            <div className="chips">
              {[
                "¿Puedo pagarlo en 2 pagos?",
                "Si pago hoy ¿hay descuento?",
                "Pago el total ahora",
                "Hoy no tengo dinero, llámame en 15 días",
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="chip"
                  disabled={chatLoading}
                  onClick={() => enviarNegociacion(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>

            {(chatHistory.length > 0 || chatLoading) && (
              <div className="chat-log">
                {chatHistory.map((m, idx) => (
                  <div key={idx} className={`msg ${m.role === "user" ? "msg-user" : "msg-bot"}`}>
                    {m.badge && (
                      <div className="pill" style={{ marginBottom: 4, display: "inline-block" }}>
                        {m.badge}
                      </div>
                    )}
                    <div>{m.text}</div>
                  </div>
                ))}
                {chatLoading && (
                  <div className="msg msg-bot" style={{ color: "var(--cc-muted)", fontStyle: "italic" }}>
                    Agente IA consultando política y redactando…
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="input"
                placeholder="Escribe como el deudor…"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void enviarNegociacion();
                }}
              />
              <button
                className="btn btn-sm"
                type="button"
                disabled={chatLoading || !chatInput.trim()}
                onClick={() => enviarNegociacion()}
              >
                {chatLoading ? "…" : "Enviar"}
              </button>
            </div>
          </div>
        </details>
      )}
    </>
  );
}
