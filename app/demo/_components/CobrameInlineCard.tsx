"use client";

/**
 * Widget real "Cóbrame ($1.00 MXN)" en la franja superior de /demo.
 * Flujo conectado a POST /api/piloto, Supabase Realtime (cuentas + logs_auditoria)
 * y POST /api/vapi/llamar:
 *   1. Envía WhatsApp/SMS real con cobro CoDi de $1.00 MXN.
 *   2. Inicia cuenta regresiva visible de 35s.
 *   3. Si el usuario paga (`pagada`) o responde por WhatsApp/SMS (`twilio.mensaje`),
 *      cancela automáticamente el escalamiento a llamada.
 *   4. Si pasan los 35s sin respuesta ni pago, dispara la llamada real de Voz IA (Vapi).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PhoneIcon, ZapIcon } from "@/components/Icons";
import { sanitizeSensitiveText } from "@/lib/privacy";
import JudgeAuditModal, { type AuditoriaData } from "./JudgeAuditModal";
import JudgeModeTimeline, { type JudgeStageState } from "./JudgeModeTimeline";
import type { AuditLogItem, Cuenta, FacturaVistaItem } from "./types";

const ESCALA_SEG = 35;

type Fase = "idle" | "activando" | "persiguiendo" | "respondiendo" | "escalando" | "pagado" | "error";

interface CobroInfo {
  id: string;
  numRef: string | null;
}

export default function CobrameInlineCard({
  cuentas,
  logs,
  facturasVista,
  onCuentaCreada,
  onAutoClose,
}: {
  cuentas: Cuenta[];
  logs: AuditLogItem[];
  facturasVista: FacturaVistaItem[];
  onCuentaCreada: (cuenta: Cuenta) => void;
  onAutoClose?: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [consent, setConsent] = useState(false);
  const [fase, setFase] = useState<Fase>("idle");
  const [canal, setCanal] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cuentaId, setCuentaId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(ESCALA_SEG);
  const [cobroInfo, setCobroInfo] = useState<CobroInfo | null>(null);
  const [showAudit, setShowAudit] = useState(false);
  const [auditData, setAuditData] = useState<AuditoriaData | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const faseRef = useRef<Fase>("idle");
  faseRef.current = fase;
  const cuentaRef = useRef<string | null>(null);
  cuentaRef.current = cuentaId;
  const phoneRef = useRef<string>("");
  phoneRef.current = telefono;

  const escalarAVapi = useCallback(async () => {
    const id = cuentaRef.current;
    if (!id || faseRef.current === "pagado" || faseRef.current === "respondiendo") return;
    setFase("escalando");
    try {
      const res = await fetch("/api/vapi/llamar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cuentaId: id, telefono: phoneRef.current.trim() }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setAviso(d?.detail ?? "Llamada Vapi en espera o límite alcanzado.");
      }
    } catch {
      setAviso("No se pudo iniciar la llamada automática.");
    }
  }, []);

  // Escucha Realtime ya presente en `cuentas` (pago liquidado)
  useEffect(() => {
    if (!cuentaId) return;
    const c = cuentas.find((x) => x.id === cuentaId);
    if (c && c.estatus === "pagada" && faseRef.current !== "pagado") {
      setFase("pagado");
    }
  }, [cuentas, cuentaId]);

  // Escucha Realtime ya presente en `logs` (si el cliente contestó por WhatsApp/SMS)
  useEffect(() => {
    if (!cuentaId || faseRef.current !== "persiguiendo") return;
    const replied = logs.some(
      (l) => l.accion === "twilio.mensaje" && String(l.meta?.cuentaId ?? "") === cuentaId,
    );
    if (replied) {
      setFase("respondiendo");
    }
  }, [logs, cuentaId]);

  // Cuenta regresiva real 35s → 0s mientras esté en fase "persiguiendo"
  useEffect(() => {
    if (fase !== "persiguiendo") return;
    if (secondsLeft <= 0) {
      void escalarAVapi();
      return;
    }
    const id = setTimeout(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearTimeout(id);
  }, [fase, secondsLeft, escalarAVapi]);

  // Auto-cierre al CONFIRMAR el pago: muestra el "✓" ~4.5s y cierra la ventana.
  useEffect(() => {
    if (!onAutoClose || fase !== "pagado") return;
    const t = setTimeout(() => onAutoClose(), 4500);
    return () => clearTimeout(t);
  }, [fase, onAutoClose]);

  // Auto-cierre si NO hay pago: cierra la ventana tras un máximo desde que se
  // inició el cobro (cubre WhatsApp 35s + la llamada). Si ya se pagó, el efecto
  // de arriba la cierra antes.
  useEffect(() => {
    if (!onAutoClose || !cuentaId) return;
    const t = setTimeout(() => {
      if (faseRef.current !== "pagado") onAutoClose();
    }, 150_000);
    return () => clearTimeout(t);
  }, [cuentaId, onAutoClose]);

  async function iniciarCobro() {
    setError(null);
    setAviso(null);
    setFase("activando");
    try {
      const res = await fetch("/api/piloto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombre.trim(), telefono: telefono.trim(), consent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo iniciar el cobro");

      const created = data.cuenta as Cuenta | undefined;
      if (created) {
        setCuentaId(created.id);
        onCuentaCreada({
          ...created,
          cliente_tel: `••• ••• ${telefono.replace(/\D/g, "").slice(-4)}`,
          has_phone: true,
        });
      }
      setCobroInfo(data.cobroId ? { id: String(data.cobroId), numRef: data.numRef ?? null } : null);
      setCanal(data.canal ?? "whatsapp");
      setAviso(data.aviso ?? null);
      setSecondsLeft(ESCALA_SEG);
      setFase("persiguiendo");
    } catch (e) {
      setFase("error");
      setError(e instanceof Error ? e.message : "Error iniciando cobro");
    }
  }

  function reiniciar() {
    setFase("idle");
    setCuentaId(null);
    setSecondsLeft(ESCALA_SEG);
    setAviso(null);
    setError(null);
    setCobroInfo(null);
    setShowAudit(false);
    setAuditData(null);
    setAuditError(null);
  }

  async function abrirAuditoria() {
    if (!cobroInfo) return;
    setShowAudit(true);
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await fetch(`/api/cobros/${cobroInfo.id}/auditoria`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "No se pudo cargar la auditoría");
      setAuditData(data);
    } catch (e) {
      setAuditError(e instanceof Error ? e.message : "Error cargando auditoría");
    } finally {
      setAuditLoading(false);
    }
  }

  const facturaCfdi = cobroInfo ? facturasVista.find((f) => f.cobro_id === cobroInfo.id) : undefined;
  const judgeStages: JudgeStageState[] = [
    { id: "contacto", label: "WhatsApp/Voz IA iniciado", done: fase !== "idle" && fase !== "activando" && fase !== "error" },
    { id: "cobro", label: "Cobro CoDi emitido", done: Boolean(cobroInfo) },
    { id: "webhook", label: "Webhook firmado recibido", done: fase === "pagado" },
    { id: "cfdi", label: "CFDI 4.0 timbrado", done: Boolean(facturaCfdi?.uuid_cfdi) },
    { id: "cuadre", label: "Cuadre conciliado", done: fase === "pagado" },
  ];

  const phoneOk = /^(\+?52)?\s*\d{10}$/.test(telefono.replace(/[\s-]/g, ""));
  const puedeIniciar = nombre.trim().length >= 2 && phoneOk && consent && fase !== "activando";

  // Nunca exponemos detalles técnicos crudos (p. ej. el Account SID de Twilio
  // "AC…" o "exceeded the 5 daily messages limit") en la tarjeta de prueba.
  // `sanitizeSensitiveText` es la MISMA función que usa VozLogsView para que
  // ambas vistas digan exactamente lo mismo ante el mismo error de Twilio.
  const avisoLimpio = aviso ? (sanitizeSensitiveText(aviso)?.replace(/\s{2,}/g, " ").trim() || null) : null;

  return (
    <div className="cc-panel cc-voice-card cc-cobrame-card" id="cc-cobrame-widget">
      <div className="cc-voice-head">
        <span className="cc-voice-title">
          <ZapIcon size={13} style={{ color: "var(--cc-gold)", flexShrink: 0 }} />
          <span>PRUÉBALO EN TU CELULAR · $1.00 MXN</span>
        </span>
        <span className="cc-voice-status">
          {fase === "persiguiendo"
            ? `Llamando en ${secondsLeft}s`
            : fase === "respondiendo"
              ? "Contestaste · IA activa"
              : fase === "escalando"
                ? "Llamada Voz IA activa"
                : fase === "pagado"
                  ? "Pagado ✓"
                  : "WhatsApp → 35s → Voz IA"}
        </span>
      </div>

      {fase === "idle" || fase === "activando" || fase === "error" ? (
        <>
          <div className="cc-cobrame-row">
            <input
              className="input cc-cobrame-input"
              placeholder="Tu nombre"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              maxLength={60}
              aria-label="Tu nombre para cobro de prueba"
            />
            <input
              className="input cc-cobrame-input"
              type="tel"
              placeholder="Tu celular (10 díg.)"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              aria-label="Tu celular de 10 dígitos para cobro de prueba"
            />
            <button
              type="button"
              className="btn btn-sm cc-cobrame-btn"
              disabled={!puedeIniciar}
              onClick={iniciarCobro}
            >
              <ZapIcon size={13} />
              {fase === "activando" ? "Enviando…" : "Cóbrame ($1.00)"}
            </button>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <label className="cc-cobrame-consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Autorizo WhatsApp/SMS y llamada en 35s ($1.00 MXN).{" "}
                <Link
                  href="/privacidad"
                  target="_blank"
                  style={{ color: "var(--cc-gold)", textDecoration: "underline" }}
                >
                  Aviso de Privacidad
                </Link>
              </span>
            </label>
            {error && (
              <span style={{ fontSize: 10.5, color: "var(--cc-danger)", fontWeight: 600 }}>{error}</span>
            )}
          </div>
        </>
      ) : (
        <>
          <div
            className="cc-cobrame-statusrow"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}
          >
            <div style={{ fontSize: 11.5, fontWeight: 600 }}>
              {fase === "persiguiendo" && (
                <span>
                  {canal === "sms" ? "SMS" : "WhatsApp"} enviado con cobro CoDi · si no respondes ni pagas, llama en{" "}
                  <strong className="tabular" style={{ color: "var(--cc-gold)" }}>{secondsLeft}s</strong>
                </span>
              )}
              {fase === "respondiendo" && (
                <span style={{ color: "var(--cc-ok)" }}>
                  Respuesta recibida por WhatsApp/SMS · Negociación IA activa (llamada pausada)
                </span>
              )}
              {fase === "escalando" && (
                <span style={{ color: "var(--cc-gold)" }}>
                  <PhoneIcon size={12} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  Escalado a llamada telefónica Voz IA (Vapi)…
                </span>
              )}
              {fase === "pagado" && (
                <span style={{ color: "var(--cc-ok)" }}>Pago de $1.00 MXN liquidado ✓</span>
              )}
            </div>

            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              {fase === "persiguiendo" && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void escalarAVapi()}
                >
                  <PhoneIcon size={12} />
                  Llamar ya
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={reiniciar}>
                {fase === "pagado" ? "Nueva prueba" : "Cancelar"}
              </button>
            </div>
          </div>

          <div className="cc-voice-transcript">
            {avisoLimpio
              ? avisoLimpio
              : fase === "persiguiendo"
                ? `Cobro CoDi de $1.00 enviado por ${canal === "sms" ? "SMS" : "WhatsApp"}. Esperando tu pago o respuesta…`
                : fase === "respondiendo"
                  ? "Respuesta recibida · negociación por mensaje activa…"
                  : fase === "escalando"
                    ? "Llamada de Voz IA en curso…"
                    : fase === "pagado"
                      ? "Pago de $1.00 MXN recibido. ¡Gracias!"
                      : "Esperando respuesta o pago en tiempo real…"}
          </div>

          {cobroInfo && <JudgeModeTimeline stages={judgeStages} onOpenAudit={() => void abrirAuditoria()} />}
        </>
      )}

      <JudgeAuditModal
        open={showAudit}
        onClose={() => setShowAudit(false)}
        loading={auditLoading}
        error={auditError}
        data={auditData}
      />
    </div>
  );
}
