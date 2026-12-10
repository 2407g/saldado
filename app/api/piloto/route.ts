/**
 * POST /api/piloto — "Ponte en los zapatos del deudor".
 *
 * El juez/usuario escribe su nombre + su celular (+52) y acepta recibir un cobro
 * real de $1.00 MXN. Esto:
 *   1. Crea una cuenta vencida de $1.00 a su nombre y teléfono.
 *   2. Emite un cobro CoDi real (Push a su app bancaria, con enlace de respaldo).
 *   3. Le manda un WhatsApp real (fallback SMS) con el cobro personalizado.
 * A partir de aquí el deudor puede responder por WhatsApp (negocia con Claude en
 * `/api/twilio/webhook`) y, si no paga, el tablero escala a una llamada Vapi.
 *
 * No toca pey/adapter, webhook pey ni facturapi.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { issueConsentToken } from "@/lib/consent-token";
import { sumarDiasMxIso } from "@/lib/dates-mx";
import { isProductionEnv } from "@/lib/env";
import { encryptPhone } from "@/lib/phone-crypto";
import { maskPhone } from "@/lib/privacy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { emitirCobroCodi, resolvePublicOrigin } from "@/lib/cobros";
import { enviarRecordatorioProactivo } from "@/lib/messaging/twilio";
import { fechaLargaMx } from "@/lib/dates-mx";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export const dynamic = "force-dynamic";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

const BodySchema = z.object({
  nombre: z.string().trim().min(2, "Nombre requerido").max(60),
  telefono: z.string().trim().min(10, "Celular de 10 dígitos").max(24),
  consent: z.literal(true, { errorMap: () => ({ message: "Debes autorizar recibir el cobro de prueba." }) }),
});

export async function POST(req: NextRequest) {
  // Rate-limit fuerte: manda WhatsApp real + habilita llamada. 2 por 10 min por IP.
  const rl = await checkRateLimit(`piloto:${clientIp(req.headers)}`, 2, 600_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 2 pilotos cada 10 minutos. Espera un momento." },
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

  const phone = normalizeMexicanPhone(parsed.data.telefono);
  if (!phone) {
    return NextResponse.json(
      { error: "telefono_invalido", detail: "Ingresa un celular mexicano válido de 10 dígitos." },
      { status: 422 },
    );
  }
  const nombre = parsed.data.nombre;
  const sb = supabaseAdmin();
  const origin = resolvePublicOrigin(req.nextUrl.origin);

  // 1. Crear la cuenta vencida de $1.00 a su nombre/teléfono.
  const ayer = sumarDiasMxIso(-1);
  const { data: cuenta, error: errCuenta } = await sb
    .from("cuentas_por_cobrar")
    .insert({
      negocio_id: DEMO_NEGOCIO_ID,
      cliente_nombre: nombre,
      cliente_tel: encryptPhone(phone.e164),
      concepto: "Cobro de prueba Saldado",
      monto_centavos: 100,
      vence_el: ayer,
      estatus: "vencida",
      origen: "piloto",
    })
    .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el")
    .single();

  if (errCuenta || !cuenta) {
    console.error("[piloto] no se creó la cuenta:", errCuenta?.message);
    return NextResponse.json({ error: "no_se_pudo_crear_cuenta" }, { status: 500 });
  }

  const cuentaPublica = {
    ...cuenta,
    cliente_tel: maskPhone(phone.e164),
    has_phone: true,
  };
  const consentToken = issueConsentToken({ phoneE164: phone.e164, cuentaId: String(cuenta.id) });

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "piloto.iniciado",
    detalle: `${nombre} · ${maskPhone(phone.e164) ?? "•••"}`,
    meta: { cuentaId: cuenta.id, telefono: maskPhone(phone.e164) },
  });

  const negocio = await getNegocioConfig(DEMO_NEGOCIO_ID);
  if (!negocio?.peyApiKey) {
    const resSinPey = NextResponse.json(
      {
        ok: true,
        cuenta: cuentaPublica,
        consentToken,
        cobro: null,
        canal: "ninguno",
        aviso: "pey no configurado: cuenta creada sin cobro.",
      },
      { status: 200 },
    );
    resSinPey.cookies.set("saldado_consent", consentToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProductionEnv(),
      path: "/api",
      maxAge: 1800,
    });
    return resSinPey;
  }

  // 2. Emitir el cobro CoDi real. Intentamos Push CoDi (notificación directa al
  // banco); si el teléfono no está registrado en Banxico/CoDi o pey falla por
  // cualquier otro motivo, caemos a "enlace" (funciona para cualquier número)
  // — igual que ya hace /api/cuentas/[id]/recordar. Crítico aquí: este es el
  // botón "Cóbrame" que prueban jueces con números que pueden no estar en CoDi;
  // sin este fallback el piloto se quedaba sin ninguna forma de pagar.
  let paymentUrl: string | null = null;
  let numRef: string | null = null;
  let cobroId: string | null = null;
  const cobroBase = {
    sb,
    negocio,
    cuentaId: cuenta.id,
    concepto: "Cobro de prueba Saldado",
    montoCentavos: 100,
    clienteTel: phone.e164,
    enviarSms: false, // Se envía el mensaje proactivo abajo con copy personalizado.
    origin,
  };
  try {
    let cobro;
    try {
      cobro = await emitirCobroCodi({ ...cobroBase, metodo: "pn", payerPhone: phone.local10 });
    } catch (errPn) {
      console.warn("[piloto] Push CoDi falló, fallback a enlace:", errPn instanceof Error ? errPn.message : errPn);
      cobro = await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
    }
    paymentUrl = cobro.paymentUrl;
    numRef = cobro.numRef;
    cobroId = cobro.cobroId;
  } catch (err) {
    console.error("[piloto] cobro CoDi falló (pn y enlace):", err instanceof Error ? err.message : err);
    // Continúa: aún mandamos el mensaje y el deudor puede responder para negociar.
  }

  // 3. Primer contacto proactivo: plantilla aprobada de WhatsApp (obligatoria
  // para iniciar conversación fuera de la ventana de 24h) → si no está
  // configurada o falla, cae a mensaje libre (funciona si ya existe sesión) →
  // y por último a SMS. Nunca rompe el flujo.
  const linkNota = paymentUrl
    ? ` Ya te mandé el cobro CoDi a tu banco; también puedes pagar aquí: ${paymentUrl}`
    : "";
  const mensaje =
    `Hola ${nombre}, soy el asistente de cobranza de Taller Mecánico Torres (Saldado). ` +
    `Tienes un saldo de $1.00 MXN pendiente.${linkNota} ` +
    `Si prefieres, respóndeme por aquí: puedo darte pronto pago o dividirlo en parcialidades.`;

  const envio = await enviarRecordatorioProactivo({
    to: phone.e164,
    nombreCliente: nombre,
    nombreNegocio: "Taller Mecánico Torres",
    montoCentavos: 100,
    concepto: "Cobro de prueba Saldado",
    fechaLimite: fechaLargaMx(ayer),
    fallbackBody: mensaje,
  });

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "mensaje.proactivo",
    detalle: `canal=${envio.canal} ${envio.ok ? "ok" : envio.error ?? "fallo"}`,
    meta: { cuentaId: cuenta.id, canal: envio.canal, cobroId, numRef },
  });

  const res = NextResponse.json({
    ok: true,
    cuenta: cuentaPublica,
    consentToken,
    cobroId,
    numRef,
    paymentUrl,
    canal: envio.canal,
    canalOk: envio.ok,
    telefono: { local10: maskPhone(phone.local10) },
    aviso: envio.ok
      ? null
      : "No se pudo enviar el mensaje (revisa que el teléfono se haya unido al Sandbox de WhatsApp o esté verificado en Twilio).",
  });
  res.cookies.set("saldado_consent", consentToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionEnv(),
    path: "/api",
    maxAge: 1800,
  });
  return res;
}
