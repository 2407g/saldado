/**
 * Pruebas del aviso Push CoDi en Saldado AI: solo existe con código de
 * jurado válido, solo con metodo pn y con un número de 10 dígitos escrito por el
 * usuario. El chat público (/ai) sigue en QR o enlace.
 */
import { describe, expect, it } from "vitest";
import { herramientasModelo, telefonoPush } from "@/lib/saldado-ai/herramientas";
import { promptSistema } from "@/lib/saldado-ai/agente";
import { HERRAMIENTA_ESCRITURA_PUBLICA } from "@/lib/mcp/modo-publico";
import { codigoCoincide } from "@/lib/saldado-ai/jurado";

function propsCobro(conPush: boolean): Record<string, { enum?: string[] }> {
  const def = herramientasModelo(conPush).find((h) => h.name === HERRAMIENTA_ESCRITURA_PUBLICA);
  return (def?.input_schema as { properties: Record<string, { enum?: string[] }> }).properties;
}

describe("Saldado AI — aviso Push solo con código de jurado", () => {
  it("sin código no ofrece teléfono ni pn", () => {
    const p = propsCobro(false);
    expect(p.telefono).toBeUndefined();
    expect(p.metodo.enum).toEqual(["qr", "enlace"]);
  });

  it("con código ofrece teléfono y pn", () => {
    const p = propsCobro(true);
    expect(p.telefono).toBeDefined();
    expect(p.metodo.enum).toContain("pn");
  });

  it("sin conPush nunca deja pasar el teléfono", () => {
    expect(telefonoPush(false, HERRAMIENTA_ESCRITURA_PUBLICA, { metodo: "pn", telefono: "5512345678" })).toBeUndefined();
  });

  it("con conPush normaliza a 10 dígitos y exige número válido", () => {
    expect(telefonoPush(true, HERRAMIENTA_ESCRITURA_PUBLICA, { metodo: "pn", telefono: "+52 55 1234 5678" })).toBe("5512345678");
    expect(() => telefonoPush(true, HERRAMIENTA_ESCRITURA_PUBLICA, { metodo: "pn", telefono: "55123" })).toThrow();
    expect(telefonoPush(true, HERRAMIENTA_ESCRITURA_PUBLICA, { metodo: "enlace", telefono: "5512345678" })).toBeUndefined();
  });

  it("el prompt explica el aviso solo cuando aplica y el tope es $100", () => {
    expect(promptSistema("2026-12-13", true)).toContain("metodo pn");
    expect(promptSistema("2026-12-13", false)).not.toContain("metodo pn");
    expect(promptSistema("2026-12-13")).toContain("$100");
  });
});

describe("Saldado AI — código de jurado", () => {
  it("coincide sin importar mayúsculas ni espacios en los extremos", () => {
    expect(codigoCoincide(" jurado-abc ", "JURADO-ABC")).toBe(true);
  });

  it("rechaza códigos distintos, vacíos o sin variable de servidor", () => {
    expect(codigoCoincide("JURADO-ABD", "JURADO-ABC")).toBe(false);
    expect(codigoCoincide("", "JURADO-ABC")).toBe(false);
    expect(codigoCoincide("JURADO-ABC", undefined)).toBe(false);
  });
});
