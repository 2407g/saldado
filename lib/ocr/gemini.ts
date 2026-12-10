/**
 * Segunda pasada OCR con Gemini (Generative Language API).
 *
 * Por qué existe: Claude en Saldado deja el total vacío y la fecha invertida
 * en el ticket CLIKSTORE, mientras que Gemini, sobre la MISMA imagen, leyó
 * bien negocio, RFC, fecha 04/02/2025, total $4,398.65 y total en letra.
 * El folio falla igual en ambos modelos (004I01CA1872 vs 0041BC1A1872), así
 * que Gemini NUNCA decide el folio: el folio siempre queda en revisión
 * manual, lo lea quien lo lea.
 *
 * Configuración (Vercel > Settings > Environment Variables):
 *   GEMINI_API_KEY=<clave de Google AI Studio / Gemini API>
 * Alias aceptado: GOOGLE_API_KEY. Sin clave, Gemini simplemente no corre y
 * el flujo sigue igual solo con Claude, sin fallar.
 */
import { clampPct, roundMoney, sanitizeAlphanumericRef, sanitizeFechaIso, sanitizeText } from "./ticket-helpers";

const GEMINI_TIMEOUT_MS = 18_000;

const GEMINI_PROMPT = `Eres un auditor OCR de tickets mexicanos. Extrae SOLO lo que se ve en la imagen, sin inventar ni corregir.

Reglas:
1. negocio: razón social exacta del encabezado, o "" si no se lee.
2. rfc: RFC del emisor en mayúsculas, o "" si no aparece.
3. fecha: la fecha impresa, devuelta en ISO YYYY-MM-DD. OJO: este ticket imprime MES/DIA/ANO (MM/DD/YYYY), asi que "04/02/2025" es 2 de abril de 2025 -> "2025-04-02". NO la devuelvas como 2025-02-04.
4. numero_ticket: folio leido caracter por caracter, sin omitir letras entre digitos, sin confundir 0 con O, 1 con I, 8 con B. Si no se lee, "".
5. total: el TOTAL FINAL a pagar impreso, nunca subtotal + IVA, nunca EFECTIVO ni CAMBIO. Si no se lee, 0.
6. total_en_letra: el importe en palabras tal como esta impreso ("Cuatro Mil Trescientos Noventa Y Ocho Pesos 65/100"), o "".
7. confianza_monto y confianza_referencia: enteros 0-100 segun tu certeza visual real. Si dudas, pon 50 o menos.

Devuelve SOLO el JSON pedido, sin texto fuera de el.`;

export interface GeminiTicketInput {
  es_ticket_valido?: boolean;
  negocio?: string;
  rfc?: string;
  fecha?: string;
  numero_ticket?: string;
  total?: number;
  total_en_letra?: string;
  confianza_monto?: number;
  confianza_referencia?: number;
}

export interface GeminiTicketResult {
  negocio: string;
  rfc: string;
  fecha: string;
  numeroTicket: string;
  total: number;
  totalEnLetra: string;
  confianzaMonto: number;
  confianzaReferencia: number;
}

const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];

/** Lee un ticket con Gemini. Devuelve ok:false (nunca lanza) si no hay clave, si el modelo no existe o si la respuesta no es JSON válido. */
export async function extractTicketFieldsWithGemini(params: {
  apiKey: string;
  mediaType: string;
  base64Data: string;
}): Promise<
  | { ok: true; input: GeminiTicketResult; model: string }
  | { ok: false; status: number; detail: string }
> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    let lastErr: { status: number; detail: string } = { status: 502, detail: "Sin respuesta de Gemini." };
    for (const model of GEMINI_MODELS) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { inline_data: { mime_type: params.mediaType, data: params.base64Data } },
                  { text: GEMINI_PROMPT },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 600,
              responseMimeType: "application/json",
              responseSchema: {
                type: "OBJECT",
                properties: {
                  es_ticket_valido: { type: "BOOLEAN" },
                  negocio: { type: "STRING" },
                  rfc: { type: "STRING" },
                  fecha: { type: "STRING" },
                  numero_ticket: { type: "STRING" },
                  total: { type: "NUMBER" },
                  total_en_letra: { type: "STRING" },
                  confianza_monto: { type: "INTEGER" },
                  confianza_referencia: { type: "INTEGER" },
                },
                required: ["negocio", "fecha", "numero_ticket", "total"],
              },
            },
          }),
        });
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        return { ok: false, status: isAbort ? 504 : 502, detail: isAbort ? "Tiempo de espera agotado (Gemini)." : err instanceof Error ? err.message : "Error de red (Gemini)." };
      }
      if (!res.ok) {
        const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? `Gemini HTTP ${res.status}`;
        lastErr = { status: res.status, detail };
        if (res.status === 404 || res.status === 400) continue; // modelo no disponible: probar el siguiente
        return { ok: false, status: res.status, detail };
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      let raw: GeminiTicketInput;
      try {
        raw = JSON.parse(text) as GeminiTicketInput;
      } catch {
        return { ok: false, status: 502, detail: "Gemini no devolvió JSON válido." };
      }
      if (raw.es_ticket_valido === false) {
        return { ok: false, status: 422, detail: "Gemini: no es un ticket legible." };
      }
      return {
        ok: true,
        model,
        input: {
          negocio: sanitizeText(raw.negocio, 110),
          rfc: sanitizeText(raw.rfc, 20).toUpperCase(),
          fecha: sanitizeFechaIso(raw.fecha),
          numeroTicket: sanitizeAlphanumericRef(raw.numero_ticket),
          total: roundMoney(raw.total),
          totalEnLetra: sanitizeText(raw.total_en_letra, 200),
          confianzaMonto: clampPct(raw.confianza_monto, 0),
          confianzaReferencia: clampPct(raw.confianza_referencia, 0),
        },
      };
    }
    return { ok: false, status: lastErr.status, detail: lastErr.detail };
  } finally {
    clearTimeout(timer);
  }
}
