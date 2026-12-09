/**
 * POST /api/cuentas/[id]/recordar — Recordatorio WhatsApp/SMS en 1 clic.
 *
 * Emite un cobro CoDi real por el saldo pendiente (o la cuota indicada) y
 * envía el enlace `/pagar/[cobroId]` + Push CoDi directamente por WhatsApp (fallback SMS).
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
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { enviarRecordatorioProactivo } from "@/lib/messaging/twilio";
import { fechaLargaMx, hoyMxIso } from "@/lib/dates-mx";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const UuidSchema = z.string().uuid();

const BodySchema = z.object({
  montoCentavos: z.number().int().min(1).optional(),
  telefono: z.string().trim().max(24).optional(),
  nota: z.string().trim().max(120).optional(),
  consentToken: z.string().trim().max(512).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "id_invalido" }, { status: 400 });
  }

  const rl = await checkRateLimit(`recordar:${clientIp(req.headers)}`, 5, 300_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 5 recordatorios cada 5 minutos." },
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

  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, vence_el")
    .eq("id", id)
    .maybeSingle();

  if (!cuenta) return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });

  const totalCentavos = Number(cuenta.monto_centavos);
  const pagadoCentavos = Number(cuenta.pagado_centavos ?? 0);
  const saldoCentavos = Math.max(0, totalCentavos - pagadoCentavos);
  if (cuenta.estatus === "pagada" || saldoCentavos <= 0) {
    return NextResponse.json({ error: "cuenta_saldada", detail: "La cuenta ya está liquidada." }, { status: 409 });
  }

  const savedTel = decryptPhone((cuenta.cliente_tel as string | null) ?? null);
  const inputTel = parsed.data.telefono?.trim() ?? "";
  const phone = normalizeMexicanPhone(inputTel || savedTel || "");
  if (!phone) {
    return NextResponse.json(
      { error: "telefono_requerido", detail: "La cuenta no tiene un celular mexicano válido de 10 dígitos." },
      { status: 422 },
    );
  }
  if (inputTel) {
    const savedPhone = savedTel ? normalizeMexicanPhone(savedTel) : null;
    const matchesSaved = Boolean(savedPhone && savedPhone.local10 === phone.local10);
    const consentTok =
      parsed.data.consentToken ??
      req.headers.get("x-consent-token") ??
      req.cookies.get("saldado_consent")?.value ??
      null;
    const hasConsent = verifyConsentToken(consentTok, { phoneE164: phone.e164, cuentaId: id });
    if (!matchesSaved && !hasConsent && !isAdminRequest(req)) {
      return NextResponse.json(
        {
          error: "consentimiento_requerido",
          detail: "Por seguridad solo se puede enviar recordatorio al celular registrado o con consentimiento firmado.",
        },
        { status: 403 },
      );
    }
  }

  const negocio = await getNegocioConfig(String(cuenta.negocio_id));
  if (!negocio?.peyApiKey) {
    return NextResponse.json({ error: "negocio_sin_pey" }, { status: 503 });
  }

  const montoCobroCentavos = parsed.data.montoCentavos
    ? Math.min(saldoCentavos, Math.max(1, Math.floor(parsed.data.montoCentavos)))
    : saldoCentavos;

  const origin = resolvePublicOrigin(req.nextUrl.origin);
  try {
    // Intentamos Push CoDi (notificación directa al banco). Si el teléfono NO está
    // registrado en CoDi/Banxico o pey falla, caemos a "enlace" de pago (funciona para
    // cualquier número) para que el recordatorio por WhatsApp SIEMPRE se pueda pagar.
    const cobroBase = {
      sb,
      negocio,
      cuentaId: id,
      concepto: `Saldo ${String(cuenta.concepto)}`,
      montoCentavos: montoCobroCentavos,
      clienteTel: phone.e164,
      enviarSms: false, // Enviamos abajo el mensaje multicanal (WhatsApp primero, fallback SMS).
      origin,
    };
    let cobro;
    try {
      cobro = await emitirCobroCodi({ ...cobroBase, metodo: "pn", payerPhone: phone.local10 });
    } catch (errPn) {
      console.warn(
        "[cuentas/recordar] Push CoDi falló, fallback a enlace:",
        errPn instanceof Error ? errPn.message : errPn,
      );
      cobro = await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
    }

    const montoMxn = (montoCobroCentavos / 100).toFixed(2);
    const notaExtra = parsed.data.nota ? ` (${parsed.data.nota})` : "";
    const mensaje =
      cobro.metodo === "pn"
        ? `Hola ${cuenta.cliente_nombre}, recordatorio de ${negocio.nombre}: tienes un cobro CoDi pendiente por $${montoMxn} MXN${notaExtra} — Ref. #${cobro.numRef}. ` +
          `Ya enviamos la notificación a tu app bancaria; también puedes pagar aquí: ${cobro.paymentUrl}`
        : `Hola ${cuenta.cliente_nombre}, recordatorio de ${negocio.nombre}: tienes un cobro CoDi pendiente por $${montoMxn} MXN${notaExtra} — Ref. #${cobro.numRef}. ` +
          `Paga sin comisiones por CoDi aquí: ${cobro.paymentUrl}`;

    // Recordatorio que inicia el negocio → se envía por PLANTILLA aprobada
    // (fecha_limite legible). Si la plantilla no está configurada o falla, cae
    // al mensaje libre multicanal (el texto `mensaje` ya armado).
    const venceIso = (cuenta.vence_el as string | null) ?? hoyMxIso();
    const envio = await enviarRecordatorioProactivo({
      to: phone.e164,
      nombreCliente: String(cuenta.cliente_nombre),
      nombreNegocio: negocio.nombre,
      montoCentavos: montoCobroCentavos,
      concepto: String(cuenta.concepto),
      fechaLimite: fechaLargaMx(venceIso),
      fallbackBody: mensaje,
    });

    // El fallo de envío queda registrado como FALLIDO en la bitácora (antes
    // solo quedaba como "mensaje.proactivo canal=ninguno", indistinguible
    // en la vista de actividad). El detalle nunca lleva el SID de Twilio:
    // `sendProactivo` ya devuelve solo códigos genéricos sanitizados.
    await logAction(sb, {
      negocioId: negocio.id,
      accion: envio.ok ? "mensaje.proactivo" : "mensaje.fallido",
      detalle: `canal=${envio.canal} ${envio.ok ? "ok" : envio.error ?? "fallo"}`,
      meta: { cuentaId: id, canal: envio.canal, cobroId: cobro.cobroId, montoMxn },
    });

    return NextResponse.json({
      ok: true,
      canal: envio.canal,
      okEnvio: envio.ok,
      errorCodigo: envio.ok ? null : envio.error ?? "envio_fallido",
      aviso: envio.ok ? null : envio.error ?? "No se pudo entregar el mensaje.",
      cobro: {
        id: cobro.cobroId,
        chargeId: cobro.chargeId,
        metodo: cobro.metodo,
        numRef: cobro.numRef,
        montoCentavos: cobro.montoCentavos,
        paymentUrl: cobro.paymentUrl,
      },
    });
  } catch (err) {
    console.error("[cuentas/recordar] error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "recordatorio_fallido" }, { status: 502 });
  }
}
