/**
 * Pruebas unitarias para política de cobranza (`negociar`) y normalidad de parámetros.
 */
import { describe, expect, it } from "vitest";
import { negociar, normalizarPolitica, POLITICA_DEFAULT } from "@/lib/cobranza/policy";

describe("Política de cobranza y parcialidades", () => {
  it("acepta pago total por el monto exacto", () => {
    const res = negociar(1000, { tipo: "pagar_total" }, POLITICA_DEFAULT);
    expect(res.aceptada).toBe(true);
    expect(res.montoCobroCentavos).toBe(1000);
    expect(res.parcialidades).toBe(1);
  });

  it("limita descuento y parcialidades según normalizarPolitica", () => {
    const pol = normalizarPolitica({
      maxParcialidades: 99,
      minPrimerPago: 0.01,
      maxDescuentoProntoPago: 0.9,
      diasEntrePagos: 300,
    });
    expect(pol.maxParcialidades).toBe(12);
    expect(pol.minPrimerPago).toBe(0.1);
    expect(pol.maxDescuentoProntoPago).toBe(0.25);
    expect(pol.diasEntrePagos).toBe(60);
  });

  it("acota parcialidades mayores a maxParcialidades devolviendo contraoferta", () => {
    const res = negociar(1200, { tipo: "parcialidades", cantidad: 10 }, POLITICA_DEFAULT);
    expect(res.aceptada).toBe(true);
    expect(res.politica).toBe("contraoferta");
    expect(res.parcialidades).toBeLessThanOrEqual(POLITICA_DEFAULT.maxParcialidades);
  });

  it("nunca deja que un descuento pedido exceda maxDescuentoProntoPago", () => {
    const res = negociar(1000, { tipo: "pide_descuento", porcentaje: 0.5 }, POLITICA_DEFAULT);
    expect(res.politica).toBe("contraoferta");
    expect(res.montoCobroCentavos).toBeGreaterThanOrEqual(
      Math.round(1000 * (1 - POLITICA_DEFAULT.maxDescuentoProntoPago))
    );
  });
});
