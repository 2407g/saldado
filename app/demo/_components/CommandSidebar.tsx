"use client";

/**
 * Barra lateral fija (76px):
 * - Modo oscuro: crema-marrón cálido #2D241C con texto/íconos #F5EFE6 y dorado #D4AF37.
 * - Modo claro: azul marino profundo #0F2342.
 * Contiene exactamente las 7 vistas funcionales reales.
 */
import Link from "next/link";
import {
  ActivityIcon,
  CreditCardIcon,
  FileCheckIcon,
  GitBranchIcon,
  LayoutGridIcon,
  PlugIcon,
  SaldadoLogo,
  SlidersIcon,
} from "@/components/Icons";

export type NavId =
  | "cobranza"
  | "pipeline"
  | "voz"
  | "codi"
  | "cfdi"
  | "integraciones"
  | "politica";

const NAV_ITEMS: Array<{
  id: NavId;
  label: string;
  renderIcon: () => React.ReactNode;
}> = [
  { id: "cobranza", label: "Cobranza", renderIcon: () => <LayoutGridIcon size={17} /> },
  { id: "pipeline", label: "Pipeline", renderIcon: () => <GitBranchIcon size={17} /> },
  { id: "voz", label: "Voz IA", renderIcon: () => <ActivityIcon size={17} /> },
  { id: "codi", label: "CoDi", renderIcon: () => <CreditCardIcon size={17} /> },
  { id: "cfdi", label: "CFDI 4.0", renderIcon: () => <FileCheckIcon size={17} /> },
  { id: "integraciones", label: "Integraciones", renderIcon: () => <PlugIcon size={17} /> },
  { id: "politica", label: "Política", renderIcon: () => <SlidersIcon size={17} /> },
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
      <Link href="/" className="cc-sidebar-logo" title="Ir a Saldado">
        <SaldadoLogo size={34} />
      </Link>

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
