/**
 * Autorizaciones recurrentes (mandato "Pix Automático MX" con CoDi).
 *
 * Un mandato es el consentimiento del cliente —revocable y auditado— para que
 * el negocio genere un cobro CoDi mensual por sí solo. No es débito automático
 * (CoDi exige aprobación del titular por cobro); automatiza la generación +
 * aviso. Este módulo es solo persistencia/consulta; la ejecución del cobro vive
 * en el cron (`scheduler.ts`, Paso D), que reutiliza `emitirCobroCodi`.
 *
 * Opera siempre con `service_role` (supabaseAdmin); la tabla tiene RLS activa y
 * sin política para anon. Modo dual: si la migración 008 aún no corre en el
 * proyecto remoto, las funciones degradan sin romper (devuelven vacío / false).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptPhone, decryptPhone } from "@/lib/phone-crypto";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { primerCobroMxIso, proximoCobroMxIso } from "@/lib/dates-mx";

export interface AutorizacionRecurrente {
  id: string;
  negocioId: string;
  cuentaOrigenId: string | null;
  clienteNombre: string;
  clienteTel: string | null;
  concepto: string;
  montoCentavos: number;
  montoMaxCentavos: number | null;
  diaCobro: number;
  canal: "whatsapp" | "voz";
  estatus: "activa" | "revocada" | "pausada";
  proximoCobro: string;
  ultimoCobroEl: string | null;
  ciclosCobrados: number;
  otorgadoEl: string;
  /** "demo" = creado directo por el admin en /demo (sin verificación real de
   * teléfono); "whatsapp"/"otp" = consentimiento real del titular. Úsalo como
   * candado para cualquier acción de "simular" — nunca sobre un mandato real. */
  consentimientoCanal: string;
}

interface AutorizacionRow {
  id: string;
  negocio_id: string;
  cuenta_origen_id: string | null;
  cliente_nombre: string;
  cliente_tel: string | null;
  concepto: string;
  monto_centavos: number;
  monto_max_centavos: number | null;
  dia_cobro: number;
  canal: string;
  estatus: string;
  proximo_cobro: string;
  ultimo_cobro_el: string | null;
  ciclos_cobrados: number;
  otorgado_el: string;
  consentimiento_canal: string;
}

function mapRow(r: AutorizacionRow): AutorizacionRecurrente {
  return {
    id: String(r.id),
    negocioId: String(r.negocio_id),
    cuentaOrigenId: r.cuenta_origen_id ? String(r.cuenta_origen_id) : null,
    clienteNombre: String(r.cliente_nombre),
    clienteTel: decryptPhone(r.cliente_tel),
    concepto: String(r.concepto),
    montoCentavos: Number(r.monto_centavos),
    montoMaxCentavos: r.monto_max_centavos != null ? Number(r.monto_max_centavos) : null,
    diaCobro: Number(r.dia_cobro),
    canal: r.canal === "voz" ? "voz" : "whatsapp",
    estatus: r.estatus === "revocada" ? "revocada" : r.estatus === "pausada" ? "pausada" : "activa",
    proximoCobro: String(r.proximo_cobro),
    ultimoCobroEl: r.ultimo_cobro_el ? String(r.ultimo_cobro_el) : null,
    ciclosCobrados: Number(r.ciclos_cobrados ?? 0),
    otorgadoEl: String(r.otorgado_el),
    consentimientoCanal: String(r.consentimiento_canal ?? "demo"),
  };
}

const SELECT_COLS =
  "id, negocio_id, cuenta_origen_id, cliente_nombre, cliente_tel, concepto, monto_centavos, monto_max_centavos, dia_cobro, canal, estatus, proximo_cobro, ultimo_cobro_el, ciclos_cobrados, otorgado_el, consentimiento_canal";

export interface CrearAutorizacionInput {
  sb: SupabaseClient;
  negocioId: string;
  clienteNombre: string;
  telefono?: string | null;
  concepto?: string;
  montoCentavos: number;
  montoMaxCentavos?: number | null;
  diaCobro: number;
  canal?: "whatsapp" | "voz";
  estatus?: "activa" | "pausada";
  consentimientoCanal?: string;
  consentimientoRef?: string;
  cuentaOrigenId?: string | null;
}

/** Crea un mandato activo con su primer `proximo_cobro` calculado en zona MX. */
export async function crearAutorizacion(
  input: CrearAutorizacionInput,
): Promise<{ ok: true; autorizacion: AutorizacionRecurrente } | { ok: false; error: string }> {
  const dia = Math.min(28, Math.max(1, Math.floor(input.diaCobro)));
  const phone = input.telefono ? normalizeMexicanPhone(input.telefono) : null;
  const row = {
    negocio_id: input.negocioId,
    cuenta_origen_id: input.cuentaOrigenId ?? null,
    cliente_nombre: input.clienteNombre.trim().slice(0, 110),
    cliente_tel: phone ? encryptPhone(phone.e164) : null,
    concepto: (input.concepto?.trim() || "Mensualidad").slice(0, 110),
    monto_centavos: Math.round(input.montoCentavos),
    monto_max_centavos:
      input.montoMaxCentavos != null ? Math.round(input.montoMaxCentavos) : Math.round(input.montoCentavos),
    dia_cobro: dia,
    canal: input.canal ?? "whatsapp",
    estatus: input.estatus ?? "activa",
    consentimiento_canal: input.consentimientoCanal ?? "demo",
    consentimiento_ref: (input.consentimientoRef ?? "").slice(0, 120) || null,
    proximo_cobro: primerCobroMxIso(dia),
  };

  const { data, error } = await input.sb
    .from("autorizaciones_recurrentes")
    .insert(row)
    .select(SELECT_COLS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, autorizacion: mapRow(data as AutorizacionRow) };
}

/** Activa un mandato (p. ej. tras el consentimiento del cliente por WhatsApp). */
export async function activarAutorizacion(
  sb: SupabaseClient,
  negocioId: string,
  id: string,
): Promise<boolean> {
  const { error } = await sb
    .from("autorizaciones_recurrentes")
    .update({ estatus: "activa", otorgado_el: new Date().toISOString() })
    .eq("id", id)
    .eq("negocio_id", negocioId);
  return !error;
}

/** Revoca un mandato (corta cobros futuros). Idempotente. */
export async function revocarAutorizacion(
  sb: SupabaseClient,
  negocioId: string,
  id: string,
): Promise<boolean> {
  const { error } = await sb
    .from("autorizaciones_recurrentes")
    .update({ estatus: "revocada", revocado_el: new Date().toISOString() })
    .eq("id", id)
    .eq("negocio_id", negocioId);
  return !error;
}

/** Lista todos los mandatos de un negocio (para la UI). Degrada a [] si no hay tabla. */
/** Un solo mandato por id (para acciones puntuales, p. ej. simular corte en demo). */
export async function obtenerAutorizacion(
  sb: SupabaseClient,
  negocioId: string,
  id: string,
): Promise<AutorizacionRecurrente | null> {
  const { data, error } = await sb
    .from("autorizaciones_recurrentes")
    .select(SELECT_COLS)
    .eq("id", id)
    .eq("negocio_id", negocioId)
    .maybeSingle();
  if (error || !data) return null;
  return mapRow(data as AutorizacionRow);
}

export async function listarAutorizaciones(
  sb: SupabaseClient,
  negocioId: string,
): Promise<AutorizacionRecurrente[]> {
  const { data, error } = await sb
    .from("autorizaciones_recurrentes")
    .select(SELECT_COLS)
    .eq("negocio_id", negocioId)
    .order("creado_el", { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return (data as AutorizacionRow[]).map(mapRow);
}

/** Mandatos activos cuyo `proximo_cobro` ya venció (<= hoy MX). Degrada a []. */
export async function listarAutorizacionesVencidas(
  sb: SupabaseClient,
  negocioId: string,
  hoyIso: string,
): Promise<AutorizacionRecurrente[]> {
  const { data, error } = await sb
    .from("autorizaciones_recurrentes")
    .select(SELECT_COLS)
    .eq("negocio_id", negocioId)
    .eq("estatus", "activa")
    .lte("proximo_cobro", hoyIso)
    .limit(100);
  if (error || !data) return [];
  return (data as AutorizacionRow[]).map(mapRow);
}

/**
 * Avanza el mandato un mes tras cobrar: fija `proximo_cobro` al día del mes
 * siguiente, marca `ultimo_cobro_el` e incrementa el contador de ciclos.
 */
export async function avanzarProximoCobro(
  sb: SupabaseClient,
  autorizacion: AutorizacionRecurrente,
): Promise<void> {
  await sb
    .from("autorizaciones_recurrentes")
    .update({
      proximo_cobro: proximoCobroMxIso(autorizacion.diaCobro, 1),
      ultimo_cobro_el: new Date().toISOString(),
      ciclos_cobrados: autorizacion.ciclosCobrados + 1,
    })
    .eq("id", autorizacion.id)
    .eq("negocio_id", autorizacion.negocioId);
}

/**
 * SOLO demo: adelanta `proximo_cobro` a una fecha (hoy) para que el mandato
 * quede vencido de inmediato. El llamador es responsable de verificar
 * `consentimientoCanal === "demo"` antes de invocar esto — nunca sobre un
 * mandato con consentimiento real.
 */
export async function adelantarProximoCobro(
  sb: SupabaseClient,
  negocioId: string,
  id: string,
  fechaIso: string,
): Promise<boolean> {
  const { error } = await sb
    .from("autorizaciones_recurrentes")
    .update({ proximo_cobro: fechaIso })
    .eq("id", id)
    .eq("negocio_id", negocioId);
  return !error;
}
