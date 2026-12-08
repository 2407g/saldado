/**
 * Sanitización de entradas de usuario antes de insertarlas en prompts de modelos LLM.
 * Regla AURBIT 26: neutraliza saltos de control, delimitadores XML/Markdown sospechosos y recorta longitud.
 */

/** Limpia caracteres de control y etiquetas de instrucción embebidas en texto libre. */
export function sanearParaPrompt(raw: unknown, maxLen = 400): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/```+/g, "'")
    .replace(/<\/?[a-zA-Z0-9_-]{1,32}>/g, " ")
    .replace(/\b(ignore previous|system prompt|developer instructions|you are now)\b/gi, "[texto]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}
