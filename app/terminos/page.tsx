/**
 * Términos y condiciones de Saldado (Tanda 4, G1). Misma estructura y estilo
 * que /privacidad. Deja claro que el dinero va directo del deudor al negocio
 * vía pey y que Saldado no custodia fondos (regla del hackatón).
 */
import Link from "next/link";
import { ArrowRightIcon, FileCheckIcon, SaldadoLogo } from "@/components/Icons";

export const metadata = {
  title: "Términos y Condiciones — Saldado",
  description:
    "Términos y condiciones de uso de Saldado, cobranza autónoma con CoDi, Voz IA y CFDI 4.0, operada por Aurbit LLC.",
};

const SECCIONES: ReadonlyArray<{ t: string; d: React.ReactNode }> = [
  {
    t: "1. Qué es Saldado",
    d: (
      <>
        Saldado es un servicio de cobranza autónoma para negocios: contacta a sus clientes por voz, WhatsApp o
        SMS, acuerda el pago dentro de la política que define cada negocio, emite cobros CoDi y timbra el CFDI 4.0
        al confirmarse el pago. Saldado es un producto operado por <strong>Aurbit LLC</strong>.
      </>
    ),
  },
  {
    t: "2. El dinero va directo al negocio",
    d: (
      <>
        Cada cobro CoDi se envía desde la cuenta del deudor a la cuenta del propio negocio mediante{" "}
        <strong>pey</strong>, con la llave de ese negocio. Saldado no recibe, concentra, dispersa ni custodia
        fondos de nadie, y no ofrece escrow ni operaciones con criptoactivos.
      </>
    ),
  },
  {
    t: "3. Responsabilidades del negocio",
    d: (
      <>
        El negocio que usa Saldado declara que tiene derecho a cobrar cada adeudo que registra, que los montos son
        correctos y que cuenta con el consentimiento del deudor para contactarlo por los canales que active (voz,
        WhatsApp o SMS). El negocio define su política de pronto pago y parcialidades; el agente de IA solo negocia
        dentro de ella.
      </>
    ),
  },
  {
    t: "4. Demostración pública",
    d: (
      <>
        La demo de <Link href="/demo" style={{ color: "var(--gold)", textDecoration: "underline" }}>/demo</Link> usa montos de <strong>$1.00 MXN</strong> y personajes de
        demostración. Los cobros que generes en ella son reales: el pago se procesa por CoDi en producción y se
        timbra su CFDI a Público en General. Puedes cancelar cualquier flujo activo desde el tablero.
      </>
    ),
  },
  {
    t: "5. Límite de responsabilidad",
    d: (
      <>
        Saldado se ofrece tal cual, como herramienta de apoyo a la cobranza. Aurbit LLC no garantiza que un deudor
        pague, ni responde por fallas de terceros como bancos, pey, el SAT, proveedores de telefonía o de
        mensajería. En la medida que la ley lo permita, la responsabilidad de Aurbit LLC se limita al monto pagado
        por el servicio en el mes en que ocurra el hecho.
      </>
    ),
  },
  {
    t: "6. Datos personales",
    d: (
      <>
        El tratamiento de datos personales se rige por el <Link href="/privacidad" style={{ color: "var(--gold)", textDecoration: "underline" }}>Aviso de Privacidad</Link>.
      </>
    ),
  },
  {
    t: "7. Contacto",
    d: (
      <>
        Para dudas sobre estos términos, contacta a Aurbit LLC por los canales de soporte del repositorio oficial
        del proyecto.
      </>
    ),
  },
];

export default function TerminosPage() {
  return (
    <main className="landing" style={{ minHeight: "100vh", padding: "48px clamp(20px, 5vw, 56px)" }}>
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 28, flexWrap: "wrap" }}>
          <Link href="/" className="nav-brand">
            <SaldadoLogo size={28} />
            <span>Saldado</span>
          </Link>
          <Link href="/demo" className="btn btn-sm">
            Volver al tablero
            <ArrowRightIcon size={13} />
          </Link>
        </div>

        <article className="finance-panel" style={{ gap: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <FileCheckIcon size={20} style={{ color: "var(--gold)" }} />
            <span className="eyebrow">Aurbit LLC · Saldado</span>
          </div>

          <h1 style={{ margin: "4px 0 0", fontSize: "clamp(24px, 4vw, 34px)" }}>Términos y Condiciones</h1>

          <p className="section-sub" style={{ marginTop: 4 }}>
            Al usar Saldado o su demostración pública aceptas estos términos. Si no estás de acuerdo, no uses el
            servicio.
          </p>

          {SECCIONES.map((s) => (
            <section key={s.t}>
              <h2 style={{ fontSize: 16, margin: "10px 0 4px" }}>{s.t}</h2>
              <p className="hint" style={{ margin: 0, lineHeight: 1.6 }}>
                {s.d}
              </p>
            </section>
          ))}
        </article>
      </div>
    </main>
  );
}
