/**
 * Pruebas v2 2026-12-08 (tras dos verificaciones en vivo fallidas con el
 * commit 21fe2b68): disputa OCR entre pasadas ciegas, transcripción literal
 * de la línea TOTAL y mensajes humanos de fallo de envío (sin SID).
 *
 * Caso que motiva los tests: ticket CLIKSTORE — total real $4,398.65 y folio
 * 0041BC1A1872, pero el OCR leía $4,418.05 y 0040CCA1872 con 92% de
 * confianza porque la segunda pasada confirmaba los valores de la primera
 * (anclaje) y el desglose mal leído sumaba exactamente el total malo.
 */
import { describe, expect, it } from "vitest";
import { parseTotalLineaTexto, resolverDisputaOcr } from "@/lib/ocr/disputa";
import { mensajeErrorEnvioHumano } from "@/lib/messaging/twilio";

describe("OCR v2: transcripción literal de la línea TOTAL", () => {
  it("parsea el número de la línea TOTAL con formato mexicano", () => {
    expect(parseTotalLineaTexto("$4,398.65")).toBe(4398.65);
    expect(parseTotalLineaTexto("TOTAL 4398.65")).toBe(4398.65);
    expect(parseTotalLineaTexto("")).toBe(null);
    expect(parseTotalLineaTexto("sin números")).toBe(null);
  });

  it("marca en disputa el total cuando no cuadra con su transcripción literal", () => {
    const r = resolverDisputaOcr(
      { total: 4418.05, totalLineaTexto: "$4,398.65", numeroTicket: "0040CCA1872", confianzaMonto: 92, confianzaReferencia: 95 },
      { total: 4418.05, totalLineaTexto: "$4,418.05", numeroTicket: "0040CCA1872", confianzaMonto: 92, confianzaReferencia: 95 },
    );
    expect(r.totalEnDisputa).toBe(true);
    expect(r.confianzaMonto).toBeLessThanOrEqual(50);
  });

  it("marca en disputa el total y el folio cuando las pasadas difieren", () => {
    const r = resolverDisputaOcr(
      { total: 4398.65, totalLineaTexto: "$4,398.65", numeroTicket: "0041BC1A1872", confianzaMonto: 90, confianzaReferencia: 90 },
      { total: 4418.05, totalLineaTexto: "$4,418.05", numeroTicket: "0040CCA1872", confianzaMonto: 92, confianzaReferencia: 95 },
    );
    expect(r.totalEnDisputa).toBe(true);
    expect(r.referenciaEnDisputa).toBe(true);
    expect(r.confianzaMonto).toBeLessThanOrEqual(50);
    expect(r.confianzaReferencia).toBeLessThanOrEqual(50);
    // Se conserva el valor de mayor confianza (el de la pasada 2 aquí).
    expect(r.total).toBe(4418.05);
    expect(r.numeroTicket).toBe("0040CCA1872");
  });

  it("conserva la confianza cuando las pasadas coinciden y cuadran con la transcripción", () => {
    const r = resolverDisputaOcr(
      { total: 4398.65, totalLineaTexto: "$4,398.65", numeroTicket: "0041BC1A1872", confianzaMonto: 92, confianzaReferencia: 95 },
      { total: 4398.65, totalLineaTexto: "$4,398.65", numeroTicket: "0041BC1A1872", confianzaMonto: 92, confianzaReferencia: 95 },
    );
    expect(r.totalEnDisputa).toBe(false);
    expect(r.referenciaEnDisputa).toBe(false);
    expect(r.confianzaMonto).toBe(92);
    expect(r.total).toBe(4398.65);
    expect(r.numeroTicket).toBe("0041BC1A1872");
  });

  it("sin segunda pasada, solo aplica la regla de la transcripción", () => {
    const r = resolverDisputaOcr(
      { total: 100, totalLineaTexto: "$100.00", numeroTicket: "ABC123", confianzaMonto: 80, confianzaReferencia: 80 },
      null,
    );
    expect(r.totalEnDisputa).toBe(false);
    expect(r.confianzaMonto).toBe(80);
  });
});

describe("WhatsApp v2: el fallo se muestra como error humano, sin SID", () => {
  it("traduce el límite diario de Twilio sin exponer el SID", () => {
    const msg = mensajeErrorEnvioHumano("limite_diario_twilio");
    expect(msg).toMatch(/límite diario/i);
    expect(msg).not.toMatch(/AC[0-9a-f]{16,}/i);
  });

  it("traduce destinatario inválido y tiene mensaje genérico por defecto", () => {
    expect(mensajeErrorEnvioHumano("destinatario_invalido")).toMatch(/no es válido/i);
    expect(mensajeErrorEnvioHumano("codigo_desconocido")).toMatch(/No se pudo enviar/i);
    expect(mensajeErrorEnvioHumano(null)).toMatch(/No se pudo enviar/i);
  });
});
