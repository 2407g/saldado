"use client";

/**
 * Barra lateral fija (76px):
 * - Modo oscuro (default): crema-marrón cálido #2D241C con texto/íconos #F5EFE6 y dorado #D4AF37.
 * - Modo claro: azul marino profundo #0F2342.
 * Contiene las vistas funcionales reales; Saldado AI lleva el logo de Saldado.
 */
import {
  ActivityIcon,
  CalendarIcon,
  CreditCardIcon,
  FileCheckIcon,
  GitBranchIcon,
  LayoutGridIcon,
  PlugIcon,
  SlidersIcon,
  SaldadoLogo,
} from "@/components/Icons";

export type NavId =
  | "cobranza"
  | "ai"
  | "pipeline"
  | "voz"
  | "codi"
  | "cfdi"
  | "recurrentes"
  | "integraciones"
  | "politica";

const NAV_ITEMS: Array<{
  id: NavId;
  label: string;
  renderIcon: () => React.ReactNode;
}> = [
  { id: "cobranza", label: "Cobranza", renderIcon: () => <LayoutGridIcon size={18} /> },
  { id: "ai", label: "Saldado AI", renderIcon: () => <SaldadoLogo size={20} /> },
  { id: "pipeline", label: "Pipeline", renderIcon: () => <GitBranchIcon size={18} /> },
  { id: "voz", label: "Voz IA", renderIcon: () => <ActivityIcon size={18} /> },
  { id: "codi", label: "CoDi", renderIcon: () => <CreditCardIcon size={18} /> },
  { id: "cfdi", label: "CFDI 4.0", renderIcon: () => <FileCheckIcon size={18} /> },
  { id: "recurrentes", label: "Recurrente", renderIcon: () => <CalendarIcon size={18} /> },
  { id: "integraciones", label: "Integraciones", renderIcon: () => <PlugIcon size={18} /> },
  { id: "politica", label: "Política", renderIcon: () => <SlidersIcon size={18} /> },
];

export default function CommandSidebar({
  activeNav,
  onSelectNav,
}: {
  activeNav: NavId;
  onSelectNav: (id: NavId) => void;
}) {
  return (
    <aside className="cc-sidebar" aria-label="Navegación principal">
      <nav className="cc-sidebar-nav">
        {NAV_ITEMS.map((item) => {
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectNav(item.id)}
              className={`cc-nav-item ${active ? "cc-nav-item-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              {item.renderIcon()}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
