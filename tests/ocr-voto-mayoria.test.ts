/**
 * Voto de mayoría OCR (3 pasadas): rompe el misread aislado de centavos.
 */
import { describe, expect, it } from "vitest";
import { votarTotal, votarFolio } from "@/lib/ocr/disputa";

describe("votarTotal — desempate del TOTAL por mayoría", () => {
  it("2 de 3 coinciden: gana el valor acordado (fallo de 4 centavos descartado)", () => {
    const v = votarTotal([
      { total: 4398.65, confianza: 90 },
      { total: 4398.61, confianza: 72 },
      { total: 4398.65, confianza: 88 },
    ]);
    expect(v.acuerdo).toBe(true);
    expect(v.total).toBe(4398.65);
    expect(v.confianza).toBe(90);
  });

  it("tolerancia de 1 centavo agrupa lecturas", () => {
    const v = votarTotal([
      { total: 50.0, confianza: 80 },
      { total: 50.009, confianza: 60 },
      { total: 999, confianza: 95 },
    ]);
    expect(v.acuerdo).toBe(true);
    expect(v.total).toBe(50.0);
  });

  it("las 3 difieren: sin acuerdo, confianza capada a ≤50", () => {
    const v = votarTotal([
      { total: 10, confianza: 70 },
      { total: 20, confianza: 90 },
      { total: 30, confianza: 60 },
    ]);
    expect(v.acuerdo).toBe(false);
    expect(v.total).toBe(20); // mayor confianza
    expect(v.confianza).toBeLessThanOrEqual(50);
  });

  it("ignora lecturas en 0 (ilegibles)", () => {
    const v = votarTotal([
      { total: 0, confianza: 0 },
      { total: 125.5, confianza: 85 },
      { total: 125.5, confianza: 80 },
    ]);
    expect(v.acuerdo).toBe(true);
    expect(v.total).toBe(125.5);
  });
});

describe("votarFolio — desempate del FOLIO por mayoría", () => {
  it("2 de 3 coinciden exactos", () => {
    const v = votarFolio([
      { folio: "0041BC1A1872", confianza: 88 },
      { folio: "0040CCA1872", confianza: 70 },
      { folio: "0041BC1A1872", confianza: 90 },
    ]);
    expect(v.acuerdo).toBe(true);
    expect(v.folio).toBe("0041BC1A1872");
    expect(v.confianza).toBe(90);
  });

  it("las 3 difieren: sin acuerdo, confianza ≤50", () => {
    const v = votarFolio([
      { folio: "AAA", confianza: 60 },
      { folio: "BBB", confianza: 80 },
      { folio: "CCC", confianza: 70 },
    ]);
    expect(v.acuerdo).toBe(false);
    expect(v.confianza).toBeLessThanOrEqual(50);
  });
});
