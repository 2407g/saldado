/**
 * Servicio compartido de emisión de cobros CoDi (QR, Push Notification y Enlace)
 * y envío automático opcional de SMS vía Twilio.
 *
 * Reutilizado por `/api/cobros`, `/api/cobranza`, `/api/vapi/webhook` y
 * `/api/twilio/webhook` para evitar duplicación y garantizar que el monto
 * SIEMPRE provenga de la base de datos o de una política validada en servidor.
 */
import crypto from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPushCharge, createQrCharge, generateNumRef } from "@/lib/pey/adapter";
import { logAction } from "@/lib/audit";
import type { NegocioConfig } from "@/lib/negocios";
import { isTwilioConfigured, sendCobroSms } from "@/lib/messaging/twilio";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { inicioDiaMxIso } from "@/lib/dates-mx";

/** Error de control de seguridad (kill switch / límites); el caller decide cómo mostrarlo. */
export class CobroBloqueadoError extends Error {
  constructor(
    public readonly codigo: "cobros_pausados" | "monto_excede_limite" | "limite_diario_alcanzado",
    message: string,
  ) {
    super(message);
    this.name = "CobroBloqueadoError";
  }
}

export const ReceptorSchema = z.object({
  tax_id: z.string().trim().min(12, "RFC inválido").max(13, "RFC inválido"),
  legal_name: z.string().trim().min(2, "Razón social requerida").max(200),
  tax_system: z.string().regex(/^\d{3}$/, "Régimen fiscal de 3 dígitos"),
  zip: z.string().regex(/^\d{5}$/, "Código postal de 5 dígitos"),
});

export type ReceptorInput = z.infer<typeof ReceptorSchema>;
export type MetodoCobro = "qr" | "pn" | "enlace";

export interface EmitirCobroInput {
  sb: SupabaseClient;
  negocio: NegocioConfig;
  cuentaId: string;
  concepto: string;
  montoCentavos: number;
  metodo: MetodoCobro;
  payerPhone?: string;
  clienteTel?: string | null;
  enviarSms?: boolean;
  receptor?: ReceptorInput;
  origin: string;
}

export interface EmitirCobroOutput {
  cobroId: string;
  chargeId: string;
  metodo: MetodoCobro;
  numRef: string;
  montoCentavos: number;
  qrPayload: string | null;
  codiId: string | null;
  paymentUrl: string;
  smsEnviado: boolean;
}

/** Calcula la URL pública base respetando producción cuando NEXT_PUBLIC_APP_URL no es localhost. */
export function resolvePublicOrigin(requestOrigin: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured?.startsWith("http") && !configured.includes("localhost")) {
    return configured.replace(/\/+$/, "");
  }
  const clean = requestOrigin.replace(/\/+$/, "");
  return clean.includes("localhost") ? "https://saldado-zeta.vercel.app" : clean;
}

/**
 * Crea el Mensaje de Cobro CoDi en pey, persiste en `cobros`, marca la cuenta
 * `en_cobro`, envía SMS automático si Twilio está activo y registra en auditoría.
 *
 * Idempotencia de QR: antes de llamar a pey, reutiliza un cobro "creado"
 * (pendiente) del mismo método y monto para la misma cuenta, emitido hace
 * menos de 10 minutos (vigencia del QR). Sin esto, cada clic en "QR CoDi"
 * creaba un cargo real nuevo aunque ya existiera uno pendiente.
 */
export async function emitirCobroCodi(input: EmitirCobroInput): Promise<EmitirCobroOutput> {
  if (!input.negocio.peyApiKey) {
    throw new Error("negocio_sin_pey");
  }

  // ── Controles de seguridad (kill switch + circuit breaker) ──────────────
  // Punto único de control: TODOS los canales (demo, WhatsApp, Voz IA, cron
  // recurrente) pasan por `emitirCobroCodi`, así que un solo guard aquí basta
  // para blindar los 4 a la vez. Se evalúan ANTES de cualquier reutilización
  // o llamada a pey.
  const politicaSeg = await getPoliticaNegocio(input.sb, input.negocio.id);
  if (politicaSeg.cobrosPausados) {
    await logAction(input.sb, {
      negocioId: input.negocio.id,
      accion: "cobro.bloqueado",
      detalle: `cobros pausados por el negocio (cuenta=${input.cuentaId})`,
      meta: { cuentaId: input.cuentaId, motivo: "cobros_pausados" },
    });
    throw new CobroBloqueadoError(
      "cobros_pausados",
      "El negocio pausó temporalmente la cobranza autónoma. Ningún cobro nuevo se genera hasta reactivarla.",
    );
  }
  if (politicaSeg.montoMaximoPorCobroCentavos > 0 && input.montoCentavos > politicaSeg.montoMaximoPorCobroCentavos) {
    await logAction(input.sb, {
      negocioId: input.negocio.id,
      accion: "cobro.bloqueado",
      detalle: `monto $${(input.montoCentavos / 100).toFixed(2)} excede el límite de $${(politicaSeg.montoMaximoPorCobroCentavos / 100).toFixed(2)} por cobro`,
      meta: { cuentaId: input.cuentaId, motivo: "monto_excede_limite", montoCentavos: input.montoCentavos },
    });
    throw new CobroBloqueadoError(
      "monto_excede_limite",
      `Este cobro excede el límite de seguridad de $${(politicaSeg.montoMaximoPorCobroCentavos / 100).toFixed(2)} MXN por transacción configurado por el negocio.`,
    );
  }
  if (politicaSeg.maxCobrosPorDia > 0) {
    const { count } = await input.sb
      .from("cobros")
      .select("id", { count: "exact", head: true })
      .eq("negocio_id", input.negocio.id)
      .gte("creado_el", inicioDiaMxIso());
    if (typeof count === "number" && count >= politicaSeg.maxCobrosPorDia) {
      await logAction(input.sb, {
        negocioId: input.negocio.id,
        accion: "cobro.bloqueado",
        detalle: `límite diario de ${politicaSeg.maxCobrosPorDia} cobros alcanzado (${count} hoy)`,
        meta: { cuentaId: input.cuentaId, motivo: "limite_diario_alcanzado", cobrosHoy: count },
      });
      throw new CobroBloqueadoError(
        "limite_diario_alcanzado",
        `Se alcanzó el límite de seguridad de ${politicaSeg.maxCobrosPorDia} cobros por día configurado por el negocio. Vuelve a intentar mañana.`,
      );
    }
  }

  const montoMxn = Number(input.montoCentavos) / 100;

  const vigenteDesde = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: pendiente } = await input.sb
    .from("cobros")
    .select("id, pey_charge_id, num_ref, qr_payload, payment_url, creado_el")
    .eq("cuenta_id", input.cuentaId)
    .eq("negocio_id", input.negocio.id)
    .eq("metodo", input.metodo)
    .eq("monto_centavos", input.montoCentavos)
    .eq("estatus", "creado")
    .gte("creado_el", vigenteDesde)
    .order("creado_el", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (pendiente) {
    await logAction(input.sb, {
      negocioId: input.negocio.id,
      accion: "cobro.reutilizado",
      detalle: `charge=${String(pendiente.pey_charge_id)} ref=${String(pendiente.num_ref)}`,
      meta: { metodo: input.metodo, montoMxn, cobroId: String(pendiente.id) },
    });
    return {
      cobroId: String(pendiente.id),
      chargeId: String(pendiente.pey_charge_id),
      metodo: input.metodo,
      numRef: String(pendiente.num_ref),
      montoCentavos: input.montoCentavos,
      qrPayload: (pendiente.qr_payload as string | null) ?? null,
      codiId: String(pendiente.pey_charge_id),
      paymentUrl: String(pendiente.payment_url ?? ""),
      smsEnviado: false,
    };
  }

  const numRef = generateNumRef();
  const metadata: Record<string, string> = {
    cuenta_id: input.cuentaId,
    negocio_id: input.negocio.id,
  };
  if (input.receptor) {
    metadata.cfdi_rfc = input.receptor.tax_id.trim().toUpperCase();
    metadata.cfdi_nombre = input.receptor.legal_name.trim().slice(0, 80);
    metadata.cfdi_regimen = input.receptor.tax_system.trim();
    metadata.cfdi_cp = input.receptor.zip.trim();
  }

  // Segunda comprobación justo antes de llamar a pey: dos POST paralelos
  // (doble clic) pueden pasar la primera consulta a la vez y crear dos
  // cargos reales. Si entretanto apareció un cobro vigente, se reutiliza.
  const { data: pendienteTardio } = await input.sb
    .from("cobros")
    .select("id, pey_charge_id, num_ref, qr_payload, payment_url, creado_el")
    .eq("cuenta_id", input.cuentaId)
    .eq("negocio_id", input.negocio.id)
    .eq("metodo", input.metodo)
    .eq("monto_centavos", input.montoCentavos)
    .eq("estatus", "creado")
    .gte("creado_el", vigenteDesde)
    .order("creado_el", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (pendienteTardio) {
    await logAction(input.sb, {
      negocioId: input.negocio.id,
      accion: "cobro.reutilizado",
      detalle: `charge=${String(pendienteTardio.pey_charge_id)} ref=${String(pendienteTardio.num_ref)}`,
      meta: { metodo: input.metodo, montoMxn, cobroId: String(pendienteTardio.id), carrera: true },
    });
    return {
      cobroId: String(pendienteTardio.id),
      chargeId: String(pendienteTardio.pey_charge_id),
      metodo: input.metodo,
      numRef: String(pendienteTardio.num_ref),
      montoCentavos: input.montoCentavos,
      qrPayload: (pendienteTardio.qr_payload as string | null) ?? null,
      codiId: String(pendienteTardio.pey_charge_id),
      paymentUrl: String(pendienteTardio.payment_url ?? ""),
      smsEnviado: false,
    };
  }

  const charge =
    input.metodo === "pn"
      ? await createPushCharge(
          {
            amount: montoMxn,
            concept: input.concepto,
            numRef,
            payerPhone: input.payerPhone,
            metadata,
          },
          { apiKey: input.negocio.peyApiKey },
        )
      : await createQrCharge(
          {
            amount: montoMxn,
            concept: input.concepto,
            numRef,
            metadata,
          },
          { apiKey: input.negocio.peyApiKey },
        );

  const cobroId = crypto.randomUUID();
  const paymentUrl = `${input.origin}/pagar/${cobroId}`;

  const { error: insertErr } = await input.sb.from("cobros").insert({
    id: cobroId,
    cuenta_id: input.cuentaId,
    negocio_id: input.negocio.id,
    pey_charge_id: charge.chargeId,
    num_ref: numRef,
    metodo: input.metodo,
    monto_centavos: input.montoCentavos,
    estatus: "creado",
    qr_payload: charge.qrString ?? null,
    payment_url: paymentUrl,
  });
  if (insertErr) {
    // 23505 = el índice único parcial `idx_cobros_un_creado_vigente`
    // (migración 007) detectó un cobro creado concurrente: reutilizarlo
    // en vez de fallar; el cargo de pey ya existe y es el vigente.
    if (String((insertErr as { code?: string }).code ?? "") === "23505") {
      const { data: concurrente } = await input.sb
        .from("cobros")
        .select("id, pey_charge_id, num_ref, qr_payload, payment_url")
        .eq("cuenta_id", input.cuentaId)
        .eq("negocio_id", input.negocio.id)
        .eq("metodo", input.metodo)
        .eq("monto_centavos", input.montoCentavos)
        .eq("estatus", "creado")
        .order("creado_el", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (concurrente) {
        return {
          cobroId: String(concurrente.id),
          chargeId: String(concurrente.pey_charge_id),
          metodo: input.metodo,
          numRef: String(concurrente.num_ref),
          montoCentavos: input.montoCentavos,
          qrPayload: (concurrente.qr_payload as string | null) ?? null,
          codiId: String(concurrente.pey_charge_id),
          paymentUrl: String(concurrente.payment_url ?? ""),
          smsEnviado: false,
        };
      }
    }
    throw new Error(`insert_cobro: ${insertErr.message}`);
  }

  await input.sb
    .from("cuentas_por_cobrar")
    .update({ estatus: "en_cobro", actualizado_el: new Date().toISOString() })
    .eq("id", input.cuentaId);

  let smsEnviado = false;
  const smsTarget = input.payerPhone ?? input.clienteTel ?? undefined;
  if (input.enviarSms !== false && smsTarget && isTwilioConfigured()) {
    const smsRes = await sendCobroSms({
      to: smsTarget,
      negocioNombre: input.negocio.nombre,
      montoCentavos: input.montoCentavos,
      numRef,
      paymentUrl,
      esPush: input.metodo === "pn",
    });
    smsEnviado = smsRes.ok;
  }

  await logAction(input.sb, {
    negocioId: input.negocio.id,
    accion: "cobro.creado",
    detalle: `charge=${charge.chargeId}`,
    meta: { metodo: input.metodo, montoMxn, cobroId, smsEnviado },
  });

  return {
    cobroId,
    chargeId: charge.chargeId,
    metodo: input.metodo,
    numRef,
    montoCentavos: input.montoCentavos,
    qrPayload: charge.qrString ?? null,
    codiId: charge.codiId ?? null,
    paymentUrl,
    smsEnviado,
  };
}
