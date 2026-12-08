"use client";

/**
 * "Ponte en los zapatos del deudor" — Modo Piloto Automático.
 *
 * El juez escribe su nombre + celular + consentimiento y suelta el mouse. Saldado:
 *   1. Crea su cuenta de $1.00 y le manda un WhatsApp/SMS real con el cobro CoDi;
 *   2. Muestra en vivo la "Actividad del Agente" leyendo logs_auditoria (Realtime);
 *   3. Si a los 35s no ha pagado, escala solo a una llamada de voz (Vapi).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { sanitizePhoneText } from "@/lib/privacy";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";
const ESCALA_MS = 35_000;

type Fase = "idle" | "activando" | "persiguiendo" | "respondiendo" | "escalando" | "pagado" | "error";

interface FeedItem {
  id: string;
  accion: string;
  detalle: string | null;
  meta?: Record<string, unknown> | null;
  creado_el: string;
}

const ETIQUETAS: Record<string, { tag: string; txt: string }> = {
  "piloto.iniciado": { tag: "PILOT", txt: "Piloto iniciado" },
  "mensaje.proactivo": { tag: "WA/SMS", txt: "Mensaje enviado al deudor" },
  "cobro.creado": { tag: "CODI", txt: "Cobro CoDi generado" },
  "twilio.mensaje": { tag: "WA/SMS", txt: "Respuesta del deudor procesada" },
  "agente.negociacion": { tag: "CLAUDE", txt: "Cerebro IA negoció el acuerdo" },
  "vapi.llamada": { tag: "VOZ", txt: "Llamada de voz iniciada" },
  "vapi.tool_cobro": { tag: "VOZ", txt: "Cobro disparado en la llamada" },
  "cobro.pagado": { tag: "PAID", txt: "Pago CoDi liquidado" },
  "cobro.parcial": { tag: "ABONO", txt: "Abono parcial recibido" },
  "cfdi.timbrado": { tag: "CFDI", txt: "CFDI 4.0 timbrado" },
  "webhook.recibido": { tag: "HOOK", txt: "Webhook pey recibido" },
  "cuenta.creada": { tag: "AGENDA", txt: "Deudor agregado a la agenda" },
  "cuenta.demo_creada": { tag: "DEMO", txt: "Cuenta demo creada" },
};

function label(accion: string): { tag: string; txt: string } {
  return ETIQUETAS[accion] ?? { tag: "EVENT", txt: accion };
}

export default function PilotoCard() {
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [consent, setConsent] = useState(false);
  const [fase, setFase] = useState<Fase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [canal, setCanal] = useState<string | null>(null);
  const [cuentaId, setCuentaId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(35);
  const [feed, setFeed] = useState<FeedItem[]>([]);

  const cuentaRef = useRef<string | null>(null);
  const faseRef = useRef<Fase>("idle");
  faseRef.current = fase;

  const limpiarTimer = () => {
    /* temporizador gobernado por effect de 1s */
  };

  const escalarAVapi = useCallback(async () => {
    if (!cuentaRef.current || faseRef.current === "pagado" || faseRef.current === "respondiendo") return;
    setFase("escalando");
    try {
      await fetch("/api/vapi/llamar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cuentaId: cuentaRef.current, telefono }),
      });
    } catch {
      /* el feed refleja el intento vía logs */
    }
  }, [telefono]);

  useEffect(() => {
    if (fase !== "persiguiendo") return;
    if (secondsLeft <= 0) {
      void escalarAVapi();
      return;
    }
    const id = setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [fase, secondsLeft, escalarAVapi]);

  useEffect(() => {
    const sb = supabaseBrowser();

    void sb
      .from("logs_auditoria")
      .select("id, accion, detalle, meta, creado_el")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .order("creado_el", { ascending: false })
      .limit(8)
      .then(({ data }) => {
        if (data) setFeed((data as FeedItem[]).slice().reverse());
      });

    const channel = sb
      .channel("piloto-feed")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "logs_auditoria" },
        (payload) => {
          const row = payload.new as FeedItem;
          setFeed((prev) => [...prev.slice(-30), row]);
          if (
            row.accion === "twilio.mensaje" &&
            cuentaRef.current &&
            String(row.meta?.cuentaId ?? "") === cuentaRef.current &&
            faseRef.current === "persiguiendo"
          ) {
            limpiarTimer();
            setFase("respondiendo");
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "cuentas_por_cobrar" },
        (payload) => {
          const row = payload.new as { id: string; estatus: string };
          if (row.id === cuentaRef.current && row.estatus === "pagada") {
            limpiarTimer();
            setFase("pagado");
          }
        },
      )
      .subscribe();

    return () => {
      limpiarTimer();
      void sb.removeChannel(channel);
    };
  }, []);

  async function iniciar() {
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
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo iniciar el piloto");

      cuentaRef.current = data.cuenta?.id ?? null;
      setCuentaId(data.cuenta?.id ?? null);
      setCanal(data.canal ?? null);
      if (data.aviso) setAviso(data.aviso);
      setSecondsLeft(35);
      setFase("persiguiendo");
    } catch (e) {
      setFase("error");
      setError(e instanceof Error ? e.message : "Error iniciando el piloto");
    }
  }

  const phoneOk = /^(\+?52)?\s*\d{10}$/.test(telefono.replace(/[\s-]/g, ""));
  const puedeIniciar = nombre.trim().length >= 2 && phoneOk && consent && fase === "idle";

  return (
    <div className="piloto">
      <div className="piloto-head">
        <span className="eyebrow">Ponte en los zapatos del deudor</span>
        <h2 className="piloto-title">
          Deja que la IA te cobre a ti<span className="gold">.</span>
        </h2>
        <p className="hint" style={{ margin: "6px 0 0" }}>
          Escribe tu nombre y tu celular. Recibes un cobro <strong>real de $1.00 MXN</strong> por WhatsApp,
          puedes responder para negociar con la IA y si no pagas en 35s, te llama por teléfono.
        </p>
      </div>

      {fase === "idle" || fase === "activando" || fase === "error" ? (
        <div className="piloto-form">
          <div className="piloto-inputs">
            <input
              className="input"
              placeholder="Tu nombre"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              maxLength={60}
            />
            <input
              className="input"
              type="tel"
              placeholder="Tu celular (+52, 10 dígitos)"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
            />
          </div>
          <label className="piloto-consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>
              Es mi número y autorizo recibir un WhatsApp/llamada con el cobro de prueba de $1.00 MXN.{" "}
              <Link
                href="/privacidad"
                target="_blank"
                style={{ color: "var(--cc-gold)", textDecoration: "underline" }}
              >
                Aviso de Privacidad
              </Link>
            </span>
          </label>
          <button
            className="btn"
            type="button"
            disabled={!puedeIniciar}
            style={{ width: "100%", padding: "11px" }}
            onClick={iniciar}
          >
            {fase === "activando" ? "Activando…" : "Iniciar cobranza autónoma ($1.00 MXN)"}
          </button>
          {error && <p className="hint" style={{ color: "var(--danger)", marginBottom: 0 }}>{error}</p>}
          <p className="hint" style={{ fontSize: 11, marginBottom: 0 }}>
            WhatsApp Sandbox: tu teléfono debe haber enviado <code>join &lt;palabra&gt;</code> al número de
            Twilio. Si no, cae a SMS automáticamente.
          </p>
        </div>
      ) : (
        <div className="piloto-live">
          <div className="piloto-status">
            {fase === "persiguiendo" && (
              <span className="badge badge-en_cobro">
                {canal === "sms" ? "SMS" : "WhatsApp"} enviado · Llamada Vapi en {secondsLeft}s
              </span>
            )}
            {fase === "respondiendo" && (
              <span className="badge badge-pagada">
                Contestaste · Negociando por WhatsApp/SMS (llamada pausada)
              </span>
            )}
            {fase === "escalando" && (
              <span className="badge badge-en_cobro">Escalando a llamada de voz…</span>
            )}
            {fase === "pagado" && (
              <span className="badge badge-pagada">Pagado — cuenta saldada ✓</span>
            )}
            {fase !== "pagado" && (
              <div style={{ display: "flex", gap: 8, marginLeft: "auto" }}>
                <button
                  className="btn btn-secondary btn-sm"
                  type="button"
                  onClick={escalarAVapi}
                  disabled={fase === "escalando"}
                >
                  Escalar a llamada ahora
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  type="button"
                  onClick={() => {
                    limpiarTimer();
                    setFase("idle");
                    cuentaRef.current = null;
                  }}
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
          {aviso && <p className="hint" style={{ color: "var(--warn)", marginTop: 8 }}>{aviso}</p>}
          {cuentaId && (
            <p className="hint" style={{ marginTop: 6 }}>
              Revisa tu teléfono. La agenda inferior se actualizará en vivo en cuanto abones o liquides.
            </p>
          )}
        </div>
      )}

      <div className="feed">
        <div className="eyebrow" style={{ marginBottom: 8 }}>Actividad del agente en vivo</div>
        {feed.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>Esperando la primera acción del agente…</p>
        ) : (
          <div className="feed-list">
            {feed.map((f, i) => {
              const l = label(f.accion);
              return (
                <div className="feed-item" key={`${f.id}-${i}`}>
                  <span className="feed-tag">{l.tag}</span>
                  <span className="feed-txt">{l.txt}</span>
                  {f.detalle && <span className="feed-det">{sanitizePhoneText(f.detalle)}</span>}
                  <span className="feed-time">
                    {new Date(f.creado_el).toLocaleTimeString("es-MX", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
