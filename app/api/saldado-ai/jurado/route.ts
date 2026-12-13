/**
 * /api/saldado-ai/jurado — código de jurado de Saldado AI.
 *
 * POST revisa el código escrito por el visitante y, si es correcto, deja una
 * cookie firmada httpOnly (7 días) para que la activación sobreviva recargas
 * y nuevas entradas sin guardar el código en claro en el navegador.
 * GET dice si esa cookie sigue vigente. DELETE la quita.
 * El código nunca se devuelve ni se muestra en la UI pública: vive en la
 * variable de servidor y en las instrucciones de entrega del Portal.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/rate-limit";
import {
  COOKIE_JURADO,
  SESION_JURADO_SEGUNDOS,
  crearTokenJurado,
  estadoCodigoJurado,
  tokenJuradoValido,
} from "@/lib/saldado-ai/jurado";

export const dynamic = "force-dynamic";

const Cuerpo = z.object({ codigo: z.string().trim().min(1).max(64) });

function opcionesCookie(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export async function GET(req: NextRequest) {
  const activo = tokenJuradoValido(req.cookies.get(COOKIE_JURADO)?.value);
  return NextResponse.json({ estado: activo ? "ok" : "sin-codigo" });
}

export async function POST(req: NextRequest) {
  const parsed = Cuerpo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ estado: "sin-codigo" }, { status: 400 });
  const estado = await estadoCodigoJurado(parsed.data.codigo, clientIp(req.headers));
  const res = NextResponse.json({ estado }, { status: estado === "ok" ? 200 : 403 });
  if (estado === "ok") {
    const token = crearTokenJurado();
    if (token) res.cookies.set(COOKIE_JURADO, token, opcionesCookie(SESION_JURADO_SEGUNDOS));
  }
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ estado: "sin-codigo" });
  res.cookies.set(COOKIE_JURADO, "", opcionesCookie(0));
  return res;
}
