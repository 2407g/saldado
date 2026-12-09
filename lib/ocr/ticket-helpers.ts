/**
 * Sanitizadores puros y cliente Claude Vision (`tool_use`) para OCR de tickets.
 */

const OCR_TIMEOUT_MS = 18_000;

export function roundMoney(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10_000_000) return 0;
  return Math.round(v * 100) / 100;
}

export function clampPct(v: unknown, fallback = 0): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(100, Math.max(0, Math.round(v)));
}

export function sanitizeText(v: unknown, maxLen: number): string {
  if (typeof v !== "string") return "";
  const cleaned = v.replace(/\s+/g, " ").trim();
  if (!cleaned || /^(null|n\/a|none)$/i.test(cleaned)) return "";
  return cleaned.slice(0, maxLen);
}

export function sanitizeAlphanumericRef(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^a-zA-Z0-9]/g, "").slice(0, 48);
}

export function sanitizeFechaIso(raw: unknown): string {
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

export function sanitizeCelular(raw: unknown): string {
  if (typeof raw !== "string") return "";
  if (/[*xX•]/.test(raw)) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("52")) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith("521")) return digits.slice(3);
  return "";
}

export async function callClaudeTool<T>(params: {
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

  // Claude 5.x deprecó tanto `tool_choice` forzado ("tool"/"any") como
  // `temperature` (ambos devuelven 400). Primer intento al estilo clásico
  // (forzado + temperature 0, que Haiku/3.5 sí admiten); si el modelo se queja
  // de alguno, se reintenta en modo Claude 5: tool_choice "auto" y sin
  // temperature (el prompt ya exige llamar la tool obligatoriamente).
  const buildBody = (opts: { forceTool: boolean; withTemperature: boolean }) => {
    const body: Record<string, unknown> = {
      model: params.model,
      max_tokens: params.maxTokens,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: params.mediaType, data: params.base64Data } },
            { type: "text", text: params.prompt },
          ],
        },
      ],
      tools: [{ name: params.toolName, description: params.toolDescription, input_schema: params.inputSchema }],
      tool_choice: opts.forceTool ? { type: "tool", name: params.toolName } : { type: "auto" },
    };
    if (opts.withTemperature) body.temperature = 0;
    return JSON.stringify(body);
  };

  const callOnce = (opts: { forceTool: boolean; withTemperature: boolean }) =>
    fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: controller.signal,
      headers: { "x-api-key": params.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: buildBody(opts),
    });

  try {
    let res = await callOnce({ forceTool: true, withTemperature: true });

    if (!res.ok) {
      let errBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      const detail = errBody?.error?.message ?? `Anthropic HTTP ${res.status}`;
      // Modelo Claude 5.x: reintentar sin tool_choice forzado y sin temperature.
      if (res.status === 400 && /tool_choice|temperature/i.test(detail)) {
        res = await callOnce({ forceTool: false, withTemperature: false });
        if (!res.ok) {
          errBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          return { ok: false, status: res.status, detail: errBody?.error?.message ?? `Anthropic HTTP ${res.status}` };
        }
      } else {
        return { ok: false, status: res.status, detail };
      }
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
