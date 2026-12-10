/**
 * POST /api/cobros — crea un Mensaje de Cobro CoDi para una cuenta por cobrar.
 *
 * Body: { cuentaId, metodo: "qr" | "pn" | "enlace", payerPhone?, receptor? }
 * Seguridad: rate limit por IP · validación zod · el MONTO sale de la BD (nunca
 * del cliente) · se cobra con la llave del PROPIO negocio · auditoría.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyConsentToken } from "@/lib/consent-token";
import { isAdminRequest } from "@/lib/env";
import { decryptPhone } from "@/lib/phone-crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { CobroBloqueadoError, emitirCobroCodi, ReceptorSchema, resolvePublicOrigin } from "@/lib/cobros";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";

const BodySchema = z.object({
  cuentaId: z.string().uuid(),
  metodo: z.enum(["qr", "pn", "enlace"]).default("qr"),
  payerPhone: z.string().regex(/^\d{10}$/, "teléfono de 10 dígitos").optional(),
  montoCentavos: z.number().int().min(1).optional(),
  receptor: ReceptorSchema.optional(),
  consentToken: z.string().trim().max(512).optional(),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`cobros:${clientIp(req.headers)}`, 15, 60_000);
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
  const { cuentaId, metodo, payerPhone, montoCentavos: montoSolicitado, receptor, consentToken } = parsed.data;
  if (metodo === "pn" && !payerPhone) {
    return NextResponse.json(
      { error: "telefono_requerido", detail: "push requiere payerPhone (10 dígitos)" },
      { status: 422 },
    );
  }

  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
    .eq("id", cuentaId)
    .maybeSingle();

  if (!cuenta) return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  if (!["vencida", "en_cobro"].includes(cuenta.estatus as string)) {
    return NextResponse.json(
      { error: "estatus_invalido", detail: `la cuenta está ${cuenta.estatus}` },
      { status: 409 },
    );
  }

  const saldoCentavos = Math.max(0, Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0));
  if (saldoCentavos <= 0) {
    return NextResponse.json(
      { error: "cuenta_saldada", detail: "Esta cuenta ya cubrió el 100% de su saldo." },
      { status: 409 },
    );
  }
  const montoACobrar = montoSolicitado ? Math.min(saldoCentavos, montoSolicitado) : saldoCentavos;

  const negocio = await getNegocioConfig(cuenta.negocio_id as string);
  if (!negocio?.peyApiKey) {
    return NextResponse.json({ error: "negocio_sin_pey" }, { status: 503 });
  }

  const savedTel = decryptPhone((cuenta.cliente_tel as string | null) ?? null);
  let targetPayerPhone = payerPhone;
  if (payerPhone) {
    const inputPhone = normalizeMexicanPhone(payerPhone);
    if (!inputPhone) {
      return NextResponse.json(
        { error: "telefono_invalido", detail: "Celular de 10 dígitos inválido." },
        { status: 422 },
      );
    }
    const savedPhone = savedTel ? normalizeMexicanPhone(savedTel) : null;
    const matchesSaved = Boolean(savedPhone && savedPhone.local10 === inputPhone.local10);
    const tok =
      consentToken ??
      req.headers.get("x-consent-token") ??
      req.cookies.get("saldado_consent")?.value ??
      null;
    const hasConsent = verifyConsentToken(tok, {
      phoneE164: inputPhone.e164,
      cuentaId: String(cuenta.id),
    });
    // El negocio DEMO es un sandbox público para pruebas/jurado: ahí sí se
    // permite el Push al número que el usuario escribe (sigue con rate-limit).
    // Para negocios REALES se mantiene el guard anti-acoso (Regla 19): solo al
    // número registrado o con consentimiento firmado/clave admin.
    const esDemo = String(cuenta.negocio_id) === DEMO_NEGOCIO_ID;
    if (!matchesSaved && !hasConsent && !isAdminRequest(req) && !esDemo) {
      return NextResponse.json(
        {
          error: "consentimiento_requerido",
          detail: "Push CoDi a un número distinto al registrado requiere token de consentimiento firmado.",
        },
        { status: 403 },
      );
    }
    targetPayerPhone = inputPhone.local10;
  }

  try {
    const cobro = await emitirCobroCodi({
      sb,
      negocio,
      cuentaId: String(cuenta.id),
      concepto: montoACobrar < Number(cuenta.monto_centavos)
        ? `Abono ${String(cuenta.concepto)}`
        : `Saldo ${String(cuenta.concepto)}`,
      montoCentavos: montoACobrar,
      metodo,
      payerPhone: targetPayerPhone,
      clienteTel: savedTel,
      receptor,
      origin: resolvePublicOrigin(req.nextUrl.origin),
    });

    return NextResponse.json({
      ok: true,
      cobroId: cobro.cobroId,
      chargeId: cobro.chargeId,
      metodo: cobro.metodo,
      numRef: cobro.numRef,
      qrPayload: cobro.qrPayload,
      codiId: cobro.codiId,
      paymentUrl: cobro.paymentUrl,
      smsEnviado: cobro.smsEnviado,
    });
  } catch (err) {
    if (err instanceof CobroBloqueadoError) {
      const status = err.codigo === "cobros_pausados" ? 403 : err.codigo === "limite_diario_alcanzado" ? 429 : 422;
      return NextResponse.json({ error: err.codigo, detail: err.message }, { status });
    }
    console.error("[cobros] fallo:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "cobro_fallido" }, { status: 502 });
  }
}
