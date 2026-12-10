/**
 * GET / POST /api/cron/cobros-programados
 *
 * - GET: disparado automáticamente por Vercel Cron (protegido con CRON_SECRET o
 *   cabecera `x-vercel-cron: 1`) para ejecutar callbacks vencidos y cuotas 2..N.
 * - POST: disparador controlado desde /demo (por defecto `dryRun: true` para
 *   previsualizar el barrido sin efectos secundarios, o `dryRun: false` /
 *   `seguimientoId` para ejecutar manualmente).
 */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isAdminRequest, isProductionEnv, serverEnv } from "@/lib/env";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { ejecutarCicloAutonomo } from "@/lib/cobranza/scheduler";

export const dynamic = "force-dynamic";

const PostSchema = z.object({
  dryRun: z.boolean().default(true),
  seguimientoId: z.string().uuid().optional(),
  negocioId: z.string().uuid().optional(),
});

function timingSafeMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export async function GET(req: NextRequest) {
  const secret = serverEnv.cronSecret;
  if (!secret) {
    if (isProductionEnv()) {
      return NextResponse.json({ error: "cron_secret_missing" }, { status: 500 });
    }
    if (req.headers.get("x-vercel-cron") !== "1") {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  } else {
    const auth = req.headers.get("authorization") ?? "";
    const expected = `Bearer ${secret}`;
    if (!timingSafeMatch(auth, expected)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  const res = await ejecutarCicloAutonomo({
    sb: supabaseAdmin(),
    negocioId: DEMO_NEGOCIO_ID,
    origin: resolvePublicOrigin(req.nextUrl.origin),
    dryRun: false,
  });

  return NextResponse.json(res);
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`cron-manual:${clientIp(req.headers)}`, 6, 300_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 6 ejecuciones cada 5 minutos." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } }
    );
  }

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "payload_invalido", detail: parsed.error.issues[0]?.message },
      { status: 422 }
    );
  }

  const isAdmin = isAdminRequest(req);
  const dryRun = isAdmin ? parsed.data.dryRun : true;
  // Sin admin, ignora el negocioId del body: evita que cualquiera simule (y
  // filtre nombres/montos de cartera) de un negocio ajeno solo adivinando su UUID.
  const negocioId = isAdmin ? parsed.data.negocioId ?? DEMO_NEGOCIO_ID : DEMO_NEGOCIO_ID;
  const res = await ejecutarCicloAutonomo({
    sb: supabaseAdmin(),
    negocioId,
    origin: resolvePublicOrigin(req.nextUrl.origin),
    dryRun,
    onlySeguimientoId: parsed.data.seguimientoId,
  });

  return NextResponse.json({ ...res, sessionOnly: !isAdmin });
}
