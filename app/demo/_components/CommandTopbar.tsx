"use client";

/**
 * Header limpio (64px) fiel al mockup:
 * Izquierda: logo de Saldado (símbolo nuevo) + "Saldado" + "Demo • Deudores"
 * Derecha: botón pill "Claro"/"Oscuro" y CTA dorado "Cóbrame ($1.00)"
 */
import Link from "next/link";
import { HelpCircleIcon, MoonIcon, PlugIcon, SaldadoLogo, SunIcon, ZapIcon } from "@/components/Icons";

export type TopView =
  | "cobranza"
  | "ai"
  | "pipeline"
  | "voz"
  | "codi"
  | "cfdi"
  | "recurrentes"
  | "integraciones"
  | "politica";

const VIEW_SUBTITLE: Record<TopView, string> = {
  cobranza: "Demo • Deudores",
  ai: "Demo • Saldado AI",
  pipeline: "Demo • Pipeline",
  voz: "Demo • Voz IA Logs",
  codi: "Demo • Cobros CoDi",
  cfdi: "Demo • CFDI 4.0",
  recurrentes: "Demo • Cobro recurrente",
  integraciones: "Demo • Integraciones",
  politica: "Demo • Política & Cron",
};

export default function CommandTopbar({
  theme,
  onToggleTheme,
  activeView,
  onOpenPiloto,
  onOpenHelp,
  onOpenMcp,
}: {
  theme: "dark" | "light";
  onToggleTheme: () => void;
  activeView: TopView;
  onOpenPiloto: () => void;
  onOpenHelp: () => void;
  onOpenMcp: () => void;
}) {
  return (
    <header className="cc-topbar">
      <div className="cc-topbar-left">
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 10, textDecoration: "none" }}>
          <SaldadoLogo size={30} />
          <span className="cc-topbar-brand">Saldado</span>
        </Link>
        <span className="cc-topbar-biz">{VIEW_SUBTITLE[activeView]}</span>
      </div>

      <div className="cc-topbar-right">
        <button type="button" className="cc-mcp-btn" onClick={onOpenMcp} title="Conectar otra IA a Saldado vía MCP">
          <PlugIcon size={14} />
          <span>Conectar IA (MCP)</span>
        </button>

        <button type="button" className="cc-help-btn" onClick={onOpenHelp} title="Menú de ayuda e instrucciones">
          <HelpCircleIcon size={16} />
        </button>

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
