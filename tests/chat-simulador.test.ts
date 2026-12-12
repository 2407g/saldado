/**
 * Tanda 4, bloque A: el simulador de chat del /demo con 3 reagendados seguidos.
 * Revisa (1) que el texto visitante no prometa una cita ni muestre la fecha ISO,
 * (2) que se pinten las 4 burbujas del asistente (saludo + 3 respuestas) y
 * (3) que el CSS impida que se encojan dentro del log con max-height.
 * El alto real (>40 px) se mide además en el navegador sobre la página publicada.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseDeterminista } from "@/lib/cobranza/agent";
import { calcularFechaSeguimiento } from "@/lib/cobranza/seguimientos";
import { textoReagendar } from "@/lib/cobranza/textos-chat";
import SimuladorChatBox from "@/app/demo/_components/SimuladorChatBox";
import type { ChatItem } from "@/app/demo/_components/types";

const MENSAJES = ["llámame el lunes", "mejor el martes", "o el miércoles"];
const FECHA_ISO = /\d{4}-\d{2}-\d{2}/;

function respuestaVisitante(mensaje: string): string {
  const intencion = parseDeterminista(mensaje);
  if (intencion.tipo !== "reagendar") throw new Error(`"${mensaje}" no se leyó como reagendar`);
  expect(intencion.ambiguo).not.toBe(true);
  const seg = calcularFechaSeguimiento({ dias: intencion.dias });
  return textoReagendar(false, seg.fechaTexto);
}

describe("simulador de chat — 3 reagendados seguidos", () => {
  const respuestas = MENSAJES.map(respuestaVisitante);

  it("el texto visitante no dice 'dejamos agendada' ni muestra una fecha AAAA-MM-DD", () => {
    for (const r of respuestas) {
      expect(r).not.toContain("dejamos agendada");
      expect(r).not.toMatch(FECHA_ISO);
      expect(r).toContain("En la demo no se agenda ninguna llamada real");
    }
  });

  it("el texto admin sí confirma la cita, sin fecha ISO", () => {
    const r = textoReagendar(true, "lunes 14 de diciembre");
    expect(r).toContain("dejé agendada");
    expect(r).not.toMatch(FECHA_ISO);
  });

  it("pinta las 4 burbujas del asistente con su texto completo", () => {
    const historial: ChatItem[] = MENSAJES.flatMap((m, i) => [
      { role: "user", text: m },
      { role: "bot", text: respuestas[i] },
    ]);
    const html = renderToStaticMarkup(
      createElement(SimuladorChatBox, {
        assistantGreeting: "Hola, soy Saldado.",
        initialClientReply: "",
        chatHistory: historial,
        chatLoading: false,
        isPagada: false,
        chatInput: "",
        setChatInput: () => {},
        enviarNegociacion: () => {},
      }),
    );
    const cuerpos = html.match(/class="cc-chat-asst-body"/g) ?? [];
    expect(cuerpos.length).toBe(4);
    for (const r of respuestas) expect(html).toContain(r);
  });

  it("el CSS evita que las burbujas se encojan dentro de .chat-log", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/styles/07-theme-overrides.css"), "utf8");
    const reglaAsst = css.slice(css.indexOf(".cc-chat-asst {"), css.indexOf("}", css.indexOf(".cc-chat-asst {")));
    expect(reglaAsst).toContain("flex-shrink: 0");
    expect(css).toMatch(/\.chat-log > \*\s*\{\s*flex-shrink: 0;/);
  });
});
