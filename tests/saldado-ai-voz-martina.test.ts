import { describe, expect, it } from "vitest";
import { extraerTelefono, resolverCanalCobro } from "@/lib/saldado-ai/herramientas";
import { interpretarOrdenCobroNuevo, limpiarTranscripcionVoz, MAX_MENSAJE_SALDADO_AI } from "@/lib/saldado-ai/voz";
import { HERRAMIENTA_ESCRITURA_PUBLICA } from "@/lib/mcp/modo-publico";

const FRASE = "por favor genera el cobro a Martina por el valor de $4 el número de 564868 2387";

describe("Saldado AI — nota de voz y cuenta nueva Martina", () => {
  it("interpreta la frase exacta sin confundir monto con teléfono", () => {
    expect(interpretarOrdenCobroNuevo(FRASE)).toEqual({
      clienteNombre: "Martina",
      montoPesos: 4,
      telefono: "5648682387",
      concepto: "Cobro a Martina",
    });
    expect(extraerTelefono(FRASE)).toBe("5648682387");
  });

  it("acepta teléfono pegado, agrupado, con +52 y dictado por dígitos", () => {
    expect(extraerTelefono("cobro $4 al 5648682387")).toBe("5648682387");
    expect(extraerTelefono("cobro $4 al +52 564 868 2387")).toBe("5648682387");
    expect(extraerTelefono("número 5 6 4 8 6 8 2 3 8 7")).toBe("5648682387");
  });

  it("con código fuerza Push y crea cuenta Martina, no Cliente piloto", () => {
    const r = resolverCanalCobro(
      true,
      HERRAMIENTA_ESCRITURA_PUBLICA,
      { cuentaId: "00000000-0000-4000-8000-000000000001", clienteNombre: "Cliente piloto", concepto: "Prueba", montoPesos: 10, metodo: "enlace" },
      FRASE,
    );
    expect(r.telefono).toBe("5648682387");
    expect(r.input).toMatchObject({ clienteNombre: "Martina", montoPesos: 4, metodo: "pn", telefono: "5648682387" });
    expect(r.input.cuentaId).toBeUndefined();
  });

  it("sin código no genera enlace silencioso para la orden Push", () => {
    expect(() => resolverCanalCobro(false, HERRAMIENTA_ESCRITURA_PUBLICA, { montoPesos: 4 }, FRASE)).toThrow(/código de jurado/);
  });

  it("transcripción larga se recorta al límite nuevo sin filtrar instrucción interna", () => {
    const larga = (FRASE + " ").repeat(80);
    const limpia = limpiarTranscripcionVoz(larga);
    expect(limpia.length).toBeLessThanOrEqual(MAX_MENSAJE_SALDADO_AI);
    expect(limpia).not.toContain("Escribe un mensaje de hasta 600 caracteres");
    expect(interpretarOrdenCobroNuevo(limpia)?.clienteNombre).toBe("Martina");
  });
});
