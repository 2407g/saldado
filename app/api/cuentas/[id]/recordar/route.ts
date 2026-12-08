/**
 * POST /api/cuentas/[id]/recordar — Recordatorio WhatsApp/SMS en 1 clic.
 *
 * Emite un cobro CoDi real por el saldo pendiente (o la cuota indicada) y
 * envía el enlace `/pagar/[cobroId]` + Push CoDi directamente por WhatsApp (fallback SMS).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { sendProactivo } from "@/lib/messaging/twilio";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const UuidSchema = z.string().uuid();

const BodySchema = z.object({
  montoCentavos: z.number().int().min(1).optional(),
  telefono: z.string().trim().max(24).optional(),
  nota: z.string().trim().max(120).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "id_invalido" }, { status: 400 });
  }

  const rl = checkRateLimit(`recordar:${clientIp(req.headers)}`, 5, 300_000);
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
    .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
    .eq("id", id)
    .maybeSingle();

  if (!cuenta) return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });

  const totalCentavos = Number(cuenta.monto_centavos);
  const pagadoCentavos = Number(cuenta.pagado_centavos ?? 0);
  const saldoCentavos = Math.max(0, totalCentavos - pagadoCentavos);
  if (cuenta.estatus === "pagada" || saldoCentavos <= 0) {
    return NextResponse.json({ error: "cuenta_saldada", detail: "La cuenta ya está liquidada." }, { status: 409 });
  }

  const phone = normalizeMexicanPhone(parsed.data.telefono ?? String(cuenta.cliente_tel ?? ""));
  if (!phone) {
    return NextResponse.json(
      { error: "telefono_requerido", detail: "La cuenta no tiene un celular mexicano válido de 10 dígitos." },
      { status: 422 },
    );
  }

  const negocio = await getNegocioConfig(String(cuenta.negocio_id));
  if (!negocio?.peyApiKey) {
    return NextResponse.json({ error: "negocio_sin_pey" }, { status: 503 });
  }

  const montoCobroCentavos = parsed.data.montoCentavos
    ? Math.min(saldoCentavos, Math.max(1, Math.floor(parsed.data.montoCentavos)))
    : saldoCentavos;

  try {
    const cobro = await emitirCobroCodi({
      sb,
      negocio,
      cuentaId: id,
      concepto: `Saldo ${String(cuenta.concepto)}`,
      montoCentavos: montoCobroCentavos,
      metodo: "pn",
      payerPhone: phone.local10,
      clienteTel: phone.e164,
      enviarSms: false, // Enviamos abajo el mensaje multicanal (WhatsApp primero, fallback SMS).
      origin: resolvePublicOrigin(req.nextUrl.origin),
    });

    const montoMxn = (montoCobroCentavos / 100).toFixed(2);
    const notaExtra = parsed.data.nota ? ` (${parsed.data.nota})` : "";
    const mensaje =
      `Hola ${cuenta.cliente_nombre}, recordatorio de ${negocio.nombre}: tienes un cobro CoDi pendiente por $${montoMxn} MXN${notaExtra} — Ref. #${cobro.numRef}. ` +
      `Ya enviamos la notificación a tu app bancaria; también puedes pagar aquí: ${cobro.paymentUrl}`;

    const envio = await sendProactivo({ to: phone.e164, body: mensaje });

    await logAction(sb, {
      negocioId: negocio.id,
      accion: "mensaje.proactivo",
      detalle: `canal=${envio.canal} ${envio.ok ? "ok" : envio.error ?? "fallo"}`,
      meta: { cuentaId: id, canal: envio.canal, cobroId: cobro.cobroId, montoMxn },
    });

    return NextResponse.json({
      ok: true,
      canal: envio.canal,
      okEnvio: envio.ok,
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
