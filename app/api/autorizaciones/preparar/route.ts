/**
 * POST /api/autorizaciones/preparar — el NEGOCIO (admin) genera un enlace de
 * consentimiento firmado para que su cliente autorice el cobro recurrente.
 *
 * Solo admin (Regla 19 anti-acoso): nadie puede dar de alta cobros recurrentes
 * a un teléfono arbitrario; el negocio decide a quién invitar. Devuelve el
 * enlace `/autorizar/<token>` para compartir por WhatsApp. No escribe BD: el
 * mandato se crea cuando el cliente confirma en `confirmar`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/env";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { getNegocioConfig } from "@/lib/negocios";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { issueMandatoToken } from "@/lib/consent-token";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  clienteNombre: z.string().trim().min(2).max(100),
  telefono: z.string().trim().max(24).optional().or(z.literal("")),
  concepto: z.string().trim().max(110).optional().or(z.literal("")),
  montoPesos: z.coerce.number().finite().min(0.01).max(500_000),
  diaCobro: z.coerce.number().int().min(1).max(28).default(1),
  canal: z.enum(["whatsapp", "voz"]).default("whatsapp"),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`autorizaciones-preparar:${clientIp(req.headers)}`, 20, 60_000, { failClosed: true });
  if (!rl.ok) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } });
  }

  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { error: "solo_admin", detail: "Generar enlaces de cobro recurrente requiere la clave del negocio." },
      { status: 403 },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "payload_invalido", detail: parsed.error.issues[0]?.message }, { status: 422 });
  }

  const { clienteNombre, telefono, concepto, montoPesos, diaCobro, canal } = parsed.data;
  let tel = "";
  if (telefono && telefono.trim()) {
    const phone = normalizeMexicanPhone(telefono);
    if (!phone) {
      return NextResponse.json({ error: "telefono_invalido", detail: "Celular MX de 10 dígitos." }, { status: 422 });
    }
    tel = phone.e164;
  }

  const negocio = await getNegocioConfig(DEMO_NEGOCIO_ID);
  const token = issueMandatoToken({
    nid: DEMO_NEGOCIO_ID,
    neg: negocio?.nombre ?? "Saldado",
    tel,
    nom: clienteNombre,
    con: concepto && concepto.trim() ? concepto.trim() : "Mensualidad",
    mc: Math.round(montoPesos * 100),
    dia: diaCobro,
    canal,
  });

  const origin = resolvePublicOrigin(req.nextUrl.origin);
  return NextResponse.json({ ok: true, token, url: `${origin}/autorizar/${token}` });
}
