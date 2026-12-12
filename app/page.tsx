/**
 * Landing principal de Saldado ( / ), diseño v2. El contenido vive en
 * app/_components/landing/Landing.tsx (componente de cliente con el video que
 * avanza con el scroll, el carrusel fijo y el pie completo); aquí solo quedan
 * los metadatos, que deben salir del servidor.
 */
import Landing from "./_components/landing/Landing";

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

export default function Home() {
  return <Landing />;
}
