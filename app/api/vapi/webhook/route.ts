/**
 * POST /api/vapi/webhook — receptor en vivo de Vapi (Tool Calling + eventos de llamada).
 *
 * Cuando el asistente de voz invoca `generar_cobro_codi` (`message.type === "tool-calls"`):
 *   1. Valida el monto acordado contra `lib/cobranza/policy.ts`.
 *   2. Emite el cobro CoDi real contra Pey (`createPushCharge` o enlace `/pagar/[cobroId]`)
 *      y lo persiste en Supabase (Realtime cambia `/demo` a `en_cobro` en vivo).
 *   3. Envía automáticamente el enlace `/pagar/[cobroId]` por SMS vía Twilio si está configurado.
 *   4. Responde SIEMPRE HTTP 200 con `{ results: [{ toolCallId, result: "..." }] }`.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { isProductionEnv, serverEnv } from "@/lib/env";
import { logAction } from "@/lib/audit";
import { sanitizePhoneText } from "@/lib/privacy";
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { negociar } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import {
  construirCalendario,
  evaluarCalendarioConAbonos,
  fechaHablada,
  type Calendario,
} from "@/lib/cobranza/calendario";
import { pesosEnPalabras } from "@/lib/vapi/money-words";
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

/**
 * Narra el calendario para que el agente lo DIGA sin confundirse. Montos en
 * palabras y fechas en español. `soloFuturos` omite el pago de hoy (útil tras
 * confirmar que la primera parcialidad ya se liquidó).
 */
function describirCalendario(cal: Calendario, pagadoCentavos: number, soloFuturos: boolean): string {
  const items = evaluarCalendarioConAbonos(cal, pagadoCentavos).filter((p) =>
    soloFuturos ? !p.pagada : true,
  );
  if (items.length === 0) return "No quedan pagos pendientes: la cuenta quedó liquidada por completo.";
  const frases = items.map((p) => {
    const monto = pesosEnPalabras(p.pendienteCentavos > 0 ? p.pendienteCentavos : p.montoCentavos);
    if (p.esHoy && !p.pagada) return `el primer pago, ${monto}, es hoy`;
    return `${monto} el ${fechaHablada(p.venceEl)}`;
  });
  const total = cal.parcialidades.length;
  const encabezado = soloFuturos
    ? `Quedan ${items.length} pago${items.length === 1 ? "" : "s"} pendiente${items.length === 1 ? "" : "s"}`
    : `El plan queda en ${total} pagos`;
  return `${encabezado}: ${frases.join("; ")}.`;
}

export async function POST(req: NextRequest) {
  const secret = serverEnv.vapiWebhookSecret;
  if (!secret) {
    if (isProductionEnv()) {
      return NextResponse.json({ error: "vapi_webhook_secret_missing" }, { status: 500 });
    }
  } else if (!timingSafeSecretMatch(req.headers.get("x-vapi-secret"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    message?: {
      type?: string;
      endedReason?: string;
      durationSeconds?: number;
      summary?: string;
      analysis?: { summary?: string };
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
  if (!message) {
    return NextResponse.json({ ok: true });
  }

  if (message.type === "end-of-call-report") {
    const meta = message.call?.metadata;
    const rawNegocioId = meta?.negocioId;
    const negocioId =
      rawNegocioId && UuidSchema.safeParse(rawNegocioId).success
        ? rawNegocioId
        : "00000000-0000-0000-0000-0000000000a1";
    const cuentaId = meta?.cuentaId && UuidSchema.safeParse(meta.cuentaId).success ? meta.cuentaId : null;
    const durationSeconds =
      typeof message.durationSeconds === "number" && Number.isFinite(message.durationSeconds)
        ? Math.max(0, Math.round(message.durationSeconds))
        : null;
    const rawSummary = message.summary ?? message.analysis?.summary ?? "";
    const cleanSummary = sanitizePhoneText(rawSummary.trim()) ?? "";
    const parts = [
      durationSeconds !== null ? `${durationSeconds}s` : null,
      message.endedReason ? `fin=${message.endedReason}` : null,
      cleanSummary ? cleanSummary.slice(0, 180) : null,
    ].filter(Boolean);

    await logAction(supabaseAdmin(), {
      negocioId,
      accion: "vapi.reporte",
      detalle: parts.join(" · ") || "Llamada finalizada",
      meta: {
        callId: message.call?.id ?? null,
        cuentaId,
        durationSeconds,
        endedReason: message.endedReason ?? null,
      },
    });
    return NextResponse.json({ ok: true });
  }

  if (message.type !== "tool-calls") {
    return NextResponse.json({ ok: true });
  }

  const rawList =
    message.toolCalls ??
    message.toolCallList ??
    message.toolWithToolCallList ??
    [];

  const sb = supabaseAdmin();
  const origin = resolvePublicOrigin(req.nextUrl.origin);
  const callMeta = message.call?.metadata;

  const results: Array<{ toolCallId: string; result: string }> = [];

  for (const item of rawList) {
    const tc = item.toolCall ?? item;
    const toolCallId = String(tc.id ?? item.id ?? "unknown");
    const fnName = tc.function?.name ?? item.function?.name;

    // --- Herramienta: verificar_estado_pago (consulta en vivo si ya se pagó) ---
    if (fnName === "verificar_estado_pago") {
      try {
        const args = parseToolArgs(tc.function?.arguments ?? item.function?.arguments);
        const cId = typeof args.cuentaId === "string" ? args.cuentaId.trim() : callMeta?.cuentaId;
        if (!cId || !UuidSchema.safeParse(cId).success) {
          results.push({ toolCallId, result: "Error: falta un cuentaId UUID válido para verificar el pago." });
          continue;
        }
        const [{ data: cuentaV }, { data: ultimoCobro }, { data: plan }] = await Promise.all([
          sb
            .from("cuentas_por_cobrar")
            .select("id, negocio_id, estatus, monto_centavos, pagado_centavos")
            .eq("id", cId)
            .maybeSingle(),
          sb
            .from("cobros")
            .select("estatus, monto_centavos, num_ref, pagado_el")
            .eq("cuenta_id", cId)
            .order("creado_el", { ascending: false })
            .limit(1)
            .maybeSingle(),
          sb
            .from("planes_pago")
            .select("parcialidades, monto_parcial_centavos, acordado_el")
            .eq("cuenta_id", cId)
            .order("acordado_el", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        const totalCuenta = Number(cuentaV?.monto_centavos ?? 0);
        const pagadoAcum = Number(cuentaV?.pagado_centavos ?? 0);
        const saldoRestante = Math.max(0, totalCuenta - pagadoAcum);

        // Solo confirmamos el cobro recién emitido si el último cobro ya pasó a 'pagado' (o la cuenta quedó liquidada).
        const pagado =
          String(cuentaV?.estatus) === "pagada" ||
          (Boolean(ultimoCobro) && String(ultimoCobro?.estatus) === "pagado");

        if (pagado) {
          const politicaV = cuentaV?.negocio_id
            ? await getPoliticaNegocio(sb, String(cuentaV.negocio_id))
            : undefined;
          const montoPagado = pesosEnPalabras(Number(ultimoCobro?.monto_centavos ?? pagadoAcum));
          let cierrePlan = "No queda saldo pendiente: la cuenta está saldada al cien por ciento.";
          if (saldoRestante > 0) {
            const saldoTxt = pesosEnPalabras(saldoRestante);
            if (plan && Number(plan.parcialidades) > 1) {
              const cal = construirCalendario({
                totalCentavos: totalCuenta,
                parcialidades: Number(plan.parcialidades),
                montoPrimeraCentavos: Number(plan.monto_parcial_centavos),
                fechaBase: plan.acordado_el ? new Date(String(plan.acordado_el)) : new Date(),
                diasEntrePagos: politicaV?.diasEntrePagos ?? 14,
              });
              cierrePlan = `Le queda un saldo pendiente de ${saldoTxt}. ${describirCalendario(cal, pagadoAcum, true)}`;
            } else {
              cierrePlan = `Le queda un saldo pendiente de ${saldoTxt}.`;
            }
          }
          results.push({
            toolCallId,
            result: `PAGO VALIDADO. Se confirmó el abono por ${montoPagado}. ${cierrePlan} Confírmale claramente al cliente: "su pago por ${montoPagado} ha sido validado", indícale ${saldoRestante > 0 ? "el saldo pendiente y las fechas exactas de sus próximos pagos" : "que su cuenta quedó liquidada"}, menciona que su factura CFDI 4.0 ya se generó automáticamente, despídete con calidez en una oración completa y luego usa endCall.`,
          });
        } else {
          results.push({
            toolCallId,
            result:
              "Aún no veo reflejado el pago. Pídele amablemente que abra la notificación CoDi en la app de su banco y la autorice; espera unos segundos y usa esta herramienta otra vez para confirmar. No cuelgues todavía.",
          });
        }
      } catch (err) {
        console.error("[vapi/webhook] verificar_estado_pago error:", err instanceof Error ? err.message : err);
        results.push({ toolCallId, result: "No pude verificar el estado del pago ahora mismo; intenta de nuevo en unos segundos." });
      }
      continue;
    }

    // --- Herramienta: agendar_seguimiento (cuando el deudor pide llamar en otra fecha) ---
    if (fnName === "agendar_seguimiento") {
      try {
        const args = parseToolArgs(tc.function?.arguments ?? item.function?.arguments);
        const cId = typeof args.cuentaId === "string" ? args.cuentaId.trim() : callMeta?.cuentaId;
        if (!cId || !UuidSchema.safeParse(cId).success) {
          results.push({ toolCallId, result: "Error: falta un cuentaId UUID válido para agendar el seguimiento." });
          continue;
        }
        const { data: cuentaS } = await sb
          .from("cuentas_por_cobrar")
          .select("id, negocio_id, cliente_tel")
          .eq("id", cId)
          .maybeSingle();

        if (!cuentaS) {
          results.push({ toolCallId, result: "No se encontró la cuenta por cobrar." });
          continue;
        }

        const dias = typeof args.dias === "number" ? Math.round(args.dias) : undefined;
        const fechaIso = typeof args.fechaIso === "string" ? args.fechaIso.trim() : undefined;
        const canal = args.canal === "whatsapp" ? "whatsapp" : "voz";
        const motivo = typeof args.motivo === "string" ? args.motivo : "Cliente pidió reagendar llamada";
        const phone =
          normalizeMexicanPhone(callMeta?.payerPhone ?? "") ??
          normalizeMexicanPhone(message.call?.customer?.number ?? "") ??
          normalizeMexicanPhone(String(cuentaS.cliente_tel ?? ""));

        const seg = await crearSeguimiento(sb, {
          negocioId: String(cuentaS.negocio_id),
          cuentaId: cId,
          tipo: "callback",
          canal,
          dias,
          fechaIso,
          motivo,
          telefono: phone?.e164 ?? (cuentaS.cliente_tel as string | null) ?? null,
        });

        results.push({
          toolCallId,
          result:
            `Seguimiento agendado con éxito para el ${seg.fechaTexto} (${seg.fechaIso}) vía ` +
            `${seg.canal === "voz" ? "llamada telefónica automática" : "WhatsApp"}. ` +
            `Confírmale al cliente con calidez: "perfecto, dejamos agendada su llamada automática para el ${seg.fechaTexto}", ` +
            `despídete en una oración completa y usa endCall.`,
        });
      } catch (err) {
        console.error("[vapi/webhook] agendar_seguimiento error:", err instanceof Error ? err.message : err);
        results.push({ toolCallId, result: "No pude guardar el reagendamiento en este instante." });
      }
      continue;
    }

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
        .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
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

      const politica = await getPoliticaNegocio(sb, negocio.id);
      // Validar monto contra el SALDO PENDIENTE usando la política vigente del negocio
      const totalOriginalCentavos = Number(cuenta.monto_centavos);
      const pagadoPrevioCentavos = Number(cuenta.pagado_centavos ?? 0);
      const totalCentavos = Math.max(0, totalOriginalCentavos - pagadoPrevioCentavos);
      if (totalCentavos <= 0) {
        results.push({
          toolCallId,
          result: "Esta cuenta ya no tiene saldo pendiente. Agradece al cliente y despídete cordialmente.",
        });
        continue;
      }

      const prontoPago = negociar(totalCentavos, { tipo: "pronto_pago" }, politica);
      const maxParcial =
        politica.maxParcialidades > 1
          ? negociar(
              totalCentavos,
              { tipo: "parcialidades", cantidad: politica.maxParcialidades },
              politica,
            )
          : prontoPago;
      const minProntoPago = Math.max(1, prontoPago.montoCobroCentavos);
      const minParcialidad = Math.max(1, maxParcial.montoCobroCentavos);
      const minPermitido = Math.min(minProntoPago, minParcialidad);

      const montoPesos = Number(args.montoPesos);
      const solicitadoCentavos = Math.round(montoPesos * 100);

      if (!Number.isFinite(montoPesos) || solicitadoCentavos < minPermitido || solicitadoCentavos > totalCentavos) {
        results.push({
          toolCallId,
          result: `Monto $${Number.isFinite(montoPesos) ? montoPesos.toFixed(2) : "inválido"} MXN fuera de política sobre el saldo pendiente. El mínimo permitido hoy es $${(minPermitido / 100).toFixed(2)} MXN y el saldo restante es $${(totalCentavos / 100).toFixed(2)} MXN. Propón un monto dentro de ese rango.`,
        });
        continue;
      }

      const esParcialidad = politica.maxParcialidades > 1 && solicitadoCentavos < minProntoPago;
      let parcialidades = 1;
      if (esParcialidad) {
        parcialidades = Math.min(
          politica.maxParcialidades,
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
        clienteTel: (cuenta.cliente_tel as string | null) ?? null,
        enviarSms: true,
        origin,
      });

      await logAction(sb, {
        negocioId: negocio.id,
        accion: "vapi.tool_cobro",
        detalle: `call=${message.call?.id ?? "sin_id"} metodo=${metodoReal} monto=${(solicitadoCentavos / 100).toFixed(2)}`,
        meta: {
          cuentaId: rawCuentaId,
          cobroId: cobro.cobroId,
          metodo: metodoReal,
          numRef: cobro.numRef,
          smsEnviado: cobro.smsEnviado,
        },
      });

      const canalMsg =
        metodoReal === "pn"
          ? "le llegó una notificación Push CoDi a la app de su banco"
          : "se le envió un enlace de pago CoDi por mensaje";

      // Calendario hablado del acuerdo (solo si hay parcialidades).
      let planMsg = "";
      if (esParcialidad) {
        const cal = construirCalendario({
          totalCentavos,
          parcialidades,
          montoPrimeraCentavos: solicitadoCentavos,
          diasEntrePagos: politica.diasEntrePagos,
        });
        planMsg = " " + describirCalendario(cal, 0, false);
      }

      const montoPalabras = pesosEnPalabras(solicitadoCentavos);
      results.push({
        toolCallId,
        result:
          `Cobro CoDi generado con éxito por ${montoPalabras}; ${canalMsg}.${planMsg} ` +
          `Dile al cliente, con el monto SIEMPRE en palabras (por ejemplo "${montoPalabras}", nunca cifras con punto), que ya le llegó la notificación para que la autorice en su app. ` +
          `En cuanto diga que ya la autorizó, usa la herramienta verificar_estado_pago con cuentaId "${rawCuentaId}" para confirmar el pago antes de despedirte.`,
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
