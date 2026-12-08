/**
 * Extractor OCR forense de 2 pasadas con Claude Vision (`temperature: 0` + tool_use estricto).
 * Valida magic bytes reales (`JPEG`, `PNG`, `WEBP`) y coherencia aritmética (`subtotal + iva - descuento`).
 */
import { serverEnv } from "@/lib/env";
import { PASS1_PROMPT, PASS1_SCHEMA, PASS2_SCHEMA, buildPass2Prompt } from "./ticket-prompts";
import {
  callClaudeTool,
  clampPct,
  roundMoney,
  sanitizeAlphanumericRef,
  sanitizeCelular,
  sanitizeFechaIso,
  sanitizeText,
} from "./ticket-helpers";

export { sanitizeAlphanumericRef };

const MAX_BASE64_CHARS = 8_000_000;
const ALLOWED_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface TicketOcrConfianzaCampos {
  monto: number;
  referencia: number;
}

export interface TicketOcrDatos {
  negocio: string;
  rfc: string;
  fecha: string;
  numero_ticket: string;
  concepto: string;
  subtotal: number;
  iva: number;
  descuento: number;
  total: number;
  celular: string;
  confianza_general: number;
  confianza_campos: TicketOcrConfianzaCampos;
  calculado: number;
  desglosa_impuestos: boolean;
  alerta_matematica: boolean;
  alerta_referencia: boolean;
  segunda_pasada: boolean;
}

export interface TicketOcrFields {
  nombre: string | null;
  montoPesos: number | null;
  fecha: string | null;
  referencia: string | null;
  concepto: string | null;
  celular: string;
  rfc: string;
  confianza: number;
}

export type TicketOcrOutcome =
  | { ok: true; datos: TicketOcrDatos; campos: TicketOcrFields; modelo: string }
  | { ok: false; status: number; error: string; detail: string };

interface Pass1ToolInput {
  es_ticket_valido?: boolean;
  negocio?: string;
  rfc?: string;
  fecha?: string;
  numero_ticket?: string;
  concepto?: string;
  desglosa_impuestos?: boolean;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  total?: number;
  celular?: string;
  confianza_general?: number;
  confianza_monto?: number;
  confianza_referencia?: number;
}

interface Pass2ToolInput {
  desglosa_impuestos?: boolean;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  total?: number;
  numero_ticket?: string;
  confianza_monto?: number;
  confianza_referencia?: number;
}

function hasValidImageMagicBytes(base64Data: string, mediaType: string): boolean {
  const head = Buffer.from(base64Data.slice(0, 24), "base64");
  const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isWebp =
    head.length >= 12 &&
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP";
  return (
    (mediaType === "image/jpeg" && isJpeg) ||
    (mediaType === "image/png" && isPng) ||
    (mediaType === "image/webp" && isWebp)
  );
}

/** Extrae datos estructurados en 2 pasadas con validación aritmética, sin persistir en BD. */
export async function extractTicketFieldsFromDataUrl(imageDataUrl: string): Promise<TicketOcrOutcome> {
  if (typeof imageDataUrl !== "string" || !imageDataUrl.trim()) {
    return {
      ok: false,
      status: 400,
      error: "imagen_requerida",
      detail: "Sube una foto o captura de ticket antes de analizar.",
    };
  }

  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(imageDataUrl.trim());
  if (!match) {
    return {
      ok: false,
      status: 422,
      error: "formato_no_soportado",
      detail: "Formato no soportado. Usa una imagen JPG, PNG o WebP válida.",
    };
  }

  const rawMedia = match[1].toLowerCase();
  const mediaType = rawMedia === "image/jpg" ? "image/jpeg" : rawMedia;
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) {
    return {
      ok: false,
      status: 422,
      error: "formato_no_soportado",
      detail: "Formato no soportado. Usa JPG, PNG o WebP.",
    };
  }

  const base64Data = match[2].replace(/\s+/g, "");
  if (!base64Data) {
    return {
      ok: false,
      status: 422,
      error: "imagen_vacia",
      detail: "La imagen está vacía. Captura los datos manualmente.",
    };
  }
  if (base64Data.length > MAX_BASE64_CHARS) {
    return {
      ok: false,
      status: 413,
      error: "imagen_muy_grande",
      detail: "Usa una foto menor a 6 MB.",
    };
  }
  if (!hasValidImageMagicBytes(base64Data, mediaType)) {
    return {
      ok: false,
      status: 422,
      error: "archivo_corrupto",
      detail: "El archivo no corresponde a una imagen JPG, PNG o WebP válida.",
    };
  }

  const apiKey = serverEnv.anthropicKey;
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: "ocr_no_configurado",
      detail: "Falta ANTHROPIC_API_KEY en el servidor. Completa los datos manualmente.",
    };
  }

  const primaryModel = "claude-haiku-4-5-20251001";
  let pass1 = await callClaudeTool<Pass1ToolInput>({
    apiKey,
    model: primaryModel,
    mediaType,
    base64Data,
    prompt: PASS1_PROMPT,
    toolName: "extraer_ticket_estructurado",
    toolDescription: "Devuelve los campos exactos extraídos del ticket/factura sin inventar ni redondear.",
    inputSchema: PASS1_SCHEMA,
    maxTokens: 600,
  });

  if (!pass1.ok && pass1.status === 404) {
    const fallbackModel =
      serverEnv.anthropicModel && serverEnv.anthropicModel !== primaryModel
        ? serverEnv.anthropicModel
        : "claude-3-5-haiku-latest";
    pass1 = await callClaudeTool<Pass1ToolInput>({
      apiKey,
      model: fallbackModel,
      mediaType,
      base64Data,
      prompt: PASS1_PROMPT,
      toolName: "extraer_ticket_estructurado",
      toolDescription: "Devuelve los campos exactos extraídos del ticket/factura sin inventar ni redondear.",
      inputSchema: PASS1_SCHEMA,
      maxTokens: 600,
    });
  }

  if (!pass1.ok) {
    return {
      ok: false,
      status: pass1.status === 401 || pass1.status === 403 ? 503 : 502,
      error: "ocr_error",
      detail: "No pudimos leer el ticket en este momento. Captura los datos manualmente.",
    };
  }

  const modelUsed = pass1.model;
  const p1 = pass1.input;

  if (p1.es_ticket_valido === false) {
    return {
      ok: false,
      status: 422,
      error: "ticket_ilegible",
      detail: "No detectamos datos legibles de un ticket o nota en la imagen. Captura la deuda manualmente.",
    };
  }

  const negocio = sanitizeText(p1.negocio, 110);
  const rfc = sanitizeText(p1.rfc, 20).toUpperCase();
  const fecha = sanitizeFechaIso(p1.fecha);
  let numeroTicket = sanitizeAlphanumericRef(p1.numero_ticket);
  let desglosaImpuestos = Boolean(p1.desglosa_impuestos);
  let subtotal = roundMoney(p1.subtotal);
  let iva = roundMoney(p1.iva);
  let descuento = roundMoney(p1.descuento);
  let total = roundMoney(p1.total);
  const celular = sanitizeCelular(p1.celular);
  const conceptoRaw = sanitizeText(p1.concepto, 110);
  const confianzaGeneral = clampPct(p1.confianza_general, 0);
  let confianzaMonto = clampPct(p1.confianza_monto, confianzaGeneral);
  let confianzaReferencia = clampPct(p1.confianza_referencia, numeroTicket ? confianzaGeneral : 0);

  if (confianzaGeneral < 20 || (total <= 0 && !negocio && !numeroTicket)) {
    return {
      ok: false,
      status: 422,
      error: "ticket_ilegible",
      detail: "No detectamos datos legibles de un ticket o nota en la imagen. Captura la deuda manualmente.",
    };
  }

  if (!desglosaImpuestos && subtotal === 0 && total > 0) {
    subtotal = total;
  }

  const calc1 = Number((subtotal + iva - descuento).toFixed(2));
  const mathMismatch1 = desglosaImpuestos ? Math.abs(calc1 - total) > 0.01 : false;
  const needsPass2 = mathMismatch1 || confianzaReferencia < 95 || !numeroTicket;
  let segundaPasada = false;

  if (needsPass2) {
    const pass2 = await callClaudeTool<Pass2ToolInput>({
      apiKey,
      model: modelUsed,
      mediaType,
      base64Data,
      prompt: buildPass2Prompt({ subtotal, iva, descuento, total, numero_ticket: numeroTicket }),
      toolName: "verificar_total_y_folio",
      toolDescription: "Re-lee TOTAL impreso, subtotal/IVA/descuento y número de ticket carácter por carácter.",
      inputSchema: PASS2_SCHEMA,
      maxTokens: 350,
    });

    if (pass2.ok) {
      segundaPasada = true;
      const p2 = pass2.input;
      const sub2 = roundMoney(p2.subtotal);
      const iva2 = roundMoney(p2.iva);
      const desc2 = roundMoney(p2.descuento);
      const tot2 = roundMoney(p2.total);
      const desglosa2 = Boolean(p2.desglosa_impuestos);
      const confM2 = clampPct(p2.confianza_monto, confianzaMonto);
      const confR2 = clampPct(p2.confianza_referencia, confianzaReferencia);
      const ref2 = sanitizeAlphanumericRef(p2.numero_ticket);

      // El TOTAL impreso manda: nunca se deriva de subtotal+IVA. La suma
      // subtotal+IVA solo sirve como ALARMA, nunca como validación: en el
      // ticket CLIKSTORE ambas pasadas leyeron mal subtotal ($3,751.34) e
      // IVA ($666.71) y su suma daba exactamente el total malo ($4,418.05),
      // así que la "validación matemática" pasaba con el total incorrecto.
      // Si las dos pasadas difieren en el total, el monto queda en disputa:
      // se conserva el de mayor confianza y se capa la confianza a ≤50.
      if (tot2 > 0) {
        if (Math.abs(tot2 - total) > 0.01) {
          if (confM2 > confianzaMonto) {
            total = tot2;
            confianzaMonto = confM2;
          }
          confianzaMonto = Math.min(confianzaMonto, 50);
        } else if (confM2 > confianzaMonto) {
          subtotal = desglosa2 || sub2 > 0 ? sub2 : tot2;
          iva = iva2;
          descuento = desc2;
          total = tot2;
          desglosaImpuestos = desglosa2;
          confianzaMonto = confM2;
        }
      }

      if (ref2 && ref2 !== numeroTicket) {
        // Folio en disputa entre pasadas: se conserva el de mayor confianza
        // y se capa la confianza de referencia a ≤50 para obligar revisión.
        if (confR2 > confianzaReferencia) numeroTicket = ref2;
        confianzaReferencia = Math.min(Math.max(confR2, confianzaReferencia), 50);
      } else if (ref2 && confR2 >= confianzaReferencia) {
        numeroTicket = ref2;
        confianzaReferencia = confR2;
      } else if (!ref2 && !numeroTicket) {
        confianzaReferencia = confR2;
      }
    }
  }

  const calculado = Number((subtotal + iva - descuento).toFixed(2));
  const alertaMatematica = desglosaImpuestos ? Math.abs(calculado - total) > 0.01 : false;
  const alertaReferencia = confianzaReferencia < 95 || !numeroTicket;
  // Si el desglose no cuadra con el TOTAL impreso, el monto no es fiable:
  // confianza del monto capada a ≤50 (el TOTAL impreso se conserva, nunca
  // se recalcula desde el desglose).
  if (alertaMatematica) confianzaMonto = Math.min(confianzaMonto, 50);
  // La confianza general nunca puede ser mayor que la del campo con menos
  // confianza: un 92% general con el total mal leído está prohibido.
  const confianzaGeneralFinal = Math.min(confianzaGeneral, confianzaMonto, confianzaReferencia);
  const conceptoFinal = conceptoRaw || (numeroTicket ? `Ticket ${numeroTicket}` : "");

  return {
    ok: true,
    modelo: modelUsed,
    datos: {
      negocio,
      rfc,
      fecha,
      numero_ticket: numeroTicket,
      concepto: conceptoFinal,
      subtotal,
      iva,
      descuento,
      total,
      celular,
      confianza_general: confianzaGeneralFinal,
      confianza_campos: { monto: confianzaMonto, referencia: confianzaReferencia },
      calculado,
      desglosa_impuestos: desglosaImpuestos,
      alerta_matematica: alertaMatematica,
      alerta_referencia: alertaReferencia,
      segunda_pasada: segundaPasada,
    },
    campos: {
      nombre: negocio || null,
      montoPesos: total >= 0.01 ? total : null,
      fecha: fecha || null,
      referencia: numeroTicket || null,
      concepto: conceptoFinal || null,
      celular,
      rfc,
      confianza: Math.round((confianzaGeneralFinal / 100) * 100) / 100,
    },
  };
}
