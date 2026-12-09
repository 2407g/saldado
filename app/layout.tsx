/**
 * Layout raíz Next.js App Router para Saldado (tipografía self-hosted y estilos globales).
 */
import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";

// Fuentes self-hosted por next/font → servidas desde el propio origen,
// compatibles con el CSP (font-src 'self'). Space Grotesk = display (ADN AURBIT),
// Inter = cuerpo.
const sans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});
const display = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Saldado by Aurbit LLC — Plataforma de cobros CoDi",
  description:
    "Saldado, un producto operado por Aurbit LLC: un agente de IA llama al deudor, acuerda el pago y le manda un cobro CoDi en vivo. Al pagar, la cuenta se salda sola y se timbra el CFDI. Cobro directo, sin comisiones.",
  applicationName: "Saldado by Aurbit LLC",
  authors: [{ name: "Aurbit LLC" }],
  openGraph: {
    siteName: "Saldado by Aurbit LLC",
    title: "Saldado by Aurbit LLC — Plataforma de cobros CoDi",
    description:
      "Saldado es un producto operado por Aurbit LLC: cobranza autónoma con CoDi, voz IA y CFDI 4.0 para PyMEs mexicanas.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${sans.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
