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
import { interpretarOrdenCobroNuevo, limpiarTranscripcionVoz, MAX_MENSAJE_SALDADO_AI } from "@/lib/saldado-ai/voz";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Cuerpo = z.object({
  mensaje: z.string().trim().min(1).max(MAX_MENSAJE_SALDADO_AI),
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

  const crudo = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // Historial/contexto largos o un último cobro viejo no deben tumbar una
  // nota de voz válida: se recortan/descartan antes de validar el mensaje.
  const saneado = crudo && typeof crudo === "object" ? { ...crudo } : crudo;
  if (saneado && typeof saneado === "object") {
    if (typeof saneado.mensaje === "string") saneado.mensaje = limpiarTranscripcionVoz(saneado.mensaje);
    if (Array.isArray(saneado.historial)) {
      saneado.historial = saneado.historial.slice(-12).map((t) => {
        const turno = t && typeof t === "object" ? (t as Record<string, unknown>) : {};
        return {
          rol: turno.rol === "asistente" ? "asistente" : "usuario",
          texto: typeof turno.texto === "string" ? turno.texto.slice(0, 2000) : "",
          contexto: typeof turno.contexto === "string" ? turno.contexto.slice(0, 3000) : undefined,
        };
      });
    }
    if (typeof saneado.ultimoCobroId !== "string" || !/^[0-9a-f-]{36}$/i.test(saneado.ultimoCobroId)) {
      delete saneado.ultimoCobroId;
    }
    const uc = saneado.ultimoCobro as Record<string, unknown> | undefined;
    if (!uc || typeof uc.cobroId !== "string" || !/^[0-9a-f-]{36}$/i.test(uc.cobroId)) delete saneado.ultimoCobro;
  }
  const parsed = Cuerpo.safeParse(saneado);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "No pude leer ese mensaje. Quedó en el cuadro para corregirlo y reintentar; si es muy largo, acórtalo un poco." },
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
  const ordenNueva = interpretarOrdenCobroNuevo(parsed.data.mensaje);
  if (ordenNueva?.telefono) {
    const entrada = {
      clienteNombre: ordenNueva.clienteNombre,
      concepto: ordenNueva.concepto,
      montoPesos: ordenNueva.montoPesos,
      metodo: "pn",
      telefono: ordenNueva.telefono,
    };
    if (!conPush) {
      return NextResponse.json({
        respuesta:
          "Para mandar el aviso Push CoDi a ese número primero activa el código de jurado con el botón «¿Tienes código de jurado?» abajo del chat. El código está documentado en las instrucciones de entrega del Portal del Hackatón. No generé ningún cobro por enlace en su lugar.",
        pasos: [],
        contexto: "",
        jurado,
      });
    }
    try {
      const resultado = await ejecutarHerramienta(
        sb, origin, ip, "saldado_generar_cobro_codi", entrada, true,
        { mensaje: parsed.data.mensaje, ultimoCobroId: parsed.data.ultimoCobroId, ultimoCobro: parsed.data.ultimoCobro },
      ) as Record<string, unknown>;
      const ref = resultado.numRef != null ? String(resultado.numRef) : "sin referencia";
      return NextResponse.json({
        respuesta: `Listo, creé la cuenta de ${ordenNueva.clienteNombre} y el aviso Push CoDi por $${ordenNueva.montoPesos.toFixed(2)} MXN salió al número indicado. Referencia ${ref}. No es SMS ni WhatsApp. Cuando pague, pregunta «¿ya pagó?» y reviso esa referencia exacta.`,
        pasos: [{ nombre: "saldado_generar_cobro_codi", entrada, ok: true, resultado }],
        contexto: `saldado_generar_cobro_codi: ${JSON.stringify(resultado)}`.slice(0, 3000),
        jurado,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "No pude generar el cobro.";
      return NextResponse.json({
        respuesta: `No pude crear la cuenta de ${ordenNueva.clienteNombre} ni mandar el Push: ${msg} Tu mensaje quedó en el chat para reintentar.`,
        pasos: [{ nombre: "saldado_generar_cobro_codi", entrada, ok: false, resultado: msg }],
        contexto: "",
        jurado,
      });
    }
  }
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
