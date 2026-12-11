/**
 * POST /api/cuentas/demo — resiliencia multi-jurado.
 *
 * Inserta una nueva cuenta vencida de $1.00 MXN para que cualquier juez pueda
 * probar el flujo completo sin borrar jamás `eventos_webhook`, `facturas` ni
 * `logs_auditoria`.
 */
import { NextRequest, NextResponse } from "next/server";
import { sumarDiasMxIso } from "@/lib/dates-mx";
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

  // Siempre se inserta de verdad (antes: sessionOnly para no-admin devolvía un
  // id que nunca existió en la BD, y "QR CoDi" sobre esa cuenta tronaba con
  // cuenta_no_encontrada). `origen=agenda_visitante` la excluye del listado
  // compartido en `app/demo/page.tsx` para no ensuciarle el tablero al
  // siguiente juez; la propia sesión la ve de inmediato por estado local.
  const origen = isAdminRequest(req) ? "demo" : "agenda_visitante";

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
      origen,
    })
    .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el, creado_el")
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
