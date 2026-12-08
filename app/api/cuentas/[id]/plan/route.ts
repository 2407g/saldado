/**
 * POST /api/cuentas/[id]/plan — Ajusta en vivo el plan de pagos (Pago único o 3/4/5/6 cuotas).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { logAction } from "@/lib/audit";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

const UuidSchema = z.string().uuid();
const BodySchema = z.object({
  parcialidades: z.number().int().refine((n) => [1, 3, 4, 5, 6].includes(n), {
    message: "Elige Pago único (1) o 3, 4, 5 o 6 pagos.",
  }),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await checkRateLimit(`plan:${clientIp(req.headers)}`, 25, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "id_invalido" }, { status: 400 });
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
    .select("id, negocio_id, monto_centavos, pagado_centavos, estatus")
    .eq("id", id)
    .maybeSingle();

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }

  const totalCentavos = Number(cuenta.monto_centavos);
  const pagadoCentavos = Number(cuenta.pagado_centavos ?? 0);
  const saldoCentavos = Math.max(0, totalCentavos - pagadoCentavos);
  if (cuenta.estatus === "pagada" || saldoCentavos <= 0) {
    return NextResponse.json({ error: "cuenta_saldada" }, { status: 409 });
  }

  const { parcialidades } = parsed.data;
  const montoCuotaCentavos =
    parcialidades === 1 ? saldoCentavos : Math.max(100, Math.round(totalCentavos / parcialidades));

  if (!isAdminRequest(req)) {
    return NextResponse.json({
      ok: true,
      sessionOnly: true,
      parcialidades,
      montoCuotaCentavos,
    });
  }

  await sb.from("planes_pago").delete().eq("cuenta_id", id);

  if (parcialidades === 1) {
    await logAction(sb, {
      negocioId: String(cuenta.negocio_id),
      accion: "agente.decision",
      detalle: `cuenta=${id} plan=pago_unico`,
      meta: { cuentaId: id, parcialidades: 1, montoCentavos: saldoCentavos },
    });
    return NextResponse.json({
      ok: true,
      sessionOnly: false,
      parcialidades: 1,
      montoCuotaCentavos: saldoCentavos,
    });
  }

  const { error } = await sb.from("planes_pago").insert({
    cuenta_id: id,
    parcialidades,
    monto_parcial_centavos: montoCuotaCentavos,
  });

  if (error) {
    return NextResponse.json({ error: "no_se_pudo_guardar_plan" }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: String(cuenta.negocio_id),
    accion: "agente.decision",
    detalle: `cuenta=${id} plan=${parcialidades}_pagos cuota=${(montoCuotaCentavos / 100).toFixed(2)}`,
    meta: { cuentaId: id, parcialidades, montoCuotaCentavos },
  });

  return NextResponse.json({
    ok: true,
    sessionOnly: false,
    parcialidades,
    montoCuotaCentavos,
  });
}
