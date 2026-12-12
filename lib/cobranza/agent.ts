/**
 * Cerebro de Cobranza — intérprete conversacional con Claude (tool calling estricto)
 * y respaldo determinista en español.
 *
 * Si existe `ANTHROPIC_API_KEY`, invoca la Messages API de Anthropic con una
 * herramienta forzada (`proponer_acuerdo_codi`) acotada por `POLITICA_DEFAULT`.
 * Si la llave falta o la llamada falla, cae de inmediato a `parseDeterminista`.
 */
import { sanearParaPrompt } from "@/lib/ai/sanear";
import { diasHastaProximoDiaSemana, hoyMxIso } from "@/lib/dates-mx";
import { serverEnv } from "@/lib/env";
import {
  etiquetaFrecuencia,
  POLITICA_DEFAULT,
  type IntencionDeudor,
  type PoliticaCobranza,
} from "./policy";

export interface InterpretacionContexto {
  clienteNombre: string;
  concepto: string;
  montoMxn: number;
}

export interface InterpretacionResultado {
  intencion: IntencionDeudor;
  mensajeConversacional?: string;
  metodoSugerido?: "qr" | "pn" | "enlace";
  motor: "anthropic" | "determinista";
}

const PALABRAS_NUMERO: Record<string, number> = {
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  mitad: 2,
  quincena: 2,
};

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function extraerCantidad(norm: string): number | undefined {
  const numMatch = norm.match(/\b(\d{1,2})\b/);
  if (numMatch) {
    const val = Number(numMatch[1]);
    if (Number.isFinite(val) && val >= 2) return val;
  }
  for (const [palabra, valor] of Object.entries(PALABRAS_NUMERO)) {
    if (new RegExp(`\\b${palabra}\\b`).test(norm)) return valor;
  }
  return undefined;
}

const DIAS_SEMANA: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
};

export interface ResultadoFechaReagendar {
  /** Ausente cuando `ambiguo` es `true`: no hay fecha que agendar. */
  dias?: number;
  /** `true` cuando el texto no trae ninguna fecha reconocible — nunca se debe inventar un plazo por defecto. */
  ambiguo: boolean;
}

/**
 * Interpreta la fecha pedida para el reagendamiento. "el/este/próximo
 * <día> (que viene)" son la MISMA regla para las 3 formas (pedido explícito
 * del negocio): buscan la próxima ocurrencia de ese día de la semana y, si
 * hoy ya es ese día, saltan a la semana siguiente — nunca "hoy mismo".
 * `hoyIso` es inyectable para pruebas con fecha fija; en producción usa la
 * fecha real de Ciudad de México.
 */
export function extraerDiasReagendar(norm: string, hoyIso: string = hoyMxIso()): ResultadoFechaReagendar {
  const diasMatch = norm.match(/\ben\s+(\d{1,2})\s+dias?\b/);
  if (diasMatch) return { dias: Math.min(90, Math.max(1, Number(diasMatch[1]))), ambiguo: false };
  const semMatch = norm.match(/\ben\s+(\d{1,2})\s+semanas?\b/);
  if (semMatch) return { dias: Math.min(90, Math.max(7, Number(semMatch[1]) * 7)), ambiguo: false };

  for (const [nombre, objetivo] of Object.entries(DIAS_SEMANA)) {
    if (new RegExp(`\\b${nombre}\\b`).test(norm)) {
      return { dias: diasHastaProximoDiaSemana(hoyIso, objetivo), ambiguo: false };
    }
  }

  if (/\bpasado\s+manana\b/.test(norm)) return { dias: 2, ambiguo: false };
  if (/\bmanana\b/.test(norm)) return { dias: 1, ambiguo: false };
  if (/una\s+semana|proxima\s+semana|semana\s+que\s+viene/.test(norm)) return { dias: 7, ambiguo: false };
  if (/dos\s+semanas|quincena/.test(norm)) return { dias: 15, ambiguo: false };
  if (/un\s+mes|proximo\s+mes|mes\s+que\s+viene/.test(norm)) return { dias: 30, ambiguo: false };
  return { ambiguo: true };
}

/**
 * Intérprete determinista en español (siempre disponible, cero dependencias).
 * Orden estricto:
 *   1. Reagendamiento explícito ("hoy no tengo dinero, llámame en 15 días")
 *   2. Parcialidades explícitas (plural "pagos", "parcialidad", "abonos", etc.)
 *   3. Descuento / pronto pago
 *   4. Pago total explícito ("total", "todo", "completo", "100%")
 *   5. Pronto pago ("pronto pago", "pago hoy", "liquido hoy")
 *   6. Confirmación de cobro directo ("manda", "envia", "qr", "enlace", "acepto")
 */
export function parseDeterminista(mensaje: string): IntencionDeudor {
  const norm = normalizar(mensaje);
  if (!norm) return { tipo: "sin_intencion" };

  // Confirmación de pago (PRIMERO y con prioridad: si el cliente dice que ya
  // pagó, nunca se le debe repetir la oferta de pago — hay que verificar el
  // pago real contra pey, no asumir ni negociar nada nuevo).
  if (
    /\bya\s+(te\s+|le\s+)?(pague|deposite|transferi)\b|\bya\s+hice\s+el\s+pago\b|\bya\s+envie\s+el\s+pago\b|\bya\s+quedo\s+pagad|\bacabo\s+de\s+pagar\b|\bya\s+esta\s+pagad/.test(
      norm,
    )
  ) {
    return { tipo: "confirma_pago" };
  }

  if (
    /(no tengo dinero|no tengo ahorita|no puedo pagar|llamame|hablame|marcame|reagend|proxima semana|proximo mes|\bmanana\b|en\s+\d{1,2}\s+dias?|en\s+un\s+mes|en\s+una\s+semana|para despues|luego te pago|\blunes\b|\bmartes\b|\bmiercoles\b|\bjueves\b|\bviernes\b|\bsabado\b|\bdomingo\b)/.test(
      norm,
    )
  ) {
    const fecha = extraerDiasReagendar(norm);
    const motivo = mensaje.trim().slice(0, 140);
    // Nunca inventar un plazo por defecto: si no hay fecha reconocible, el
    // asistente debe preguntar en vez de agendar a ciegas (antes caía
    // siempre en +7 días).
    return fecha.ambiguo
      ? { tipo: "reagendar", ambiguo: true, motivo }
      : { tipo: "reagendar", dias: fecha.dias, motivo };
  }

  if (/(parcialidad|\bpagos\b|abonos?|plazos?|quincenas?|mitad|partes?|divid|diferir|mensualidad|\bmeses\b)/.test(norm)) {
    const cantidad = extraerCantidad(norm);
    return { tipo: "parcialidades", ...(cantidad ? { cantidad } : {}) };
  }

  if (/(descuento|rebaja|baja|quita|menos|promocion|%)/.test(norm)) {
    const pctMatch = norm.match(/(\d{1,2})\s*%/);
    const pct = pctMatch ? Math.min(0.5, Number(pctMatch[1]) / 100) : undefined;
    if (/(hoy|ahora|ahorita|una vez)/.test(norm) && !pct) {
      return { tipo: "pronto_pago" };
    }
    return { tipo: "pide_descuento", ...(pct ? { porcentaje: pct } : {}) };
  }

  if (/(\btotal\b|\btodo\b|\bcompleto\b|100%)/.test(norm)) {
    return { tipo: "pagar_total" };
  }

  if (/(pronto pago|pago hoy|liquido hoy|ahorita|de una vez|hoy mismo)/.test(norm)) {
    return { tipo: "pronto_pago" };
  }

  if (/(manda|envia|genera|qr|enlace|link|acepto|\bva\b|\bsi\b|listo|pagar ya|cobrame|push)/.test(norm)) {
    return { tipo: "pagar_total" };
  }

  return { tipo: "sin_intencion" };
}

interface ClaudeToolInput {
  tipo?: string;
  cantidad?: number;
  porcentaje?: number;
  diasReagendar?: number;
  fechaReagendarIso?: string;
  motivoReagendar?: string;
  metodoSugerido?: string;
  respuesta?: string;
}

/** Interpreta el mensaje del deudor con Claude (tool calling estricto) o fallback determinista. */
export async function interpretarMensaje(
  mensaje: string,
  ctx: InterpretacionContexto,
  politica: PoliticaCobranza = POLITICA_DEFAULT,
): Promise<InterpretacionResultado> {
  const apiKey = serverEnv.anthropicKey;
  if (!apiKey) {
    return { intencion: parseDeterminista(mensaje), motor: "determinista" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const systemPrompt = [
      "Eres el Cerebro de Cobranza de Saldado para una PyME mexicana. Respondes en español mexicano cordial, directo y breve (máximo 2 oraciones).",
      "Reglas estrictas de política del negocio:",
      `- Pago total hoy: 100% ($${ctx.montoMxn.toFixed(2)} MXN).`,
      `- Pronto pago hoy: máximo ${Math.round(politica.maxDescuentoProntoPago * 100)}% de descuento si liquida hoy en una sola exhibición.`,
      politica.maxParcialidades > 1
        ? `- Parcialidades: máximo ${politica.maxParcialidades} pagos ${etiquetaFrecuencia(politica.diasEntrePagos)} y primer pago mínimo de ${Math.round(politica.minPrimerPago * 100)}% del adeudo.`
        : "- Parcialidades: deshabilitadas por política; requiere pago en una sola exhibición.",
      "- Reagendamiento: si el cliente dice que hoy no tiene dinero o pide que le llamen/escriban en otra fecha o en X días (ej. 'llámame en 15 días'), elige tipo='reagendar' con diasReagendar (entero de días) o fechaReagendarIso.",
      "- Confirmación de pago: si el cliente afirma que YA PAGÓ, YA DEPOSITÓ o YA TRANSFIRIÓ (el pago ya ocurrió, no está proponiendo uno nuevo), elige tipo='confirma_pago' y NUNCA le repitas la oferta de pago — el sistema verificará el pago real contra el banco automáticamente.",
      "Evalúa el mensaje del cliente y llama OBLIGATORIAMENTE a `proponer_acuerdo_codi`.",
    ].join("\n");

    const safeMensaje = sanearParaPrompt(mensaje, 480);
    const safeCliente = sanearParaPrompt(ctx.clienteNombre, 100);
    const safeConcepto = sanearParaPrompt(ctx.concepto, 120);
    const userPrompt = `Cliente: ${safeCliente}. Concepto: ${safeConcepto}. Adeudo actual: $${ctx.montoMxn.toFixed(2)} MXN. Mensaje del cliente: "${safeMensaje}"`;

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: serverEnv.anthropicModel,
        max_tokens: 300,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        tools: [
          {
            name: "proponer_acuerdo_codi",
            description:
              "Clasifica la intención del cliente y propone el acuerdo de pago CoDi o reagendamiento dentro de la política del negocio.",
            input_schema: {
              type: "object",
              properties: {
                tipo: {
                  type: "string",
                  enum: ["pagar_total", "parcialidades", "pronto_pago", "pide_descuento", "reagendar", "confirma_pago", "sin_intencion"],
                },
                cantidad: {
                  type: "integer",
                  minimum: 2,
                  maximum: Math.max(2, politica.maxParcialidades),
                  description: "Número de parcialidades si tipo === 'parcialidades'.",
                },
                porcentaje: {
                  type: "number",
                  minimum: 0,
                  maximum: 0.5,
                  description: "Descuento solicitado entre 0 y 0.5 si tipo === 'pide_descuento'.",
                },
                diasReagendar: {
                  type: "integer",
                  minimum: 1,
                  maximum: 90,
                  description: "Días para volver a contactar si tipo === 'reagendar' (ej. 15 para 'en 15 días').",
                },
                fechaReagendarIso: {
                  type: "string",
                  description: "Fecha exacta YYYY-MM-DD si el cliente dio día específico.",
                },
                motivoReagendar: {
                  type: "string",
                  description: "Motivo breve del reagendamiento.",
                },
                metodoSugerido: {
                  type: "string",
                  enum: ["qr", "push", "enlace"],
                  description: "Canal CoDi preferido si el cliente lo mencionó.",
                },
                respuesta: {
                  type: "string",
                  description: "Mensaje breve y claro para responderle al cliente en español de México.",
                },
              },
              required: ["tipo", "respuesta"],
            },
          },
        ],
        tool_choice: { type: "tool", name: "proponer_acuerdo_codi" },
      }),
    });

    if (!res.ok) {
      return { intencion: parseDeterminista(mensaje), motor: "determinista" };
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; name?: string; input?: ClaudeToolInput }>;
    };
    const toolBlock = data.content?.find(
      (c) => c.type === "tool_use" && c.name === "proponer_acuerdo_codi",
    );
    const parsed = toolBlock?.input;
    if (!parsed) {
      return { intencion: parseDeterminista(mensaje), motor: "determinista" };
    }

    let intencion: IntencionDeudor;
    switch (parsed.tipo) {
      case "pagar_total":
        intencion = { tipo: "pagar_total" };
        break;
      case "parcialidades":
        intencion = {
          tipo: "parcialidades",
          ...(typeof parsed.cantidad === "number" && parsed.cantidad >= 2
            ? { cantidad: Math.floor(parsed.cantidad) }
            : {}),
        };
        break;
      case "pronto_pago":
        intencion = { tipo: "pronto_pago" };
        break;
      case "pide_descuento":
        intencion = {
          tipo: "pide_descuento",
          ...(typeof parsed.porcentaje === "number" && parsed.porcentaje > 0 && parsed.porcentaje <= 0.5
            ? { porcentaje: parsed.porcentaje }
            : {}),
        };
        break;
      case "reagendar":
        intencion = {
          tipo: "reagendar",
          ...(typeof parsed.diasReagendar === "number" && parsed.diasReagendar >= 1
            ? { dias: Math.round(parsed.diasReagendar) }
            : {}),
          ...(typeof parsed.fechaReagendarIso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.fechaReagendarIso)
            ? { fechaIso: parsed.fechaReagendarIso }
            : {}),
          motivo:
            typeof parsed.motivoReagendar === "string" && parsed.motivoReagendar.trim()
              ? parsed.motivoReagendar.trim().slice(0, 140)
              : mensaje.trim().slice(0, 140),
        };
        break;
      case "confirma_pago":
        intencion = { tipo: "confirma_pago" };
        break;
      default:
        intencion = parseDeterminista(mensaje);
    }

    const metodoSugerido =
      parsed.metodoSugerido === "push"
        ? "pn"
        : parsed.metodoSugerido === "enlace"
          ? "enlace"
          : parsed.metodoSugerido === "qr"
            ? "qr"
            : undefined;

    return {
      intencion,
      mensajeConversacional: typeof parsed.respuesta === "string" ? parsed.respuesta : undefined,
      metodoSugerido,
      motor: "anthropic",
    };
  } catch {
    return { intencion: parseDeterminista(mensaje), motor: "determinista" };
  } finally {
    clearTimeout(timeout);
  }
}
