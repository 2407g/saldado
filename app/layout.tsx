import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Saldado — cobrador autónomo con IA",
  description: "Cobra por CoDi, timbra CFDI y cierra la cuenta sin intervención humana.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
