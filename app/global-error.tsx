"use client";

/**
 * Boundary global de errores críticos en el layout raíz de Saldado.
 */
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app/global-error]", error.digest ?? error.message);
  }, [error]);

  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#09090B",
          color: "#F5EFE6",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 440,
            width: "100%",
            padding: 28,
            borderRadius: 16,
            background: "#131316",
            border: "1px solid rgba(212, 175, 55, 0.25)",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 20, margin: "0 0 10px", fontWeight: 700 }}>
            Error inesperado en Saldado
          </h1>
          <p style={{ fontSize: 13.5, color: "#A1A1AA", margin: "0 0 20px", lineHeight: 1.5 }}>
            Reinicia la vista para restablecer la conexión segura con la plataforma.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              background: "#D4AF37",
              color: "#111216",
              border: 0,
              borderRadius: 10,
              padding: "10px 18px",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Reintentar
          </button>
        </div>
      </body>
    </html>
  );
}
