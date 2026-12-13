/**
 * POST /api/saldado-ai — chat de Saldado AI.
 *
 * Recibe el historial corto y el mensaje nuevo, corre el agente con Claude y
 * las herramientas públicas de Saldado (cartera demo, sin teléfono ni voz) y
 * devuelve la respuesta con cada herramienta que se ejecutó.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { hoyMxIso } from "@/lib/dates-mx";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { resolvePublicOrigin } from "@/lib/cobros";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  conversar,
  type PeticionModelo,
  type RespuestaModelo,
} from "@/lib/saldado-ai/agente";
import {
  ejecutarHerramienta,
  herramientasModelo,
} from "@/lib/saldado-ai/herramientas";
import { COOKIE_JURADO, estadoCodigoJurado, tokenJuradoValido } from "@/lib/saldado-ai/jurado";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Cuerpo = z.object({
  mensaje: z.string().trim().min(1).max(600),
  historial: z
    .array(
      z.object({
        rol: z.enum(["usuario", "asistente"]),
        texto: z.string().max(2000),
        contexto: z.string().max(3000).optional(),
      }),
    )
    .max(16)
    .default([]),
  // Código de jurado: activa el aviso Push CoDi al celular (ver lib/saldado-ai/jurado.ts).
  // Normalmente la activación vive en la cookie firmada; esto es solo compatibilidad.
  codigoJurado: z.string().trim().max(64).optional(),
  // Último cobro recordado por este navegador, para «¿ya pagó?» tras recargar.
  ultimoCobroId: z.string().uuid().optional(),
  ultimoCobro: z
    .object({
      cobroId: z.string().uuid(),
      numRef: z.string().trim().max(32).optional(),
      montoPesos: z.number().nonnegative().max(100000).optional(),
      metodo: z.string().trim().max(16).optional(),
      creadoEl: z.string().trim().max(40).optional(),
    })
    .optional(),
});

function leerLlave(): string | undefined {
  try {
    return serverEnv.anthropicKey || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Modelos a intentar en orden. No usa ANTHROPIC_MODEL primero porque en
 * producción apunta a un Sonnet ya retirado (igual que el OCR); se deja al final.
 */
function modelosCandidatos(): string[] {
  let delEntorno: string | undefined;
  try {
    delEntorno = serverEnv.anthropicModel;
  } catch {
    delEntorno = undefined;
  }
  return ["claude-sonnet-5-5", "claude-haiku-4-5-20251001", delEntorno].filter(
    (m, i, arr): m is string => Boolean(m) && arr.indexOf(m) === i,
  );
}

/** Último modelo que respondió, para no repetir el intento fallido en cada ronda. */
let modeloVigente: string | null = null;

export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  const rl = await checkRateLimit(`saldado-ai:${ip}`, 12, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Vas muy rápido. Espera un minuto y vuelve a preguntar." },
      { status: 429 },
    );
  }

  const parsed = Cuerpo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Escribe un mensaje de hasta 600 caracteres." },
      { status: 400 },
    );
  }

  const apiKey = leerLlave();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Saldado AI no está encendido en este entorno (falta la llave de IA del servidor).",
      },
      { status: 503 },
    );
  }

  let sb: ReturnType<typeof supabaseAdmin>;
  try {
    sb = supabaseAdmin();
  } catch {
    return NextResponse.json(
      {
        error:
          "La base de datos de la demo no está configurada en este entorno.",
      },
      { status: 503 },
    );
  }

  const origin = resolvePublicOrigin(req.nextUrl.origin);
  const llamarModelo = async (p: PeticionModelo): Promise<RespuestaModelo> => {
    const orden = modeloVigente
      ? [
          modeloVigente,
          ...modelosCandidatos().filter((m) => m !== modeloVigente),
        ]
      : modelosCandidatos();
    let ultimo = "sin modelo";
    for (const modelo of orden) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: modelo,
          max_tokens: 1200,
          system: p.system,
          messages: p.messages,
          tools: p.tools,
        }),
      });
      if (res.ok) {
        if (modeloVigente !== modelo) console.info(`[saldado-ai] modelo ${modelo} ok`);
        modeloVigente = modelo;
        return (await res.json()) as RespuestaModelo;
      }
      const detalle = (await res.text().catch(() => "")).slice(0, 300);
      ultimo = `modelo ${modelo} status=${res.status} ${detalle}`;
      console.error(`[saldado-ai] ${ultimo}`);
      // Solo se prueba el siguiente modelo si este no existe o no está disponible.
      if (res.status !== 404 && res.status !== 400) break;
    }
    throw new Error(ultimo);
  };

  const historial = parsed.data.historial.map((t) => ({
    rol: t.rol,
    texto:
      t.rol === "asistente" && t.contexto
        ? `${t.texto}\n\n[Datos de herramientas de ese turno: ${t.contexto}]`
        : t.texto,
  }));

  const juradoCookie = tokenJuradoValido(req.cookies.get(COOKIE_JURADO)?.value);
  const jurado = juradoCookie ? "ok" : await estadoCodigoJurado(parsed.data.codigoJurado, ip);
  const conPush = jurado === "ok";
  try {
    const r = await conversar(historial, parsed.data.mensaje, {
      llamarModelo,
      ejecutar: (nombre, entrada) =>
        ejecutarHerramienta(sb, origin, ip, nombre, entrada, conPush, {
          mensaje: parsed.data.mensaje,
          ultimoCobroId: parsed.data.ultimoCobroId,
          ultimoCobro: parsed.data.ultimoCobro,
        }),
      herramientas: herramientasModelo(conPush),
      hoyIso: hoyMxIso(),
      conPush,
    });
    const contexto = r.pasos
      .filter((p) => p.ok)
      .map((p) => `${p.nombre}: ${JSON.stringify(p.resultado)}`)
      .join(" | ")
      .slice(0, 3000);
    return NextResponse.json({
      respuesta: r.respuesta,
      pasos: r.pasos,
      contexto,
      jurado,
    });
  } catch (e) {
    console.error(
      `[saldado-ai] fallo: ${e instanceof Error ? e.message : "desconocido"}`,
    );
    return NextResponse.json(
      { error: "No pude hablar con la IA en este momento. Intenta de nuevo." },
      { status: 502 },
    );
  }
}
