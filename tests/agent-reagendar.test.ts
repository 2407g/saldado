/**
 * Pruebas unitarias del parseo de fechas de reagendamiento (`lib/cobranza/agent.ts`),
 * con fecha fija para que el resultado no dependa del día en que corra la prueba.
 */
import { describe, expect, it } from "vitest";
import { extraerDiasReagendar, parseDeterminista } from "@/lib/cobranza/agent";

const DIACRITICOS = new RegExp("[\\u0300-\\u036f]", "g");

function normalizar(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(DIACRITICOS, "").trim();
}

describe("extraerDiasReagendar — fecha fija", () => {
  it('"el próximo viernes" un viernes salta a la semana siguiente (nunca hoy mismo)', () => {
    // 2026-12-11 es viernes.
    const r = extraerDiasReagendar(normalizar("el próximo viernes"), "2026-12-11");
    expect(r.ambiguo).toBe(false);
    expect(r.dias).toBe(7);
  });

  it('"el próximo viernes" un sábado agenda el viernes siguiente (6 días, no 7)', () => {
    // 2026-12-12 es sábado; el viernes siguiente es 2026-12-18 (6 días después).
    const r = extraerDiasReagendar(normalizar("llámame el próximo viernes"), "2026-12-12");
    expect(r.ambiguo).toBe(false);
    expect(r.dias).toBe(6);
  });

  it('"el lunes" desde un sábado agenda 2 días después', () => {
    // 2026-12-12 es sábado; el lunes siguiente es 2026-12-14 (2 días después).
    const r = extraerDiasReagendar(normalizar("hablamos el lunes"), "2026-12-12");
    expect(r.ambiguo).toBe(false);
    expect(r.dias).toBe(2);
  });

  it('"pasado mañana" son 2 días, no se confunde con "mañana" (1 día)', () => {
    const r = extraerDiasReagendar(normalizar("llámame pasado mañana"), "2026-12-12");
    expect(r.ambiguo).toBe(false);
    expect(r.dias).toBe(2);
  });

  it('"en 15 días" respeta el número explícito', () => {
    const r = extraerDiasReagendar(normalizar("en 15 días tengo el dinero"), "2026-12-12");
    expect(r.ambiguo).toBe(false);
    expect(r.dias).toBe(15);
  });

  it("sin ninguna fecha reconocible, marca ambiguo en vez de inventar +7 días", () => {
    const r = extraerDiasReagendar(normalizar("no tengo dinero ahorita"), "2026-12-12");
    expect(r.ambiguo).toBe(true);
    expect(r.dias).toBeUndefined();
  });
});

describe("parseDeterminista — intención reagendar", () => {
  it('propaga ambiguo:true para "llámame" sin fecha (el asistente debe preguntar, no agendar)', () => {
    const intencion = parseDeterminista("no puedo pagar, llámame");
    expect(intencion.tipo).toBe("reagendar");
    if (intencion.tipo === "reagendar") {
      expect(intencion.ambiguo).toBe(true);
      expect(intencion.dias).toBeUndefined();
    }
  });
});
