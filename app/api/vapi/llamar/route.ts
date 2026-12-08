/**
 * POST /api/vapi/llamar — disparador de llamada saliente con Voz IA (Vapi).
 *
 * - Normaliza teléfonos mexicanos (+52 + 10 díg. para Vapi y 10 díg. para Pey Push).
 * - Protegido con rate-limit estricto (3 llamadas / 5 min por IP).
 * - Delega la construcción y ejecución en `iniciarLlamadaVapi`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const BodySchema = z.object({
  cuentaId: z.string().uuid(),
  telefono: z.string().trim().max(24).optional(),
});

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`vapi:${clientIp(req.headers)}`, 3, 300_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 3 llamadas cada 5 minutos en la demo." },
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

  const sb = supabaseAdmin();
  let rawTelefono = parsed.data.telefono?.trim() ?? "";
  if (!rawTelefono) {
    const { data: cta } = await sb
      .from("cuentas_por_cobrar")
      .select("cliente_tel")
      .eq("id", parsed.data.cuentaId)
      .maybeSingle();
    rawTelefono = String(cta?.cliente_tel ?? "").trim();
  }

  const phone = normalizeMexicanPhone(rawTelefono);
  if (!phone) {
    return NextResponse.json(
      {
        error: "telefono_invalido",
        detail: "Ingresa un celular de 10 dígitos para iniciar la llamada (ej. 5512345678).",
      },
      { status: 422 },
    );
  }

  try {
    const res = await iniciarLlamadaVapi({
      sb,
      cuentaId: parsed.data.cuentaId,
      telefono: rawTelefono,
      origin: req.nextUrl.origin,
    });
    return NextResponse.json(res);
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 502;
    const msg = err instanceof Error ? err.message : "Error Vapi";
    if (status === 404) return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
    if (status === 409) {
      return NextResponse.json(
        { error: "cuenta_ya_pagada", detail: "Esta cuenta ya fue liquidada." },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "vapi_error", detail: msg }, { status });
  }
}
