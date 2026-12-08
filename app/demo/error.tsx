"use client";

/**
 * Boundary de errores específico del tablero interactivo `/demo`.
 */
import { useEffect } from "react";
import Link from "next/link";

export default function DemoError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app/demo/error]", error.digest ?? error.message);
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
          maxWidth: 480,
          width: "100%",
          padding: 28,
          borderRadius: 16,
          background: "#131316",
          border: "1px solid rgba(212, 175, 55, 0.28)",
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontFamily: "var(--font-mono)",
            color: "#D4AF37",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            marginBottom: 8,
          }}
        >
          Tablero Saldado Demo
        </div>
        <h1 style={{ fontSize: 20, margin: "0 0 10px", fontWeight: 700 }}>
          El tablero sufrió una interrupción
        </h1>
        <p style={{ fontSize: 13.5, color: "#A1A1AA", margin: "0 0 20px", lineHeight: 1.5 }}>
          Puedes recargar la sesión de prueba de forma segura sin perder la sincronización con Supabase ni los cobros reales.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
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
            Reintentar tablero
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
            Volver a inicio
          </Link>
        </div>
      </div>
    </main>
  );
}
