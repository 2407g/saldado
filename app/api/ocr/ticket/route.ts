/**
 * POST /api/ocr/ticket — Prellenado OCR asistido de 2 pasadas desde foto de ticket/factura.
 *
 * Recibe una imagen dataURL base64 y devuelve los campos estructurados
 * (`datos` + `campos` con validación aritmética y confianza por campo).
 * Aplica límite de 5 análisis por sesión (`x-ocr-session-id` + IP) para proteger
 * el saldo de Anthropic y JAMÁS inserta registros en Supabase sin confirmación humana.
 */
import { NextRequest, NextResponse } from "next/server";
import { signSessionCookieValue, verifySessionCookieValue } from "@/lib/consent-token";
import { isProductionEnv } from "@/lib/env";
import { extractTicketFieldsFromDataUrl } from "@/lib/ocr/ticket";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

// Hasta 3 lecturas Vision (pass1 + verificación + desempate por mayoría).
export const maxDuration = 60;
const OCR_COOKIE_NAME = "saldado_ocr_sid";

export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  const existingSid = verifySessionCookieValue(req.cookies.get(OCR_COOKIE_NAME)?.value);
  const sid = existingSid ?? signSessionCookieValue().split(".")[0];
  const sessionKey = `${ip}:${sid}`;

  const rlSession = await checkRateLimit(`ocr-session:${sessionKey}`, 20, 3_600_000, { failClosed: true });
  if (!rlSession.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: "limite_sesion_ocr",
        remaining: 0,
        detail: "Alcanzaste el límite de 20 lecturas OCR en esta sesión de prueba. Puedes capturar la deuda manualmente.",
      },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rlSession.retryAfterMs / 1000)) } },
    );
  }

  const rlIp = await checkRateLimit(`ocr-ip:${ip}`, 40, 600_000, { failClosed: true });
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

  const withCookie = (res: NextResponse) => {
    if (!existingSid) {
      res.cookies.set(OCR_COOKIE_NAME, signSessionCookieValue(sid), {
        httpOnly: true,
        sameSite: "lax",
        secure: isProductionEnv(),
        path: "/api/ocr",
        maxAge: 3600,
      });
    }
    return res;
  };

  let body: { image?: string; folioImage?: string };
  try {
    body = (await req.json()) as { image?: string; folioImage?: string };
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

  // folioImage es opcional: acercamiento del top del ticket para leer el
  // folio a mayor resolución. Si viene mal formado, se ignora sin fallar.
  const folioImage = typeof body.folioImage === "string" && body.folioImage.startsWith("data:image/") ? body.folioImage : undefined;
  const outcome = await extractTicketFieldsFromDataUrl(body.image, folioImage);
  if (!outcome.ok) {
    return withCookie(
      NextResponse.json(
        {
          ok: false,
          error: outcome.error,
          detail: outcome.detail,
          remaining: rlSession.remaining,
        },
        { status: outcome.status },
      ),
    );
  }

  return withCookie(
    NextResponse.json({
      ok: true,
      datos: outcome.datos,
      campos: outcome.campos,
      modelo: outcome.modelo,
      remaining: rlSession.remaining,
    }),
  );
}
