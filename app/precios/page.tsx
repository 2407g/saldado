import Link from "next/link";
import { ArrowRightIcon, CheckIcon, SaldadoLogo } from "@/components/Icons";

export const metadata = {
  title: "Precios — Saldado",
  description:
    "Planes transparentes para PyMEs en México: 0% comisión en cobros CoDi, Voz IA en español mexicano y timbrado CFDI 4.0 automático.",
};

const PLANES = [
  {
    name: "PyME CoDi",
    price: "$0 MXN / mes",
    desc: "Ideal para comenzar a recuperar cartera sin intermediarios ni comisiones por transacción.",
    features: [
      "0% comisión en todos los cobros CoDi vía pey",
      "Agenda de cuentas + importación Google Sheets",
      "Timbrado CFDI 4.0 (Público en General o con RFC)",
      "Recibo criptográfico Merkle SHA-256 verificable",
    ],
    cta: "Probar gratis en vivo",
    href: "/demo",
    featured: false,
  },
  {
    name: "Autónomo IA",
    price: "$990 MXN / mes",
    desc: "Recuperación omnicanal 24/7 con Voz IA (Vapi), WhatsApp / SMS y política configurable.",
    features: [
      "Todo lo de PyME CoDi con 0% comisión en CoDi",
      "Llamadas salientes con Voz IA (español mexicano)",
      "Negociación por WhatsApp / SMS con parcialidades",
      "Cron autónomo diario de cuotas y callbacks",
    ],
    cta: "Solicitar acceso",
    href: "/login",
    featured: true,
  },
  {
    name: "ERP & Multi-Sucursal",
    price: "A medida",
    desc: "Integración bidireccional con HubSpot, Salesforce, Alegra, Bind ERP y Servidor MCP.",
    features: [
      "OAuth multi-tenant + Webhooks HMAC-SHA256",
      "Servidor MCP dedicado para tus agentes IA",
      "Múltiples CLABEs / negocios aislados por RLS",
      "SLA empresarial y soporte directo de ingeniería",
    ],
    cta: "Ver conectores en demo",
    href: "/demo",
    featured: false,
  },
];

export default function PreciosPage() {
  return (
    <main className="landing" style={{ minHeight: "100vh", padding: "32px clamp(20px, 5vw, 56px) 64px" }}>
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 40, flexWrap: "wrap" }}>
          <Link href="/" className="nav-brand">
            <SaldadoLogo size={28} />
            <span>Saldado</span>
          </Link>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <Link className="nav-link" href="/login">Iniciar sesión</Link>
            <Link className="btn btn-sm" href="/demo">
              Abrir tablero en vivo
              <ArrowRightIcon size={13} />
            </Link>
          </div>
        </div>

        <div style={{ maxWidth: 680, marginBottom: 34 }}>
          <span className="eyebrow">Economía sin comisiones bancarias</span>
          <h1 style={{ fontSize: "clamp(30px, 4.5vw, 48px)", margin: "10px 0 12px", lineHeight: 1.06 }}>
            Deja de regalar 4.176% en cada cobro<span className="gold">.</span>
          </h1>
          <p className="section-sub" style={{ marginTop: 0 }}>
            Los cobros vía CoDi van directo a tu CLABE mediante <strong>pey</strong> con 0% de
            comisión. Solo pagas por automatización de Voz IA, WhatsApp y conectores empresariales.
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 18 }}>
          {PLANES.map((plan) => (
            <section
              key={plan.name}
              className="finance-panel"
              style={{
                borderColor: plan.featured ? "rgba(212, 175, 55, 0.55)" : undefined,
                boxShadow: plan.featured ? "var(--glow-gold)" : undefined,
              }}
            >
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong style={{ fontSize: 18 }}>{plan.name}</strong>
                  {plan.featured && <span className="badge badge-vigente">Recomendado</span>}
                </div>
                <div style={{ fontSize: 28, fontWeight: 800, color: "var(--gold)", margin: "12px 0 6px" }}>
                  {plan.price}
                </div>
                <p className="hint" style={{ fontSize: 13, margin: "0 0 16px" }}>{plan.desc}</p>
                <ul style={{ listStyle: "none", padding: 0, margin: "0 0 22px", display: "grid", gap: 9 }}>
                  {plan.features.map((f) => (
                    <li key={f} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13 }}>
                      <CheckIcon size={15} style={{ color: "var(--ok)", flexShrink: 0, marginTop: 2 }} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Link
                href={plan.href}
                className={plan.featured ? "btn" : "btn btn-secondary"}
                style={{ width: "100%", padding: "11px 16px" }}
              >
                {plan.cta}
                <ArrowRightIcon size={14} />
              </Link>
            </section>
          ))}
        </div>

        <footer className="landing-footer" style={{ marginTop: 48, paddingInline: 0 }}>
          <span>SALDADO · COBRANZA AUTÓNOMA MÉXICO</span>
          <div style={{ display: "flex", gap: 16 }}>
            <Link href="/privacidad" style={{ color: "var(--gold)", textDecoration: "underline" }}>
              Aviso de Privacidad
            </Link>
            <Link href="/demo" style={{ color: "var(--muted)" }}>
              Tablero demo
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
