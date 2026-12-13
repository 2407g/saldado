/**
 * Botón "Código de jurado" de Saldado AI: con el código correcto se activa el
 * aviso Push CoDi al celular. La activación vive en una cookie firmada
 * httpOnly del servidor (7 días), así sobrevive recargas y nuevas entradas
 * sin guardar el código en claro en el navegador.
 *
 * El código NO se muestra en esta UI pública: está documentado en las
 * instrucciones de entrega del Portal del Hackatón.
 */
"use client";

import { useEffect, useState } from "react";

const MENSAJES: Record<string, string> = {
  incorrecto: "Ese código no es correcto. Revisa el de las instrucciones de entrega del Portal del Hackatón.",
  bloqueado: "Demasiados intentos. Espera unos minutos.",
  apagado: "El aviso al celular no está activo en este momento.",
};

export default function CodigoJurado({
  activo,
  onCambio,
}: {
  activo: boolean;
  onCambio: (activo: boolean) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [valor, setValor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revisando, setRevisando] = useState(false);

  // Al entrar o recargar, el servidor dice si la activación sigue vigente.
  useEffect(() => {
    let vivo = true;
    fetch("/api/saldado-ai/jurado")
      .then((r) => r.json().catch(() => ({})))
      .then((data: { estado?: string }) => {
        if (vivo && data.estado === "ok") onCambio(true);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
    // Solo al montar: onCambio es estable en la práctica (setState del padre).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        onCambio(true);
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

  async function quitar() {
    onCambio(false);
    try {
      await fetch("/api/saldado-ai/jurado", { method: "DELETE" });
    } catch {
      /* la cookie expira sola; la UI ya quedó sin Push */
    }
  }

  if (activo) {
    return (
      <p className="sai-jurado sai-jurado-activo" role="status">
        ✅ Push CoDi activado: pide el cobro con el número de celular y le llega el aviso Push
        (tope $100 por cobro). La activación se recuerda en este navegador.{" "}
        <button type="button" className="sai-jurado-link" onClick={quitar}>
          Quitar
        </button>
      </p>
    );
  }
  if (!abierto) {
    return (
      <p className="sai-jurado" role="status">
        Sin código de jurado, los cobros salen por enlace o QR, no por Push.{" "}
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
      <span className="sai-jurado-ayuda">
        El código está en las instrucciones de entrega del Portal del Hackatón.
      </span>
      {error ? <span className="sai-jurado-error" role="alert">{error}</span> : null}
    </form>
  );
}
