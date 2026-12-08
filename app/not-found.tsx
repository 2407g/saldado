/**
 * Página 404 limpia para rutas inexistentes o folios no encontrados en Saldado.
 */
import Link from "next/link";

export default function NotFound() {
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
          border: "1px solid rgba(212, 175, 55, 0.24)",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontFamily: "var(--font-mono)",
            color: "#D4AF37",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            marginBottom: 8,
          }}
        >
          404 · Ruta no disponible
        </div>
        <h1 style={{ fontSize: 22, margin: "0 0 10px", fontWeight: 700 }}>
          Esta página o folio no existe
        </h1>
        <p style={{ fontSize: 13.5, color: "#A1A1AA", margin: "0 0 20px", lineHeight: 1.5 }}>
          Verifica el enlace recibido o regresa al tablero en vivo de Saldado para continuar operando cobros CoDi.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <Link
            href="/"
            style={{
              background: "#D4AF37",
              color: "#111216",
              borderRadius: 10,
              padding: "10px 16px",
              fontWeight: 700,
              fontSize: 13,
              textDecoration: "none",
            }}
          >
            Ir al inicio
          </Link>
          <Link
            href="/demo"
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
            Abrir tablero /demo
          </Link>
        </div>
      </div>
    </main>
  );
}
