/**
 * Ejecutores de herramientas de Voz IA Vapi (`verificar_estado_pago`, `agendar_seguimiento`, `generar_cobro_codi`).
 * Valida montos contra política en servidor y descifra teléfonos almacenados con AES-256-GCM.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { logAction } from "@/lib/audit";
import {
  construirCalendario,
  evaluarCalendarioConAbonos,
  fechaHablada,
  type Calendario,
} from "@/lib/cobranza/calendario";
import { negociar } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import { CobroBloqueadoError, emitirCobroCodi } from "@/lib/cobros";
import { getNegocioConfig } from "@/lib/negocios";
import { decryptPhone } from "@/lib/phone-crypto";
import { pesosEnPalabras } from "@/lib/vapi/money-words";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const UuidSchema = z.string().uuid();

export interface VapiCallMeta {
  cuentaId?: string;
  negocioId?: string;
  payerPhone?: string;
}

export interface VapiToolCallItem {
  id?: string;
  function?: { name?: string; arguments?: unknown };
  toolCall?: { id?: string; function?: { name?: string; arguments?: unknown } };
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

function describirCalendario(cal: Calendario, pagadoCentavos: number, soloFuturos: boolean): string {
  const items = evaluarCalendarioConAbonos(cal, pagadoCentavos).filter((p) => (soloFuturos ? !p.pagada : true));
  if (items.length === 0) return "No quedan pagos pendientes: la cuenta quedó liquidada por completo.";
  const frases = items.map((p) => {
    const monto = pesosEnPalabras(p.pendienteCentavos > 0 ? p.pendienteCentavos : p.montoCentavos);
    if (p.esHoy && !p.pagada) return `el primer pago, ${monto}, es hoy`;
    return `${monto} el ${fechaHablada(p.venceEl)}`;
  });
  const encabezado = soloFuturos
    ? `Quedan ${items.length} pago${items.length === 1 ? "" : "s"} pendiente${items.length === 1 ? "" : "s"}`
    : `El plan queda en ${cal.parcialidades.length} pagos`;
  return `${encabezado}: ${frases.join("; ")}.`;
}

async function handleVerificarEstadoPago(
  sb: SupabaseClient,
  args: Record<string, unknown>,
  callMeta?: VapiCallMeta,
): Promise<string> {
  const cId = typeof args.cuentaId === "string" ? args.cuentaId.trim() : callMeta?.cuentaId;
  if (!cId || !UuidSchema.safeParse(cId).success) {
    return "Error: falta un cuentaId UUID válido para verificar el pago.";
  }
  const [{ data: cuentaV }, { data: ultimoCobro }, { data: plan }] = await Promise.all([
    sb.from("cuentas_por_cobrar").select("id, negocio_id, estatus, monto_centavos, pagado_centavos").eq("id", cId).maybeSingle(),
    sb.from("cobros").select("estatus, monto_centavos, num_ref, pagado_el").eq("cuenta_id", cId).order("creado_el", { ascending: false }).limit(1).maybeSingle(),
    sb.from("planes_pago").select("parcialidades, monto_parcial_centavos, acordado_el").eq("cuenta_id", cId).order("acordado_el", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const totalCuenta = Number(cuentaV?.monto_centavos ?? 0);
  const pagadoAcum = Number(cuentaV?.pagado_centavos ?? 0);
  const saldoRestante = Math.max(0, totalCuenta - pagadoAcum);
  const pagado = String(cuentaV?.estatus) === "pagada" || (Boolean(ultimoCobro) && String(ultimoCobro?.estatus) === "pagado");
  if (!pagado) {
    return "Aún no veo reflejado el pago. Pídele amablemente que abra la notificación CoDi en la app de su banco y la autorice; espera unos segundos y usa esta herramienta otra vez para confirmar. No cuelgues todavía.";
  }

  const politicaV = cuentaV?.negocio_id ? await getPoliticaNegocio(sb, String(cuentaV.negocio_id)) : undefined;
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
  return `PAGO VALIDADO. Se confirmó el abono por ${montoPagado}. ${cierrePlan} Confírmale claramente al cliente: "su pago por ${montoPagado} ha sido validado", indícale ${saldoRestante > 0 ? "el saldo pendiente y las fechas exactas de sus próximos pagos" : "que su cuenta quedó liquidada"}, menciona que su factura CFDI 4.0 ya se generó automáticamente, despídete con calidez en una oración completa y luego usa endCall.`;
}

async function handleAgendarSeguimiento(
  sb: SupabaseClient,
  args: Record<string, unknown>,
  callMeta: VapiCallMeta | undefined,
  customerNumber: string | undefined,
): Promise<string> {
  const cId = typeof args.cuentaId === "string" ? args.cuentaId.trim() : callMeta?.cuentaId;
  if (!cId || !UuidSchema.safeParse(cId).success) {
    return "Error: falta un cuentaId UUID válido para agendar el seguimiento.";
  }
  const { data: cuentaS } = await sb.from("cuentas_por_cobrar").select("id, negocio_id, cliente_tel").eq("id", cId).maybeSingle();
  if (!cuentaS) return "No se encontró la cuenta por cobrar.";

  const savedTel = decryptPhone((cuentaS.cliente_tel as string | null) ?? null);
  const phone =
    normalizeMexicanPhone(callMeta?.payerPhone ?? "") ??
    normalizeMexicanPhone(customerNumber ?? "") ??
    normalizeMexicanPhone(savedTel ?? "");

  const seg = await crearSeguimiento(sb, {
    negocioId: String(cuentaS.negocio_id),
    cuentaId: cId,
    tipo: "callback",
    canal: args.canal === "whatsapp" ? "whatsapp" : "voz",
    dias: typeof args.dias === "number" ? Math.round(args.dias) : undefined,
    fechaIso: typeof args.fechaIso === "string" ? args.fechaIso.trim() : undefined,
    motivo: typeof args.motivo === "string" ? args.motivo : "Cliente pidió reagendar llamada",
    telefono: phone?.e164 ?? savedTel ?? null,
  });

  return (
    `Seguimiento agendado con éxito para el ${seg.fechaTexto} (${seg.fechaIso}) vía ` +
    `${seg.canal === "voz" ? "llamada telefónica automática" : "WhatsApp"}. ` +
    `Confírmale al cliente con calidez: "perfecto, dejamos agendada su llamada automática para el ${seg.fechaTexto}", ` +
    `despídete en una oración completa y usa endCall.`
  );
}

async function handleGenerarCobroCodi(
  sb: SupabaseClient,
  args: Record<string, unknown>,
  ctx: { origin: string; callId?: string; callMeta?: VapiCallMeta; customerNumber?: string },
): Promise<string> {
  const rawCuentaId = typeof args.cuentaId === "string" ? args.cuentaId.trim() : ctx.callMeta?.cuentaId;
  if (!rawCuentaId || !UuidSchema.safeParse(rawCuentaId).success) {
    return "Error: falta un cuentaId UUID válido para generar el cobro CoDi.";
  }

  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
    .eq("id", rawCuentaId)
    .maybeSingle();

  if (!cuenta) return "No se encontró la cuenta por cobrar especificada.";
  if (cuenta.estatus === "pagada") return "Esta cuenta ya aparece como PAGADA. Agradece al cliente y confirma que su factura ya fue emitida.";
  if (!["vencida", "en_cobro"].includes(String(cuenta.estatus))) {
    return `La cuenta tiene estatus "${cuenta.estatus}" y no puede cobrarse en este momento.`;
  }

  const negocio = await getNegocioConfig(String(cuenta.negocio_id));
  if (!negocio?.peyApiKey) return "Error de configuración: el negocio no tiene llave productiva de pey activa.";

  const politica = await getPoliticaNegocio(sb, negocio.id);
  const totalCentavos = Math.max(0, Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0));
  if (totalCentavos <= 0) return "Esta cuenta ya no tiene saldo pendiente. Agradece al cliente y despídete cordialmente.";

  const prontoPago = negociar(totalCentavos, { tipo: "pronto_pago" }, politica);
  const maxParcial =
    politica.maxParcialidades > 1
      ? negociar(totalCentavos, { tipo: "parcialidades", cantidad: politica.maxParcialidades }, politica)
      : prontoPago;
  const minProntoPago = Math.max(1, prontoPago.montoCobroCentavos);
  const minPermitido = Math.min(minProntoPago, Math.max(1, maxParcial.montoCobroCentavos));

  const montoPesos = Number(args.montoPesos);
  const solicitadoCentavos = Math.round(montoPesos * 100);
  if (!Number.isFinite(montoPesos) || solicitadoCentavos < minPermitido || solicitadoCentavos > totalCentavos) {
    return `Monto $${Number.isFinite(montoPesos) ? montoPesos.toFixed(2) : "inválido"} MXN fuera de política sobre el saldo pendiente. El mínimo permitido hoy es $${(minPermitido / 100).toFixed(2)} MXN y el saldo restante es $${(totalCentavos / 100).toFixed(2)} MXN. Propón un monto dentro de ese rango.`;
  }

  const esParcialidad = politica.maxParcialidades > 1 && solicitadoCentavos < minProntoPago;
  let parcialidades = 1;
  if (esParcialidad) {
    parcialidades = Math.min(politica.maxParcialidades, Math.max(2, Math.ceil(totalCentavos / solicitadoCentavos)));
    await sb.from("planes_pago").insert({
      cuenta_id: rawCuentaId,
      parcialidades,
      monto_parcial_centavos: solicitadoCentavos,
    });
  }

  const savedTel = decryptPhone((cuenta.cliente_tel as string | null) ?? null);
  const phone =
    normalizeMexicanPhone(ctx.callMeta?.payerPhone ?? "") ??
    normalizeMexicanPhone(ctx.customerNumber ?? "") ??
    normalizeMexicanPhone(savedTel ?? "");

  const metodoSolicitado = args.metodo === "enlace" ? "enlace" : "push";
  const metodoReal = metodoSolicitado === "push" && phone?.local10 ? "pn" : "enlace";
  const conceptoCobro = esParcialidad
    ? `Parcialidad 1/${parcialidades} ${String(cuenta.concepto)}`
    : `Saldo ${String(cuenta.concepto)}`;

  let cobro;
  try {
    cobro = await emitirCobroCodi({
      sb,
      negocio,
      cuentaId: rawCuentaId,
      concepto: conceptoCobro,
      montoCentavos: solicitadoCentavos,
      metodo: metodoReal,
      payerPhone: metodoReal === "pn" ? phone?.local10 : undefined,
      clienteTel: savedTel,
      enviarSms: false, // SMS eliminado; WhatsApp/Push/enlace/QR
      origin: ctx.origin,
    });
  } catch (err) {
    if (err instanceof CobroBloqueadoError) {
      return `No fue posible generar el cobro en este momento: ${err.message} Discúlpate con el cliente, ofrécele que un responsable del negocio le contactará para completar el cobro manualmente, y despídete con cortesía usando endCall.`;
    }
    throw err;
  }

  await logAction(sb, {
    negocioId: negocio.id,
    accion: "vapi.tool_cobro",
    detalle: `call=${ctx.callId ?? "sin_id"} metodo=${metodoReal} monto=${(solicitadoCentavos / 100).toFixed(2)}`,
    meta: { cuentaId: rawCuentaId, cobroId: cobro.cobroId, metodo: metodoReal, numRef: cobro.numRef, smsEnviado: cobro.smsEnviado },
  });

  const canalMsg =
    metodoReal === "pn" ? "le llegó una notificación Push CoDi a la app de su banco" : "se le envió un enlace de pago CoDi por mensaje";
  let planMsg = "";
  if (esParcialidad) {
    const cal = construirCalendario({ totalCentavos, parcialidades, montoPrimeraCentavos: solicitadoCentavos, diasEntrePagos: politica.diasEntrePagos });
    planMsg = " " + describirCalendario(cal, 0, false);
  }
  const montoPalabras = pesosEnPalabras(solicitadoCentavos);
  return (
    `Cobro CoDi generado con éxito por ${montoPalabras}; ${canalMsg}.${planMsg} ` +
    `Dile al cliente, con el monto SIEMPRE en palabras (por ejemplo "${montoPalabras}", nunca cifras con punto), que ya le llegó la notificación para que la autorice en su app. ` +
    `En cuanto diga que ya la autorizó, usa la herramienta verificar_estado_pago con cuentaId "${rawCuentaId}" para confirmar el pago antes de despedirte.`
  );
}

/** Ejecuta secuencialmente las tool-calls enviadas por Vapi y devuelve sus respuestas textuales. */
export async function executeVapiToolCalls(
  sb: SupabaseClient,
  rawList: VapiToolCallItem[],
  ctx: { origin: string; callId?: string; callMeta?: VapiCallMeta; customerNumber?: string },
): Promise<Array<{ toolCallId: string; result: string }>> {
  const results: Array<{ toolCallId: string; result: string }> = [];

  for (const item of rawList) {
    const tc = item.toolCall ?? item;
    const toolCallId = String(tc.id ?? item.id ?? "unknown");
    const fnName = tc.function?.name ?? item.function?.name;
    const args = parseToolArgs(tc.function?.arguments ?? item.function?.arguments);

    try {
      if (fnName === "verificar_estado_pago") {
        results.push({ toolCallId, result: await handleVerificarEstadoPago(sb, args, ctx.callMeta) });
      } else if (fnName === "agendar_seguimiento") {
        results.push({ toolCallId, result: await handleAgendarSeguimiento(sb, args, ctx.callMeta, ctx.customerNumber) });
      } else if (fnName === "generar_cobro_codi") {
        results.push({ toolCallId, result: await handleGenerarCobroCodi(sb, args, ctx) });
      } else {
        results.push({ toolCallId, result: `Herramienta "${fnName ?? "desconocida"}" no soportada.` });
      }
    } catch (err) {
      console.error("[vapi/webhook] tool-calls error:", fnName, err instanceof Error ? err.message : err);
      results.push({ toolCallId, result: "No fue posible completar la acción en este instante por un error temporal." });
    }
  }
  return results;
}
