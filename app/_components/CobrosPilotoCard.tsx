"use client";

/**
 * Sección interactiva "Tu prueba en vivo" ($1.00 MXN real vía WhatsApp/SMS + Vapi) en la landing.
 */
import Link from "next/link";
import { ArrowRightIcon, ExternalLinkIcon, PhoneIcon, ZapIcon } from "@/components/Icons";

export type PruebaFase =
  | "collapsed"
  | "form"
  | "activando"
  | "persiguiendo"
  | "respondiendo"
  | "escalando"
  | "pagado"
  | "error";

export interface PruebaLive {
  cuentaId: string;
  cobroId: string | null;
  numRef: string | null;
  paymentUrl: string | null;
  canal: string;
  aviso: string | null;
  nombre: string;
}

interface Props {
  fase: PruebaFase;
  setFase: (f: PruebaFase) => void;
  nombre: string;
  setNombre: (v: string) => void;
  telefono: string;
  setTelefono: (v: string) => void;
  consent: boolean;
  setConsent: (v: boolean) => void;
  error: string | null;
  setError: (v: string | null) => void;
  puedeIniciar: boolean;
  secondsLeft: number;
  pruebaLive: PruebaLive | null;
  setPruebaLive: (v: PruebaLive | null) => void;
  escalaSegDefault: number;
  onIniciarPrueba: () => Promise<void>;
  onEscalarVapi: () => Promise<void>;
  onResetSeconds: () => void;
}

export default function CobrosPilotoCard({
  fase,
  setFase,
  nombre,
  setNombre,
  telefono,
  setTelefono,
  consent,
  setConsent,
  error,
  setError,
  puedeIniciar,
  secondsLeft,
  pruebaLive,
  setPruebaLive,
  onIniciarPrueba,
  onEscalarVapi,
  onResetSeconds,
}: Props) {
  return (
    <div className="live-judge-box" id="tu-prueba-en-vivo">
      <div className="live-judge-head">
        <div>
          <span className="eyebrow">Tu prueba en vivo</span>
          <h3 style={{ margin: "6px 0 4px", fontSize: 22 }}>Genera tu propio cobro real de $1.00 MXN</h3>
          <p className="hint" style={{ margin: 0, maxWidth: "60ch" }}>
            Primero viste cobros reales ya liquidados. Ahora haz el tuyo: aparece aquí al instante y, en
            cuanto lo pagas, se suma arriba al carrusel en vivo.
          </p>
        </div>

        {fase === "collapsed" && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn-lg btn-lg-primary" onClick={() => setFase("form")}>
              <ZapIcon size={16} />
              Cóbrame $1.00 MXN
            </button>
            <Link className="btn-lg btn-lg-ghost" href="/demo">
              Abrir tablero completo
              <ArrowRightIcon size={14} />
            </Link>
          </div>
        )}
      </div>

      {(fase === "form" || fase === "activando" || fase === "error") && (
        <div style={{ marginTop: 18 }}>
          <div className="piloto-inputs" style={{ maxWidth: 680 }}>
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

          <label className="piloto-consent" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>
              Autorizo recibir un cobro de prueba real de $1.00 MXN por WhatsApp/SMS y llamada si no
              respondo en 35s.{" "}
              <Link
                href="/privacidad"
                target="_blank"
                style={{ color: "var(--gold)", textDecoration: "underline" }}
              >
                Aviso de Privacidad
              </Link>
            </span>
          </label>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            <button
              type="button"
              className="btn"
              disabled={!puedeIniciar}
              onClick={() => void onIniciarPrueba()}
              style={{ padding: "10px 20px" }}
            >
              <ZapIcon size={14} />
              {fase === "activando" ? "Generando cobro CoDi…" : "Cóbrame $1.00 MXN"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFase("collapsed");
                setError(null);
              }}
            >
              Cerrar
            </button>
          </div>
          {error && (
            <p className="hint" style={{ color: "var(--danger)", marginTop: 8, marginBottom: 0 }}>
              {error}
            </p>
          )}
        </div>
      )}

      {pruebaLive && (fase === "persiguiendo" || fase === "respondiendo" || fase === "escalando" || fase === "pagado") && (
        <div className="receipt-box" style={{ marginTop: 16 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>
                {pruebaLive.nombre} · $1.00 MXN
                {pruebaLive.numRef ? ` · Ref. #${pruebaLive.numRef}` : ""}
              </div>
              <div className="hint" style={{ fontSize: 12, marginTop: 3 }}>
                {fase === "persiguiendo" &&
                  `Cobro CoDi activo (${pruebaLive.canal === "sms" ? "SMS" : "WhatsApp"}) · Llamada automática Voz IA en ${secondsLeft}s si no respondes ni pagas`}
                {fase === "respondiendo" &&
                  "Contestaste por WhatsApp/SMS · Negociación IA activa (llamada pausada)"}
                {fase === "escalando" && "Llamada Voz IA (Vapi) disparada en vivo a tu celular…"}
                {fase === "pagado" && "¡Pagado! Tu cobro ya entró al carrusel real de arriba."}
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span className={`badge ${fase === "pagado" ? "badge-pagada" : "badge-en_cobro"}`}>
                {fase === "pagado" ? "Pagado ✓" : "En vivo"}
              </span>

              {pruebaLive.cobroId && fase !== "pagado" && (
                <Link className="btn btn-sm" href={`/pagar/${pruebaLive.cobroId}`}>
                  Pagar $1.00 MXN ahora
                  <ExternalLinkIcon size={12} />
                </Link>
              )}

              {fase === "persiguiendo" && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onEscalarVapi()}>
                  <PhoneIcon size={12} />
                  Llamar ya
                </button>
              )}

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setFase("form");
                  setPruebaLive(null);
                  onResetSeconds();
                }}
              >
                Nueva prueba
              </button>
            </div>
          </div>

          {pruebaLive.aviso && (
            <p className="hint" style={{ color: "var(--warn)", fontSize: 11.5, marginBottom: 0, marginTop: 8 }}>
              {pruebaLive.aviso}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
