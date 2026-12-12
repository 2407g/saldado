/**
 * Pasos para conectar el servidor MCP público de Saldado desde las IA más
 * usadas. Solo describe lo que cada herramienta ofrece hoy según su propia
 * documentación (revisada el 12-dic-2026):
 *
 * - Claude:  https://claude.com/docs/connectors/custom/add-unlisted
 * - ChatGPT: https://developers.openai.com/api/docs/guides/developer-mode
 * - Gemini:  https://support.google.com/gemini/answer/17209137
 * - Grok:    https://docs.grok.com/grok/connectors
 *
 * Ninguna de las cuatro acepta hoy un enlace que agregue el servidor por sí
 * solo, así que el botón "abrir" copia la URL y abre la pantalla exacta donde
 * se pega. Las terminales (Claude Code, Gemini CLI) sí lo agregan con una línea.
 */

export type ClienteIaId = "claude" | "chatgpt" | "gemini" | "grok" | "terminal";

export interface ClienteIa {
  id: ClienteIaId;
  nombre: string;
  /** Pantalla donde se pega la URL (nula en la pestaña de terminal). */
  abrirUrl: string | null;
  pasos: string[];
  /** Límite real que conviene saber antes de intentarlo. */
  nota?: string;
}

export const CLIENTES_IA: ClienteIa[] = [
  {
    id: "claude",
    nombre: "Claude",
    abrirUrl: "https://claude.ai/customize/connectors",
    pasos: [
      "Toca el botón de abajo: copia el enlace y abre Conectores en Claude.",
      "Elige «Agregar conector personalizado» (Add custom connector).",
      "Pega el enlace. Si pregunta cómo iniciar sesión, elige «Sin inicio de sesión».",
      "Toca «Agregar» y, en un chat, actívalo en + → Conectores.",
    ],
    nota: "Funciona en el plan gratis (1 conector propio) y en los de pago.",
  },
  {
    id: "chatgpt",
    nombre: "ChatGPT",
    abrirUrl: "https://chatgpt.com/plugins",
    pasos: [
      "Toca el botón de abajo: copia el enlace y abre ChatGPT.",
      "Toca + y elige «Add custom MCP server».",
      "Ponle de nombre Saldado y pega el enlace en Server URL.",
      "En autenticación elige «No authentication», acepta el aviso, toca «Create as a plugin» e instálalo.",
    ],
    nota: "Solo desde chatgpt.com en la computadora; tu cuenta o espacio de trabajo debe permitir servidores propios.",
  },
  {
    id: "gemini",
    nombre: "Gemini",
    abrirUrl: "https://gemini.google.com/apps",
    pasos: [
      "Toca el botón de abajo: copia el enlace y abre Apps conectadas en Gemini.",
      "En «Custom apps» toca «Add a custom app».",
      "Pega el enlace, toca «Next» y sigue los pasos.",
      "En el chat escribe @ y elige Saldado.",
    ],
    nota: "Google lo ofrece por ahora solo en EE. UU., en inglés y con cuenta personal. Si no te aparece, usa Gemini CLI en Terminal.",
  },
  {
    id: "grok",
    nombre: "Grok",
    abrirUrl: "https://grok.com/connectors",
    pasos: [
      "Toca el botón de abajo: copia el enlace y abre Conectores en Grok.",
      "Toca «New Connector» y elige «Custom».",
      "Pega el enlace y confirma.",
    ],
    nota: "En Grok Business o Enterprise, un administrador debe agregarlo primero.",
  },
  {
    id: "terminal",
    nombre: "Terminal",
    abrirUrl: null,
    pasos: ["Copia la línea de tu herramienta y pégala en la terminal."],
  },
];

/** Comandos de una línea para las herramientas de terminal. */
export function comandosTerminal(url: string): { nombre: string; comando: string }[] {
  return [
    { nombre: "Claude Code", comando: `claude mcp add --transport http saldado ${url}` },
    { nombre: "Gemini CLI", comando: `gemini mcp add --transport http saldado ${url}` },
  ];
}
