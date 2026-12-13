"use client";

/**
 * Chat de Saldado AI. El usuario escribe en español y la IA ejecuta en vivo
 * las herramientas de Saldado; cada herramienta aparece como una tarjeta con
 * lo que hizo y lo que regresó, para que se vea que la IA de verdad opera.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRightIcon, SaldadoLogo } from "@/components/Icons";
import { enlacePago, etiquetaPaso, resumenPaso, type PasoVista } from "./pasos-legibles";

interface Turno {
  rol: "usuario" | "asistente";
  texto: string;
  pasos?: PasoVista[];
  contexto?: string;
  error?: boolean;
}

const EJEMPLOS = [
  "¿Quién me debe más?",
  "¿Qué cuentas están vencidas?",
  "Negocia con quien más me debe un plan de 3 pagos",
  "¿Cuánto tengo por cobrar en total?",
];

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
        <a className="sai-paso-link" href={url} target="_blank" rel="noopener noreferrer">
          Abrir enlace de pago ↗
        </a>
      ) : null}
      <pre className="sai-paso-json">{JSON.stringify({ entrada: p.entrada, resultado: p.resultado }, null, 2)}</pre>
    </details>
  );
}

export default function SaldadoAiChat() {
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const finRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turnos, pensando]);

  async function enviar(mensaje: string) {
    const limpio = mensaje.trim();
    if (!limpio || pensando) return;
    const historial = turnos
      .filter((t) => !t.error)
      .slice(-12)
      .map((t) => ({ rol: t.rol, texto: t.texto.slice(0, 2000), contexto: t.contexto }));
    setTurnos((prev) => [...prev, { rol: "usuario", texto: limpio }]);
    setTexto("");
    setPensando(true);
    try {
      const res = await fetch("/api/saldado-ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mensaje: limpio, historial }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        respuesta?: string;
        pasos?: PasoVista[];
        contexto?: string;
        error?: string;
      };
      if (!res.ok || !data.respuesta) {
        setTurnos((prev) => [...prev, { rol: "asistente", texto: data.error ?? "Algo falló. Intenta de nuevo.", error: true }]);
      } else {
        setTurnos((prev) => [
          ...prev,
          { rol: "asistente", texto: data.respuesta!, pasos: data.pasos ?? [], contexto: data.contexto },
        ]);
      }
    } catch {
      setTurnos((prev) => [...prev, { rol: "asistente", texto: "Sin conexión. Intenta de nuevo.", error: true }]);
    } finally {
      setPensando(false);
    }
  }

  return (
    <div className="sai">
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

      <main className="sai-main">
        {turnos.length === 0 ? (
          <section className="sai-hola">
            <h1>La IA que cobra, negocia y te dice quién te debe.</h1>
            <p>
              Escríbele como a una persona. Saldado AI consulta la cartera, arma planes de pago dentro de tu política y
              genera cobros CoDi en vivo. Abajo de cada respuesta ves qué herramienta usó y qué regresó.
            </p>
            <div className="sai-ejemplos">
              {EJEMPLOS.map((e) => (
                <button key={e} type="button" className="sai-ejemplo" onClick={() => enviar(e)}>
                  {e}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div className="sai-hilo" aria-live="polite">
          {turnos.map((t, i) => (
            <div key={i} className={`sai-turno sai-${t.rol}${t.error ? " sai-error" : ""}`}>
              {t.pasos && t.pasos.length > 0 ? (
                <div className="sai-pasos" aria-label="Herramientas que usó Saldado AI">
                  {t.pasos.map((p, j) => (
                    <Paso key={j} p={p} />
                  ))}
                </div>
              ) : null}
              <div className="sai-burbuja">{t.texto}</div>
            </div>
          ))}
          {pensando ? (
            <div className="sai-turno sai-asistente">
              <div className="sai-burbuja sai-pensando">Saldado AI está trabajando…</div>
            </div>
          ) : null}
          <div ref={finRef} />
        </div>
      </main>

      <footer className="sai-pie">
        <form
          className="sai-form"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar(texto);
          }}
        >
          <input
            className="sai-input"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribe lo que quieras: ¿quién me debe más?"
            maxLength={600}
            aria-label="Mensaje para Saldado AI"
            disabled={pensando}
          />
          <button className="sai-enviar" type="submit" disabled={pensando || !texto.trim()}>
            Enviar
          </button>
        </form>
        <p className="sai-aviso">
          Datos de demostración. Los cobros son CoDi reales por QR o enlace y solo se cobran si alguien paga. Sin
          llamadas, WhatsApp ni SMS desde aquí.
        </p>
      </footer>
    </div>
  );
}
