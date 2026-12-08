/**
 * Pruebas unitarias de utilidades OCR y validación matemática de comprobantes.
 */
import { describe, expect, it } from "vitest";
import { sanitizeAlphanumericRef } from "@/lib/ocr/ticket";

describe("OCR: limpieza alfanumérica de referencia", () => {
  it("normaliza folios conservando únicamente alfanuméricos", () => {
    expect(sanitizeAlphanumericRef(" 0041BC1A1872 ")).toBe("0041BC1A1872");
    expect(sanitizeAlphanumericRef("fol-9988/A")).toBe("fol9988A");
  });

  it("descarta valores nulos o vacíos", () => {
    expect(sanitizeAlphanumericRef(null)).toBe("");
    expect(sanitizeAlphanumericRef("   ")).toBe("");
  });
});
