/** Formato mínimo de las respuestas de Saldado AI: negritas y citas sin signos sueltos. */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TextoChat } from "@/app/ai/_components/TextoChat";

const html = (texto: string) =>
  renderToStaticMarkup(createElement(TextoChat, { texto }));

describe("TextoChat", () => {
  it("convierte **x** en negritas", () => {
    expect(html("Debe **María López** $2.00")).toBe(
      "Debe <strong>María López</strong> $2.00",
    );
  });
  it("quita el signo de cita y marca la línea", () => {
    expect(html("> Hola María")).toBe(
      '<span class="sai-cita">Hola María</span>',
    );
  });
  it("no deja asteriscos sueltos", () => {
    expect(html("a ** b")).toBe("a  b");
  });
});
