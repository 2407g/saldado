/**
 * Almacén cifrado multi-tenant para conexiones CRM, ERP MX, Webhook y MCP.
 *
 * Todas las credenciales se cifran server-side con AES-256-GCM (`lib/crypto.ts`,
 * clave `SALDADO_ENCRYPTION_KEY`) antes de persistirse. Opera en modo dual:
 * escribe/lee primero en `conexiones_integraciones` (migración 005) y respalda
 * siempre en `logs_auditoria` sin exponer secretos al cliente.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "@/lib/crypto";
import { logAction } from "@/lib/audit";
import { INTEGRACIONES_CATALOGO, type ProviderId } from "./catalogo";

export type ConexionTipo = "oauth" | "apikey";
export type ConexionEstatus = "activa" | "desconectada" | "error";

export interface ConexionPublica {
  provider: ProviderId;
  connected: boolean;
  tipo: ConexionTipo | null;
  accountLabel: string | null;
  instanceUrl: string | null;
  actualizadoEl: string | null;
}

export interface ConexionInterna<T = Record<string, unknown>> {
  provider: ProviderId;
  tipo: ConexionTipo;
  credenciales: T;
  instanceUrl: string | null;
  accountLabel: string | null;
  estatus: ConexionEstatus;
  actualizadoEl: string;
}

function tryDecryptJson<T>(cipherText: string): T | null {
  try {
    const raw = decrypt(cipherText);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function guardarConexion(
  sb: SupabaseClient,
  input: {
    negocioId: string;
    provider: ProviderId;
    tipo: ConexionTipo;
    credencialesObj: Record<string, unknown>;
    instanceUrl?: string | null;
    accountLabel?: string | null;
  },
): Promise<void> {
  const cipher = encrypt(JSON.stringify(input.credencialesObj));
  const nowIso = new Date().toISOString();

  try {
    await sb.from("conexiones_integraciones").upsert(
      {
        negocio_id: input.negocioId,
        provider: input.provider,
        tipo: input.tipo,
        credenciales_cifradas: cipher,
        instance_url: input.instanceUrl ?? null,
        account_label: input.accountLabel ?? null,
        estatus: "activa",
        actualizado_el: nowIso,
      },
      { onConflict: "negocio_id,provider" },
    );
  } catch {
    // Respaldo inmediato en logs_auditoria abajo.
  }

  // En logs_auditoria NUNCA se guarda texto plano: solo el ciphertext AES-256-GCM.
  await logAction(sb, {
    negocioId: input.negocioId,
    accion: "integracion.conectada",
    detalle: `provider=${input.provider} tipo=${input.tipo}`,
    meta: {
      provider: input.provider,
      tipo: input.tipo,
      credencialesCifradas: cipher,
      instanceUrl: input.instanceUrl ?? null,
      accountLabel: input.accountLabel ?? null,
      estatus: "activa",
      actualizadoEl: nowIso,
    },
  });
}

export async function desconectarConexion(
  sb: SupabaseClient,
  negocioId: string,
  provider: ProviderId,
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await sb
      .from("conexiones_integraciones")
      .update({ estatus: "desconectada", actualizado_el: nowIso })
      .eq("negocio_id", negocioId)
      .eq("provider", provider);
  } catch {
    // Fallback abajo.
  }

  await logAction(sb, {
    negocioId,
    accion: "integracion.desconectada",
    detalle: `provider=${provider}`,
    meta: { provider, estatus: "desconectada", actualizadoEl: nowIso },
  });
}

async function leerMapaDual(
  sb: SupabaseClient,
  negocioId: string,
): Promise<Map<ProviderId, {
  provider: ProviderId;
  tipo: ConexionTipo;
  credencialesCifradas: string;
  instanceUrl: string | null;
  accountLabel: string | null;
  estatus: ConexionEstatus;
  actualizadoEl: string;
}>> {
  const map = new Map<ProviderId, {
    provider: ProviderId;
    tipo: ConexionTipo;
    credencialesCifradas: string;
    instanceUrl: string | null;
    accountLabel: string | null;
    estatus: ConexionEstatus;
    actualizadoEl: string;
  }>();

  try {
    const { data, error } = await sb
      .from("conexiones_integraciones")
      .select("provider, tipo, credenciales_cifradas, instance_url, account_label, estatus, actualizado_el")
      .eq("negocio_id", negocioId);

    if (!error && Array.isArray(data)) {
      for (const r of data) {
        const provider = String(r.provider) as ProviderId;
        map.set(provider, {
          provider,
          tipo: r.tipo === "oauth" ? "oauth" : "apikey",
          credencialesCifradas: String(r.credenciales_cifradas),
          instanceUrl: (r.instance_url as string | null) ?? null,
          accountLabel: (r.account_label as string | null) ?? null,
          estatus: String(r.estatus) as ConexionEstatus,
          actualizadoEl: String(r.actualizado_el),
        });
      }
      return map;
    }
  } catch {
    // Fallback a logs_auditoria si la migración 005 aún no existe.
  }

  const { data: logs } = await sb
    .from("logs_auditoria")
    .select("accion, meta, creado_el")
    .eq("negocio_id", negocioId)
    .in("accion", ["integracion.conectada", "integracion.desconectada"])
    .order("creado_el", { ascending: true })
    .limit(200);

  for (const row of logs ?? []) {
    const meta = (row.meta ?? {}) as Record<string, unknown>;
    const provider = typeof meta.provider === "string" ? (meta.provider as ProviderId) : null;
    if (!provider) continue;

    if (row.accion === "integracion.conectada" && typeof meta.credencialesCifradas === "string") {
      map.set(provider, {
        provider,
        tipo: meta.tipo === "oauth" ? "oauth" : "apikey",
        credencialesCifradas: meta.credencialesCifradas,
        instanceUrl: typeof meta.instanceUrl === "string" ? meta.instanceUrl : null,
        accountLabel: typeof meta.accountLabel === "string" ? meta.accountLabel : null,
        estatus: "activa",
        actualizadoEl: typeof meta.actualizadoEl === "string" ? meta.actualizadoEl : String(row.creado_el),
      });
    } else if (row.accion === "integracion.desconectada") {
      const prev = map.get(provider);
      if (prev) {
        prev.estatus = "desconectada";
        prev.actualizadoEl = typeof meta.actualizadoEl === "string" ? meta.actualizadoEl : String(row.creado_el);
      }
    }
  }

  return map;
}

export async function obtenerConexion<T = Record<string, unknown>>(
  sb: SupabaseClient,
  negocioId: string,
  provider: ProviderId,
): Promise<ConexionInterna<T> | null> {
  const map = await leerMapaDual(sb, negocioId);
  const item = map.get(provider);
  if (!item || item.estatus !== "activa") return null;

  const credenciales = tryDecryptJson<T>(item.credencialesCifradas);
  if (!credenciales) return null;

  return {
    provider: item.provider,
    tipo: item.tipo,
    credenciales,
    instanceUrl: item.instanceUrl,
    accountLabel: item.accountLabel,
    estatus: item.estatus,
    actualizadoEl: item.actualizadoEl,
  };
}

export async function listarConexionesPublicas(
  sb: SupabaseClient,
  negocioId: string,
): Promise<ConexionPublica[]> {
  const map = await leerMapaDual(sb, negocioId);
  return INTEGRACIONES_CATALOGO.map((spec) => {
    const item = map.get(spec.id);
    const connected = Boolean(item && item.estatus === "activa");
    return {
      provider: spec.id,
      connected,
      tipo: connected && item ? item.tipo : null,
      accountLabel: connected && item ? item.accountLabel : null,
      instanceUrl: connected && item ? item.instanceUrl : null,
      actualizadoEl: item?.actualizadoEl ?? null,
    };
  });
}
