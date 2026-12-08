/**
 * Extractor OCR forense de 2 pasadas con Claude Vision (`temperature: 0` + tool_use estricto).
 *
 * Módulo reciclado y adaptado del monorepo propio `finanzas-tech`:
 *   1. `aurbit-ads/app/api/inventario/extract-factura/route.ts` — patrón Claude Vision
 *      con imagen base64, `temperature: 0`, regla forense estricta (jamás inventar datos).
 *   2. `Tlv-driver/aurbit-dispatch/src/app/api/fleet/ocr-ticket/route.ts` — esquema tipado MX
 *      con score de confianza.
 *
 * Mejoras de fidelidad (2 pasadas + validación matemática):
 *   - Pasada 1: `tool_use` forzado (`extraer_ticket_estructurado`) extrae negocio, RFC,
 *     fecha YYYY-MM-DD (respetando formato mexicano DD/MM/YYYY), numero_ticket carácter
 *     por carácter, concepto, subtotal, iva, descuento, total, celular ("" si no hay)
 *     y confianza individual para monto y referencia.
 *   - Validación matemática: `calculado = Number((subtotal + iva - descuento).toFixed(2))`.
 *   - Pasada 2 automática: si `|calculado - total| > 0.01` (cuando desglosa impuestos) o si
 *     `confianza_campos.referencia < 95`, ejecuta una segunda llamada quirúrgica enfocada
 *     únicamente en re-leer TOTAL y folio/número de ticket carácter por carácter.
 */
import { serverEnv } from "@/lib/env";

const MAX_BASE64_CHARS = 8_000_000;
const ALLOWED_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const OCR_TIMEOUT_MS = 22_000;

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

const PASS1_PROMPT = `Eres un auditor OCR forense de tickets, notas de remisión, comandas y facturas (CFDI / IVA).
Extrae los datos visibles llamando OBLIGATORIAMENTE a \`extraer_ticket_estructurado\`.

REGLAS ESTRICTAS DE TRANSCRIPCIÓN (0 ALUCINACIONES):
1. \`negocio\`: Razón social o nombre comercial EXACTO carácter por carácter como aparece impreso en el encabezado (respeta exactamente abreviaturas y puntuación impresa, p. ej. si dice "S.A DE C.V." sin punto tras "S.A", NO le agregues punto ni cambies letras). Si la imagen muestra claramente un receptor/cliente distinto en nota de crédito y no hay emisor, usa el nombre principal visible. Si no es legible, pon "".
2. \`rfc\`: RFC o NIF/CIF del emisor impreso exactamente en mayúsculas, o "" si no aparece.
3. \`fecha\`: Fecha normalizada estrictamente a "YYYY-MM-DD".
   ¡ATENCIÓN CRÍTICA!: En tickets y facturas en español (México/España/Latam) las fechas numéricas vienen en formato DÍA/MES/AÑO (\`DD/MM/YYYY\` o \`DD-MM-YY\`). Por ejemplo, "02/04/2025" significa 2 de abril de 2025 -> "2025-04-02" (NUNCA "2025-02-04"). Si no hay fecha legible, pon "".
4. \`numero_ticket\`: Folio, número de ticket, serie+folio o número de orden leído CARÁCTER POR CARÁCTER sin inventar ni confundir \`0\` (cero) con \`O\`, \`1\` con \`I\`/\`l\`, \`8\` con \`B\`, \`5\` con \`S\`, \`2\` con \`Z\`. Incluye solo el código del folio (p. ej. "0041BC1A1872", "4031BEDE", "0001000012"). Si no aparece, pon "".
5. \`concepto\`: Descripción resumida breve en español de los artículos o servicios principales del documento (máx. 95 caracteres).
6. Importes numéricos EXACTOS al centavo (SIN redondear ni inventar decimales):
   - \`desglosa_impuestos\`: \`true\` si el documento imprime explícitamente líneas de Subtotal/Base e IVA/Impuestos o Descuento; \`false\` si solo lista importes sin subtotal/IVA separado.
   - \`subtotal\`: Base imponible o subtotal exacto antes de IVA (si \`desglosa_impuestos\` es \`false\`, usa el mismo valor de \`total\`).
   - \`iva\`: Monto numérico exacto de IVA/impuesto (0 si no desglosa IVA).
   - \`descuento\`: Monto positivo de descuento total (0 si no hay descuento).
   - \`total\`: El \`TOTAL\` FINAL a pagar impreso en el ticket/factura. NO uses "EFECTIVO", "RECIBIDO", "CAMBIO", "PROPINA", "SUBTOTAL" ni puntos de lealtad.
7. \`celular\`: Devuelve "" vacío salvo que aparezca explícitamente un número **celular** (etiquetado como \`Cel\`, \`Celular\`, \`Móvil\`, \`WhatsApp\`) completo de 10 dígitos sin enmascarar. Si solo aparece un \`Tel:\` / \`Ph:\` comercial de sucursal o viene enmascarado (\`****\`), pon "".
8. \`confianza_general\`, \`confianza_monto\`, \`confianza_referencia\`: Enteros de 0 a 100 según nitidez real. SÉ ESTRICTO: si un logotipo, marca de agua, doblez, sombra o desenfoque toca o cruza algún dígito/letra de \`numero_ticket\`, pon \`confianza_referencia\` ESTRICTAMENTE MENOR A 95 (ej. 70-89).
9. Si la imagen está en blanco, borrosa o NO es un ticket/factura/recibo, pon \`es_ticket_valido: false\`, importes en 0 y confianzas en 0.`;

function buildPass2Prompt(pass1Summary: {
  subtotal: number;
  iva: number;
  descuento: number;
  total: number;
  numero_ticket: string;
}): string {
  return `SEGUNDA LECTURA QUIRÚRGICA DE VERIFICACIÓN.
La primera pasada reportó subtotal=${pass1Summary.subtotal}, iva=${pass1Summary.iva}, descuento=${pass1Summary.descuento}, total=${pass1Summary.total}, numero_ticket="${pass1Summary.numero_ticket}".

Tu ÚNICA misión es verificar la imagen con lupa y llamar a \`verificar_total_y_folio\`:
1. Re-lee dígito por dígito la línea de \`SUBTOTAL\` / \`BASE\`, la línea de \`IVA\` / \`IMPUESTO\` (sumando si hay más de un impuesto explícito), la línea de \`DESCUENTO\` (si existe) y la línea del **TOTAL FINAL A PAGAR** (diferenciándolo de EFECTIVO, TARJETA, CAMBIO o PUNTOS). NO promedies ni ajustes dígitos para que "cuadre": reporta exactamente lo que está impreso.
2. Re-lee carácter por carácter el **NÚMERO DE TICKET / FOLIO / ORDEN**, prestando atención extrema a caracteres semi-tapados por logos/marcas de agua y a \`0\` vs \`O\`, \`1\` vs \`I\`, \`8\` vs \`B\`, \`6\` vs \`G\`, \`2\` vs \`Z\`. Ignora prefijos de etiqueta como "Ticket:", "Folio:", "Orden #", "No.".
3. Asigna \`confianza_monto\` (0-100) y \`confianza_referencia\` (0-100) según tu certeza visual real carácter por carácter (si algún carácter está tocado por un logo o doblez, baja \`confianza_referencia\` por debajo de 95).`;
}

function roundMoney(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10_000_000) return 0;
  return Math.round(v * 100) / 100;
}

function clampPct(v: unknown, fallback = 0): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(100, Math.max(0, Math.round(v)));
}

function sanitizeText(v: unknown, maxLen: number): string {
  if (typeof v !== "string") return "";
  const cleaned = v.replace(/\s+/g, " ").trim();
  if (!cleaned || /^(null|n\/a|none)$/i.test(cleaned)) return "";
  return cleaned.slice(0, maxLen);
}

export function sanitizeAlphanumericRef(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^a-zA-Z0-9]/g, "").slice(0, 48);
}

function sanitizeFechaIso(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const t = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    return Number.isFinite(Date.parse(`${t}T12:00:00Z`)) ? t : "";
  }
  const dmy = /^(\d{2})[/.-](\d{2})[/.-](\d{2,4})$/.exec(t);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3].length === 2 ? Number(`20${dmy[3]}`) : Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1990 && year <= 2099) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return "";
}

function sanitizeCelular(raw: unknown): string {
  if (typeof raw !== "string") return "";
  if (/[*xX•]/.test(raw)) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("52")) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith("521")) return digits.slice(3);
  return "";
}

async function callClaudeTool<T>(params: {
  apiKey: string;
  model: string;
  mediaType: string;
  base64Data: string;
  prompt: string;
  toolName: string;
  toolDescription: string;
  inputSchema: Record<string, unknown>;
  maxTokens: number;
}): Promise<{ ok: true; input: T; model: string } | { ok: false; status: number; detail: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "x-api-key": params.apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: params.model,
        max_tokens: params.maxTokens,
        temperature: 0,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: params.mediaType,
                  data: params.base64Data,
                },
              },
              {
                type: "text",
                text: params.prompt,
              },
            ],
          },
        ],
        tools: [
          {
            name: params.toolName,
            description: params.toolDescription,
            input_schema: params.inputSchema,
          },
        ],
        tool_choice: { type: "tool", name: params.toolName },
      }),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return {
        ok: false,
        status: res.status,
        detail: errBody?.error?.message ?? `Anthropic HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      model?: string;
      content?: Array<{ type?: string; name?: string; input?: T }>;
    };
    const toolBlock = data.content?.find((c) => c.type === "tool_use" && c.name === params.toolName);
    if (!toolBlock?.input) {
      return { ok: false, status: 502, detail: "Respuesta sin tool_use estructurado" };
    }
    return { ok: true, input: toolBlock.input, model: data.model ?? params.model };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      detail: isAbort
        ? "Tiempo de espera agotado leyendo el ticket."
        : err instanceof Error
          ? err.message
          : "Error de red",
    };
  } finally {
    clearTimeout(timer);
  }
}

const PASS1_SCHEMA = {
  type: "object",
  properties: {
    es_ticket_valido: { type: "boolean" },
    negocio: { type: "string" },
    rfc: { type: "string" },
    fecha: { type: "string" },
    numero_ticket: { type: "string" },
    concepto: { type: "string" },
    desglosa_impuestos: { type: "boolean" },
    subtotal: { type: "number" },
    iva: { type: "number" },
    descuento: { type: "number" },
    total: { type: "number" },
    celular: { type: "string" },
    confianza_general: { type: "integer", minimum: 0, maximum: 100 },
    confianza_monto: { type: "integer", minimum: 0, maximum: 100 },
    confianza_referencia: { type: "integer", minimum: 0, maximum: 100 },
  },
  required: [
    "es_ticket_valido",
    "negocio",
    "rfc",
    "fecha",
    "numero_ticket",
    "concepto",
    "desglosa_impuestos",
    "subtotal",
    "iva",
    "descuento",
    "total",
    "celular",
    "confianza_general",
    "confianza_monto",
    "confianza_referencia",
  ],
};

const PASS2_SCHEMA = {
  type: "object",
  properties: {
    desglosa_impuestos: { type: "boolean" },
    subtotal: { type: "number" },
    iva: { type: "number" },
    descuento: { type: "number" },
    total: { type: "number" },
    numero_ticket: { type: "string" },
    confianza_monto: { type: "integer", minimum: 0, maximum: 100 },
    confianza_referencia: { type: "integer", minimum: 0, maximum: 100 },
  },
  required: [
    "desglosa_impuestos",
    "subtotal",
    "iva",
    "descuento",
    "total",
    "numero_ticket",
    "confianza_monto",
    "confianza_referencia",
  ],
};

/**
 * Extrae datos estructurados en 2 pasadas con validación aritmética, sin persistir en BD.
 */
export async function extractTicketFieldsFromDataUrl(imageDataUrl: string): Promise<TicketOcrOutcome> {
  if (typeof imageDataUrl !== "string" || !imageDataUrl.trim()) {
    return {
      ok: false,
      status: 400,
      error: "imagen_requerida",
      detail: "Sube una foto o captura de ticket antes de analizar.",
    };
  }

  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    imageDataUrl.trim(),
  );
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

  const head = Buffer.from(base64Data.slice(0, 24), "base64");
  const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isWebp =
    head.length >= 12 &&
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP";
  const validMagic =
    (mediaType === "image/jpeg" && isJpeg) ||
    (mediaType === "image/png" && isPng) ||
    (mediaType === "image/webp" && isWebp);

  if (!validMagic) {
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
  let modelUsed = primaryModel;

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

  modelUsed = pass1.model;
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
      prompt: buildPass2Prompt({
        subtotal,
        iva,
        descuento,
        total,
        numero_ticket: numeroTicket,
      }),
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

      const calc2 = Number((sub2 + iva2 - desc2).toFixed(2));
      const p2MathOk = desglosa2 ? Math.abs(calc2 - tot2) <= 0.01 : true;
      const p1MathOk = !mathMismatch1;

      if (tot2 > 0 && ((p2MathOk && !p1MathOk) || (p2MathOk === p1MathOk && confM2 >= confianzaMonto))) {
        subtotal = desglosa2 || sub2 > 0 ? sub2 : tot2;
        iva = iva2;
        descuento = desc2;
        total = tot2;
        desglosaImpuestos = desglosa2;
        confianzaMonto = confM2;
      }

      if (ref2 && (confR2 >= confianzaReferencia || !numeroTicket)) {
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
  const conceptoFinal = conceptoRaw || (numeroTicket ? `Ticket ${numeroTicket}` : "");

  const datos: TicketOcrDatos = {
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
    confianza_general: confianzaGeneral,
    confianza_campos: {
      monto: confianzaMonto,
      referencia: confianzaReferencia,
    },
    calculado,
    desglosa_impuestos: desglosaImpuestos,
    alerta_matematica: alertaMatematica,
    alerta_referencia: alertaReferencia,
    segunda_pasada: segundaPasada,
  };

  return {
    ok: true,
    modelo: modelUsed,
    datos,
    campos: {
      nombre: negocio || null,
      montoPesos: total >= 0.01 ? total : null,
      fecha: fecha || null,
      referencia: numeroTicket || null,
      concepto: conceptoFinal || null,
      celular,
      rfc,
      confianza: Math.round((confianzaGeneral / 100) * 100) / 100,
    },
  };
}
