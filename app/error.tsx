"use client";

/**
 * Boundary de errores recuperables para rutas públicas de Saldado.
 */
import { useEffect } from "react";
import Link from "next/link";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app/error]", error.digest ?? error.message);
  }, [error]);

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#09090B",
        color: "#F5EFE6",
      }}
    >
      <div
        style={{
          maxWidth: 460,
          width: "100%",
          padding: 28,
          borderRadius: 16,
          background: "#131316",
          border: "1px solid rgba(212, 175, 55, 0.25)",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontFamily: "var(--font-mono)",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            color: "#D4AF37",
            marginBottom: 8,
          }}
        >
          Interrupción temporal
        </div>
        <h1 style={{ fontSize: 20, margin: "0 0 10px", fontWeight: 700 }}>
          No pudimos cargar esta vista
        </h1>
        <p style={{ fontSize: 13.5, color: "#A1A1AA", margin: "0 0 20px", lineHeight: 1.5 }}>
          Ocurrió un fallo inesperado al consultar los datos. Tus pagos e historial en producción permanecen seguros.
        </p>
        <pre data-debug style={{ fontSize: 11, whiteSpace: "pre-wrap", textAlign: "left", color: "#f88" }}>{String(error?.message)}{"\n"}{String(error?.stack).slice(0, 1500)}</pre>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={reset}
            style={{
              background: "#D4AF37",
              color: "#111216",
              border: 0,
              borderRadius: 10,
              padding: "10px 16px",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Reintentar
          </button>
          <Link
            href="/"
            style={{
              background: "transparent",
              color: "#F5EFE6",
              border: "1px solid rgba(255,255,255,0.16)",
              borderRadius: 10,
              padding: "10px 16px",
              fontWeight: 600,
              fontSize: 13,
              textDecoration: "none",
            }}
          >
            Ir al inicio
          </Link>
        </div>
      </div>
    </main>
  );
}
