/**
 * Landing principal de Saldado con arquitectura editorial y widget en vivo.
 */
import Link from "next/link";
import CobrosEnVivo from "./_components/CobrosEnVivo";
import HeroVideo from "./_components/HeroVideo";
import {
  ArrowRightIcon,
  BrainIcon,
  CalendarIcon,
  FileCheckIcon,
  PhoneIcon,
  SaldadoLogo,
  ShieldIcon,
  WalletIcon,
  ZapIcon,
} from "@/components/Icons";

/**
 * Landing editorial de Saldado ( / ).
 * Arquitectura asimétrica inspirada en RWA + ZÉNIT: fondo fotográfico real
 * (/hero-saldado.jpg), tipografía izquierda de alto contraste, secuencia de
 * liquidación en vivo y tabla financiera CoDi 0% vs agregadores de tarjeta.
 */

export const metadata = {
  title: "Saldado by Aurbit LLC — cobranza autónoma con CoDi y voz IA",
  description:
    "Saldado, un producto operado por Aurbit LLC: cobranza autónoma para PyMEs mexicanas — negocia por voz o WhatsApp, dispara cobros CoDi en vivo, acumula abonos parciales y timbra CFDI 4.0 automático con 0% comisión.",
  openGraph: {
    siteName: "Saldado by Aurbit LLC",
    title: "Saldado by Aurbit LLC — cobranza autónoma con CoDi y voz IA",
    description:
      "Saldado es un producto operado por Aurbit LLC: cobranza autónoma con CoDi, voz IA y CFDI 4.0 para PyMEs mexicanas.",
    type: "website",
  },
};

const METRICS = [
  { v: "0%", l: "comisión en CoDi (vs 4.176% con tarjeta)" },
  { v: "<60 s", l: "del cobro al saldo actualizado en tiempo real" },
  { v: "CFDI 4.0", l: "timbrado automático por cada abono o liquidación" },
  { v: "SHA-256", l: "recibo Merkle verificable en TypeScript puro" },
];

const PROCESO = [
  {
    n: "01",
    t: "Agenda o sincroniza tu cartera vencida",
    d: "Registra deudores manualmente, importa desde Google Sheets o deja que un juez cree su propia cuenta de prueba de $1.00 MXN en segundos.",
    tag: "Cartera viva",
    subtag: "Agenda + CSV + Realtime",
    Icon: WalletIcon,
  },
  {
    n: "02",
    t: "Negociación autónoma por Voz IA o WhatsApp",
    d: "Un agente en español mexicano llama (Vapi) o conversa por WhatsApp/SMS (Twilio + Claude) para acordar pronto pago o parcialidades con fechas exactas.",
    tag: "Cerebro IA",
    subtag: "Política determinista + Claude",
    Icon: PhoneIcon,
  },
  {
    n: "03",
    t: "Cobro CoDi en vivo y control real de saldo",
    d: "Durante la llamada o chat se dispara el Push CoDi o enlace a la cuenta directa del negocio. Cada abono descuenta del saldo sin cerrar la cuenta hasta llegar a $0.00.",
    tag: "Cobro directo",
    subtag: "API pey · 0% intermediación",
    Icon: CalendarIcon,
  },
  {
    n: "04",
    t: "Confirmación verbal, CFDI 4.0 y recibo Merkle",
    d: "El webhook verificado confirma el pago, el agente valida el abono antes de despedirse, timbra la factura en Facturapi y sella el comprobante con SHA-256.",
    tag: "Cierre contable",
    subtag: "Facturapi + Auditoría",
    Icon: ShieldIcon,
  },
];

const COMPARATIVA = [
  { ticket: "$1,000 MXN", tarjeta: "$41.76", codi: "$0.00", ahorro: "$41.76" },
  { ticket: "$15,000 MXN", tarjeta: "$626.40", codi: "$0.00", ahorro: "$626.40" },
  { ticket: "$85,000 MXN", tarjeta: "$3,549.60", codi: "$0.00", ahorro: "$3,549.60" },
  { ticket: "$250,000 MXN", tarjeta: "$10,440.00", codi: "$0.00", ahorro: "$10,440.00" },
];

const SPECS = [
  {
    title: "Cero concentración de fondos",
    desc: "Cada PyME cobra directamente con su propia llave de pey hacia su CLABE. Saldado nunca toca ni custodia el dinero.",
    Icon: ShieldIcon,
  },
  {
    title: "Validación real contra /transaction",
    desc: "Ningún pago se da por bueno solo por un evento entrante: firma Standard Webhooks, idempotencia atómica y consulta directa en pey.",
    Icon: ZapIcon,
  },
  {
    title: "Parcialidades inteligentes",
    desc: "Calendario quincenal determinista compartido entre la llamada de voz, el chat de WhatsApp y el tablero de control.",
    Icon: BrainIcon,
  },
  {
    title: "Facturación sin fricción",
    desc: "Timbrado CFDI 4.0 automático a Público en General (XAXX010101000) o con RFC receptor, con descarga directa de PDF y XML.",
    Icon: FileCheckIcon,
  },
];

export default function Home() {
  return (
    <main className="landing">
      {/* NAV FLOTANTE */}
      <nav className="nav-floating">
        <Link href="/" className="nav-brand" aria-label="Logo de Saldado by Aurbit LLC">
          <SaldadoLogo size={28} />
          <span>Saldado</span>
        </Link>
        <div className="nav-links">
          <a className="nav-link" href="#proceso">Arquitectura</a>
          <a className="nav-link" href="#economia">Economía CoDi</a>
          <Link className="btn" href="/demo" style={{ padding: "10px 18px" }}>
            Abrir tablero en vivo
            <ArrowRightIcon size={14} />
          </Link>
        </div>
      </nav>

      {/* HERO FULL-BLEED EDITORIAL */}
      <header className="hero-full">
        <div className="hero-bg" aria-hidden>
          <HeroVideo />
          <div className="hero-scrim-left" />
          <div className="hero-scrim-bottom" />
        </div>

        <div className="hero-grid hero-grid-solo">
          <div>
            <span className="eyebrow" style={{ display: "block", marginBottom: 14 }}>
              Saldado by Aurbit LLC
            </span>
            <h1 className="hero-title-left">
              Cobra solo. Tu flujo, <span className="grad-text">liquidado</span>
              <span className="gold">.</span>
            </h1>
            <p className="hero-sub-left">
              Saldado llama a tus clientes con voz natural en español mexicano, negocia
              parcialidades dentro de tu política, envía el cobro CoDi en vivo y concilia cada
              abono con factura CFDI 4.0 automática — directo a tu cuenta y sin comisiones.
            </p>
            <div className="cta-row-left">
              <Link className="btn-lg btn-lg-primary" href="/demo">
                Probar ahora en vivo
                <ArrowRightIcon size={15} />
              </Link>
              <a className="btn-lg btn-lg-ghost" href="#cobros-reales">
                Ver cobros reales
              </a>
            </div>
          </div>
        </div>
      </header>

      {/* TIRA DE MÉTRICAS */}
      <div className="metric-strip">
        {METRICS.map((m) => (
          <div className="metric-cell" key={m.l}>
            <div className="metric-value grad-text">{m.v}</div>
            <div className="metric-label">{m.l}</div>
          </div>
        ))}
      </div>

      {/* PROCESO EN 4 FILAS HORIZONTALES */}
      <section className="section" id="proceso">
        <div className="section-head">
          <span className="eyebrow">Flujo operativo real</span>
          <h2 className="section-title">
            De factura vencida a abono conciliado y facturado<span className="gold">.</span>
          </h2>
          <p className="section-sub">
            Sin capturas de pantalla falsas ni conciliación manual. Cada cobro corre contra la API
            productiva de pey y actualiza el saldo al centavo.
          </p>
        </div>

        <div className="process-list">
          {PROCESO.map(({ n, t, d, tag, subtag, Icon }) => (
            <div className="process-row" key={n}>
              <div className="process-left">
                <span className="process-num">{n}</span>
                <div>
                  <h3 className="process-title">{t}</h3>
                  <p className="process-desc">{d}</p>
                </div>
              </div>
              <div className="process-tag-box">
                <div className="process-ico">
                  <Icon size={18} />
                </div>
                <div>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700, color: "var(--gold)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                    {tag}
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{subtag}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ECONOMÍA CODI + ARQUITECTURA */}
      <section className="section" id="economia" style={{ paddingTop: 0 }}>
        <div className="bento-editorial">
          <div className="finance-panel">
            <div>
              <span className="eyebrow">Impacto directo en margen</span>
              <h2 className="section-title" style={{ fontSize: "clamp(24px, 3vw, 32px)" }}>
                0% en CoDi vs 4.176% en agregadores<span className="gold">.</span>
              </h2>
              <p className="section-sub" style={{ fontSize: 13.5 }}>
                En México, cobrar facturas B2B con terminal o link de tarjeta cuesta 3.6% + IVA. Con
                CoDi directo vía pey, ese margen regresa completo a tu PyME.
              </p>
            </div>

            <table className="finance-table">
              <thead>
                <tr>
                  <th>Factura</th>
                  <th>Tarjeta (4.176%)</th>
                  <th>CoDi</th>
                  <th>Ahorro neto</th>
                </tr>
              </thead>
              <tbody>
                {COMPARATIVA.map((row) => (
                  <tr key={row.ticket}>
                    <td style={{ fontWeight: 600 }}>{row.ticket}</td>
                    <td style={{ color: "var(--muted)" }}>{row.tarjeta}</td>
                    <td style={{ color: "var(--ok)", fontWeight: 700 }}>{row.codi}</td>
                    <td style={{ color: "var(--gold)", fontWeight: 700 }}>{row.ahorro}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="spec-list">
            {SPECS.map(({ title, desc, Icon }) => (
              <div className="spec-card" key={title}>
                <div className="spec-ico">
                  <Icon size={18} />
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{title}</div>
                  <div style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.5 }}>{desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* COBROS REALES EN VIVO (carrusel) */}
      <CobrosEnVivo />

      {/* CTA FINAL */}
      <section style={{ padding: "0 clamp(20px, 5vw, 56px)" }}>
        <div className="cta-band">
          <div className="cta-bg" aria-hidden>
            <img src="/end.jpg" alt="" />
            <div className="cta-scrim" />
          </div>
          <div className="cta-content">
            <span className="eyebrow">Demo abierta en producción</span>
            <h2 className="section-title" style={{ margin: "12px auto 0", maxWidth: "18ch" }}>
              Ponte en los zapatos del deudor en 60 segundos<span className="gold">.</span>
            </h2>
            <p className="section-sub" style={{ margin: "14px auto 0", maxWidth: "54ch" }}>
              Registra tu número de prueba, recibe el cobro CoDi de $1.00 MXN por WhatsApp o llamada
              de voz, abona una parcialidad y mira el calendario y CFDI actualizarse solos.
            </p>
            <div className="cta-row-left" style={{ justifyContent: "center" }}>
              <Link className="btn-lg btn-lg-primary" href="/demo">
                Abrir tablero en vivo
                <ArrowRightIcon size={15} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="landing-footer">
        <div>
          {/* Lockup de marca comercial + empresa legal (para validación Meta). */}
          <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
            <SaldadoLogo size={26} />
            <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em" }}>Saldado</span>
            <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 14, margin: "0 1px" }}>by</span>
            <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.01em", color: "var(--gold)" }}>Aurbit LLC</span>
          </div>
          SALDADO · COBRANZA AUTÓNOMA · HACKATÓN MÉXICO 2026
          <div style={{ marginTop: 6, fontWeight: 600, color: "var(--gold)" }}>
            © 2026 Saldado — Un producto operado por Aurbit LLC
          </div>
        </div>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
          <span>
            Cobro CoDi directo a la cuenta del propio negocio vía pey. Sin agregación de terceros, sin
            cripto. CFDI 4.0 vía Facturapi.
          </span>
          <Link href="/privacidad" style={{ color: "var(--gold)", textDecoration: "underline" }}>
            Aviso de Privacidad
          </Link>
        </div>
      </footer>
    </main>
  );
}
