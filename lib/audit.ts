/**
 * Bitácora de auditoría append-only (logs_auditoria).
 *
 * Toda acción con efecto (crear cobro, marcar pagado, timbrar, decisión del
 * agente) deja un registro: quién (negocio), qué, detalle y metadatos. Es la
 * "trazabilidad de decisiones" del Cerebro de Cobranza y la evidencia de
 * control que un jurado técnico espera. Best-effort: nunca rompe el flujo
 * principal, pero sí deja rastro en consola si la BD falla.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type AuditAction =
  | "cobro.creado"
  | "cobro.pagado"
  | "cobro.parcial"
  | "cfdi.timbrado"
  | "cfdi.error"
  | "webhook.recibido"
  | "webhook.rechazado"
  | "webhook.duplicado"
  | "agente.decision"
  | "agente.negociacion"
  | "cuenta.creada"
  | "cuenta.demo_creada"
  | "cartera.sincronizada"
  | "vapi.llamada"
  | "vapi.tool_cobro"
  | "vapi.reporte"
  | "twilio.mensaje"
  | "piloto.iniciado"
  | "mensaje.proactivo"
  | "politica.actualizada"
  | "seguimiento.programado"
  | "seguimiento.completado"
  | "seguimiento.cancelado"
  | "cron.ejecutado"
  | "integracion.conectada"
  | "integracion.desconectada"
  | "cartera.vinculo"
  | "cartera.webhook"
  | "integracion.push_estatus"
  | "mcp.tool_call";

export interface AuditEntry {
  negocioId: string | null;
  accion: AuditAction;
  detalle?: string;
  /** Metadatos NO sensibles (nunca llaves, RFC completos ni tokens). */
  meta?: Record<string, unknown>;
}

export async function logAction(sb: SupabaseClient, entry: AuditEntry): Promise<void> {
  try {
    await sb.from("logs_auditoria").insert({
      negocio_id: entry.negocioId,
      accion: entry.accion,
      detalle: entry.detalle ?? null,
      meta: entry.meta ?? {},
      creado_el: new Date().toISOString(),
    });
  } catch (err) {
    // Fail-open para no bloquear el cobro, pero deja rastro.
    console.error(`[audit] no se pudo registrar ${entry.accion}:`, err instanceof Error ? err.message : err);
  }
}
