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

describe("TextoChat enlaces", () => {
  const conOrigen = (texto: string) =>
    renderToStaticMarkup(
      createElement(TextoChat, {
        texto,
        origen: "https://saldado-zeta.vercel.app",
      }),
    );
  it("vuelve clicable el enlace de pago del propio sitio", () => {
    const out = conOrigen(
      "Paga aquí: https://saldado-zeta.vercel.app/pagar/abc.",
    );
    expect(out).toContain('href="https://saldado-zeta.vercel.app/pagar/abc"');
    expect(out.endsWith("</a>.")).toBe(true);
  });
  it("deja como texto los enlaces de otros sitios", () => {
    expect(conOrigen("ve a https://otro.example/x")).not.toContain("<a");
  });
});
