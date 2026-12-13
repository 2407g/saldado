/**
 * Push CoDi desde cualquier cliente MCP (Claude, Cursor, ChatGPT, Gemini,
 * Grok, terminales o agentes propios) en modo demo público.
 *
 * El código de jurado viaja SOLO en el parámetro dedicado `codigoJurado`:
 * nunca se busca en texto libre, nunca se devuelve y nunca se registra.
 * Sin código válido no hay Push y tampoco degradación silenciosa a QR/enlace:
 * el error lo dice claro. QR y enlace siguen disponibles pidiéndolos explícitos.
 */
import { estadoCodigoJurado, revisarCupoPush, type EstadoJurado } from "@/lib/saldado-ai/jurado";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export const TOPE_PUSH_MCP_PESOS = 100;

export interface DepsPushMcp {
  estado: (codigo: string | undefined, ip: string) => Promise<EstadoJurado>;
  cupo: (ip: string, tel10: string) => Promise<void>;
}

const depsReales: DepsPushMcp = { estado: estadoCodigoJurado, cupo: revisarCupoPush };

export function esMetodoPush(metodo: unknown): boolean {
  return metodo === "pn" || metodo === "push";
}

/**
 * Valida código, teléfono, tope y cupos (3/día por número, 20/día total,
 * anti-adivinación por IP) antes de crear cuenta o cobro. Devuelve el
 * teléfono destino de 10 dígitos; lanza error claro si algo no cumple.
 */
export async function autorizarPushMcpPublico(
  args: Record<string, unknown>,
  ip: string,
  deps: DepsPushMcp = depsReales,
): Promise<string> {
  const monto = Number(args.montoPesos ?? 0);
  if (Number.isFinite(monto) && monto > TOPE_PUSH_MCP_PESOS) {
    throw new Error(`Push CoDi por MCP tiene tope de $${TOPE_PUSH_MCP_PESOS} por cobro. Pide $${TOPE_PUSH_MCP_PESOS} o menos; no se generó QR ni enlace.`);
  }
  const phone = typeof args.telefono === "string" ? normalizeMexicanPhone(args.telefono) : null;
  if (!phone?.local10) {
    throw new Error("Push CoDi por MCP requiere el parámetro telefono con un celular mexicano válido de 10 dígitos. No se generó QR ni enlace.");
  }
  const codigo = typeof args.codigoJurado === "string" ? args.codigoJurado : undefined;
  if (!codigo?.trim()) {
    throw new Error(
      "Push CoDi por MCP requiere el código de jurado en el parámetro dedicado codigoJurado (está en las instrucciones de entrega del Portal del Hackatón). Sin código no se manda Push y no se generó QR ni enlace en su lugar; si quieres QR o enlace, pídelo explícito con metodo qr o enlace.",
    );
  }
  const estado = await deps.estado(codigo, ip);
  if (estado !== "ok") {
    throw new Error(
      estado === "bloqueado"
        ? "Demasiados intentos de código de jurado. Espera unos minutos; no se generó Push, QR ni enlace."
        : "Código de jurado inválido. Revisa el código del Portal y pásalo en el parámetro codigoJurado; no se generó Push, QR ni enlace.",
    );
  }
  await deps.cupo(ip, phone.local10);
  return phone.local10;
}
