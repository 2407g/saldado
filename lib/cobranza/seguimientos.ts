/**
 * Almacén dual de seguimientos y llamadas reagendadas (`seguimientos_programados`).
 *
 * Opera contra la tabla `seguimientos_programados` cuando existe y hace fallback
 * automático a eventos append-only en `logs_auditoria` si la migración 004 aún no
 * se ha ejecutado en Supabase.
 */
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAction } from "@/lib/audit";
import { hoyMxIso, sumarDiasMxIso } from "@/lib/dates-mx";
import { decryptPhone, encryptPhone } from "@/lib/phone-crypto";
import { fechaHablada } from "./calendario";

export type SeguimientoTipo = "callback" | "cuota";
export type SeguimientoCanal = "voz" | "whatsapp";
export type SeguimientoEstatus = "pendiente" | "ejecutado" | "cancelado" | "error";

export interface SeguimientoProgramado {
  id: string;
  negocioId: string;
  cuentaId: string;
  tipo: SeguimientoTipo;
  canal: SeguimientoCanal;
  programadoPara: string;
  fechaIso: string;
  fechaTexto: string;
  motivo: string | null;
  cuotaNumero: number | null;
  montoCentavos: number | null;
  telefono: string | null;
  estatus: SeguimientoEstatus;
  resultado: string | null;
  creadoEl: string;
  ejecutadoEl: string | null;
}

export function calcularFechaSeguimiento(input: {
  dias?: number;
  fechaIso?: string;
}): { programadoPara: string; fechaIso: string; fechaTexto: string } {
  const hoyIso = hoyMxIso();
  if (input.fechaIso && /^\d{4}-\d{2}-\d{2}$/.test(input.fechaIso)) {
    const dt = new Date(`${input.fechaIso}T16:00:00.000Z`);
    if (!Number.isNaN(dt.getTime()) && input.fechaIso >= hoyIso) {
      return {
        programadoPara: dt.toISOString(),
        fechaIso: input.fechaIso,
        fechaTexto: fechaHablada(input.fechaIso),
      };
    }
  }

  const rawDias = typeof input.dias === "number" && Number.isFinite(input.dias) ? Math.round(input.dias) : 7;
  const dias = Math.min(90, Math.max(1, rawDias));
  const fechaIso = sumarDiasMxIso(dias);
  const programadoPara = new Date(`${fechaIso}T16:00:00.000Z`).toISOString();
  return {
    programadoPara,
    fechaIso,
    fechaTexto: fechaHablada(fechaIso),
  };
}

export async function crearSeguimiento(
  sb: SupabaseClient,
  input: {
    negocioId: string;
    cuentaId: string;
    tipo?: SeguimientoTipo;
    canal?: SeguimientoCanal;
    dias?: number;
    fechaIso?: string;
    motivo?: string | null;
    cuotaNumero?: number | null;
    montoCentavos?: number | null;
    telefono?: string | null;
  },
): Promise<SeguimientoProgramado> {
  const id = crypto.randomUUID();
  const tipo: SeguimientoTipo = input.tipo ?? "callback";
  const canal: SeguimientoCanal = input.canal ?? "voz";
  const { programadoPara, fechaIso, fechaTexto } = calcularFechaSeguimiento({
    dias: input.dias,
    fechaIso: input.fechaIso,
  });
  const creadoEl = new Date().toISOString();
  const motivo = input.motivo?.trim() ? input.motivo.trim().slice(0, 240) : null;
  const telefonoPlain = decryptPhone(input.telefono ?? null) ?? (input.telefono?.trim() ? input.telefono.trim().slice(0, 32) : null);
  const telefono = telefonoPlain;

  const seg: SeguimientoProgramado = {
    id,
    negocioId: input.negocioId,
    cuentaId: input.cuentaId,
    tipo,
    canal,
    programadoPara,
    fechaIso,
    fechaTexto,
    motivo,
    cuotaNumero: input.cuotaNumero ?? null,
    montoCentavos: input.montoCentavos ?? null,
    telefono,
    estatus: "pendiente",
    resultado: null,
    creadoEl,
    ejecutadoEl: null,
  };

  try {
    await sb.from("seguimientos_programados").insert({
      id,
      negocio_id: input.negocioId,
      cuenta_id: input.cuentaId,
      tipo,
      canal,
      programado_para: programadoPara,
      motivo,
      cuota_numero: seg.cuotaNumero,
      monto_centavos: seg.montoCentavos,
      telefono: telefono ? encryptPhone(telefono) : null,
      estatus: "pendiente",
    });
  } catch {
    // Respaldo inmediato en logs_auditoria abajo.
  }

  await logAction(sb, {
    negocioId: input.negocioId,
    accion: "seguimiento.programado",
    detalle: `cuenta=${input.cuentaId} tipo=${tipo} canal=${canal} fecha=${fechaIso}`,
    meta: {
      seguimientoId: id,
      cuentaId: input.cuentaId,
      tipo,
      canal,
      programadoPara,
      fechaIso,
      motivo,
      cuotaNumero: seg.cuotaNumero,
      montoCentavos: seg.montoCentavos,
      telefono,
    },
  });

  return seg;
}

export async function listarSeguimientos(
  sb: SupabaseClient,
  opts: { negocioId: string; cuentaId?: string; soloPendientes?: boolean },
): Promise<SeguimientoProgramado[]> {
  try {
    let q = sb
      .from("seguimientos_programados")
      .select(
        "id, negocio_id, cuenta_id, tipo, canal, programado_para, motivo, cuota_numero, monto_centavos, telefono, estatus, resultado, creado_el, ejecutado_el",
      )
      .eq("negocio_id", opts.negocioId)
      .order("programado_para", { ascending: true })
      .limit(100);

    if (opts.cuentaId) q = q.eq("cuenta_id", opts.cuentaId);
    if (opts.soloPendientes) q = q.eq("estatus", "pendiente");

    const { data, error } = await q;
    if (!error && Array.isArray(data)) {
      return data.map((r) => {
        const programadoPara = String(r.programado_para);
        const fechaIso = programadoPara.slice(0, 10);
        return {
          id: String(r.id),
          negocioId: String(r.negocio_id),
          cuentaId: String(r.cuenta_id),
          tipo: (r.tipo === "cuota" ? "cuota" : "callback") as SeguimientoTipo,
          canal: (r.canal === "whatsapp" ? "whatsapp" : "voz") as SeguimientoCanal,
          programadoPara,
          fechaIso,
          fechaTexto: fechaHablada(fechaIso),
          motivo: (r.motivo as string | null) ?? null,
          cuotaNumero: r.cuota_numero != null ? Number(r.cuota_numero) : null,
          montoCentavos: r.monto_centavos != null ? Number(r.monto_centavos) : null,
          telefono: decryptPhone((r.telefono as string | null) ?? null),
          estatus: String(r.estatus) as SeguimientoEstatus,
          resultado: (r.resultado as string | null) ?? null,
          creadoEl: String(r.creado_el),
          ejecutadoEl: (r.ejecutado_el as string | null) ?? null,
        };
      });
    }
  } catch {
    // Fallback a logs_auditoria si la tabla aún no existe.
  }

  const { data: logs } = await sb
    .from("logs_auditoria")
    .select("accion, meta, creado_el")
    .eq("negocio_id", opts.negocioId)
    .in("accion", ["seguimiento.programado", "seguimiento.completado", "seguimiento.cancelado"])
    .order("creado_el", { ascending: true })
    .limit(200);

  const map = new Map<string, SeguimientoProgramado>();
  for (const row of logs ?? []) {
    const meta = (row.meta ?? {}) as Record<string, unknown>;
    const id = typeof meta.seguimientoId === "string" ? meta.seguimientoId : null;
    if (!id) continue;

    if (row.accion === "seguimiento.programado") {
      const programadoPara = String(meta.programadoPara ?? row.creado_el);
      const fechaIso = String(meta.fechaIso ?? programadoPara.slice(0, 10));
      map.set(id, {
        id,
        negocioId: opts.negocioId,
        cuentaId: String(meta.cuentaId ?? ""),
        tipo: meta.tipo === "cuota" ? "cuota" : "callback",
        canal: meta.canal === "whatsapp" ? "whatsapp" : "voz",
        programadoPara,
        fechaIso,
        fechaTexto: fechaHablada(fechaIso),
        motivo: typeof meta.motivo === "string" ? meta.motivo : null,
        cuotaNumero: typeof meta.cuotaNumero === "number" ? meta.cuotaNumero : null,
        montoCentavos: typeof meta.montoCentavos === "number" ? meta.montoCentavos : null,
        telefono: typeof meta.telefono === "string" ? meta.telefono : null,
        estatus: "pendiente",
        resultado: null,
        creadoEl: String(row.creado_el),
        ejecutadoEl: null,
      });
    } else {
      const existing = map.get(id);
      if (existing) {
        existing.estatus =
          row.accion === "seguimiento.cancelado"
            ? "cancelado"
            : meta.estatus === "error"
              ? "error"
              : "ejecutado";
        existing.resultado = typeof meta.resultado === "string" ? meta.resultado : existing.resultado;
        existing.ejecutadoEl =
          typeof meta.ejecutadoEl === "string" ? meta.ejecutadoEl : String(row.creado_el);
      }
    }
  }

  return Array.from(map.values())
    .filter((s) => (!opts.cuentaId || s.cuentaId === opts.cuentaId) && (!opts.soloPendientes || s.estatus === "pendiente"))
    .sort((a, b) => a.programadoPara.localeCompare(b.programadoPara));
}

export async function marcarSeguimiento(
  sb: SupabaseClient,
  input: {
    negocioId: string;
    seguimientoId: string;
    estatus: "ejecutado" | "cancelado" | "error";
    resultado?: string;
  },
): Promise<void> {
  const ejecutadoEl = new Date().toISOString();

  try {
    await sb
      .from("seguimientos_programados")
      .update({
        estatus: input.estatus,
        resultado: input.resultado ?? null,
        ejecutado_el: ejecutadoEl,
      })
      .eq("id", input.seguimientoId);
  } catch {
    // Fallback abajo.
  }

  await logAction(sb, {
    negocioId: input.negocioId,
    accion: input.estatus === "cancelado" ? "seguimiento.cancelado" : "seguimiento.completado",
    detalle: `seguimiento=${input.seguimientoId} estatus=${input.estatus}`,
    meta: {
      seguimientoId: input.seguimientoId,
      estatus: input.estatus,
      resultado: input.resultado ?? null,
      ejecutadoEl,
    },
  });
}
