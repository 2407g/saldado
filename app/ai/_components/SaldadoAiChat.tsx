"use client";

/**
 * Chat de Saldado AI. El usuario escribe en español y la IA ejecuta en vivo
 * las herramientas de Saldado; cada herramienta aparece como una tarjeta con
 * lo que hizo y lo que regresó, para que se vea que la IA de verdad opera.
 * Acepta nota de voz (dictado del navegador) y, cuando la petición es una
 * orden de cobro, muestra la orden completa paso a paso.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRightIcon, SaldadoLogo } from "@/components/Icons";
import { esOrden } from "@/lib/saldado-ai/orden";
import { limpiarTranscripcionVoz, MAX_MENSAJE_SALDADO_AI } from "@/lib/saldado-ai/voz";
import CodigoJurado from "./CodigoJurado";
import NotaDeVoz from "./NotaDeVoz";
import OrdenCompleta from "./OrdenCompleta";
import { TextoChat } from "./TextoChat";
import {
  enlacePago,
  etiquetaPaso,
  resumenPaso,
  type PasoVista,
} from "./pasos-legibles";

interface Turno {
  rol: "usuario" | "asistente";
  texto: string;
  pasos?: PasoVista[];
  contexto?: string;
  error?: boolean;
  voz?: boolean;
}

const ORDEN_MARIA =
  "Cóbrale a María lo que debe; si no puede todo, acuerda parcialidades y mándale el CoDi";
const PREGUNTA_PAGO = "¿Ya pagó?";

const EJEMPLOS = [
  { etiqueta: "¿Quién me debe más?", texto: "¿Quién me debe más?" },
  { etiqueta: "¿Quién me pagó hoy?", texto: "¿Quién me pagó hoy y qué falta facturar?" },
  { etiqueta: "Riesgo de mi cartera", texto: "Dame el reporte de riesgo de mi cartera" },
  {
    etiqueta: "Renegocia a 3 pagos",
    texto: "Redacta un recordatorio para quien más debe y renegocia a 3 pagos",
  },
  { etiqueta: "¿Pagas a mi proveedor?", texto: "¿Puedes pagarle a mi proveedor?" },
];

interface UltimoCobro {
  cobroId: string;
  numRef?: string;
  montoPesos?: number;
  metodo?: string;
  creadoEl?: string;
}

const LLAVE_ULTIMO_COBRO = "saldado-ai-ultimo-cobro";

function leerUltimoCobro(): UltimoCobro | null {
  try {
    const crudo = window.localStorage.getItem(LLAVE_ULTIMO_COBRO);
    if (!crudo) return null;
    const datos = JSON.parse(crudo) as UltimoCobro;
    return typeof datos.cobroId === "string" ? datos : null;
  } catch {
    return null;
  }
}

/** Recuerda el último cobro generado en este navegador, para «¿ya pagó?» tras recargar. */
function recordarCobro(pasos: PasoVista[]): UltimoCobro | null {
  for (const paso of [...pasos].reverse()) {
    if (!paso.ok || paso.nombre !== "saldado_generar_cobro_codi") continue;
    const r = paso.resultado as Record<string, unknown> | null;
    if (!r || typeof r.cobroId !== "string") continue;
    const cobro: UltimoCobro = {
      cobroId: r.cobroId,
      numRef: r.numRef != null ? String(r.numRef) : undefined,
      montoPesos: typeof r.montoPesos === "number" ? r.montoPesos : undefined,
      metodo: typeof r.metodo === "string" ? r.metodo : undefined,
      creadoEl: typeof r.creadoEl === "string" ? r.creadoEl : new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(LLAVE_ULTIMO_COBRO, JSON.stringify(cobro));
    } catch {
      /* sin localStorage: «¿ya pagó?» pedirá la referencia exacta */
    }
    return cobro;
  }
  return null;
}

function Paso({ p }: { p: PasoVista }) {
  const url = enlacePago(p);
  return (
    <details className={`sai-paso${p.ok ? "" : " sai-paso-error"}`}>
      <summary>
        <span className="sai-paso-punto" aria-hidden />
        <span className="sai-paso-nombre">{etiquetaPaso(p.nombre)}</span>
        <code className="sai-paso-tool">{p.nombre}</code>
        <span className="sai-paso-res">{resumenPaso(p)}</span>
      </summary>
      {url ? (
        <a
          className="sai-paso-link"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir enlace de pago ↗
        </a>
      ) : null}
      <pre className="sai-paso-json">
        {JSON.stringify(
          { entrada: p.entrada, resultado: p.resultado },
          null,
          2,
        )}
      </pre>
    </details>
  );
}

export default function SaldadoAiChat({
  incrustado = false,
}: {
  incrustado?: boolean;
}) {
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [origen, setOrigen] = useState<string | undefined>(undefined);
  const [pushActivo, setPushActivo] = useState(false);
  const [ultimoCobro, setUltimoCobro] = useState<UltimoCobro | null>(null);
  useEffect(() => setUltimoCobro(leerUltimoCobro()), []);
  useEffect(() => setOrigen(window.location.origin), []);
  const finRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turnos, pensando]);

  async function enviar(mensaje: string, voz = false) {
    const limpio = limpiarTranscripcionVoz(mensaje);
    if (!limpio || pensando) return;
    const historial = turnos
      .filter((t) => !t.error)
      .slice(-12)
      .map((t) => ({
        rol: t.rol,
        texto: t.texto.slice(0, 2000),
        contexto: t.contexto,
      }));
    setTurnos((prev) => [...prev, { rol: "usuario", texto: limpio, voz }]);
    setTexto("");
    setPensando(true);
    try {
      const res = await fetch("/api/saldado-ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mensaje: limpio, historial, ultimoCobroId: ultimoCobro?.cobroId, ultimoCobro }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        respuesta?: string;
        pasos?: PasoVista[];
        contexto?: string;
        error?: string;
        jurado?: string;
      };
      if (data.jurado === "ok") setPushActivo(true);
      else if (pushActivo && data.jurado) setPushActivo(false);
      const cobroNuevo = recordarCobro(data.pasos ?? []);
      if (cobroNuevo) setUltimoCobro(cobroNuevo);
      if (!res.ok || !data.respuesta) {
        setTexto(limpio);
        setAviso("No se envió. Tu mensaje quedó en el cuadro para reintentar.");
        setTurnos((prev) => [
          ...prev,
          {
            rol: "asistente",
            texto: data.error ?? "Algo falló. Intenta de nuevo.",
            error: true,
          },
        ]);
      } else {
        setTurnos((prev) => [
          ...prev,
          {
            rol: "asistente",
            texto: data.respuesta!,
            pasos: data.pasos ?? [],
            contexto: data.contexto,
          },
        ]);
      }
    } catch {
      setTexto(limpio);
      setAviso("No se envió. Tu mensaje quedó en el cuadro para reintentar.");
      setTurnos((prev) => [
        ...prev,
        {
          rol: "asistente",
          texto: "Sin conexión. Intenta de nuevo.",
          error: true,
        },
      ]);
    } finally {
      setPensando(false);
    }
  }

  // Dentro del tablero ya hay un <main>; ahí el cuerpo del chat es un div.
  const Cuerpo = incrustado ? "div" : "main";
  let ultimaOrden = -1;
  turnos.forEach((t, i) => {
    if (t.pasos && esOrden(t.pasos)) ultimaOrden = i;
  });
  const pasosOrden = turnos
    .slice(0, ultimaOrden + 1)
    .flatMap((t) => t.pasos ?? []);

  const vozProps = {
    onParcial: (t: string) => setTexto(limpiarTranscripcionVoz(t)),
    onFinal: (t: string) => void enviar(t, true),
    onAviso: setAviso,
  };

  return (
    <div className={`sai${incrustado ? " sai-incrustado" : ""}`}>
      {incrustado ? null : (
        <header className="sai-top">
          <Link href="/" className="sai-brand" aria-label="Saldado, inicio">
            <SaldadoLogo size={26} />
            <span>
              Saldado <b>AI</b>
            </span>
          </Link>
          <Link className="sai-top-link" href="/demo">
            Ver el tablero
            <ArrowRightIcon size={14} />
          </Link>
        </header>
      )}

      <Cuerpo className="sai-main">
        {turnos.length === 0 ? (
          <section className="sai-hola">
            <h1>¿A quién le cobramos hoy?</h1>
            <p>Háblale o escríbele como a tu cobrador.</p>
            <div className="sai-voz-hero">
              <NotaDeVoz grande deshabilitado={pensando} {...vozProps} />
            </div>
            {aviso ? (
              <p className="sai-voz-aviso sai-voz-aviso-hero" role="status">
                {aviso}
              </p>
            ) : null}
            <button
              type="button"
              className="sai-ejemplo sai-ejemplo-orden"
              onClick={() => enviar(ORDEN_MARIA)}
            >
              <span className="sai-ejemplo-etq">Prueba la orden completa</span>
              {ORDEN_MARIA}
            </button>
            <div className="sai-ejemplos">
              {EJEMPLOS.map((e) => (
                <button
                  key={e.texto}
                  type="button"
                  className="sai-ejemplo"
                  onClick={() => enviar(e.texto)}
                >
                  {e.etiqueta}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div className="sai-hilo" aria-live="polite">
          {turnos.map((t, i) => (
            <div
              key={i}
              className={`sai-turno sai-${t.rol}${t.error ? " sai-error" : ""}`}
            >
              {t.pasos && t.pasos.length > 0 ? (
                <div
                  className="sai-pasos"
                  aria-label="Herramientas que usó Saldado AI"
                >
                  {t.pasos.map((p, j) => (
                    <Paso key={j} p={p} />
                  ))}
                </div>
              ) : null}
              <div className="sai-burbuja">
                {t.voz ? (
                  <span className="sai-voz-etq">Nota de voz</span>
                ) : null}
                {t.rol === "asistente" ? (
                  <TextoChat texto={t.texto} origen={origen} />
                ) : (
                  t.texto
                )}
              </div>
              {i === ultimaOrden ? (
                <OrdenCompleta
                  pasos={pasosOrden}
                  ocupado={pensando}
                  onPreguntarPago={() => enviar(PREGUNTA_PAGO)}
                />
              ) : null}
            </div>
          ))}
          {pensando ? (
            <div className="sai-turno sai-asistente">
              <div className="sai-burbuja sai-pensando">
                Saldado AI está trabajando…
              </div>
            </div>
          ) : null}
          <div ref={finRef} />
        </div>
      </Cuerpo>

      <footer className="sai-pie">
        <form
          className="sai-form"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar(texto);
          }}
        >
          <NotaDeVoz deshabilitado={pensando} {...vozProps} />
          <input
            className="sai-input"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribe o manda una nota de voz"
            maxLength={MAX_MENSAJE_SALDADO_AI}
            aria-label="Mensaje para Saldado AI"
            disabled={pensando}
          />
          <button
            className="sai-enviar"
            type="submit"
            disabled={pensando || !texto.trim()}
          >
            Enviar
          </button>
        </form>
        {aviso && turnos.length > 0 ? (
          <p className="sai-voz-aviso" role="status">
            {aviso}
          </p>
        ) : null}
        <CodigoJurado activo={pushActivo} onCambio={setPushActivo} />
        {ultimoCobro ? (
          <p className="sai-aviso" role="status">
            Último cobro en este navegador: ${ultimoCobro.montoPesos?.toFixed(2) ?? "—"} por{" "}
            {ultimoCobro.metodo === "pn" ? "Push CoDi" : ultimoCobro.metodo ?? "CoDi"}
            {ultimoCobro.numRef ? `, ref. ${ultimoCobro.numRef}` : ""}. Pregunta «¿ya pagó?» y lo
            reviso en el historial real.
          </p>
        ) : null}
        <p className="sai-aviso">
          Datos de demostración. Un cobro CoDi solo se cobra si alguien lo paga.
        </p>
      </footer>
    </div>
  );
}
