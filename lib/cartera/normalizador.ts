/**
 * Normalizador y upsert común de cartera vencida multi-fuente.
 *
 * Todas las fuentes (Google Sheet, HubSpot, Salesforce, Alegra, Bind ERP y
 * Webhook Zapier/Make) producen `CuentaNormalizada[]` que aquí se limpian,
 * deduplican por `externalId` o `(clienteNombre/tel + concepto)` y se guardan
 * en `cuentas_por_cobrar` manteniendo trazabilidad para sync bidireccional.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAction } from "@/lib/audit";
import { decryptPhone, encryptPhone } from "@/lib/phone-crypto";
import { maskPhone } from "@/lib/privacy";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export interface CuentaNormalizada {
  clienteNombre: string;
  telefono?: string | null;
  concepto: string;
  montoCentavos: number;
  venceEl?: string | null;
  externalId?: string | null;
  rfc?: string | null;
  regimenSat?: string | null;
  origen: string;
}

export interface AdaptadorCartera {
  provider: string;
  importar(
    sb: SupabaseClient,
    negocioId: string,
    ephemeralCreds?: Record<string, string>,
  ): Promise<CuentaNormalizada[]>;
}

export interface VinculoCuenta {
  cuentaId: string;
  externalId: string | null;
  fuente: string | null;
  rfc: string | null;
  regimenSat: string | null;
}

function cleanPhone(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const mx = normalizeMexicanPhone(raw);
  return mx ? mx.e164 : raw.trim().slice(0, 20);
}

export async function upsertCuentas(
  sb: SupabaseClient,
  negocioId: string,
  cuentas: CuentaNormalizada[],
): Promise<{
  importedCount: number;
  skippedCount: number;
  cuentas: unknown[];
}> {
  const limpias = cuentas
    .map((c) => ({
      clienteNombre: c.clienteNombre.trim().slice(0, 120),
      telefono: cleanPhone(c.telefono),
      concepto: c.concepto.trim().slice(0, 120),
      montoCentavos: Math.round(Number(c.montoCentavos)),
      venceEl: c.venceEl && /^\d{4}-\d{2}-\d{2}$/.test(c.venceEl) ? c.venceEl : null,
      externalId: c.externalId?.trim() ? c.externalId.trim().slice(0, 120) : null,
      rfc: c.rfc?.trim() ? c.rfc.trim().toUpperCase().slice(0, 16) : null,
      regimenSat: c.regimenSat?.trim() ? c.regimenSat.trim().slice(0, 8) : null,
      origen: c.origen.trim().slice(0, 32) || "manual",
    }))
    .filter((c) => c.clienteNombre && c.concepto && Number.isFinite(c.montoCentavos) && c.montoCentavos > 0);

  if (limpias.length === 0) {
    return { importedCount: 0, skippedCount: 0, cuentas: [] };
  }

  // Cargar existentes para deduplicación tanto por external_id como por nombre/teléfono+concepto.
  const extVistos = new Set<string>();
  const keyVistos = new Set<string>();

  let hasExternalCols = true;
  const { data: existentesExt, error: extErr } = await sb
    .from("cuentas_por_cobrar")
    .select("cliente_nombre, cliente_tel, concepto, origen, external_id, fuente")
    .eq("negocio_id", negocioId)
    .limit(500);

  if (extErr) {
    hasExternalCols = false;
    const { data: existentesBase } = await sb
      .from("cuentas_por_cobrar")
      .select("cliente_nombre, cliente_tel, concepto, origen")
      .eq("negocio_id", negocioId)
      .limit(500);
    for (const r of existentesBase ?? []) {
      const nom = String(r.cliente_nombre ?? "").toLowerCase();
      const con = String(r.concepto ?? "").toLowerCase();
      const org = String(r.origen ?? "").toLowerCase();
      const decTel = decryptPhone((r.cliente_tel as string | null) ?? null);
      keyVistos.add(`${org}::${nom}::${con}`);
      if (decTel) keyVistos.add(`${org}::${decTel}::${con}`);
    }
  } else {
    for (const r of existentesExt ?? []) {
      const nom = String(r.cliente_nombre ?? "").toLowerCase();
      const con = String(r.concepto ?? "").toLowerCase();
      const org = String(r.origen ?? "").toLowerCase();
      const decTel = decryptPhone((r.cliente_tel as string | null) ?? null);
      keyVistos.add(`${org}::${nom}::${con}`);
      if (decTel) keyVistos.add(`${org}::${decTel}::${con}`);
      if (r.external_id) extVistos.add(`${String(r.fuente ?? org).toLowerCase()}::${String(r.external_id)}`);
    }
  }

  // En modo dual también consideramos externalIds registrados en logs_auditoria ('cartera.vinculo').
  const { data: vinculosLogs } = await sb
    .from("logs_auditoria")
    .select("meta")
    .eq("negocio_id", negocioId)
    .eq("accion", "cartera.vinculo")
    .order("creado_el", { ascending: false })
    .limit(300);

  for (const row of vinculosLogs ?? []) {
    const meta = (row.meta ?? {}) as Record<string, unknown>;
    if (typeof meta.externalId === "string" && typeof meta.fuente === "string") {
      extVistos.add(`${meta.fuente.toLowerCase()}::${meta.externalId}`);
    }
  }

  const nuevos = limpias.filter((c) => {
    const extKey = c.externalId ? `${c.origen.toLowerCase()}::${c.externalId}` : null;
    const nomKey = `${c.origen.toLowerCase()}::${c.clienteNombre.toLowerCase()}::${c.concepto.toLowerCase()}`;
    const telKey = c.telefono ? `${c.origen.toLowerCase()}::${c.telefono}::${c.concepto.toLowerCase()}` : null;

    if (extKey && extVistos.has(extKey)) return false;
    if (keyVistos.has(nomKey)) return false;
    if (telKey && keyVistos.has(telKey)) return false;

    if (extKey) extVistos.add(extKey);
    keyVistos.add(nomKey);
    if (telKey) keyVistos.add(telKey);
    return true;
  });

  let inserted: Array<Record<string, unknown>> = [];
  if (nuevos.length > 0) {
    if (hasExternalCols) {
      const { data, error } = await sb
        .from("cuentas_por_cobrar")
        .insert(
          nuevos.map((r) => ({
            negocio_id: negocioId,
            cliente_nombre: r.clienteNombre,
            cliente_tel: r.telefono ? encryptPhone(r.telefono) : null,
            concepto: r.concepto,
            monto_centavos: r.montoCentavos,
            vence_el: r.venceEl,
            estatus: "vencida",
            origen: r.origen === "google_sheet" || r.origen === "demo_sheet" || r.origen === "csv_manual" ? "sheet" : r.origen,
            external_id: r.externalId,
            fuente: r.origen,
          })),
        )
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el");

      if (!error && data) {
        inserted = data.map((c) => ({
          ...c,
          cliente_tel: maskPhone(decryptPhone((c.cliente_tel as string | null) ?? null)),
        })) as Array<Record<string, unknown>>;
      } else {
        hasExternalCols = false;
      }
    }

    if (!hasExternalCols) {
      const { data, error } = await sb
        .from("cuentas_por_cobrar")
        .insert(
          nuevos.map((r) => ({
            negocio_id: negocioId,
            cliente_nombre: r.clienteNombre,
            cliente_tel: r.telefono ? encryptPhone(r.telefono) : null,
            concepto: r.concepto,
            monto_centavos: r.montoCentavos,
            vence_el: r.venceEl,
            estatus: "vencida",
            origen: r.origen === "google_sheet" || r.origen === "demo_sheet" || r.origen === "csv_manual" ? "sheet" : r.origen,
          })),
        )
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el");

      if (error) {
        throw new Error(`Error guardando cuentas: ${error.message}`);
      }
      inserted = (data ?? []).map((c) => ({
        ...c,
        cliente_tel: maskPhone(decryptPhone((c.cliente_tel as string | null) ?? null)),
      })) as Array<Record<string, unknown>>;
    }

    // Registrar vínculos externos (para sync bidireccional y deduplicación dual).
    for (let i = 0; i < inserted.length; i++) {
      const row = inserted[i];
      const src = nuevos[i];
      if (src && (src.externalId || src.rfc || src.regimenSat)) {
        await logAction(sb, {
          negocioId,
          accion: "cartera.vinculo",
          detalle: `cuenta=${String(row.id)} fuente=${src.origen} ext=${src.externalId ?? "sin_id"}`,
          meta: {
            cuentaId: String(row.id),
            externalId: src.externalId,
            fuente: src.origen,
            rfc: src.rfc,
            regimenSat: src.regimenSat,
          },
        });
      }
    }
  }

  return {
    importedCount: inserted.length,
    skippedCount: limpias.length - nuevos.length,
    cuentas: inserted,
  };
}

export async function obtenerVinculoCuenta(
  sb: SupabaseClient,
  negocioId: string,
  cuentaId: string,
): Promise<VinculoCuenta> {
  try {
    const { data, error } = await sb
      .from("cuentas_por_cobrar")
      .select("external_id, fuente")
      .eq("id", cuentaId)
      .maybeSingle();

    if (!error && data && (data as { external_id?: string | null }).external_id) {
      return {
        cuentaId,
        externalId: String((data as { external_id: string }).external_id),
        fuente: ((data as { fuente?: string | null }).fuente) ?? null,
        rfc: null,
        regimenSat: null,
      };
    }
  } catch {
    // Fallback abajo.
  }

  const { data: logs } = await sb
    .from("logs_auditoria")
    .select("meta")
    .eq("negocio_id", negocioId)
    .eq("accion", "cartera.vinculo")
    .order("creado_el", { ascending: false })
    .limit(200);

  for (const row of logs ?? []) {
    const meta = (row.meta ?? {}) as Record<string, unknown>;
    if (meta.cuentaId === cuentaId) {
      return {
        cuentaId,
        externalId: typeof meta.externalId === "string" ? meta.externalId : null,
        fuente: typeof meta.fuente === "string" ? meta.fuente : null,
        rfc: typeof meta.rfc === "string" ? meta.rfc : null,
        regimenSat: typeof meta.regimenSat === "string" ? meta.regimenSat : null,
      };
    }
  }

  return { cuentaId, externalId: null, fuente: null, rfc: null, regimenSat: null };
}
