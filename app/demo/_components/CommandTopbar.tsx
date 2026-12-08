"use client";

/**
 * Header limpio (56px):
 * Únicamente Logo + Saldado a la izquierda; botón Claro/Oscuro y CTA dorado "Cóbrame ($1.00)" a la derecha.
 */
import Link from "next/link";
import { MoonIcon, SaldadoLogo, SunIcon, ZapIcon } from "@/components/Icons";

export type TopView =
  | "cobranza"
  | "pipeline"
  | "voz"
  | "codi"
  | "cfdi"
  | "integraciones"
  | "politica";

const VIEW_SUBTITLE: Record<TopView, string> = {
  cobranza: "Demo · Deudores",
  pipeline: "Demo · Pipeline",
  voz: "Demo · Voz IA Logs",
  codi: "Demo · Cobros CoDi",
  cfdi: "Demo · CFDI 4.0",
  integraciones: "Demo · Integraciones",
  politica: "Demo · Política & Cron",
};

export default function CommandTopbar({
  theme,
  onToggleTheme,
  activeView,
  onOpenPiloto,
}: {
  theme: "dark" | "light";
  onToggleTheme: () => void;
  activeView: TopView;
  onOpenPiloto: () => void;
}) {
  return (
    <header className="cc-topbar">
      <div className="cc-topbar-left">
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 9, textDecoration: "none" }}>
          <SaldadoLogo size={26} />
          <span className="cc-topbar-brand">Saldado</span>
        </Link>
        <span className="cc-topbar-divider" aria-hidden="true" />
        <span className="cc-topbar-biz">{VIEW_SUBTITLE[activeView]}</span>
      </div>

      <div className="cc-topbar-right">
        <button
          type="button"
          className="cc-theme-btn"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
        >
          {theme === "dark" ? <SunIcon size={14} /> : <MoonIcon size={14} />}
          <span>{theme === "dark" ? "Claro" : "Oscuro"}</span>
        </button>

        <button type="button" className="cc-piloto-cta" onClick={onOpenPiloto}>
          <ZapIcon size={14} />
          <span>Cóbrame ($1.00)</span>
        </button>
      </div>
    </header>
  );
}
