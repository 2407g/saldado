/**
 * GET  /api/autorizaciones — lista los mandatos de cobro recurrente del negocio.
 * POST /api/autorizaciones — crea un mandato ("Pix Automático MX"): consentimiento
 *   del cliente, revocable, con día de cobro fijo y tope de monto.
 *
 * Postura demo (Regla AURBIT 14): sin cabecera admin la mutación es efímera
 * (`sessionOnly`, no escribe BD); con `DEMO_ADMIN_KEY` persiste de verdad y el
 * cron la ejecutará cada mes. El consentimiento explícito es obligatorio.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { maskPhone } from "@/lib/privacy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { primerCobroMxIso } from "@/lib/dates-mx";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { crearAutorizacion, listarAutorizaciones } from "@/lib/cobranza/autorizaciones";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  clienteNombre: z.string().trim().min(2, "Nombre requerido (mín. 2 caracteres)").max(100),
  telefono: z.string().trim().max(24).optional().or(z.literal("")),
  concepto: z.string().trim().min(2, "Concepto requerido").max(110).optional().or(z.literal("")),
  montoPesos: z.coerce.number().finite().min(0.01, "El monto mínimo es $0.01 MXN").max(500_000, "Monto máximo $500,000 MXN"),
  montoMaxPesos: z.coerce.number().finite().min(0.01).max(500_000).optional(),
  diaCobro: z.coerce.number().int().min(1, "Día 1-28").max(28, "Día 1-28").default(1),
  canal: z.enum(["whatsapp", "voz"]).default("whatsapp"),
  consentimiento: z.literal(true, { errorMap: () => ({ message: "Falta el consentimiento del cliente." }) }),
});

// Listar es de solo lectura de lo que ya existe (igual que Deudores, Pipeline,
// CoDi y CFDI, también públicos en /demo): no requiere admin. Lo que sí sigue
// protegido es CREAR (POST, abajo) — ahí vive la regla anti-acoso real.
export async function GET() {
  const autorizaciones = await listarAutorizaciones(supabaseAdmin(), DEMO_NEGOCIO_ID);
  return NextResponse.json({
    ok: true,
    autorizaciones: autorizaciones.map((a) => ({ ...a, clienteTel: maskPhone(a.clienteTel) })),
  });
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`autorizaciones-alta:${clientIp(req.headers)}`, 15, 60_000);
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

  const { clienteNombre, telefono, concepto, montoPesos, montoMaxPesos, diaCobro, canal } = parsed.data;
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
  const montoMaxCentavos = montoMaxPesos != null ? Math.round(montoMaxPesos * 100) : montoCentavos;
  const conceptoFinal = concepto && concepto.trim() ? concepto.trim() : "Mensualidad";

  if (!isAdminRequest(req)) {
    return NextResponse.json({
      ok: true,
      sessionOnly: true,
      autorizacion: {
        id: crypto.randomUUID(),
        clienteNombre,
        clienteTel: maskPhone(plainTel),
        concepto: conceptoFinal,
        montoCentavos,
        montoMaxCentavos,
        diaCobro,
        canal,
        estatus: "activa",
        proximoCobro: primerCobroMxIso(diaCobro),
        ciclosCobrados: 0,
      },
    });
  }

  const sb = supabaseAdmin();
  const res = await crearAutorizacion({
    sb,
    negocioId: DEMO_NEGOCIO_ID,
    clienteNombre,
    telefono: plainTel,
    concepto: conceptoFinal,
    montoCentavos,
    montoMaxCentavos,
    diaCobro,
    canal,
    consentimientoCanal: "demo",
    consentimientoRef: crypto.randomUUID(),
  });

  if (!res.ok) {
    console.error("[autorizaciones] error creando:", res.error);
    return NextResponse.json({ error: "no_se_pudo_crear", detail: "Aplica la migración 008 en Supabase." }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "autorizacion.creada",
    detalle: `${clienteNombre} · $${(montoCentavos / 100).toFixed(2)} MXN · día ${diaCobro} · ${canal}`,
    meta: { autorizacionId: res.autorizacion.id, montoCentavos, diaCobro, proximoCobro: res.autorizacion.proximoCobro },
  });

  return NextResponse.json({
    ok: true,
    sessionOnly: false,
    autorizacion: { ...res.autorizacion, clienteTel: maskPhone(res.autorizacion.clienteTel) },
  });
}
