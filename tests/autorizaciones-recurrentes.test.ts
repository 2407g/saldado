/**
 * Pruebas de la lógica de fechas del mandato de cobro recurrente ("Pix MX").
 * Fechas deterministas en zona America/Mexico_City (Regla AURBIT 24, 33).
 */
import { describe, expect, it } from "vitest";
import { primerCobroMxIso, proximoCobroMxIso } from "@/lib/dates-mx";

// 2026-12-09 12:00 en CDMX (UTC-6).
const BASE = new Date("2026-12-09T18:00:00Z");

describe("primerCobroMxIso — primera fecha de cobro del mandato", () => {
  it("usa este mes si el día aún no pasó", () => {
    expect(primerCobroMxIso(15, BASE)).toBe("2026-12-15");
  });
  it("usa este mes si el día es hoy", () => {
    expect(primerCobroMxIso(9, BASE)).toBe("2026-12-09");
  });
  it("salta al mes siguiente si el día ya pasó", () => {
    expect(primerCobroMxIso(5, BASE)).toBe("2027-01-05");
    expect(primerCobroMxIso(1, BASE)).toBe("2027-01-01");
  });
  it("acota el día a 28 para que exista en todos los meses", () => {
    expect(primerCobroMxIso(31, BASE)).toBe("2026-12-28");
  });
});

describe("proximoCobroMxIso — siguiente ciclo tras cobrar", () => {
  it("suma un mes conservando el día", () => {
    expect(proximoCobroMxIso(9, 1, BASE)).toBe("2027-01-09");
  });
  it("rueda de año correctamente", () => {
    expect(proximoCobroMxIso(15, 1, BASE)).toBe("2027-01-15");
  });
  it("acota el día a 28 (febrero seguro)", () => {
    expect(proximoCobroMxIso(31, 2, BASE)).toBe("2027-02-28");
  });
});
