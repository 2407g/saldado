"use client";

/**
 * Portada de Saldado, diseño v2 (mismo método que la portada de Aurbit
 * Dispatch): barra transparente sobre un video que avanza con el scroll,
 * textos ligeros a los lados sin cajas, niebla oscura al final, botones
 * blancos con el dorado como único acento, carrusel de funciones fijo y pie
 * de página completo. Es componente de cliente porque los íconos viajan como
 * funciones a los carruseles (no se pueden pasar desde el servidor).
 */
import Link from "next/link";
import { Fragment } from "react";
import {
  ArrowRightIcon,
  BrainIcon,
  CalendarIcon,
  FileCheckIcon,
  PhoneIcon,
  PlugIcon,
  QrCodeIcon,
  SaldadoLogo,
  ShieldIcon,
  WalletIcon,
  WhatsAppIcon,
  ZapIcon,
} from "@/components/Icons";
import CobrosEnVivo from "../CobrosEnVivo";
import Comparativa from "./Comparativa";
import FeatureCarousel, { type Feat } from "./FeatureCarousel";
import HeroScroll, { type HeroCopy } from "./HeroScroll";
import MotionLayer from "./Motion";
import ProcessSteps, { type Step } from "./ProcessSteps";
import SiteFooter from "./SiteFooter";

const HERO: HeroCopy = {
  label: "Saldado, cobranza autónoma con CoDi",
  title1: "Cobra solo.",
  title2: "Tu flujo, liquidado.",
  sub: "Saldado llama a tus clientes con voz natural en español mexicano, acuerda el pago dentro de tu política y les manda un cobro CoDi en vivo. Al pagar, la cuenta se salda sola y se timbra el CFDI.",
  cta: "Probar ahora en vivo",
  cta2: "Ver cobros reales",
  scroll: "Desliza",
  proof: ["0% de comisión en CoDi", "CFDI 4.0 automático", "Voz IA en español"],
  chapters: [
    {
      k: "01 · Negocia",
      t: "Una voz que cobra con respeto.",
      d: "Llama o escribe por WhatsApp y acuerda pronto pago o parcialidades con fechas exactas, siempre dentro de tu política.",
    },
    {
      k: "02 · Cobra",
      t: "El cobro CoDi llega durante la llamada.",
      d: "El dinero va directo a la cuenta de tu negocio vía pey. Sin comisión y sin nadie en medio.",
    },
    {
      k: "03 · Factura",
      t: "Pagado, conciliado y facturado.",
      d: "El webhook confirma el pago, el saldo baja al centavo y se timbra el CFDI 4.0 con su recibo verificable.",
    },
  ],
  endTitle: "Tu cartera vencida, cobrándose sola.",
};

const METRICS = [
  { v: "0%", l: "comisión en CoDi (vs 4.176% con tarjeta)" },
  { v: "<60 s", l: "del cobro al saldo actualizado" },
  { v: "CFDI 4.0", l: "timbrado por cada abono o liquidación" },
  { v: "SHA-256", l: "recibo Merkle verificable" },
];

const STEPS: Step[] = [
  {
    n: "01",
    tag: "Cartera viva",
    t: "Agenda o sincroniza tu cartera vencida",
    d: "Registra deudores a mano, impórtalos desde Google Sheets o crea una cuenta de prueba de $1.00 MXN en segundos.",
    Icon: WalletIcon,
  },
  {
    n: "02",
    tag: "Voz IA y WhatsApp",
    t: "Negocia sola, en español mexicano",
    d: "Un agente llama o conversa por WhatsApp/SMS para acordar pronto pago o parcialidades con fechas exactas.",
    Icon: PhoneIcon,
  },
  {
    n: "03",
    tag: "Cobro directo",
    t: "Cobro CoDi en vivo y saldo real",
    d: "Durante la llamada o el chat sale el cobro CoDi a la cuenta del negocio. Cada abono descuenta hasta llegar a $0.00.",
    Icon: CalendarIcon,
  },
  {
    n: "04",
    tag: "Cierre contable",
    t: "CFDI 4.0 y recibo Merkle",
    d: "El webhook verificado confirma el pago, se timbra la factura en Facturapi y el comprobante queda sellado con SHA-256.",
    Icon: ShieldIcon,
  },
];

const FEATS: Feat[] = [
  {
    tag: "Voz IA",
    t: "Llama y negocia por ti",
    d: "Voz natural en español mexicano que acuerda pago o parcialidades sin salirse de tu política.",
    img: "/funciones/f1.webp",
    Icon: PhoneIcon,
  },
  {
    tag: "WhatsApp y SMS",
    t: "Conversa donde está tu cliente",
    d: "El mismo agente sigue la plática por WhatsApp o SMS y manda el enlace de pago.",
    img: "/funciones/f2.webp",
    Icon: WhatsAppIcon,
  },
  {
    tag: "CoDi en vivo",
    t: "Cobra durante la llamada",
    d: "Push, QR o enlace CoDi directo a la cuenta del negocio vía pey. 0% de comisión.",
    img: "/funciones/f3.webp",
    Icon: QrCodeIcon,
  },
  {
    tag: "Parcialidades",
    t: "Abonos que se suman solos",
    d: "Calendario de pagos compartido entre la voz, el chat y el tablero. La cuenta cierra al llegar a $0.00.",
    img: "/funciones/f4.webp",
    Icon: CalendarIcon,
  },
  {
    tag: "CFDI 4.0",
    t: "Factura sin capturar nada",
    d: "Timbrado automático a Público en General o con RFC, con PDF y XML para descargar.",
    img: "/funciones/f5.webp",
    Icon: FileCheckIcon,
  },
  {
    tag: "Integraciones y MCP",
    t: "Conecta tu CRM o tu agente",
    d: "HubSpot, Salesforce, Alegra, Bind ERP, webhooks para Zapier/Make y un servidor MCP.",
    img: "/funciones/f6.webp",
    Icon: PlugIcon,
  },
];

const COMPARATIVA = [
  { ticket: "$1,000 MXN", tarjeta: "$41.76", codi: "$0.00" },
  { ticket: "$15,000 MXN", tarjeta: "$626.40", codi: "$0.00" },
  { ticket: "$85,000 MXN", tarjeta: "$3,549.60", codi: "$0.00" },
  { ticket: "$250,000 MXN", tarjeta: "$10,440.00", codi: "$0.00" },
];

const SPECS = [
  {
    t: "Cero concentración de fondos",
    d: "Cada PyME cobra con su propia llave de pey hacia su CLABE. Saldado nunca toca ni custodia el dinero.",
    Icon: ShieldIcon,
  },
  {
    t: "Validación real contra pey",
    d: "Firma Standard Webhooks, idempotencia y consulta directa de la transacción antes de dar un pago por bueno.",
    Icon: ZapIcon,
  },
  {
    t: "Política determinista",
    d: "Las reglas de parcialidades y fechas las pones tú; la IA solo conversa dentro de ellas.",
    Icon: BrainIcon,
  },
];

function Scrub({ text }: { text: string }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((w, i) => (
        <Fragment key={`${w}-${i}`}>
          <span className="sw">{w}</span>
          {i < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </>
  );
}

function SectionHead({ eyebrow, title, sub }: { eyebrow: string; title: string; sub?: string }) {
  return (
    <div className="lv-head">
      <p className="lv-eyebrow">{eyebrow}</p>
      <h2 className="lv-h2" data-scrub>
        <Scrub text={title} />
      </h2>
      {sub ? (
        <p className="lv-head-sub" data-reveal>
          {sub}
        </p>
      ) : null}
    </div>
  );
}

export default function Landing() {
  return (
    <main className="lv">
      <MotionLayer />

      <header className="lv-nav" data-nav>
        <div className="lv-nav-inner">
          <Link href="/" className="lv-brand" aria-label="Saldado by Aurbit LLC">
            <SaldadoLogo size={30} />
            <span>Saldado</span>
          </Link>
          <nav className="lv-nav-links" aria-label="Secciones">
            <a href="#como">Cómo funciona</a>
            <a href="#funciones">Funciones</a>
            <a href="#economia">Ahorro</a>
            <a href="#cobros-reales">Cobros reales</a>
            <Link href="/ai">Saldado AI</Link>
          </nav>
          <Link className="lv-btn lv-btn-light lv-btn-sm" href="/demo">
            Probar en vivo
            <ArrowRightIcon size={14} />
          </Link>
        </div>
      </header>

      <HeroScroll t={HERO} />

      {/* Métricas: texto suelto, sin cajas */}
      <section className="lv-wrap lv-metrics" aria-label="Cifras">
        {METRICS.map((m) => (
          <div className="lv-metric" key={m.l} data-reveal>
            <div className="lv-metric-v">{m.v}</div>
            <div className="lv-metric-l">{m.l}</div>
          </div>
        ))}
      </section>

      <section id="como" className="lv-wrap lv-pad">
        <SectionHead
          eyebrow="Cómo funciona"
          title="De factura vencida a abono conciliado y facturado, sin levantar el teléfono."
          sub="Cada cobro corre contra la API productiva de pey y actualiza el saldo al centavo."
        />
        <ProcessSteps steps={STEPS} />
      </section>

      <section id="funciones">
        <FeatureCarousel
          feats={FEATS}
          head={<SectionHead eyebrow="Funciones" title="Todo lo que tu cobranza hace a mano, en un solo agente." />}
        />
      </section>

      <Comparativa />

      <section id="economia" className="lv-wrap lv-pad">
        <div className="lv-econ">
          <div>
            <SectionHead
              eyebrow="Ahorro"
              title="0% en CoDi contra 4.176% con tarjeta."
              sub="Cobrar con terminal o link de tarjeta cuesta 3.6% + IVA. Con CoDi directo vía pey, ese margen se queda completo en tu negocio."
            />
            <ul className="lv-specs">
              {SPECS.map(({ t, d, Icon }) => (
                <li key={t} data-reveal>
                  <span className="lv-spec-ico">
                    <Icon size={17} />
                  </span>
                  <div>
                    <p className="lv-spec-t">{t}</p>
                    <p className="lv-spec-d">{d}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="lv-table-wrap" data-reveal>
            <table className="lv-table">
              <thead>
                <tr>
                  <th>Factura</th>
                  <th>Tarjeta (4.176%)</th>
                  <th>CoDi</th>
                </tr>
              </thead>
              <tbody>
                {COMPARATIVA.map((r) => (
                  <tr key={r.ticket}>
                    <td>{r.ticket}</td>
                    <td className="is-muted">{r.tarjeta}</td>
                    <td className="is-gold">{r.codi}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="lv-table-note">Ahorro neto = la comisión completa de tarjeta.</p>
            <p className="lv-table-note">
              En México, las PyMEs cobran con tarjeta pagando alrededor de 3.6% + IVA por venta. Fuente:{" "}
              <a href="https://www.tiendanube.com/mx/blog/clip" target="_blank" rel="noopener noreferrer">
                comisión base de Clip según Tienda Nube (2026)
              </a>
              .
            </p>
          </div>
        </div>
      </section>

      <div className="lv-live">
        <CobrosEnVivo />
      </div>

      {/* Cierre */}
      <section className="lv-wrap lv-pad-b">
        <div className="lv-final">
          <img className="lv-final-bg" src="/end-cta.webp" alt="" loading="lazy" decoding="async" />
          <div className="lv-final-shade" aria-hidden />
          <div className="lv-final-copy">
            <p className="lv-eyebrow">Demo abierta en producción</p>
            <h2 className="lv-h2" data-scrub>
              <Scrub text="Ponte en los zapatos del deudor en 60 segundos." />
            </h2>
            <p className="lv-head-sub">
              Recibe un cobro CoDi real de $1.00 MXN por WhatsApp o llamada, abona una parcialidad y mira el saldo y el
              CFDI actualizarse solos.
            </p>
            <div className="lv-hero-ctas lv-left">
              <Link className="lv-btn lv-btn-light lv-btn-lg" href="/demo">
                Abrir tablero en vivo
                <ArrowRightIcon size={16} />
              </Link>
              <Link className="lv-btn lv-btn-glass lv-btn-lg" href="/ai">
                Habla con Saldado AI
              </Link>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
