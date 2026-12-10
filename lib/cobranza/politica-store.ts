/**
 * Almacén dual de Política de Cobranza por negocio.
 *
 * Lee/guarda primero en `negocios.politica_cobranza` (si la migración 004 ya fue
 * aplicada) y respalda siempre en `logs_auditoria` (`accion = "politica.actualizada"`),
 * garantizando operación inmediata en producción sin tiempos muertos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAction } from "@/lib/audit";
import { normalizarPolitica, POLITICA_DEFAULT, type PoliticaCobranza } from "./policy";

export const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

export async function getPoliticaNegocio(
  sb: SupabaseClient,
  negocioId: string = DEMO_NEGOCIO_ID,
): Promise<PoliticaCobranza> {
  try {
    const { data, error } = await sb
      .from("negocios")
      .select("politica_cobranza")
      .eq("id", negocioId)
      .maybeSingle();

    if (!error && data && typeof (data as { politica_cobranza?: unknown }).politica_cobranza === "object" && (data as { politica_cobranza?: unknown }).politica_cobranza !== null) {
      return normalizarPolitica((data as { politica_cobranza: unknown }).politica_cobranza);
    }
  } catch {
    // Fallback automático a logs_auditoria si la columna aún no existe.
  }

  try {
    const { data: logRow } = await sb
      .from("logs_auditoria")
      .select("meta")
      .eq("negocio_id", negocioId)
      .eq("accion", "politica.actualizada")
      .order("creado_el", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (logRow && typeof (logRow as { meta?: unknown }).meta === "object" && (logRow as { meta?: unknown }).meta !== null) {
      return normalizarPolitica((logRow as { meta: unknown }).meta);
    }
  } catch {
    // Usar defaults seguros.
  }

  return { ...POLITICA_DEFAULT };
}

export async function savePoliticaNegocio(
  sb: SupabaseClient,
  negocioId: string,
  input: Partial<PoliticaCobranza>,
): Promise<PoliticaCobranza> {
  const actual = await getPoliticaNegocio(sb, negocioId);
  const politica = normalizarPolitica({ ...actual, ...input });

  try {
    const { error } = await sb
      .from("negocios")
      .update({ politica_cobranza: politica })
      .eq("id", negocioId);
    if (error) {
      console.warn("[politica-store] columna negocios.politica_cobranza no disponible:", error.message);
    }
  } catch (err) {
    console.warn("[politica-store] fallo actualizando negocios:", err instanceof Error ? err.message : "error");
  }

  await logAction(sb, {
    negocioId,
    accion: "politica.actualizada",
    detalle: `maxParcialidades=${politica.maxParcialidades} minPrimerPago=${Math.round(politica.minPrimerPago * 100)}% desc=${Math.round(politica.maxDescuentoProntoPago * 100)}% dias=${politica.diasEntrePagos}${politica.cobrosPausados ? " · COBROS PAUSADOS" : ""}`,
    meta: {
      maxParcialidades: politica.maxParcialidades,
      minPrimerPago: politica.minPrimerPago,
      maxDescuentoProntoPago: politica.maxDescuentoProntoPago,
      diasEntrePagos: politica.diasEntrePagos,
      autoEscalarVoz: politica.autoEscalarVoz,
      cobrosPausados: politica.cobrosPausados,
      montoMaximoPorCobroCentavos: politica.montoMaximoPorCobroCentavos,
      maxCobrosPorDia: politica.maxCobrosPorDia,
    },
  });

  return politica;
}
