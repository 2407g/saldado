/**
 * POST /api/ocr/ticket — Prellenado OCR asistido desde foto de ticket/nota/factura.
 *
 * Recibe una imagen dataURL base64 y devuelve únicamente los campos detectados
 * (`nombre`, `montoPesos`, `fecha`, `referencia`, `concepto`, `confianza`) para
 * prellenar el formulario de nueva deuda. JAMÁS crea registros en Supabase sin
 * revisión y confirmación manual del usuario.
 */
import { NextRequest, NextResponse } from "next/server";
import { extractTicketFieldsFromDataUrl } from "@/lib/ocr/ticket";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`ocr-ticket:${clientIp(req.headers)}`, 10, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "rate_limited",
        detail: "Demasiadas lecturas de ticket seguidas. Espera unos segundos o captura manualmente.",
      },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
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
      { ok: false, error: outcome.error, detail: outcome.detail },
      { status: outcome.status },
    );
  }

  return NextResponse.json({
    ok: true,
    campos: outcome.campos,
    modelo: outcome.modelo,
  });
}
