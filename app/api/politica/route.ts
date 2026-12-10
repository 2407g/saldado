/**
 * GET / PUT /api/politica — consulta y actualiza la Política de Cobranza del negocio.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { normalizarPolitica } from "@/lib/cobranza/policy";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { DEMO_NEGOCIO_ID, getPoliticaNegocio, savePoliticaNegocio } from "@/lib/cobranza/politica-store";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

const PutSchema = z.object({
  negocioId: z.string().uuid().optional(),
  maxParcialidades: z.number().int().min(1).max(12).optional(),
  minPrimerPago: z.number().min(0.1).max(1).optional(),
  maxDescuentoProntoPago: z.number().min(0).max(0.25).optional(),
  diasEntrePagos: z.number().int().min(1).max(60).optional(),
  autoEscalarVoz: z.boolean().optional(),
  cobrosPausados: z.boolean().optional(),
  montoMaximoPorCobroCentavos: z.number().int().min(0).max(50_000_000).optional(),
  maxCobrosPorDia: z.number().int().min(0).max(10_000).optional(),
});

export async function GET(req: NextRequest) {
  const rawNegocioId = req.nextUrl.searchParams.get("negocioId");
  const negocioId = rawNegocioId && UuidSchema.safeParse(rawNegocioId).success ? rawNegocioId : DEMO_NEGOCIO_ID;
  const sb = supabaseAdmin();
  const politica = await getPoliticaNegocio(sb, negocioId);
  return NextResponse.json({ ok: true, politica });
}

export async function PUT(req: NextRequest) {
  const rl = await checkRateLimit(`politica:${clientIp(req.headers)}`, 20, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = PutSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 },
    );
  }

  const { negocioId = DEMO_NEGOCIO_ID, ...rest } = parsed.data;
  const sb = supabaseAdmin();
  if (!isAdminRequest(req)) {
    const actual = await getPoliticaNegocio(sb, negocioId);
    const politica = normalizarPolitica({ ...actual, ...rest });
    return NextResponse.json({ ok: true, sessionOnly: true, politica });
  }
  const politica = await savePoliticaNegocio(sb, negocioId, rest);

  return NextResponse.json({ ok: true, sessionOnly: false, politica });
}
