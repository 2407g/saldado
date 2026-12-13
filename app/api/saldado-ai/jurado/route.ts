/**
 * POST /api/saldado-ai/jurado — revisa el código de jurado que escribió el
 * visitante y responde si el aviso Push CoDi al celular queda activado.
 * No guarda nada: el chat manda el código con cada mensaje y
 * /api/saldado-ai lo vuelve a revisar.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clientIp } from "@/lib/rate-limit";
import { estadoCodigoJurado } from "@/lib/saldado-ai/jurado";

export const dynamic = "force-dynamic";

const Cuerpo = z.object({ codigo: z.string().trim().min(1).max(64) });

export async function POST(req: NextRequest) {
  const parsed = Cuerpo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ estado: "sin-codigo" }, { status: 400 });
  const estado = await estadoCodigoJurado(parsed.data.codigo, clientIp(req.headers));
  return NextResponse.json({ estado }, { status: estado === "ok" ? 200 : 403 });
}
