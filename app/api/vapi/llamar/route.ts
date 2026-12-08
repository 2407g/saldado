/**
 * POST /api/vapi/llamar — disparador de llamada saliente con Voz IA (Vapi).
 *
 * - Normaliza teléfonos mexicanos (+52 + 10 díg. para Vapi y 10 díg. para Pey Push).
 * - Protegido con rate-limit estricto (3 llamadas / 5 min por IP).
 * - Delega la construcción y ejecución en `iniciarLlamadaVapi`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyConsentToken } from "@/lib/consent-token";
import { isAdminRequest } from "@/lib/env";
import { decryptPhone } from "@/lib/phone-crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

const BodySchema = z.object({
  cuentaId: z.string().uuid(),
  telefono: z.string().trim().max(24).optional(),
  consentToken: z.string().trim().max(512).optional(),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`vapi:${clientIp(req.headers)}`, 3, 300_000, { failClosed: true });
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
  const { data: cta } = await sb
    .from("cuentas_por_cobrar")
    .select("cliente_tel")
    .eq("id", parsed.data.cuentaId)
    .maybeSingle();
  const savedTel = decryptPhone((cta?.cliente_tel as string | null) ?? null);
  const inputTel = parsed.data.telefono?.trim() ?? "";

  let rawTelefono = savedTel ?? "";
  if (inputTel) {
    const inputPhone = normalizeMexicanPhone(inputTel);
    if (!inputPhone) {
      return NextResponse.json(
        {
          error: "telefono_invalido",
          detail: "Ingresa un celular de 10 dígitos para iniciar la llamada (ej. 5512345678).",
        },
        { status: 422 }
      );
    }
    const savedPhone = savedTel ? normalizeMexicanPhone(savedTel) : null;
    const matchesSaved = Boolean(savedPhone && savedPhone.local10 === inputPhone.local10);
    const consentTok =
      parsed.data.consentToken ??
      req.headers.get("x-consent-token") ??
      req.cookies.get("saldado_consent")?.value ??
      null;
    const hasConsent = verifyConsentToken(consentTok, {
      phoneE164: inputPhone.e164,
      cuentaId: parsed.data.cuentaId,
    });
    if (!matchesSaved && !hasConsent && !isAdminRequest(req)) {
      return NextResponse.json(
        {
          error: "consentimiento_requerido",
          detail: "Por seguridad y LFPDPPP solo se puede marcar al celular registrado en la cuenta o con consentimiento firmado.",
        },
        { status: 403 }
      );
    }
    rawTelefono = inputPhone.e164;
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
