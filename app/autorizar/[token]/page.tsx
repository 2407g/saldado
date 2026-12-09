/**
 * Página pública de consentimiento del cobro recurrente (Pix MX).
 * El cliente abre el enlace que le envió el negocio por WhatsApp, revisa el
 * monto/día y autoriza. El token firmado se decodifica aquí (servidor).
 */
import Link from "next/link";
import { verifyMandatoToken } from "@/lib/consent-token";
import ConfirmarAutorizacion from "./ConfirmarAutorizacion";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Autorizar cobro recurrente — Saldado",
  robots: { index: false, follow: false },
};

export default async function AutorizarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = verifyMandatoToken(token);

  if (!payload) {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#09090B", color: "#F5EFE6" }}>
        <div style={{ maxWidth: 440, width: "100%", padding: 28, borderRadius: 16, background: "#131316", border: "1px solid rgba(212,175,55,0.24)", textAlign: "center" }}>
          <div style={{ fontSize: 11, fontFamily: "var(--font-mono)", color: "#D4AF37", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 8 }}>
            Enlace no válido
          </div>
          <h1 style={{ fontSize: 22, margin: "0 0 10px", fontWeight: 700 }}>Este enlace expiró o no es válido</h1>
          <p style={{ fontSize: 13.5, color: "#A1A1AA", margin: "0 0 20px", lineHeight: 1.5 }}>
            Pídele al negocio que te comparta un nuevo enlace de autorización.
          </p>
          <Link href="/" style={{ background: "#D4AF37", color: "#111216", borderRadius: 10, padding: "10px 16px", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
            Ir a Saldado
          </Link>
        </div>
      </main>
    );
  }

  return (
    <ConfirmarAutorizacion
      token={token}
      negocio={payload.neg}
      clienteNombre={payload.nom}
      concepto={payload.con}
      montoCentavos={payload.mc}
      diaCobro={payload.dia}
      telefonoEnmascarado={payload.tel ? `•••• ${payload.tel.slice(-4)}` : ""}
    />
  );
}
