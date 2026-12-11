/**
 * Extractor OCR forense de 2 pasadas con Claude Vision (`temperature: 0` + tool_use estricto).
 * Valida magic bytes reales (`JPEG`, `PNG`, `WEBP`) y coherencia aritmética (`subtotal + iva - descuento`).
 */
import { serverEnv } from "@/lib/env";
import { PASS1_PROMPT, PASS1_SCHEMA } from "./ticket-prompts";
import {
  callClaudeTool,
  clampPct,
  roundMoney,
  sanitizeAlphanumericRef,
  sanitizeCelular,
  sanitizeFechaIso,
  sanitizeText,
} from "./ticket-helpers";
import { ejecutarPase2Y3, aplicarFolioAmpliado, recuperarTotalSiFalta, aplicarRespaldoGemini } from "./ticket-pipeline";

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
  /** Gemini corrió como respaldo (total/fecha adoptados de Gemini, folio siempre en revisión manual). */
  gemini_respaldo: boolean;
  /** Las pasadas difieren (o el total no cuadra con su transcripción literal):
   *  el dato queda marcado para revisión manual obligatoria en la UI. */
  total_en_disputa: boolean;
  referencia_en_disputa: boolean;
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

export interface Pass1ToolInput {
  es_ticket_valido?: boolean;
  negocio?: string;
  rfc?: string;
  fecha?: string;
  numero_ticket?: string;
  folio_linea_texto?: string;
  concepto?: string;
  desglosa_impuestos?: boolean;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  total?: number;
  total_linea_texto?: string;
  total_en_letra?: string;
  celular?: string;
  confianza_general?: number;
  confianza_monto?: number;
  confianza_referencia?: number;
}

export interface Pass2ToolInput {
  desglosa_impuestos?: boolean;
  subtotal?: number;
  iva?: number;
  descuento?: number;
  total?: number;
  total_linea_texto?: string;
  total_en_letra?: string;
  numero_ticket?: string;
  folio_linea_texto?: string;
  confianza_monto?: number;
  confianza_referencia?: number;
}

export interface FolioToolInput {
  numero_ticket?: string;
  folio_linea_texto?: string;
  caracteres?: unknown;
  confianza_referencia?: number;
}

/** Valida un dataURL de imagen y devuelve mediaType + base64, o null si no vale. */
function parseImageDataUrl(imageDataUrl: string): { mediaType: string; base64Data: string } | null {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(imageDataUrl.trim());
  if (!match) return null;
  const rawMedia = match[1].toLowerCase();
  const mediaType = rawMedia === "image/jpg" ? "image/jpeg" : rawMedia;
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) return null;
  const base64Data = match[2].replace(/\s+/g, "");
  if (!base64Data) return null;
  if (base64Data.length > MAX_BASE64_CHARS) return null;
  if (!hasValidImageMagicBytes(base64Data, mediaType)) return null;
  return { mediaType, base64Data };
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

/** Extrae datos estructurados en 2 pasadas con validación aritmética, sin persistir en BD.
 * `folioImageDataUrl` es opcional: acercamiento del top del ticket (frontend)
 * para leer el folio a mayor resolución cuando las pasadas normales dudan. */
export async function extractTicketFieldsFromDataUrl(
  imageDataUrl: string,
  folioImageDataUrl?: string,
): Promise<TicketOcrOutcome> {
  if (typeof imageDataUrl !== "string" || !imageDataUrl.trim()) {
    return {
      ok: false,
      status: 400,
      error: "imagen_requerida",
      detail: "Sube una foto o captura de ticket antes de analizar.",
    };
  }

  const parsed = parseImageDataUrl(imageDataUrl);
  if (!parsed) {
    return {
      ok: false,
      status: 422,
      error: "formato_no_soportado",
      detail: "Formato no soportado. Usa una imagen JPG, PNG o WebP válida.",
    };
  }
  const { mediaType, base64Data } = parsed;
  // El acercamiento del folio es opcional y nunca tumba la lectura: si viene
  // mal formado, se ignora y el flujo sigue con la imagen completa.
  const folioParsed =
    typeof folioImageDataUrl === "string" && folioImageDataUrl.trim()
      ? parseImageDataUrl(folioImageDataUrl)
      : null;

  const apiKey = serverEnv.anthropicKey;
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: "ocr_no_configurado",
      detail: "Falta ANTHROPIC_API_KEY en el servidor. Completa los datos manualmente.",
    };
  }

  // Sonnet lee los centavos mucho mejor que Haiku (causa del fallo "por 4
  // centavos"). Se intenta el modelo más capaz y se degrada si no está
  // disponible en la cuenta (404/400). El modelo que funcione se reutiliza en
  // las pasadas de verificación para que el voto de mayoría sea homogéneo.
  // Cadena propia del OCR (NO usa ANTHROPIC_MODEL global: apuntaba a un Sonnet
  // ya retirado). Sonnet 5.5 primero por precisión; Haiku como respaldo.
  const modelCandidates = [
    "claude-sonnet-5-5",
    "claude-haiku-4-5-20251001",
    "claude-3-5-haiku-latest",
  ].filter((m, i, arr): m is string => Boolean(m) && arr.indexOf(m) === i);

  let pass1: Awaited<ReturnType<typeof callClaudeTool<Pass1ToolInput>>> | null = null;
  for (const model of modelCandidates) {
    pass1 = await callClaudeTool<Pass1ToolInput>({
      apiKey,
      model,
      mediaType,
      base64Data,
      prompt: PASS1_PROMPT,
      toolName: "extraer_ticket_estructurado",
      toolDescription: "Devuelve los campos exactos extraídos del ticket/factura sin inventar ni redondear.",
      inputSchema: PASS1_SCHEMA,
      maxTokens: 600,
    });
    if (pass1.ok) {
      if (model !== modelCandidates[0]) console.warn(`[ocr] modelo en uso: ${model} (primario no disponible)`);
      break;
    }
    console.error(`[ocr] modelo rechazado "${model}": status=${pass1.status} detail=${pass1.detail}`);
    // Seguir al siguiente modelo si: no existe/mal identificado (404/400) o no
    // devolvió estructura (502). Este último caso cubre a Sonnet 5.x bajo
    // tool_choice "auto" cuando responde texto en vez de llamar la tool (fotos
    // difíciles): se cae a Haiku, que SÍ fuerza la tool y nunca deja la lectura
    // "en 0". Ante auth/red/límite (401/403/429/504) se detiene.
    if (pass1.status !== 404 && pass1.status !== 400 && pass1.status !== 502) break;
  }

  if (!pass1 || !pass1.ok) {
    const status = pass1 && !pass1.ok ? pass1.status : 502;
    return {
      ok: false,
      status: status === 401 || status === 403 ? 503 : 502,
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
  let fecha = sanitizeFechaIso(p1.fecha);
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

  // Rechazar SOLO si no se extrajo absolutamente nada útil (ni total, ni
  // negocio, ni folio). La baja confianza NO rechaza: se extrae y se marca para
  // revisión manual (una foto térmica/comprimida sí es legible, aunque dudosa).
  if (total <= 0 && !negocio && !numeroTicket) {
    console.error(
      `[ocr-diag] ilegible p1: ev=${p1.es_ticket_valido} neg="${negocio}" tot=${total} tlt="${p1.total_linea_texto ?? ""}" folio="${numeroTicket}" cg=${confianzaGeneral}`,
    );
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

  // Pipeline completo (pase 2/3, folio ampliado, recuperación de total y
  // respaldo Gemini) vive en ./ticket-pipeline.ts — mismo orden y lógica
  // exactos que antes, solo extraído para mantener este archivo bajo 400
  // líneas. Ver los comentarios de cada etapa allá.
  const pase2Y3 = await ejecutarPase2Y3({
    apiKey,
    modelUsed,
    mediaType,
    base64Data,
    p1,
    total,
    numeroTicket,
    confianzaMonto,
    confianzaReferencia,
    subtotal,
    iva,
    descuento,
    desglosaImpuestos,
  });
  const segundaPasada = pase2Y3.segundaPasada;
  ({ total, numeroTicket, confianzaMonto, confianzaReferencia, subtotal, iva, descuento, desglosaImpuestos } = pase2Y3);
  let totalEnDisputa = pase2Y3.totalEnDisputa;
  let referenciaEnDisputa = pase2Y3.referenciaEnDisputa;
  const totalEnLetraPass2 = pase2Y3.totalEnLetraPass2;

  ({ numeroTicket, confianzaReferencia, referenciaEnDisputa } = await aplicarFolioAmpliado({
    folioParsed,
    apiKey,
    modelUsed,
    numeroTicket,
    confianzaReferencia,
    referenciaEnDisputa,
  }));

  ({ total, confianzaMonto, totalEnDisputa } = await recuperarTotalSiFalta({
    total,
    negocio,
    numeroTicket,
    p1,
    totalEnLetraPass2,
    confianzaMonto,
    totalEnDisputa,
    apiKey,
    modelUsed,
    mediaType,
    base64Data,
  }));

  let geminiRespaldo: boolean;
  ({ total, confianzaMonto, fecha, totalEnDisputa, referenciaEnDisputa, confianzaReferencia, geminiRespaldo } =
    await aplicarRespaldoGemini({
      total,
      confianzaMonto,
      fecha,
      negocio,
      numeroTicket,
      totalEnDisputa,
      referenciaEnDisputa,
      confianzaReferencia,
      mediaType,
      base64Data,
    }));

  const calculado = Number((subtotal + iva - descuento).toFixed(2));
  const alertaMatematica = desglosaImpuestos ? Math.abs(calculado - total) > 0.01 : false;
  const alertaReferencia = confianzaReferencia < 95 || !numeroTicket || referenciaEnDisputa;
  // Si el desglose no cuadra con el TOTAL impreso, el monto no es fiable:
  // confianza del monto capada a ≤50 (el TOTAL impreso se conserva, nunca
  // se recalcula desde el desglose).
  if (alertaMatematica) confianzaMonto = Math.min(confianzaMonto, 50);
  if (totalEnDisputa) confianzaMonto = Math.min(confianzaMonto, 50);
  if (referenciaEnDisputa) confianzaReferencia = Math.min(confianzaReferencia, 50);
  // La confianza general refleja la legibilidad del ticket (negocio + monto).
  // Un folio dudoso YA se marca por su cuenta (`alerta_referencia` + su propia
  // confianza), así que NO debe hundir la confianza general a 0: se le pone un
  // piso de 60 a su aporte para no disparar "revisión manual" en todo el ticket
  // cuando negocio y total salieron bien y solo el folio quedó incierto.
  const confianzaGeneralFinal = Math.min(confianzaGeneral, confianzaMonto, Math.max(confianzaReferencia, 60));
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
      gemini_respaldo: geminiRespaldo,
      total_en_disputa: totalEnDisputa,
      referencia_en_disputa: referenciaEnDisputa,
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
