/**
 * Tanda 4, bloque D: la bitácora de Voz IA se lee en español y sin UUID largos.
 */
import { describe, expect, it } from "vitest";
import { detalleLegibleVoz, limpiarReporteVapi, partirUuidsDetalle } from "@/lib/demo-filtro";

describe("bitácora Voz IA legible", () => {
  it("el reporte de Vapi usa 'Motivo:' en vez de 'fin='", () => {
    const d = limpiarReporteVapi("vapi.reporte", "42s · fin=customer-ended-call");
    expect(d).toBe("42s · Motivo: El cliente colgó");
  });

  it("canal=ninguno se lee como frase completa", () => {
    expect(detalleLegibleVoz("canal=ninguno fallo")).toBe("No se pudo enviar por ningún canal");
  });

  it("los UUID se acortan a 'Llamada ·' + 6 caracteres y conservan el completo", () => {
    const uuid = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0";
    const partes = partirUuidsDetalle(`mode=live call=${uuid}`);
    expect(partes).toEqual([
      { tipo: "texto", texto: "mode=live " },
      { tipo: "uuid", corto: "Llamada ·d2e1f0", completo: uuid },
    ]);
  });

  it("un UUID que no es de llamada no se etiqueta como 'Llamada'", () => {
    const uuid = "7066A1C5-40ED-4BFB-94B1-31F279EE27CC";
    const partes = partirUuidsDetalle(`uuid=${uuid}`);
    expect(partes).toEqual([
      { tipo: "texto", texto: "uuid=" },
      { tipo: "uuid", corto: "…EE27CC", completo: uuid },
    ]);
  });
});
