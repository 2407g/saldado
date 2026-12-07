/**
 * Cerebro de Cobranza — intérprete conversacional con respaldo determinista.
 *
 * Si existe `ANTHROPIC_API_KEY`, consulta a Claude para interpretar lenguaje
 * natural en español mexicano; si la llave falta o la llamada falla, cae de
 * inmediato al motor determinista en español para garantizar 100% de disponibilidad.
 */
import { serverEnv } from "@/lib/env";
import type { IntencionDeudor } from "./policy";

export interface InterpretacionContexto {
  clienteNombre: string;
  concepto: string;
  montoMxn: number;
}

export interface InterpretacionResultado {
  intencion: IntencionDeudor;
  mensajeConversacional?: string;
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

/** Intérprete determinista en español (siempre disponible, cero dependencias). */
export function parseDeterminista(mensaje: string): IntencionDeudor {
  const norm = normalizar(mensaje);
  if (!norm) return { tipo: "sin_intencion" };

  if (/(parcialidad|pagos?|abonos?|plazos?|quincena|mitad|partes?|divid|diferir|meses)/.test(norm)) {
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

  if (/(pronto pago|pago hoy|liquido hoy|ahorita|de una vez|hoy mismo)/.test(norm)) {
    return { tipo: "pronto_pago" };
  }

  if (/(total|todo|completo|manda|envia|genera|qr|enlace|link|acepto|va\b|si\b|listo|pagar ya|cobrame)/.test(norm)) {
    return { tipo: "pagar_total" };
  }

  return { tipo: "sin_intencion" };
}

/** Interpreta el mensaje del deudor usando Claude si está disponible o el parser determinista. */
export async function interpretarMensaje(
  mensaje: string,
  ctx: InterpretacionContexto,
): Promise<InterpretacionResultado> {
  const apiKey = serverEnv.anthropicKey;
  if (!apiKey) {
    return { intencion: parseDeterminista(mensaje), motor: "determinista" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const systemPrompt = [
      "Eres el Cerebro de Cobranza de Saldado para una PyME mexicana.",
      "Clasifica la intención del cliente en JSON estricto sin markdown:",
      '{"tipo":"pagar_total"|"parcialidades"|"pronto_pago"|"pide_descuento"|"sin_intencion","cantidad"?:number,"porcentaje"?:number,"respuesta":string}',
      "porcentaje debe estar entre 0 y 1 (ej. 0.1 para 10%). respuesta debe ser breve, amable y en español de México.",
    ].join(" ");

    const userPrompt = `Cliente: ${ctx.clienteNombre}. Concepto: ${ctx.concepto}. Adeudo: $${ctx.montoMxn.toFixed(2)} MXN. Mensaje del cliente: "${mensaje}"`;

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-3-5-haiku-latest",
        max_tokens: 220,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });

    if (!res.ok) {
      return { intencion: parseDeterminista(mensaje), motor: "determinista" };
    }

    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = data.content?.find((c) => c.type === "text")?.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { intencion: parseDeterminista(mensaje), motor: "determinista" };
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      tipo?: string;
      cantidad?: number;
      porcentaje?: number;
      respuesta?: string;
    };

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
          ...(typeof parsed.porcentaje === "number" && parsed.porcentaje > 0 && parsed.porcentaje <= 1
            ? { porcentaje: parsed.porcentaje }
            : {}),
        };
        break;
      default:
        intencion = parseDeterminista(mensaje);
    }

    return {
      intencion,
      mensajeConversacional: typeof parsed.respuesta === "string" ? parsed.respuesta : undefined,
      motor: "anthropic",
    };
  } catch {
    return { intencion: parseDeterminista(mensaje), motor: "determinista" };
  } finally {
    clearTimeout(timeout);
  }
}
