/**
 * POST /api/vapi/webhook — receptor en vivo de Vapi (Tool Calling + eventos de llamada).
 *
 * Cuando el asistente de voz invoca `generar_cobro_codi` (`message.type === "tool-calls"`):
 *   1. Valida el monto acordado contra `lib/cobranza/policy.ts`.
 *   2. Emite el cobro CoDi real contra Pey (`createPushCharge` o enlace `/pagar/[cobroId]`)
 *      y lo persiste en Supabase (Realtime cambia `/demo` a `en_cobro` en vivo).
 *   3. Si hay variables `TWILIO_*` configuradas, envía el enlace por SMS (best-effort).
 *   4. Responde SIEMPRE HTTP 200 con `{ results: [{ toolCallId, result: "..." }] }`.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { serverEnv } from "@/lib/env";
import { logAction } from "@/lib/audit";
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { negociar, POLITICA_DEFAULT } from "@/lib/cobranza/policy";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

interface RawToolCall {
  id?: string;
  function?: {
    name?: string;
    arguments?: unknown;
  };
  toolCall?: {
    id?: string;
    function?: {
      name?: string;
      arguments?: unknown;
    };
  };
}

function timingSafeSecretMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function resolveWebhookOrigin(requestOrigin: string): string {
  const origin = resolvePublicOrigin(requestOrigin);
  return origin.includes("localhost") ? "https://saldado-zeta.vercel.app" : origin;
}

function parseToolArgs(rawArgs: unknown): Record<string, unknown> {
  if (!rawArgs) return {};
  if (typeof rawArgs === "string") {
    try {
      return JSON.parse(rawArgs) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof rawArgs === "object") return rawArgs as Record<string, unknown>;
  return {};
}

async function enviarSmsTwilio(toE164: string, bodyText: string): Promise<boolean> {
  const sid = serverEnv.twilioAccountSid;
  const token = serverEnv.twilioAuthToken;
  const from = serverEnv.twilioFromNumber;
  if (!sid || !token || !from) return false;

  try {
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const params = new URLSearchParams({ To: toE164, From: from, Body: bodyText });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
    return res.ok;
  } catch (err) {
    console.error("[vapi/webhook] Twilio SMS error:", err instanceof Error ? err.message : err);
    return false;
  }
}

export async function POST(req: NextRequest) {
  const secret = serverEnv.vapiWebhookSecret;
  if (secret && !timingSafeSecretMatch(req.headers.get("x-vapi-secret"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    message?: {
      type?: string;
      call?: {
        id?: string;
        customer?: { number?: string };
        metadata?: { cuentaId?: string; negocioId?: string; payerPhone?: string };
      };
      toolCalls?: RawToolCall[];
      toolCallList?: RawToolCall[];
      toolWithToolCallList?: RawToolCall[];
    };
  } | null;

  const message = body?.message;
  if (!message || message.type !== "tool-calls") {
    return NextResponse.json({ ok: true });
  }

  const rawList =
    message.toolCalls ??
    message.toolCallList ??
    message.toolWithToolCallList ??
    [];

  const sb = supabaseAdmin();
  const origin = resolveWebhookOrigin(req.nextUrl.origin);
  const callMeta = message.call?.metadata;

  const results: Array<{ toolCallId: string; result: string }> = [];

  for (const item of rawList) {
    const tc = item.toolCall ?? item;
    const toolCallId = String(tc.id ?? item.id ?? "unknown");
    const fnName = tc.function?.name ?? item.function?.name;

    if (fnName !== "generar_cobro_codi") {
      results.push({ toolCallId, result: `Herramienta "${fnName ?? "desconocida"}" no soportada.` });
      continue;
    }

    try {
      const args = parseToolArgs(tc.function?.arguments ?? item.function?.arguments);
      const rawCuentaId = typeof args.cuentaId === "string" ? args.cuentaId.trim() : callMeta?.cuentaId;

      if (!rawCuentaId || !UuidSchema.safeParse(rawCuentaId).success) {
        results.push({
          toolCallId,
          result: "Error: falta un cuentaId UUID válido para generar el cobro CoDi.",
        });
        continue;
      }

      const { data: cuenta } = await sb
        .from("cuentas_por_cobrar")
        .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus")
        .eq("id", rawCuentaId)
        .maybeSingle();

      if (!cuenta) {
        results.push({ toolCallId, result: "No se encontró la cuenta por cobrar especificada." });
        continue;
      }

      if (cuenta.estatus === "pagada") {
        results.push({
          toolCallId,
          result: "Esta cuenta ya aparece como PAGADA. Agradece al cliente y confirma que su factura ya fue emitida.",
        });
        continue;
      }

      if (!["vencida", "en_cobro"].includes(String(cuenta.estatus))) {
        results.push({
          toolCallId,
          result: `La cuenta tiene estatus "${cuenta.estatus}" y no puede cobrarse en este momento.`,
        });
        continue;
      }

      const negocio = await getNegocioConfig(String(cuenta.negocio_id));
      if (!negocio?.peyApiKey) {
        results.push({
          toolCallId,
          result: "Error de configuración: el negocio no tiene llave productiva de pey activa.",
        });
        continue;
      }

      // Validar monto contra la política oficial de lib/cobranza/policy.ts
      const totalCentavos = Number(cuenta.monto_centavos);
      const prontoPago = negociar(totalCentavos, { tipo: "pronto_pago" }, POLITICA_DEFAULT);
      const maxParcial = negociar(
        totalCentavos,
        { tipo: "parcialidades", cantidad: POLITICA_DEFAULT.maxParcialidades },
        POLITICA_DEFAULT,
      );
      const minProntoPago = Math.max(1, prontoPago.montoCobroCentavos);
      const minParcialidad = Math.max(1, maxParcial.montoCobroCentavos);
      const minPermitido = Math.min(minProntoPago, minParcialidad);

      const montoPesos = Number(args.montoPesos);
      const solicitadoCentavos = Math.round(montoPesos * 100);

      if (!Number.isFinite(montoPesos) || solicitadoCentavos < minPermitido || solicitadoCentavos > totalCentavos) {
        results.push({
          toolCallId,
          result: `Monto $${Number.isFinite(montoPesos) ? montoPesos.toFixed(2) : "inválido"} MXN fuera de política. El mínimo permitido hoy es $${(minPermitido / 100).toFixed(2)} MXN y el total es $${(totalCentavos / 100).toFixed(2)} MXN. Propón un monto dentro de ese rango.`,
        });
        continue;
      }

      const esParcialidad = solicitadoCentavos < minProntoPago;
      let parcialidades = 1;
      if (esParcialidad) {
        parcialidades = Math.min(
          POLITICA_DEFAULT.maxParcialidades,
          Math.max(2, Math.ceil(totalCentavos / solicitadoCentavos)),
        );
        await sb.from("planes_pago").insert({
          cuenta_id: rawCuentaId,
          parcialidades,
          monto_parcial_centavos: solicitadoCentavos,
        });
      }

      const phone =
        normalizeMexicanPhone(callMeta?.payerPhone ?? "") ??
        normalizeMexicanPhone(message.call?.customer?.number ?? "") ??
        normalizeMexicanPhone(String(cuenta.cliente_tel ?? ""));

      const metodoSolicitado = args.metodo === "enlace" ? "enlace" : "push";
      const metodoReal = metodoSolicitado === "push" && phone?.local10 ? "pn" : "enlace";
      const conceptoCobro = esParcialidad
        ? `Parcialidad 1/${parcialidades} ${String(cuenta.concepto)}`
        : `Saldo ${String(cuenta.concepto)}`;

      const cobro = await emitirCobroCodi({
        sb,
        negocio,
        cuentaId: rawCuentaId,
        concepto: conceptoCobro,
        montoCentavos: solicitadoCentavos,
        metodo: metodoReal,
        payerPhone: metodoReal === "pn" ? phone?.local10 : undefined,
        origin,
      });

      let smsEnviado = false;
      if (cobro.paymentUrl && phone?.e164) {
        const smsText = `Saldado (${negocio.nombre}): cobra tu saldo de $${(solicitadoCentavos / 100).toFixed(2)} MXN sin comisiones por CoDi aquí: ${cobro.paymentUrl}`;
        smsEnviado = await enviarSmsTwilio(phone.e164, smsText);
      }

      await logAction(sb, {
        negocioId: negocio.id,
        accion: "vapi.tool_cobro",
        detalle: `call=${message.call?.id ?? "sin_id"} metodo=${metodoReal} monto=${(solicitadoCentavos / 100).toFixed(2)}`,
        meta: {
          cuentaId: rawCuentaId,
          cobroId: cobro.cobroId,
          metodo: metodoReal,
          numRef: cobro.numRef,
          smsEnviado,
        },
      });

      const canalMsg =
        metodoReal === "pn"
          ? `notificación Push CoDi enviada al teléfono terminado en ${phone?.local10.slice(-4)} (folio ${cobro.codiId ?? cobro.chargeId})`
          : `enlace de pago CoDi creado en ${cobro.paymentUrl}${smsEnviado ? " y enviado por SMS" : ""}`;

      results.push({
        toolCallId,
        result: `Cobro CoDi generado con éxito por $${(solicitadoCentavos / 100).toFixed(2)} MXN, referencia ${cobro.numRef}. Canal: ${canalMsg}. Confírmale verbalmente al cliente que ya puede autorizarlo desde su app bancaria.`,
      });
    } catch (err) {
      console.error("[vapi/webhook] tool-calls error:", err instanceof Error ? err.message : err);
      results.push({
        toolCallId,
        result: "No fue posible generar el cobro CoDi en este instante por un error temporal. Ofrece enviarle el enlace manualmente.",
      });
    }
  }

  return NextResponse.json({ results });
}
