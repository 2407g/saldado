/**
 * Extractor OCR de tickets, notas de remisión y facturas en español (MXN).
 *
 * Módulo reciclado y adaptado del monorepo propio `finanzas-tech`:
 *   1. `aurbit-ads/app/api/inventario/extract-factura/route.ts` — patrón Claude Vision
 *      con imagen base64, `temperature: 0`, regla forense estricta (nunca inventar;
 *      devolver null si es ilegible) y prellenado sin inserción directa en BD.
 *   2. `Tlv-driver/aurbit-dispatch/src/app/api/fleet/ocr-ticket/route.ts` — esquema tipado
 *      para tickets mexicanos, normalización de montos/fechas YYYY-MM-DD y score `confianza`.
 */
import { serverEnv } from "@/lib/env";

const MAX_BASE64_CHARS = 8_000_000; // ~6 MB binarios
const ALLOWED_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const OCR_TIMEOUT_MS = 18_000;

export interface TicketOcrFields {
  nombre: string | null;
  montoPesos: number | null;
  fecha: string | null;
  referencia: string | null;
  concepto: string | null;
  confianza: number;
}

export type TicketOcrOutcome =
  | { ok: true; campos: TicketOcrFields; modelo: string }
  | { ok: false; status: number; error: string; detail: string };

const TICKET_OCR_PROMPT = `Eres un OCR forense especializado en tickets, notas de remisión, recibos y facturas mexicanas en español.
Analiza la imagen y responde ÚNICAMENTE con un objeto JSON válido (sin markdown, sin texto extra) con exactamente esta estructura:
{
  "nombre": string | null,
  "monto_pesos": number | null,
  "fecha": "YYYY-MM-DD" | null,
  "referencia": string | null,
  "concepto": string | null,
  "confianza": number
}

REGLAS ESTRICTAS (PROHIBIDO INVENTAR DATOS):
1. "nombre": Si aparece un cliente/comprador/receptor explícito (ej. "Cliente: ...", "A nombre de: ..."), extrae ese nombre limpio; si solo aparece el comercio/proveedor emisor, extrae el nombre comercial limpio. Si es ilegible, pon null.
2. "monto_pesos": El TOTAL final a pagar o saldo pendiente en MXN como número decimal positivo (ej. 1485.50), sin símbolo "$" ni comas. Si hay subtotal, IVA y total, usa el TOTAL final (o "Saldo pendiente" si aplica). Si no es legible con certeza, pon null.
3. "fecha": Fecha del documento normalizada a "YYYY-MM-DD". Si no aparece o es ambigua/ilegible, pon null.
4. "referencia": Folio, número de ticket, nota, factura o referencia exacta tal como aparece (ej. "REM-2026-0842", "FAC-4821"). Si no existe, pon null.
5. "concepto": Resumen breve en español (máx. 90 caracteres) de los productos o servicio principal; si hay folio/referencia legible, puedes anteponerlo (ej. "Nota #REM-2026-0842 · Balatas y aceite"). Si no hay detalle legible, pon null.
6. "confianza": Número entre 0 y 1 que refleja qué tan legible es el ticket.
7. Si la imagen está en blanco, borrosa o NO corresponde a un ticket/nota/factura/comprobante legible, devuelve TODOS los campos en null y "confianza": 0.`;

function parseMonto(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0.01 || value > 500_000) return null;
    return Math.round(value * 100) / 100;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[$,\sMXNmxn]/g, "").trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0.01 || parsed > 500_000) return null;
    return Math.round(parsed * 100) / 100;
  }
  return null;
}

function parseFechaIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const ts = Date.parse(`${trimmed}T12:00:00Z`);
  if (!Number.isFinite(ts)) return null;
  return trimmed;
}

function cleanText(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed || /^null$/i.test(trimmed) || /^n\/a$/i.test(trimmed)) return null;
  return trimmed.slice(0, maxLen);
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const stripped = rawText
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function callClaudeVision(params: {
  apiKey: string;
  model: string;
  mediaType: string;
  base64Data: string;
}): Promise<{ ok: true; text: string; model: string } | { ok: false; status: number; detail: string }> {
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
        max_tokens: 450,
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
                text: TICKET_OCR_PROMPT,
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      const msg = errBody?.error?.message ?? `Anthropic HTTP ${res.status}`;
      return { ok: false, status: res.status, detail: msg };
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      model?: string;
    };
    const text = data.content?.find((c) => c.type === "text")?.text ?? "";
    return { ok: true, text, model: data.model ?? params.model };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      detail: isAbort ? "Tiempo de espera agotado leyendo el ticket." : (err instanceof Error ? err.message : "Error de red"),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extrae datos de un ticket/nota/factura en dataURL base64 sin persistir nada en BD.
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
  let vision = await callClaudeVision({
    apiKey,
    model: primaryModel,
    mediaType,
    base64Data,
  });

  if (!vision.ok && vision.status === 404) {
    const fallbackModel =
      serverEnv.anthropicModel && serverEnv.anthropicModel !== primaryModel
        ? serverEnv.anthropicModel
        : "claude-3-5-haiku-latest";
    vision = await callClaudeVision({
      apiKey,
      model: fallbackModel,
      mediaType,
      base64Data,
    });
  }

  if (!vision.ok) {
    return {
      ok: false,
      status: vision.status === 401 || vision.status === 403 ? 503 : 502,
      error: "ocr_error",
      detail: "No pudimos leer el ticket en este momento. Captura los datos manualmente.",
    };
  }

  const parsed = extractJsonObject(vision.text);
  if (!parsed) {
    return {
      ok: false,
      status: 422,
      error: "ticket_ilegible",
      detail: "No detectamos datos legibles de un ticket o nota en la imagen. Captura la deuda manualmente.",
    };
  }

  const rawConf = typeof parsed.confianza === "number" && Number.isFinite(parsed.confianza) ? parsed.confianza : 0;
  const confianza = Math.min(1, Math.max(0, Math.round(rawConf * 100) / 100));

  const nombre = cleanText(parsed.nombre, 100);
  const montoPesos = parseMonto(parsed.monto_pesos);
  const fecha = parseFechaIso(parsed.fecha);
  const referencia = cleanText(parsed.referencia, 48);
  const rawConcepto = cleanText(parsed.concepto, 120);
  const concepto = rawConcepto ?? (referencia ? `Ticket ${referencia}` : null);

  if (confianza < 0.2 || (!nombre && montoPesos === null && !referencia && !concepto)) {
    return {
      ok: false,
      status: 422,
      error: "ticket_ilegible",
      detail: "No detectamos datos legibles de un ticket o nota en la imagen. Captura la deuda manualmente.",
    };
  }

  return {
    ok: true,
    modelo: vision.model,
    campos: {
      nombre,
      montoPesos,
      fecha,
      referencia,
      concepto,
      confianza,
    },
  };
}
