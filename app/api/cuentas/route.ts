/**
 * POST /api/cuentas — Agenda de deudores (alta manual real de cuentas por cobrar).
 *
 * Permite registrar un cliente moroso con nombre, celular (10 dígitos MX),
 * concepto y monto en pesos MXN para cobrarlo por CoDi, WhatsApp o Voz IA.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sumarDiasMxIso } from "@/lib/dates-mx";
import { isAdminRequest } from "@/lib/env";
import { encryptPhone } from "@/lib/phone-crypto";
import { maskPhone } from "@/lib/privacy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

const BodySchema = z.object({
  clienteNombre: z.string().trim().min(2, "Nombre requerido (mín. 2 caracteres)").max(100),
  telefono: z.string().trim().max(24).optional().or(z.literal("")),
  concepto: z.string().trim().min(2, "Concepto requerido").max(120),
  montoPesos: z.coerce
    .number()
    .finite()
    .min(0.01, "El monto mínimo es $0.01 MXN")
    .max(500_000, "Monto máximo $500,000 MXN"),
  venceEl: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida (YYYY-MM-DD)")
    .optional()
    .or(z.literal("")),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`cuentas-alta:${clientIp(req.headers)}`, 15, 60_000);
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

  const { clienteNombre, telefono, concepto, montoPesos, venceEl } = parsed.data;
  let plainTel: string | null = null;
  if (telefono && telefono.trim()) {
    const phone = normalizeMexicanPhone(telefono);
    if (!phone) {
      return NextResponse.json(
        { error: "telefono_invalido", detail: "Ingresa un celular mexicano válido de 10 dígitos." },
        { status: 422 },
      );
    }
    plainTel = phone.e164;
  }

  const montoCentavos = Math.round(montoPesos * 100);
  const ayer = sumarDiasMxIso(-1);
  const fechaVence = venceEl && venceEl.trim() ? venceEl.trim() : ayer;

  // Siempre se inserta de verdad (antes: sessionOnly para no-admin devolvía un
  // id que nunca existió en la BD, y "QR CoDi" sobre esa cuenta tronaba con
  // cuenta_no_encontrada — justo el primer paso que RUNBOOK_DEMO le pide
  // probar al jurado). El resguardo contra ensuciar la cartera compartida de
  // otros visitantes sigue vivo: se marca `origen=agenda_visitante` (igual
  // que `piloto`) y se excluye del listado inicial en `app/demo/page.tsx`;
  // la sesión que la creó la ve de inmediato por estado local de React.
  const origen = isAdminRequest(req) ? "agenda" : "agenda_visitante";

  const sb = supabaseAdmin();
  const { data: cuenta, error } = await sb
    .from("cuentas_por_cobrar")
    .insert({
      negocio_id: DEMO_NEGOCIO_ID,
      cliente_nombre: clienteNombre,
      cliente_tel: plainTel ? encryptPhone(plainTel) : null,
      concepto,
      monto_centavos: montoCentavos,
      pagado_centavos: 0,
      vence_el: fechaVence,
      estatus: "vencida",
      origen,
    })
    .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el, creado_el")
    .single();

  if (error || !cuenta) {
    console.error("[cuentas] error creando:", error?.message);
    return NextResponse.json({ error: "no_se_pudo_crear" }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "cuenta.creada",
    detalle: `${clienteNombre} · $${(montoCentavos / 100).toFixed(2)} MXN`,
    meta: { cuentaId: cuenta.id, montoCentavos, origen },
  });

  return NextResponse.json({
    ok: true,
    sessionOnly: false,
    cuenta: { ...cuenta, cliente_tel: maskPhone(plainTel), has_phone: Boolean(plainTel) },
  });
}
