/**
 * Aviso de Privacidad LFPDPPP de Saldado para la demostración de cobranza autónoma.
 */
import Link from "next/link";
import { ArrowRightIcon, SaldadoLogo, ShieldIcon } from "@/components/Icons";

export const metadata = {
  title: "Aviso de Privacidad — Saldado",
  description:
    "Aviso de privacidad integral de Saldado para la demostración de cobranza autónoma con CoDi, Voz IA y CFDI 4.0.",
};

export default function PrivacidadPage() {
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
            <ShieldIcon size={20} style={{ color: "var(--gold)" }} />
            <span className="eyebrow">LFPDPPP · México</span>
          </div>

          <h1 style={{ margin: "4px 0 0", fontSize: "clamp(24px, 4vw, 34px)" }}>
            Aviso de Privacidad Integral — Demo Saldado
          </h1>

          <p className="section-sub" style={{ marginTop: 4 }}>
            En cumplimiento con la Ley Federal de Protección de Datos Personales en Posesión de los
            Particulares (LFPDPPP), Saldado informa cómo se tratan los datos proporcionados de manera
            voluntaria en esta plataforma de demostración.
          </p>

          <h2 style={{ fontSize: 16, margin: "10px 0 4px" }}>1. Datos personales recabados</h2>
          <p className="hint" style={{ margin: 0, lineHeight: 1.6 }}>
            Cuando utilizas el flujo interactivo <strong>Cóbrame ($1.00 MXN)</strong> o registras un
            contacto de prueba, únicamente tratamos el nombre y número telefónico celular (+52 a 10
            dígitos) que ingreses de forma expresa tras marcar la casilla de autorización.
          </p>

          <h2 style={{ fontSize: 16, margin: "10px 0 4px" }}>2. Finalidad del tratamiento</h2>
          <p className="hint" style={{ margin: 0, lineHeight: 1.6 }}>
            Los datos se usan exclusivamente para ejecutar en vivo la demostración técnica solicitada:
            enviar un recordatorio de pago por WhatsApp o SMS, emitir una referencia de cobro CoDi de
            $1.00 MXN mediante <strong>pey</strong> y, en ausencia de respuesta o pago en 35 segundos,
            lanzar una llamada de cobranza automatizada por Voz IA. No vendemos ni cedemos datos a
            terceros con fines publicitarios.
          </p>

          <h2 style={{ fontSize: 16, margin: "10px 0 4px" }}>3. Medidas de seguridad y enmascaramiento</h2>
          <p className="hint" style={{ margin: 0, lineHeight: 1.6 }}>
            Todos los números telefónicos se enmascaran antes de renderizarse en el tablero público
            (mostrando únicamente los últimos 4 dígitos), las llaves de conectores CRM/ERP se cifran
            con AES-256-GCM en servidor y Saldado no custodia ni concentra fondos bancarios: los cobros
            CoDi se liquidan directo a la cuenta del comercio emisor.
          </p>

          <h2 style={{ fontSize: 16, margin: "10px 0 4px" }}>4. Derechos ARCO y cancelación</h2>
          <p className="hint" style={{ margin: 0, lineHeight: 1.6 }}>
            Puedes cancelar cualquier flujo activo directamente desde el botón{" "}
            <strong>Cancelar</strong> en el tablero o solicitar la eliminación de tu registro de
            prueba desde la sección de soporte del repositorio oficial del proyecto.
          </p>
        </article>
      </div>
    </main>
  );
}
