/**
 * Botón "Código de jurado" de Saldado AI: con el código correcto se activa el
 * aviso Push CoDi al celular. El código se queda en sessionStorage (solo esta
 * pestaña) y el servidor lo revisa en cada mensaje.
 */
"use client";

import { useEffect, useState } from "react";

const LLAVE = "saldado-ai-jurado";

const MENSAJES: Record<string, string> = {
  incorrecto: "Ese código no es correcto.",
  bloqueado: "Demasiados intentos. Espera unos minutos.",
  apagado: "El aviso al celular no está activo en este momento.",
};

export function leerCodigoGuardado(): string | null {
  try {
    return window.sessionStorage.getItem(LLAVE);
  } catch {
    return null;
  }
}

export default function CodigoJurado({
  codigo,
  onCambio,
}: {
  codigo: string | null;
  onCambio: (codigo: string | null) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [valor, setValor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revisando, setRevisando] = useState(false);

  useEffect(() => {
    try {
      if (codigo) window.sessionStorage.setItem(LLAVE, codigo);
      else window.sessionStorage.removeItem(LLAVE);
    } catch {
      /* sin sessionStorage: el código vive solo en memoria */
    }
  }, [codigo]);

  async function activar(e: React.FormEvent) {
    e.preventDefault();
    if (!valor.trim() || revisando) return;
    setRevisando(true);
    setError(null);
    try {
      const res = await fetch("/api/saldado-ai/jurado", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ codigo: valor.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { estado?: string };
      if (data.estado === "ok") {
        onCambio(valor.trim());
        setAbierto(false);
        setValor("");
      } else {
        setError(MENSAJES[data.estado ?? ""] ?? "No pude revisar el código. Intenta de nuevo.");
      }
    } catch {
      setError("No pude revisar el código. Intenta de nuevo.");
    } finally {
      setRevisando(false);
    }
  }

  if (codigo) {
    return (
      <p className="sai-jurado sai-jurado-activo" role="status">
        Aviso al celular activado: pide el cobro con el número y le llega el Push CoDi.{" "}
        <button type="button" className="sai-jurado-link" onClick={() => onCambio(null)}>
          Quitar
        </button>
      </p>
    );
  }
  if (!abierto) {
    return (
      <p className="sai-jurado">
        <button type="button" className="sai-jurado-link" onClick={() => setAbierto(true)}>
          ¿Tienes código de jurado? Activa el aviso al celular
        </button>
      </p>
    );
  }
  return (
    <form className="sai-jurado sai-jurado-form" onSubmit={activar}>
      <input
        className="sai-jurado-input"
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        placeholder="Código de jurado"
        maxLength={64}
        aria-label="Código de jurado"
        autoComplete="off"
      />
      <button type="submit" className="sai-jurado-boton" disabled={revisando || !valor.trim()}>
        {revisando ? "Revisando…" : "Activar"}
      </button>
      {error ? <span className="sai-jurado-error" role="alert">{error}</span> : null}
    </form>
  );
}
