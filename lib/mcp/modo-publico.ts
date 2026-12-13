/**
 * Reglas del "modo demo público" del MCP de Saldado, compartidas por
 * `/api/mcp` (sin API key) y por el chat Saldado AI (`/api/saldado-ai`).
 *
 * - Solo 3 herramientas: listar cartera, estatus de pago y generar cobro CoDi.
 * - Siempre la cartera demo (`DEMO_NEGOCIO_ID`), ignore lo que pida el argumento.
 * - QR/enlace explícitos sin teléfono ni código. Push (pn) solo con teléfono
 *   destino + `codigoJurado` dedicado, validado en servidor (push-jurado.ts):
 *   sin código válido hay error claro, nunca degradación silenciosa a QR.
 * - Nunca WhatsApp ni SMS en modo público.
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
    if (args.metodo === "pn" || args.metodo === "push") {
      // Push público: se conserva teléfono + codigoJurado para validarlos en
      // servidor. Si el código falta o es inválido, push-jurado.ts lanza un
      // error claro; aquí NO se convierte a QR/enlace en silencio.
      args.metodo = "pn";
    } else {
      if (typeof args.telefono === "string" && args.telefono.trim()) {
        aviso = "Modo demo público: QR/enlace no usan teléfono; se ignoró. Para Push pide metodo pn con telefono y codigoJurado.";
      }
      delete args.telefono;
      delete args.codigoJurado;
    }
  } else {
    delete args.codigoJurado;
  }
  return { args, aviso };
}
