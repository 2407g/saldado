/**
 * POST /api/ocr/ticket — Prellenado OCR asistido de 2 pasadas desde foto de ticket/factura.
 *
 * Recibe una imagen dataURL base64 y devuelve los campos estructurados
 * (`datos` + `campos` con validación aritmética y confianza por campo).
 * Aplica límite de 5 análisis por sesión (`x-ocr-session-id` + IP) para proteger
 * el saldo de Anthropic y JAMÁS inserta registros en Supabase sin confirmación humana.
 */
import { NextRequest, NextResponse } from "next/server";
import { extractTicketFieldsFromDataUrl } from "@/lib/ocr/ticket";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  const rawSid = (req.headers.get("x-ocr-session-id") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  const sessionKey = rawSid ? `${ip}:${rawSid}` : ip;

  const rlSession = checkRateLimit(`ocr-session:${sessionKey}`, 5, 3_600_000);
  if (!rlSession.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "limite_sesion_ocr",
        remaining: 0,
        detail: "Alcanzaste el límite de 5 lecturas OCR en esta sesión de prueba. Puedes capturar la deuda manualmente.",
      },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rlSession.retryAfterMs / 1000)) } },
    );
  }

  const rlIp = checkRateLimit(`ocr-ip:${ip}`, 15, 600_000);
  if (!rlIp.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "rate_limited",
        remaining: rlSession.remaining,
        detail: "Demasiadas lecturas de ticket seguidas. Espera un momento o captura manualmente.",
      },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rlIp.retryAfterMs / 1000)) } },
    );
  }

  let body: { image?: string };
  try {
    body = (await req.json()) as { image?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "payload_invalido", detail: "Solicitud JSON inválida." },
      { status: 400 },
    );
  }

  if (!body?.image || typeof body.image !== "string") {
    return NextResponse.json(
      { ok: false, error: "imagen_requerida", detail: "Envía la imagen del ticket en formato base64." },
      { status: 400 },
    );
  }

  const outcome = await extractTicketFieldsFromDataUrl(body.image);
  if (!outcome.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: outcome.error,
        detail: outcome.detail,
        remaining: rlSession.remaining,
      },
      { status: outcome.status },
    );
  }

  return NextResponse.json({
    ok: true,
    datos: outcome.datos,
    campos: outcome.campos,
    modelo: outcome.modelo,
    remaining: rlSession.remaining,
  });
}
