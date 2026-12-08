import Link from "next/link";
import { ArrowRightIcon, SaldadoLogo, ShieldIcon, ZapIcon } from "@/components/Icons";

export const metadata = {
  title: "Iniciar sesión — Saldado",
  description:
    "Acceso de comercios a Saldado y acceso directo al entorno de demostración en producción para Hackatón México 2026.",
};

export default function LoginPage() {
  return (
    <main
      className="landing"
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "32px clamp(20px, 5vw, 56px) 48px",
      }}
    >
      <div style={{ maxWidth: 1020, width: "100%", margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <Link href="/" className="nav-brand">
          <SaldadoLogo size={28} />
          <span>Saldado</span>
        </Link>
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <Link className="nav-link" href="/precios">Precios</Link>
          <Link className="nav-link" href="/privacidad">Privacidad</Link>
        </div>
      </div>

      <section style={{ maxWidth: 520, width: "100%", margin: "40px auto" }}>
        <div className="finance-panel" style={{ gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldIcon size={18} style={{ color: "var(--gold)" }} />
            <span className="eyebrow">Acceso para Negocios</span>
          </div>

          <h1 style={{ fontSize: 28, margin: 0 }}>Entra a Saldado</h1>
          <p className="hint" style={{ margin: 0, lineHeight: 1.55 }}>
            Durante la evaluación de <strong>Hackatón México 2026</strong>, el tablero interactivo
            de <em>Taller Mecánico Torres</em> está abierto sin contraseña con teléfonos enmascarados
            y credenciales CRM por sesión.
          </p>

          <Link className="btn-lg btn-lg-primary" href="/demo" style={{ width: "100%" }}>
            <ZapIcon size={16} />
            Entrar al tablero en vivo (/demo)
            <ArrowRightIcon size={15} />
          </Link>

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
              ¿Ya tienes cuenta empresarial o quieres activar tu propia CLABE pey?
            </div>
            <p className="hint" style={{ fontSize: 12, margin: "0 0 10px" }}>
              Los conectores OAuth permanentes (HubSpot, Salesforce), rotación de secretos HMAC/MCP
              y llaves productivas de Facturapi se activan por negocio al registrar tu organización.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link className="btn btn-secondary btn-sm" href="/precios">
                Ver planes PyME
              </Link>
              <Link className="btn btn-secondary btn-sm" href="/privacidad">
                Aviso de Privacidad
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="landing-footer" style={{ maxWidth: 1020, width: "100%", margin: "0 auto", paddingInline: 0 }}>
        <span>SALDADO · COBRANZA AUTÓNOMA · HACKATÓN MÉXICO 2026</span>
        <Link href="/" style={{ color: "var(--muted)" }}>Volver al inicio</Link>
      </footer>
    </main>
  );
}
