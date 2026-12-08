/**
 * POST /api/cobranza — Cerebro de Cobranza conversacional y emisión de acuerdo CoDi.
 *
 * Interpreta la propuesta del deudor (Claude tool calling o fallback determinista),
 * evalúa la política de parcialidades/descuento, registra en `planes_pago` y
 * emite el cobro CoDi real (+ SMS Twilio opcional) por el monto acordado.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyConsentToken } from "@/lib/consent-token";
import { isAdminRequest } from "@/lib/env";
import { decryptPhone } from "@/lib/phone-crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { interpretarMensaje } from "@/lib/cobranza/agent";
import { negociar } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import { emitirCobroCodi, ReceptorSchema, resolvePublicOrigin } from "@/lib/cobros";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const BodySchema = z.object({
  cuentaId: z.string().uuid(),
  mensaje: z.string().trim().min(1, "mensaje requerido").max(500),
  metodo: z.enum(["qr", "pn", "enlace"]).optional(),
  payerPhone: z.string().regex(/^\d{10}$/, "teléfono de 10 dígitos").optional(),
  generarCobro: z.boolean().default(true),
  receptor: ReceptorSchema.optional(),
  consentToken: z.string().trim().max(512).optional(),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`cobranza:${clientIp(req.headers)}`, 20, 60_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const { cuentaId, mensaje, metodo: metodoExplicit, payerPhone, generarCobro, receptor, consentToken } = parsed.data;
  if (metodoExplicit === "pn" && !payerPhone) {
    return NextResponse.json(
      { error: "telefono_requerido", detail: "push requiere payerPhone (10 dígitos)" },
      { status: 422 },
    );
  }

  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
    .eq("id", cuentaId)
    .maybeSingle();

  if (!cuenta) return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });

  const savedTel = decryptPhone((cuenta.cliente_tel as string | null) ?? null);
  let targetPayerPhone = payerPhone;
  if (payerPhone) {
    const inputPhone = normalizeMexicanPhone(payerPhone);
    if (!inputPhone) {
      return NextResponse.json({ error: "telefono_invalido" }, { status: 422 });
    }
    const savedPhone = savedTel ? normalizeMexicanPhone(savedTel) : null;
    const matchesSaved = Boolean(savedPhone && savedPhone.local10 === inputPhone.local10);
    const tok =
      consentToken ??
      req.headers.get("x-consent-token") ??
      req.cookies.get("saldado_consent")?.value ??
      null;
    const hasConsent = verifyConsentToken(tok, { phoneE164: inputPhone.e164, cuentaId });
    if (!matchesSaved && !hasConsent && !isAdminRequest(req)) {
      return NextResponse.json(
        { error: "consentimiento_requerido", detail: "Push CoDi requiere teléfono registrado o consentimiento firmado." },
        { status: 403 },
      );
    }
    targetPayerPhone = inputPhone.local10;
  }
  if (!["vencida", "en_cobro"].includes(String(cuenta.estatus))) {
    return NextResponse.json(
      { error: "estatus_invalido", detail: `la cuenta está ${cuenta.estatus}` },
      { status: 409 },
    );
  }

  const saldoCentavos = Math.max(0, Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0));
  if (saldoCentavos <= 0) {
    return NextResponse.json(
      { error: "cuenta_saldada", detail: "Esta cuenta ya no tiene saldo pendiente." },
      { status: 409 },
    );
  }

  const negocio = await getNegocioConfig(String(cuenta.negocio_id));
  if (!negocio) {
    return NextResponse.json({ error: "negocio_no_encontrado" }, { status: 404 });
  }

  const politica = await getPoliticaNegocio(sb, negocio.id);
  const montoTotalCentavos = saldoCentavos;
  const { intencion, mensajeConversacional, metodoSugerido, motor } = await interpretarMensaje(
    mensaje,
    {
      clienteNombre: String(cuenta.cliente_nombre),
      concepto: String(cuenta.concepto),
      montoMxn: montoTotalCentavos / 100,
    },
    politica,
  );

  const metodoFinal =
    metodoExplicit ??
    (metodoSugerido === "pn" && !payerPhone ? "enlace" : metodoSugerido) ??
    "qr";

  const crudo = negociar(montoTotalCentavos, intencion, politica);
  const resultado = {
    ...crudo,
    montoCobroCentavos: intencion.tipo === "reagendar" ? 0 : Math.max(1, crudo.montoCobroCentavos),
  };

  if (intencion.tipo === "reagendar") {
    const seg = await crearSeguimiento(sb, {
      negocioId: negocio.id,
      cuentaId,
      tipo: "callback",
      canal: "voz",
      dias: intencion.dias,
      fechaIso: intencion.fechaIso,
      motivo: intencion.motivo ?? mensaje.slice(0, 140),
      telefono: savedTel ?? targetPayerPhone ?? null,
    });
    const resumenReagendar = `Perfecto, dejamos agendada la llamada automática para el ${seg.fechaTexto} (${seg.fechaIso}). Sin cargos hoy.`;
    await logAction(sb, {
      negocioId: negocio.id,
      accion: "agente.negociacion",
      detalle: `cuenta=${cuentaId} politica=reagendar fecha=${seg.fechaIso}`,
      meta: { motor, intencion: intencion.tipo, seguimientoId: seg.id, fechaIso: seg.fechaIso },
    });
    return NextResponse.json({
      ok: true,
      motor,
      intencion,
      resultado: { ...resultado, resumen: resumenReagendar },
      mensajeAgente: resumenReagendar,
      seguimiento: seg,
      cobro: null,
    });
  }

  await logAction(sb, {
    negocioId: negocio.id,
    accion: "agente.negociacion",
    detalle: `cuenta=${cuentaId} politica=${resultado.politica}`,
    meta: {
      motor,
      intencion: intencion.tipo,
      aceptada: resultado.aceptada,
      parcialidades: resultado.parcialidades,
      montoCobroMxn: resultado.montoCobroCentavos / 100,
    },
  });

  if (!resultado.aceptada || !generarCobro) {
    return NextResponse.json({
      ok: true,
      motor,
      intencion,
      resultado,
      mensajeAgente: mensajeConversacional ?? resultado.resumen,
      cobro: null,
    });
  }

  if (!negocio.peyApiKey) {
    return NextResponse.json({ error: "negocio_sin_pey" }, { status: 503 });
  }

  if (resultado.parcialidades > 1) {
    await sb.from("planes_pago").insert({
      cuenta_id: cuentaId,
      parcialidades: resultado.parcialidades,
      monto_parcial_centavos: resultado.montoCobroCentavos,
    });
  }

  const conceptoCobro =
    resultado.parcialidades > 1
      ? `Parcialidad 1/${resultado.parcialidades} ${String(cuenta.concepto)}`
      : `Saldo ${String(cuenta.concepto)}`;

  try {
    const cobro = await emitirCobroCodi({
      sb,
      negocio,
      cuentaId,
      concepto: conceptoCobro,
      montoCentavos: resultado.montoCobroCentavos,
      metodo: metodoFinal,
      payerPhone: targetPayerPhone,
      clienteTel: savedTel,
      receptor,
      origin: resolvePublicOrigin(req.nextUrl.origin),
    });

    return NextResponse.json({
      ok: true,
      motor,
      intencion,
      resultado,
      mensajeAgente: mensajeConversacional ?? resultado.resumen,
      smsEnviado: cobro.smsEnviado,
      cobro: {
        id: cobro.cobroId,
        chargeId: cobro.chargeId,
        metodo: cobro.metodo,
        numRef: cobro.numRef,
        montoCentavos: cobro.montoCentavos,
        qrPayload: cobro.qrPayload,
        codiId: cobro.codiId,
        paymentUrl: cobro.paymentUrl,
      },
    });
  } catch (err) {
    console.error("[cobranza] error emitiendo cobro:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "cobro_fallido" }, { status: 502 });
  }
}
