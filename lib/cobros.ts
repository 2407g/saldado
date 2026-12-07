/**
 * Servicio compartido de emisión de cobros CoDi (QR, Push Notification y Enlace).
 *
 * Reutilizado por `/api/cobros` y `/api/cobranza` para evitar duplicación y
 * garantizar que el monto SIEMPRE provenga de la base de datos o de una política
 * validada en servidor.
 */
import crypto from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPushCharge, createQrCharge, generateNumRef } from "@/lib/pey/adapter";
import { logAction } from "@/lib/audit";
import type { NegocioConfig } from "@/lib/negocios";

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
  paymentUrl: string | null;
}

/** Calcula la URL pública base respetando producción cuando NEXT_PUBLIC_APP_URL no es localhost. */
export function resolvePublicOrigin(requestOrigin: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured?.startsWith("http") && !configured.includes("localhost")) {
    return configured.replace(/\/+$/, "");
  }
  return requestOrigin.replace(/\/+$/, "");
}

/**
 * Crea el Mensaje de Cobro CoDi en pey, persiste en `cobros`, marca la cuenta
 * `en_cobro` y registra el evento en `logs_auditoria`.
 */
export async function emitirCobroCodi(input: EmitirCobroInput): Promise<EmitirCobroOutput> {
  if (!input.negocio.peyApiKey) {
    throw new Error("negocio_sin_pey");
  }

  const montoMxn = Number(input.montoCentavos) / 100;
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
  const paymentUrl =
    input.metodo === "enlace" ? `${input.origin}/pagar/${cobroId}` : null;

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
    throw new Error(`insert_cobro: ${insertErr.message}`);
  }

  await input.sb
    .from("cuentas_por_cobrar")
    .update({ estatus: "en_cobro", actualizado_el: new Date().toISOString() })
    .eq("id", input.cuentaId);

  await logAction(input.sb, {
    negocioId: input.negocio.id,
    accion: "cobro.creado",
    detalle: `charge=${charge.chargeId}`,
    meta: { metodo: input.metodo, montoMxn, cobroId },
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
  };
}
