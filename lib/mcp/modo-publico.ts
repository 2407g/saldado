/**
 * Reglas del "modo demo público" del MCP de Saldado, compartidas por
 * `/api/mcp` (sin API key) y por el chat Saldado AI (`/api/saldado-ai`).
 *
 * - Solo 3 herramientas: listar cartera, estatus de pago y generar cobro CoDi.
 * - Siempre la cartera demo (`DEMO_NEGOCIO_ID`), ignore lo que pida el argumento.
 * - Nunca teléfono, Push CoDi, WhatsApp ni SMS: solo QR o enlace.
 */
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";

/** Herramientas MCP permitidas sin API key de comercio. */
export const PUBLIC_TOOLS: ReadonlySet<string> = new Set([
  "saldado_listar_cartera",
  "saldado_estatus_pago",
  "saldado_generar_cobro_codi",
]);

/** Herramienta pública que crea un cobro CoDi real contra pey (lleva su propio límite). */
export const HERRAMIENTA_ESCRITURA_PUBLICA = "saldado_generar_cobro_codi";

export interface ArgsPublicos {
  args: Record<string, unknown>;
  aviso: string | null;
}

/**
 * Copia los argumentos y les aplica los candados del modo público. No muta
 * el objeto recibido.
 */
export function prepararArgsPublicos(toolName: string, raw: Record<string, unknown>): ArgsPublicos {
  const args: Record<string, unknown> = { ...raw, negocioId: DEMO_NEGOCIO_ID };
  let aviso: string | null = null;

  if (toolName === HERRAMIENTA_ESCRITURA_PUBLICA) {
    if (typeof args.telefono === "string" && args.telefono.trim()) {
      aviso = "Modo demo público: se ignoró el teléfono (sin WhatsApp/SMS/Push sin API key de comercio); se generó QR/enlace.";
    }
    delete args.telefono;
    if (args.metodo === "pn") {
      args.metodo = "qr";
      aviso ??= "Modo demo público: Push CoDi requiere API key de comercio; se generó QR en su lugar.";
    }
  }
  return { args, aviso };
}
