"use client";

/**
 * Experiencia híbrida en la landing (/):
 *   1. Carrusel horizontal tipo Instagram curado con cobros CoDi REALES ya pagados (sin duplicados).
 *      Al hacer clic en cualquier tarjeta, abre el modal con evidencia Banxico CEP, pey, UUID CFDI 4.0 y Merkle.
 *   2. Debajo, sección "Tu prueba en vivo" que empieza limpia con el botón "Cóbrame $1.00 MXN":
 *      el juez crea su propio cobro de $1.00 MXN (WhatsApp/SMS -> 35s -> Voz IA), aparece primero aquí
 *      y al pagarlo entra automáticamente al carrusel superior vía Realtime.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase-browser";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  PhoneIcon,
  ShieldIcon,
  XIcon,
  ZapIcon,
} from "@/components/Icons";

interface CobroReciente {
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

type PruebaFase =
  | "collapsed"
  | "form"
  | "activando"
  | "persiguiendo"
  | "respondiendo"
  | "escalando"
  | "pagado"
  | "error";

interface PruebaLive {
  cuentaId: string;
  cobroId: string | null;
  numRef: string | null;
  paymentUrl: string | null;
  canal: string;
  aviso: string | null;
  nombre: string;
}

const ESCALA_SEG = 35;

const mxn = (c: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);

const METODO_LABEL: Record<string, string> = {
  qr: "QR CoDi",
  pn: "Push CoDi",
  enlace: "Enlace CoDi",
};

function formatFecha(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function CobrosEnVivo() {
  const [cobros, setCobros] = useState<CobroReciente[]>([]);
  const [selectedProof, setSelectedProof] = useState<CobroReciente | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [liveVerify, setLiveVerify] = useState<{
    loading: boolean;
    verificado?: boolean;
    tx?: string | null;
    uuid?: string | null;
    err?: string;
  }>({ loading: false });

  // "Tu prueba en vivo" para el juez
  const [fase, setFase] = useState<PruebaFase>("collapsed");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(ESCALA_SEG);
  const [pruebaLive, setPruebaLive] = useState<PruebaLive | null>(null);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const faseRef = useRef<PruebaFase>("collapsed");
  faseRef.current = fase;
  const cuentaIdRef = useRef<string | null>(null);
  cuentaIdRef.current = pruebaLive?.cuentaId ?? null;
  const telRef = useRef<string>("");
  telRef.current = telefono;

  const cargar = useCallback(async () => {
    try {
      const res = await fetch("/api/cobros/recientes", { cache: "no-store" });
      const data = await res.json();
      if (data?.ok && Array.isArray(data.cobros)) setCobros(data.cobros as CobroReciente[]);
    } catch {
      /* feed opcional */
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!selectedProof) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedProof(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedProof]);

  const escalarAVapi = useCallback(async () => {
    const id = cuentaIdRef.current;
    if (!id || faseRef.current === "pagado" || faseRef.current === "respondiendo") return;
    setFase("escalando");
    try {
      await fetch("/api/vapi/llamar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cuentaId: id, telefono: telRef.current.trim() }),
      });
    } catch {
      /* fail-open */
    }
  }, []);

  // Temporizador 35s del flujo "Tu prueba en vivo"
  useEffect(() => {
    if (fase !== "persiguiendo") return;
    if (secondsLeft <= 0) {
      void escalarAVapi();
      return;
    }
    const id = setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [fase, secondsLeft, escalarAVapi]);

  // Realtime: actualiza el carrusel curado y detecta pago / respuesta del juez
  useEffect(() => {
    const sb = supabaseBrowser();
    const refetch = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => void cargar(), 700);
    };

    const channel = sb
      .channel("landing-cobros")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cobros" }, refetch)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cobros" }, refetch)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "cuentas_por_cobrar" },
        (payload) => {
          const row = payload.new as { id?: string; estatus?: string };
          if (cuentaIdRef.current && row.id === cuentaIdRef.current && row.estatus === "pagada") {
            setFase("pagado");
            refetch();
          }
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "logs_auditoria" },
        (payload) => {
          const row = payload.new as { accion?: string; meta?: Record<string, unknown> | null };
          if (
            row.accion === "twilio.mensaje" &&
            cuentaIdRef.current &&
            String(row.meta?.cuentaId ?? "") === cuentaIdRef.current &&
            faseRef.current === "persiguiendo"
          ) {
            setFase("respondiendo");
          }
        },
      )
      .subscribe();

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void sb.removeChannel(channel);
    };
  }, [cargar]);

  async function iniciarPruebaJuez() {
    setError(null);
    setFase("activando");
    try {
      const res = await fetch("/api/piloto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombre.trim(), telefono: telefono.trim(), consent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? data?.error ?? "No se pudo crear el cobro");

      setPruebaLive({
        cuentaId: String(data.cuenta?.id ?? ""),
        cobroId: data.cobroId ?? null,
        numRef: data.numRef ?? null,
        paymentUrl: data.paymentUrl ?? null,
        canal: String(data.canal ?? "whatsapp"),
        aviso: data.aviso ?? null,
        nombre: nombre.trim(),
      });
      setSecondsLeft(ESCALA_SEG);
      setFase("persiguiendo");
    } catch (e) {
      setFase("error");
      setError(e instanceof Error ? e.message : "Error creando tu cobro de prueba");
    }
  }

  function scrollCarousel(dir: -1 | 1) {
    if (!trackRef.current) return;
    trackRef.current.scrollBy({ left: dir * 280, behavior: "smooth" });
  }

  async function verificarEnVivo(proof: CobroReciente) {
    setLiveVerify({ loading: true });
    try {
      const url = `${proof.reciboUrl}&verify=${encodeURIComponent(proof.merkleRoot)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "No se pudo verificar");
      setLiveVerify({
        loading: false,
        verificado: Boolean(data.verificado),
        tx: data.cobro?.peyTransactionId ?? proof.peyTransactionId,
        uuid: data.factura?.uuidCfdi ?? proof.uuidCfdi,
      });
    } catch (e) {
      setLiveVerify({
        loading: false,
        err: e instanceof Error ? e.message : "Error verificando en vivo",
      });
    }
  }

  async function copiarDato(key: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  const phoneOk = /^(\+?52)?\s*\d{10}$/.test(telefono.replace(/[\s-]/g, ""));
  const puedeIniciar = nombre.trim().length >= 2 && phoneOk && consent && fase !== "activando";

  return (
    <section className="section" id="cobros-reales" style={{ paddingBottom: "clamp(32px, 5vw, 56px)" }}>
      <div className="section-head" style={{ marginBottom: 24 }}>
        <span className="eyebrow">Evidencia real verificable</span>
        <h2 className="section-title">
          Cobros reales CoDi liquidados<span className="gold">.</span>
        </h2>
        <p className="section-sub">
          Muestra curada de operaciones reales liquidadas directo vía Banxico CoDi y timbradas en
          CFDI 4.0. Haz clic en cualquier tarjeta para inspeccionar su referencia de Banxico, sello
          Merkle y factura SAT.
        </p>
      </div>

      {/* 1. Carrusel horizontal tipo Instagram (tarjetas únicas ya pagadas) */}
      {cobros.length > 0 && (
        <div className="ig-carousel-wrap">
          <button
            type="button"
            className="ig-carousel-btn ig-carousel-prev"
            aria-label="Desplazar cobros a la izquierda"
            onClick={() => scrollCarousel(-1)}
          >
            ‹
          </button>

          <div
            ref={trackRef}
            className="ig-carousel-track"
            aria-label="Carrusel de cobros reales liquidados"
          >
            {cobros.map((c) => {
              const reciente = Date.now() - new Date(c.pagadoEl ?? c.creadoEl).getTime() < 90_000;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCopiedKey(null);
                    setLiveVerify({ loading: false });
                    setSelectedProof(c);
                  }}
                  className={`cobro-live-card ig-card-interactive ${reciente ? "cobro-live-new" : ""}`}
                >
                  <div className="cobro-live-top">
                    <span className="cobro-live-metodo">{METODO_LABEL[c.metodo] ?? "CoDi"}</span>
                    <span className="badge badge-pagada">Pagado ✓</span>
                  </div>
                  <div className="cobro-live-monto">{mxn(c.montoCentavos)}</div>
                  <div className="cobro-live-cliente">{c.clienteNombre}</div>
                  <div className="cobro-live-concepto">{c.concepto}</div>
                  <div className="cobro-live-foot">
                    <span>Ref. #{c.numRef}</span>
                    {c.tieneCfdi && <span className="cobro-live-cfdi">CFDI 4.0 ✓</span>}
                  </div>
                  <div className="ig-card-hint">
                    <span>Ver prueba Banxico / CFDI</span>
                    <ArrowRightIcon size={12} />
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="ig-carousel-btn ig-carousel-next"
            aria-label="Desplazar cobros a la derecha"
            onClick={() => scrollCarousel(1)}
          >
            ›
          </button>
        </div>
      )}

      {/* 2. Sección "Tu prueba en vivo" debajo del carrusel */}
      <div className="live-judge-box" id="tu-prueba-en-vivo">
        <div className="live-judge-head">
          <div>
            <span className="eyebrow">Tu prueba en vivo</span>
            <h3 style={{ margin: "6px 0 4px", fontSize: 22 }}>
              Genera tu propio cobro real de $1.00 MXN
            </h3>
            <p className="hint" style={{ margin: 0, maxWidth: "60ch" }}>
              Primero viste cobros reales ya liquidados. Ahora haz el tuyo: aparece aquí al instante
              y, en cuanto lo pagas, se suma arriba al carrusel en vivo.
            </p>
          </div>

          {fase === "collapsed" && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-lg btn-lg-primary"
                onClick={() => setFase("form")}
              >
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
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                Autorizo recibir un cobro de prueba real de $1.00 MXN por WhatsApp/SMS y llamada si
                no respondo en 35s.{" "}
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
                onClick={iniciarPruebaJuez}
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
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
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
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void escalarAVapi()}>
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
                    setSecondsLeft(ESCALA_SEG);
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

      {/* Modal de evidencia: Opción 2 — Verificación en vivo 1-clic + PDF/XML + datos copiables + Banxico/SAT al pie */}
      {selectedProof && (
        <div
          className="proof-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Detalle de prueba real liquidada"
          onClick={() => setSelectedProof(null)}
        >
          <div className="proof-modal-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="proof-modal-close"
              onClick={() => setSelectedProof(null)}
              aria-label="Cerrar detalle"
            >
              <XIcon size={16} />
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <ShieldIcon size={16} style={{ color: "var(--ok)" }} />
              <span className="eyebrow" style={{ letterSpacing: "0.14em" }}>
                Comprobante Real Liquidado · CoDi + CFDI 4.0
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 22 }}>{selectedProof.clienteNombre}</h3>
                <div className="hint" style={{ fontSize: 13 }}>{selectedProof.concepto}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 28, fontWeight: 800, color: "var(--ok)" }}>
                  {mxn(selectedProof.montoCentavos)} MXN
                </div>
                <span className="badge badge-pagada">Pagado ✓</span>
              </div>
            </div>

            {/* Acción principal en 1 clic (sin captcha) */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              <button
                type="button"
                className="btn"
                disabled={liveVerify.loading}
                onClick={() => void verificarEnVivo(selectedProof)}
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
                <code>{formatFecha(selectedProof.pagadoEl ?? selectedProof.creadoEl)}</code>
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

            {/* Datos copiables en 1 clic */}
            <div style={{ marginTop: 12 }}>
              <div className="hint" style={{ fontSize: 11, marginBottom: 6 }}>
                Datos copiables en 1 clic:
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(
                  [
                    { k: "fecha", label: "Copiar fecha", val: formatFecha(selectedProof.pagadoEl ?? selectedProof.creadoEl) },
                    { k: "ref", label: "Copiar referencia", val: selectedProof.numRef },
                    { k: "monto", label: "Copiar monto", val: (selectedProof.montoCentavos / 100).toFixed(2) },
                    ...(selectedProof.uuidCfdi
                      ? [{ k: "uuid", label: "Copiar UUID", val: selectedProof.uuidCfdi }]
                      : []),
                  ] as const
                ).map((item) => (
                  <button
                    key={item.k}
                    type="button"
                    className="chip"
                    onClick={() => void copiarDato(item.k, item.val)}
                  >
                    <CopyIcon size={11} style={{ marginRight: 5, verticalAlign: "middle" }} />
                    {copiedKey === item.k ? "Copiado ✓" : item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Enlaces externos secundarios para verificación fuera del tablero */}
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
      )}
    </section>
  );
}
