/**
 * Escritor central de bitácora inmutable (`logs_auditoria`).
 * Regla AURBIT 3, 4: sanea automáticamente teléfonos y secretos antes de insertar y jamás falla silenciosamente sin registro.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sanitizeAuditMeta, sanitizePhoneText, sanitizeSensitiveText } from "./privacy";

export interface AuditEntry {
  negocioId: string;
  accion: string;
  detalle?: string | null;
  meta?: Record<string, unknown> | null;
  actor?: string | null;
}

/** Inserta un evento de auditoría saneado contra PII/credenciales. */
export async function logAction(sb: SupabaseClient, entry: AuditEntry): Promise<void> {
  try {
    const detalleLimpio = entry.detalle
      ? sanitizeSensitiveText(sanitizePhoneText(entry.detalle))
      : null;
    const metaLimpia = sanitizeAuditMeta(entry.meta ?? undefined) ?? {};
    const { error } = await sb.from("logs_auditoria").insert({
      negocio_id: entry.negocioId,
      accion: entry.accion,
      detalle: detalleLimpio,
      meta: metaLimpia,
      actor: entry.actor ?? "sistema",
    });
    if (error) {
      console.error("[audit] error al insertar log:", entry.accion, error.message);
    }
  } catch (err) {
    console.error("[audit] excepción al escribir bitácora:", err instanceof Error ? err.message : "error");
  }
}
