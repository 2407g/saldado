"use client";

/**
 * Carrusel "en vivo" de cobros CoDi reales para la landing.
 * Carga el feed de /api/cobros/recientes y se suscribe a Supabase Realtime:
 * cuando se genera o paga un cobro, el feed se refresca y la nueva tarjeta
 * entra al carrusel automáticamente (marquee continuo tipo Instagram).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";

interface CobroReciente {
  id: string;
  clienteNombre: string;
  concepto: string;
  metodo: string;
  montoCentavos: number;
  numRef: string;
  estatus: string;
  pagado: boolean;
  creadoEl: string;
  tieneCfdi: boolean;
}

const mxn = (c: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);

const METODO_LABEL: Record<string, string> = {
  qr: "QR CoDi",
  pn: "Push CoDi",
  enlace: "Enlace CoDi",
};

function CobroCard({ c }: { c: CobroReciente }) {
  const reciente = Date.now() - new Date(c.creadoEl).getTime() < 45_000;
  return (
    <div className={`cobro-live-card ${reciente ? "cobro-live-new" : ""}`}>
      <div className="cobro-live-top">
        <span className="cobro-live-metodo">{METODO_LABEL[c.metodo] ?? "CoDi"}</span>
        {c.pagado ? (
          <span className="badge badge-pagada">Pagado ✓</span>
        ) : (
          <span className="badge badge-en_cobro">En cobro</span>
        )}
      </div>
      <div className="cobro-live-monto">{mxn(c.montoCentavos)}</div>
      <div className="cobro-live-cliente">{c.clienteNombre}</div>
      <div className="cobro-live-concepto">{c.concepto}</div>
      <div className="cobro-live-foot">
        <span>Ref. #{c.numRef}</span>
        {c.tieneCfdi && <span className="cobro-live-cfdi">CFDI 4.0 ✓</span>}
      </div>
    </div>
  );
}

export default function CobrosEnVivo() {
  const [cobros, setCobros] = useState<CobroReciente[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cargar = useCallback(async () => {
    try {
      const res = await fetch("/api/cobros/recientes", { cache: "no-store" });
      const data = await res.json();
      if (data?.ok && Array.isArray(data.cobros)) setCobros(data.cobros as CobroReciente[]);
    } catch {
      /* feed opcional: si falla, la sección no se muestra */
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Realtime: cualquier cobro nuevo o pagado refresca el carrusel (con debounce).
  useEffect(() => {
    const sb = supabaseBrowser();
    const refetch = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => void cargar(), 800);
    };
    const channel = sb
      .channel("landing-cobros")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cobros" }, refetch)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "cobros" }, refetch)
      .subscribe();
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void sb.removeChannel(channel);
    };
  }, [cargar]);

  if (cobros.length === 0) return null;

  // Duplicamos la lista EXACTAMENTE x2 → el marquee a -50% hace loop perfecto.
  const track = [...cobros, ...cobros];

  return (
    <section className="section" id="cobros-reales" style={{ paddingBottom: "clamp(32px, 5vw, 56px)" }}>
      <div className="section-head">
        <span className="eyebrow">Pruebas y cobros reales</span>
        <h2 className="section-title">
          Cada cobro CoDi, en vivo<span className="gold">.</span>
        </h2>
        <p className="section-sub">
          Cobros reales generados contra la API productiva de pey durante nuestras pruebas. En
          cuanto se dispara uno nuevo —desde una llamada de voz, WhatsApp o el tablero— aparece
          aquí al instante.
        </p>
      </div>

      <div className="marquee" aria-label="Carrusel de cobros CoDi en vivo">
        <div className="marquee-track">
          {track.map((c, i) => (
            <CobroCard key={`${c.id}-${i}`} c={c} />
          ))}
        </div>
      </div>
    </section>
  );
}
