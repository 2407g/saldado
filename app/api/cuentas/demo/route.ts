/**
 * POST /api/cuentas/demo — resiliencia multi-jurado.
 *
 * Inserta una nueva cuenta vencida de $1.00 MXN para que cualquier juez pueda
 * probar el flujo completo sin borrar jamás `eventos_webhook`, `facturas` ni
 * `logs_auditoria`.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { hoyMxIso, sumarDiasMxIso } from "@/lib/dates-mx";
import { isAdminRequest } from "@/lib/env";
import { encryptPhone } from "@/lib/phone-crypto";
import { maskPhone } from "@/lib/privacy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";

const DEMO_NEGOCIO_ID = "00000000-0000-0000-0000-0000000000a1";

const PLANTILLAS_DEMO = [
  { cliente: "Ana Morales", concepto: "Diagnóstico con escáner", tel: "+525500000004" },
  { cliente: "Luis Herrera", concepto: "Cambio de aceite sintético", tel: "+525500000005" },
  { cliente: "Sofía Castillo", concepto: "Alineación y balanceo", tel: "+525500000006" },
  { cliente: "Diego Mendoza", concepto: "Revisión sistema eléctrico", tel: "+525500000007" },
];

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`demo-cuenta:${clientIp(req.headers)}`, 10, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const pick = PLANTILLAS_DEMO[Math.floor(Math.random() * PLANTILLAS_DEMO.length)];
  const ayer = sumarDiasMxIso(-1);

  if (!isAdminRequest(req)) {
    return NextResponse.json({
      ok: true,
      sessionOnly: true,
      cuenta: {
        id: crypto.randomUUID(),
        cliente_nombre: pick.cliente,
        cliente_tel: maskPhone(pick.tel),
        has_phone: true,
        concepto: pick.concepto,
        monto_centavos: 100,
        pagado_centavos: 0,
        estatus: "vencida",
        origen: "demo",
        vence_el: ayer,
      },
    });
  }

  const sb = supabaseAdmin();
  const { data: cuenta, error } = await sb
    .from("cuentas_por_cobrar")
    .insert({
      negocio_id: DEMO_NEGOCIO_ID,
      cliente_nombre: pick.cliente,
      cliente_tel: encryptPhone(pick.tel),
      concepto: pick.concepto,
      monto_centavos: 100,
      vence_el: ayer,
      estatus: "vencida",
      origen: "demo",
    })
    .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el")
    .single();

  if (error || !cuenta) {
    console.error("[cuentas/demo] error:", error?.message);
    return NextResponse.json({ error: "no_se_pudo_crear" }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "cuenta.demo_creada",
    detalle: `cuenta=${cuenta.id}`,
    meta: { cliente: pick.cliente, montoMxn: 1 },
  });

  return NextResponse.json({
    ok: true,
    sessionOnly: false,
    cuenta: { ...cuenta, cliente_tel: maskPhone(pick.tel), has_phone: true },
  });
}
