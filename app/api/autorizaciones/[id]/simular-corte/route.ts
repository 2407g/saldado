/**
 * POST /api/autorizaciones/[id]/simular-corte — "Simular fecha de corte hoy".
 *
 * SOLO para mandatos creados directo en /demo (`consentimiento_canal ===
 * "demo"`, la rama admin de `POST /api/autorizaciones`; nunca un mandato con
 * consentimiento real por WhatsApp u OTP). Adelanta `proximo_cobro` a hoy y
 * dispara en el acto el mismo procesamiento que corre el cron diario para ese
 * mandato — un cobro CoDi real, no una animación — para que el jurado vea el
 * cobro recurrente sin esperar al día de corte real del mes.
 *
 * Copy honesto: la respuesta y la UI dejan claro que esto corrió el cron real
 * de hoy, no un acelerador de tiempo.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hoyMxIso } from "@/lib/dates-mx";
import { resolvePublicOrigin } from "@/lib/cobros";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { logAction } from "@/lib/audit";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { adelantarProximoCobro, obtenerAutorizacion } from "@/lib/cobranza/autorizaciones";
import { procesarAutorizacionRecurrente } from "@/lib/cobranza/scheduler-recurrente";

export const dynamic = "force-dynamic";

const IdSchema = z.string().uuid("Identificador inválido");

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await checkRateLimit(`autorizaciones-simular-corte:${clientIp(req.headers)}`, 5, 60_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 5 simulaciones por minuto. Espera un momento." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const { id } = await params;
  const parsed = IdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido", detail: parsed.error.issues[0]?.message }, { status: 422 });
  }

  const sb = supabaseAdmin();
  const autorizacion = await obtenerAutorizacion(sb, DEMO_NEGOCIO_ID, parsed.data);
  if (!autorizacion) {
    return NextResponse.json({ error: "mandato_no_encontrado" }, { status: 404 });
  }
  // Candado 1: jamás sobre un mandato con consentimiento real (whatsapp/otp).
  if (autorizacion.consentimientoCanal !== "demo") {
    return NextResponse.json(
      { error: "solo_mandatos_demo", detail: "Esta simulación solo aplica a mandatos creados directo en /demo." },
      { status: 403 },
    );
  }
  if (autorizacion.estatus !== "activa") {
    return NextResponse.json({ error: "mandato_inactivo", detail: `El mandato está ${autorizacion.estatus}.` }, { status: 409 });
  }

  const negocio = await getNegocioConfig(DEMO_NEGOCIO_ID);
  if (!negocio?.peyApiKey) {
    return NextResponse.json({ error: "negocio_sin_pey" }, { status: 503 });
  }

  const hoyIso = hoyMxIso();
  if (autorizacion.proximoCobro > hoyIso) {
    await adelantarProximoCobro(sb, DEMO_NEGOCIO_ID, autorizacion.id, hoyIso);
  }

  const origin = resolvePublicOrigin(req.nextUrl.origin);
  const mesTexto = new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const resultado = await procesarAutorizacionRecurrente({
    sb,
    negocio,
    negocioId: DEMO_NEGOCIO_ID,
    autorizacion: { ...autorizacion, proximoCobro: hoyIso },
    origin,
    hoyIso,
    mesTexto,
  });

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "autorizacion.simulacion_corte",
    detalle: `${autorizacion.clienteNombre} · ${resultado.estatus}`,
    meta: { autorizacionId: autorizacion.id, resultado },
  });

  return NextResponse.json({ ok: true, resultado });
}
