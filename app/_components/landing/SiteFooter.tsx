/**
 * Pie de página completo de la portada: marca (Saldado by Aurbit LLC, que
 * también sirve para la validación de Meta), columnas de navegación y la nota
 * de cumplimiento del hackatón (cobro directo, sin agregación ni cripto).
 */
import Link from "next/link";
import { SaldadoLogo } from "@/components/Icons";

const COLS: { h: string; items: { l: string; href: string }[] }[] = [
  {
    h: "Producto",
    items: [
      { l: "Probar en vivo", href: "/demo" },
      { l: "Saldado AI", href: "/ai" },
      { l: "Cómo funciona", href: "#como" },
      { l: "Funciones", href: "#funciones" },
      { l: "Cobros reales", href: "#cobros-reales" },
    ],
  },
  {
    h: "Tecnología",
    items: [
      { l: "Cobro CoDi vía pey", href: "#economia" },
      { l: "CFDI 4.0 vía Facturapi", href: "#funciones" },
      { l: "Voz IA y WhatsApp", href: "#funciones" },
      { l: "Integraciones y MCP", href: "#funciones" },
    ],
  },
  {
    h: "Legal",
    items: [
      { l: "Aviso de privacidad", href: "/privacidad" },
      { l: "Términos y condiciones", href: "/terminos" },
    ],
  },
];

export default function SiteFooter() {
  return (
    <footer className="lv-footer">
      <div className="lv-wrap">
        <div className="lv-footer-top">
          <div className="lv-footer-brand">
            <div className="lv-footer-lockup">
              <SaldadoLogo size={34} />
              <span className="lv-footer-name">Saldado</span>
              <span className="lv-footer-by">by</span>
              <span className="lv-footer-name lv-footer-co">Aurbit LLC</span>
            </div>
            <p className="lv-footer-pitch">
              Cobranza autónoma para PyMEs mexicanas: voz IA que negocia, cobro CoDi en vivo directo a tu cuenta y
              CFDI 4.0 automático.
            </p>
            <Link className="lv-btn lv-btn-light" href="/demo">
              Probar ahora en vivo
            </Link>
          </div>
          {COLS.map((c) => (
            <nav key={c.h} className="lv-footer-col" aria-label={c.h}>
              <p className="lv-footer-h">{c.h}</p>
              <ul>
                {c.items.map((it) => (
                  <li key={it.l}>
                    {it.href.startsWith("/") ? <Link href={it.href}>{it.l}</Link> : <a href={it.href}>{it.l}</a>}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="lv-footer-bottom">
          <span>© 2026 Saldado — Un producto operado por Aurbit LLC · Hackatón México 2026</span>
          <span>
            Cobro CoDi directo a la cuenta del propio negocio vía pey. Sin agregación de terceros, sin cripto. CFDI 4.0
            vía Facturapi.
          </span>
        </div>
      </div>
    </footer>
  );
}
