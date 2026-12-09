/**
 * POST /api/autorizaciones/[id]/revocar — revoca un mandato de cobro recurrente.
 *
 * El cliente (o el negocio en su nombre) corta los cobros futuros. Sin cabecera
 * admin la operación es efímera (`sessionOnly`); con `DEMO_ADMIN_KEY` persiste.
 * La revocación es idempotente y queda en la bitácora.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { revocarAutorizacion } from "@/lib/cobranza/autorizaciones";

export const dynamic = "force-dynamic";

const IdSchema = z.string().uuid("Identificador inválido");

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await checkRateLimit(`autorizaciones-revoca:${clientIp(req.headers)}`, 20, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const { id } = await params;
  const parsed = IdSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido", detail: parsed.error.issues[0]?.message }, { status: 422 });
  }

  if (!isAdminRequest(req)) {
    return NextResponse.json({ ok: true, sessionOnly: true, revocada: true });
  }

  const sb = supabaseAdmin();
  const ok = await revocarAutorizacion(sb, DEMO_NEGOCIO_ID, parsed.data);
  if (!ok) {
    return NextResponse.json({ error: "no_se_pudo_revocar" }, { status: 500 });
  }

  await logAction(sb, {
    negocioId: DEMO_NEGOCIO_ID,
    accion: "autorizacion.revocada",
    detalle: `mandato ${parsed.data} revocado`,
    meta: { autorizacionId: parsed.data },
  });

  return NextResponse.json({ ok: true, sessionOnly: false, revocada: true });
}
