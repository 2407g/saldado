"use client";

/**
 * Botón de nota de voz de Saldado AI. Usa el dictado del navegador (Web
 * Speech API, es-MX): mientras hablas muestra el texto parcial y, al terminar,
 * manda la transcripción como mensaje del usuario. Si el navegador no deja
 * dictar, lo dice y deja escribir.
 */
import { useEffect, useRef, useState } from "react";
import { MENSAJES_MICROFONO, entornoNavegador, pedirMicrofono } from "./permisoMicrofono";
import { limpiarTranscripcionVoz } from "@/lib/saldado-ai/voz";

interface AlternativaVoz {
  transcript: string;
}
interface ResultadoVoz {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [indice: number]: AlternativaVoz;
}
interface EventoVoz {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [indice: number]: ResultadoVoz };
}
interface ErrorVoz {
  readonly error: string;
}
interface Reconocedor {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: EventoVoz) => void) | null;
  onerror: ((e: ErrorVoz) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type ConstructorReconocedor = new () => Reconocedor;

declare global {
  interface Window {
    SpeechRecognition?: ConstructorReconocedor;
    webkitSpeechRecognition?: ConstructorReconocedor;
  }
}

function constructorVoz(): ConstructorReconocedor | null {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

const ERRORES: Record<string, string> = {
  "not-allowed": MENSAJES_MICROFONO.denegado,
  "service-not-allowed": MENSAJES_MICROFONO.denegado,
  "no-speech": "No te escuché. Toca el micrófono e intenta otra vez.",
  "audio-capture": "No encontré micrófono en este equipo.",
  network: "El dictado necesita internet. Intenta otra vez.",
};

export const SIN_VOZ = "Tu navegador no deja dictar aquí. Escribe tu mensaje (el dictado funciona en Chrome, Edge y Safari).";

interface Props {
  grande?: boolean;
  deshabilitado?: boolean;
  onParcial: (texto: string) => void;
  onFinal: (texto: string) => void;
  onAviso: (texto: string | null) => void;
}

function Microfono({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
    </svg>
  );
}

export default function NotaDeVoz({ grande = false, deshabilitado = false, onParcial, onFinal, onAviso }: Props) {
  const [escuchando, setEscuchando] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const recRef = useRef<Reconocedor | null>(null);
  const textoRef = useRef("");

  useEffect(() => () => recRef.current?.abort(), []);

  async function alternar() {
    if (escuchando) {
      recRef.current?.stop();
      return;
    }
    if (preparando) return;
    const Ctor = constructorVoz();
    if (!Ctor) {
      onAviso(SIN_VOZ);
      return;
    }
    onAviso("Pidiendo permiso del micrófono…");
    setPreparando(true);
    const permiso = await pedirMicrofono(entornoNavegador());
    setPreparando(false);
    if (permiso !== "ok" && permiso !== "sin-acceso") {
      onAviso(MENSAJES_MICROFONO[permiso]);
      return;
    }
    const rec = new Ctor();
    rec.lang = "es-MX";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    textoRef.current = "";
    rec.onresult = (e) => {
      let texto = "";
      for (let i = 0; i < e.results.length; i++) texto += e.results[i]?.[0]?.transcript ?? "";
      textoRef.current = limpiarTranscripcionVoz(texto);
      onParcial(textoRef.current);
    };
    let fallo = false;
    rec.onerror = (e) => {
      if (e.error === "aborted") return;
      fallo = true;
      // Conserva lo transcrito en el cuadro para corregir/reintentar.
      if (textoRef.current) onParcial(textoRef.current);
      onAviso((ERRORES[e.error] ?? "No pude escucharte.") + " Tu transcripción quedó en el cuadro para reintentar.");
    };
    rec.onend = () => {
      setEscuchando(false);
      recRef.current = null;
      if (fallo) {
        if (textoRef.current) onParcial(textoRef.current);
        return;
      }
      onAviso(null);
      if (textoRef.current) onFinal(textoRef.current);
      else onAviso("No te escuché. Toca el micrófono e intenta otra vez, o escribe la orden.");
    };
    recRef.current = rec;
    onAviso("Escuchando… habla y toca el botón para enviar.");
    try {
      rec.start();
      setEscuchando(true);
    } catch {
      onAviso("No pude encender el micrófono. Intenta otra vez o escribe.");
    }
  }

  const etiqueta = escuchando
    ? "Escuchando… toca para enviar"
    : preparando
      ? "Pidiendo micrófono…"
      : grande
        ? "Manda una nota de voz"
        : "Nota de voz";
  return (
    <button
      type="button"
      className={`sai-mic${grande ? " sai-mic-grande" : ""}${escuchando ? " sai-mic-on" : ""}`}
      onClick={() => void alternar()}
      disabled={(deshabilitado && !escuchando) || preparando}
      aria-pressed={escuchando}
      aria-label={etiqueta}
      title={etiqueta}
    >
      <span className="sai-mic-icono">
        <Microfono size={grande ? 26 : 18} />
      </span>
      {grande ? <span className="sai-mic-texto">{etiqueta}</span> : null}
    </button>
  );
}
