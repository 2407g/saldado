/**
 * GET / POST / PATCH /api/seguimientos — gestión de llamadas y recordatorios reagendados.
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { formatearFechaCortaMx, sumarDiasMxIso } from "@/lib/dates-mx";
import { isAdminRequest } from "@/lib/env";
import { decryptPhone } from "@/lib/phone-crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { crearSeguimiento, listarSeguimientos, marcarSeguimiento } from "@/lib/cobranza/seguimientos";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

const PostSchema = z.object({
  cuentaId: z.string().uuid(),
  dias: z.number().int().min(1).max(90).optional(),
  fechaIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  canal: z.enum(["voz", "whatsapp"]).default("voz"),
  motivo: z.string().trim().max(240).optional(),
});

const PatchSchema = z.object({
  seguimientoId: z.string().uuid(),
  negocioId: z.string().uuid().optional(),
  estatus: z.literal("cancelado"),
  resultado: z.string().trim().max(180).optional(),
});

export async function GET(req: NextRequest) {
  const cuentaIdParam = req.nextUrl.searchParams.get("cuentaId");
  const negocioParam = req.nextUrl.searchParams.get("negocioId");
  const soloPendientes = req.nextUrl.searchParams.get("pendientes") === "1";

  const cuentaId = cuentaIdParam && UuidSchema.safeParse(cuentaIdParam).success ? cuentaIdParam : undefined;
  const negocioId = negocioParam && UuidSchema.safeParse(negocioParam).success ? negocioParam : DEMO_NEGOCIO_ID;

  const sb = supabaseAdmin();
  const seguimientos = await listarSeguimientos(sb, { negocioId, cuentaId, soloPendientes });
  return NextResponse.json({ ok: true, seguimientos });
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`seguimientos:${clientIp(req.headers)}`, 15, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_tel, estatus")
    .eq("id", parsed.data.cuentaId)
    .maybeSingle();

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }
  if (!["vencida", "en_cobro", "vigente"].includes(String(cuenta.estatus))) {
    return NextResponse.json(
      { error: "estatus_invalido", detail: `La cuenta ya está ${cuenta.estatus}.` },
      { status: 409 },
    );
  }

  if (!isAdminRequest(req)) {
    const fechaIso = parsed.data.fechaIso ?? sumarDiasMxIso(parsed.data.dias ?? 2);
    return NextResponse.json(
      {
        ok: true,
        sessionOnly: true,
        seguimiento: {
          id: crypto.randomUUID(),
          cuentaId: String(cuenta.id),
          fechaIso,
          fechaTexto: formatearFechaCortaMx(fechaIso),
          canal: parsed.data.canal,
          motivo: parsed.data.motivo ?? "Seguimiento programado en sesión de prueba",
          estatus: "pendiente",
        },
      },
      { status: 201 },
    );
  }

  const seguimiento = await crearSeguimiento(sb, {
    negocioId: String(cuenta.negocio_id),
    cuentaId: String(cuenta.id),
    tipo: "callback",
    canal: parsed.data.canal,
    dias: parsed.data.dias,
    fechaIso: parsed.data.fechaIso,
    motivo: parsed.data.motivo ?? "Seguimiento programado desde el tablero",
    telefono: decryptPhone((cuenta.cliente_tel as string | null) ?? null),
  });

  return NextResponse.json({ ok: true, sessionOnly: false, seguimiento }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const rl = await checkRateLimit(`seguimientos-patch:${clientIp(req.headers)}`, 15, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  if (!isAdminRequest(req)) {
    return NextResponse.json({ ok: true, sessionOnly: true });
  }

  const sb = supabaseAdmin();
  await marcarSeguimiento(sb, {
    negocioId: parsed.data.negocioId ?? DEMO_NEGOCIO_ID,
    seguimientoId: parsed.data.seguimientoId,
    estatus: parsed.data.estatus,
    resultado: parsed.data.resultado ?? "Cancelado manualmente desde tablero",
  });

  return NextResponse.json({ ok: true, sessionOnly: false });
}
