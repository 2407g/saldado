"use client";

/**
 * Experiencia híbrida en la landing (/): carrusel de cobros reales liquidados
 * más sección interactiva "Tu prueba en vivo" ($1.00 MXN).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useCarruselAuto } from "./useCarruselAuto";
import { ArrowRightIcon } from "@/components/Icons";
import { supabaseBrowser } from "@/lib/supabase-browser";
import CobroProofModal, { type CobroReciente } from "./CobroProofModal";
import CobrosPilotoCard, { type PruebaFase, type PruebaLive } from "./CobrosPilotoCard";

const ESCALA_SEG = 35;

const mxn = (c: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);

const METODO_LABEL: Record<string, string> = {
  qr: "QR CoDi",
  pn: "Push CoDi",
  enlace: "Enlace CoDi",
};

export default function CobrosEnVivo() {
  const [cobros, setCobros] = useState<CobroReciente[]>([]);
  const [cifras, setCifras] = useState<{
    cobrosLiquidados: number;
    pesosCobradosCentavos: number;
    cfdiTimbrados: number;
  } | null>(null);
  const [selectedProof, setSelectedProof] = useState<CobroReciente | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [liveVerify, setLiveVerify] = useState<{
    loading: boolean;
    verificado?: boolean;
    tx?: string | null;
    uuid?: string | null;
    err?: string;
  }>({ loading: false });

  const [fase, setFase] = useState<PruebaFase>("collapsed");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(ESCALA_SEG);
  const [pruebaLive, setPruebaLive] = useState<PruebaLive | null>(null);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // En computadora el carrusel avanza solo, se frena con el cursor y lo sigue a los lados.
  useCarruselAuto(trackRef, wrapRef, cobros.length > 0);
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
      if (data?.ok && data.cifras) setCifras(data.cifras);
    } catch (err) {
      console.warn("[cobros-en-vivo] error consultando cobros recientes:", err instanceof Error ? err.message : "error");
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
    } catch (err) {
      console.warn("[cobros-en-vivo] aviso escalando a Vapi:", err instanceof Error ? err.message : "error");
    }
  }, []);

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
    // Sin las variables públicas de Supabase (p. ej. en una vista previa) la
    // sección se muestra igual, solo sin actualizaciones en tiempo real.
    let sb: ReturnType<typeof supabaseBrowser>;
    try {
      sb = supabaseBrowser();
    } catch {
      return;
    }
    const refetch = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => void cargar(), 700);
    };

    const dbChannel = sb
      .channel("landing-cobros")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cobros" }, refetch)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cobros" }, refetch)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cuentas_por_cobrar" }, (payload) => {
        const row = payload.new as { id?: string; estatus?: string };
        if (cuentaIdRef.current && row.id === cuentaIdRef.current && row.estatus === "pagada") {
          setFase("pagado");
          refetch();
        }
      })
      .subscribe();

    const broadcastChannel = sb
      .channel("saldado:demo")
      .on("broadcast", { event: "cobro_actualizado" }, (msg) => {
        const p = msg.payload as { cuentaId?: string; estatus?: string } | undefined;
        if (p && cuentaIdRef.current && p.cuentaId === cuentaIdRef.current && p.estatus === "pagada") {
          setFase("pagado");
        }
        refetch();
      })
      .subscribe();

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void sb.removeChannel(dbChannel);
      void sb.removeChannel(broadcastChannel);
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
      setLiveVerify({ loading: false, err: e instanceof Error ? e.message : "Error verificando en vivo" });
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
          Pagos CoDi reales en producción vía pey, cada uno con su CFDI 4.0 y recibo Merkle. Los nombres son de la
          demo; el dinero sí se movió. Haz clic en una tarjeta para verificarlo.
        </p>
      </div>

      {cifras && <CifrasEnVivo cifras={cifras} />}

      {cobros.length > 0 && (
        <div ref={wrapRef} className="ig-carousel-wrap">
          <button
            type="button"
            className="ig-carousel-btn ig-carousel-prev"
            aria-label="Desplazar cobros a la izquierda"
            onClick={() => trackRef.current?.scrollBy({ left: -280, behavior: "smooth" })}
          >
            ‹
          </button>

          <div ref={trackRef} className="ig-carousel-track" aria-label="Carrusel de cobros reales liquidados">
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
            onClick={() => trackRef.current?.scrollBy({ left: 280, behavior: "smooth" })}
          >
            ›
          </button>
        </div>
      )}
      {cobros.length > 1 && (
        <p className="ig-carousel-hint" aria-hidden="true">
          Desliza para ver más →
        </p>
      )}

      <CobrosPilotoCard
        fase={fase}
        setFase={setFase}
        nombre={nombre}
        setNombre={setNombre}
        telefono={telefono}
        setTelefono={setTelefono}
        consent={consent}
        setConsent={setConsent}
        error={error}
        setError={setError}
        puedeIniciar={puedeIniciar}
        secondsLeft={secondsLeft}
        pruebaLive={pruebaLive}
        setPruebaLive={setPruebaLive}
        escalaSegDefault={ESCALA_SEG}
        onIniciarPrueba={iniciarPruebaJuez}
        onEscalarVapi={escalarAVapi}
        onResetSeconds={() => setSecondsLeft(ESCALA_SEG)}
      />

      {selectedProof && (
        <CobroProofModal
          selectedProof={selectedProof}
          liveVerify={liveVerify}
          copiedKey={copiedKey}
          onClose={() => setSelectedProof(null)}
          onVerificarEnVivo={verificarEnVivo}
          onCopiarDato={copiarDato}
        />
      )}
    </section>
  );
}

/** Contador en vivo sobre el carrusel; una cifra en 0 no se muestra. */
function CifrasEnVivo({
  cifras,
}: {
  cifras: { cobrosLiquidados: number; pesosCobradosCentavos: number; cfdiTimbrados: number };
}) {
  const items = [
    { v: cifras.cobrosLiquidados, txt: cifras.cobrosLiquidados.toLocaleString("es-MX"), l: "cobros CoDi liquidados" },
    { v: cifras.pesosCobradosCentavos, txt: mxn(cifras.pesosCobradosCentavos), l: "cobrados por CoDi" },
    { v: cifras.cfdiTimbrados, txt: cifras.cfdiTimbrados.toLocaleString("es-MX"), l: "CFDI 4.0 timbrados" },
  ].filter((i) => i.v > 0);
  if (items.length === 0) return null;
  return (
    <div className="cobros-cifras" aria-label="Cifras en vivo de la base de datos">
      {items.map((i) => (
        <div key={i.l} className="cobros-cifra">
          <div className="cobros-cifra-v">{i.txt}</div>
          <div className="cobros-cifra-l">{i.l}</div>
        </div>
      ))}
    </div>
  );
}
