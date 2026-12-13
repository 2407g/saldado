/**
 * Pruebas unitarias de los candados del MCP público (Tanda 3, punto 8):
 * tope de monto en cuentas nuevas, filtro de origen "mcp" en la cartera
 * pública y nombre libre acotado sin saltos de línea.
 */
import { describe, expect, it } from "vitest";
import { esCuentaDePrueba, limpiarNombreLibreMcp, validarMontoNuevaCuentaMcp } from "@/lib/demo-filtro";

describe("MCP público — tope de monto en cuentas nuevas", () => {
  it("rechaza más de $100.00 en modo público", () => {
    expect(() => validarMontoNuevaCuentaMcp(100.01, true)).toThrow();
    expect(() => validarMontoNuevaCuentaMcp(500, true)).toThrow();
  });

  it("permite hasta $100.00 en modo público", () => {
    expect(() => validarMontoNuevaCuentaMcp(50, true)).not.toThrow();
    expect(() => validarMontoNuevaCuentaMcp(100, true)).not.toThrow();
  });

  it("no limita el monto cuando hay API key real (modo no público)", () => {
    expect(() => validarMontoNuevaCuentaMcp(500, false)).not.toThrow();
  });
});

describe("MCP público — filtro de origen en cartera pública", () => {
  it('trata "mcp" como cuenta de prueba, igual que piloto/agenda_visitante', () => {
    expect(esCuentaDePrueba("mcp")).toBe(true);
    expect(esCuentaDePrueba("piloto")).toBe(true);
    expect(esCuentaDePrueba("agenda_visitante")).toBe(true);
    expect(esCuentaDePrueba("cartera")).toBe(false);
  });
});

describe("MCP público — nombre libre acotado", () => {
  it("recorta a 60 caracteres (no 120)", () => {
    const largo = "A".repeat(200);
    expect(limpiarNombreLibreMcp(largo)).toHaveLength(60);
  });

  it("quita saltos de línea embebidos", () => {
    const out = limpiarNombreLibreMcp("Juan\nPérez\n\ninyectado");
    expect(out).not.toContain("\n");
    expect(out).toBe("Juan Pérez inyectado");
  });
});
