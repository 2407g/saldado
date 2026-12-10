/**
 * POST /api/cobros/reconciliar — reconciliación manual de pagos CoDi.
 *
 * Disparo manual desde /demo (o cualquier cliente). La lógica real vive en
 * `lib/cobranza/reconciliar.ts`, compartida con el cuadre diario automático
 * del cron (Paso E en `scheduler.ts`): corre lo mismo "solo" todos los días,
 * además de poderse disparar aquí a mano.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { reconciliarCobrosPendientes } from "@/lib/cobranza/reconciliar";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  cuentaId: z.string().uuid().optional(),
  cobroId: z.string().uuid().optional(),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`reconciliar:${clientIp(req.headers)}`, 10, 300_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 10 reconciliaciones cada 5 minutos." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success || (!parsed.data.cuentaId && !parsed.data.cobroId)) {
    return NextResponse.json({ error: "payload_invalido", detail: "Indica cuentaId o cobroId." }, { status: 422 });
  }

  const sb = supabaseAdmin();
  const resultado = await reconciliarCobrosPendientes(sb, {
    cuentaId: parsed.data.cuentaId,
    cobroId: parsed.data.cobroId,
    limit: 20,
  });

  return NextResponse.json({ ok: true, ...resultado });
}
