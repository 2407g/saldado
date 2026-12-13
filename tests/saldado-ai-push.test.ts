/**
 * Pruebas del aviso Push CoDi en Saldado AI: solo existe con código de
 * jurado válido, solo con metodo pn y con un número de 10 dígitos escrito por el
 * usuario. El chat público (/ai) sigue en QR o enlace.
 */
import { describe, expect, it } from "vitest";
import { herramientasModelo, telefonoPush, resolverCanalCobro, elegirCobroHistorial, resolverConsultaEstatus, resumenCobroHistorial, MENSAJE_SIN_CODIGO_JURADO } from "@/lib/saldado-ai/herramientas";
import { promptSistema } from "@/lib/saldado-ai/agente";
import { HERRAMIENTA_ESCRITURA_PUBLICA } from "@/lib/mcp/modo-publico";
import { codigoCoincide, crearTokenJurado, tokenJuradoValido } from "@/lib/saldado-ai/jurado";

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

describe("Saldado AI — canal Push determinista", () => {
  const cobro = { clienteNombre: "Cliente piloto", concepto: "Prueba", montoPesos: 10, metodo: "enlace" };

  it("con código y número en el mensaje fuerza Push aunque el modelo pida enlace", () => {
    const r = resolverCanalCobro(true, HERRAMIENTA_ESCRITURA_PUBLICA, cobro, "Manda un Push CoDi de $10 al 5512345678");
    expect(r.telefono).toBe("5512345678");
    expect(r.input.metodo).toBe("pn");
  });

  it("sin código no degrada a enlace: explica botón y Portal sin revelar el código", () => {
    expect(() =>
      resolverCanalCobro(false, HERRAMIENTA_ESCRITURA_PUBLICA, cobro, "Manda un Push CoDi de $10 al 5512345678"),
    ).toThrow(/código de jurado/);
    expect(MENSAJE_SIN_CODIGO_JURADO).toContain("Portal del Hackatón");
    expect(MENSAJE_SIN_CODIGO_JURADO).toContain("¿Tienes código de jurado?");
  });

  it("con código pero sin número pide el número y no genera enlace", () => {
    expect(() =>
      resolverCanalCobro(true, HERRAMIENTA_ESCRITURA_PUBLICA, cobro, "Manda el Push CoDi de $10"),
    ).toThrow(/10 dígitos/);
  });

  it("respeta enlace explícito y el tope de $100 en Push", () => {
    expect(
      resolverCanalCobro(true, HERRAMIENTA_ESCRITURA_PUBLICA, cobro, "Mándalo por enlace, no Push").telefono,
    ).toBeUndefined();
    expect(() =>
      resolverCanalCobro(true, HERRAMIENTA_ESCRITURA_PUBLICA, { ...cobro, montoPesos: 150 }, "Push al 5512345678"),
    ).toThrow(/\$100/);
  });

  it("el prompt sin código manda al botón y al Portal, sin revelar el código", () => {
    const prompt = promptSistema("2026-12-13", false);
    expect(prompt).toContain("Portal del Hackatón");
    expect(prompt).toContain("¿Tienes código de jurado?");
  });
});

describe("Saldado AI — sesión de jurado y último cobro", () => {
  it("sin variable de servidor no hay token válido", () => {
    // En pruebas no hay SALDADO_CODIGO_JURADO: no se inventa sesión.
    expect(crearTokenJurado()).toBeNull();
    expect(tokenJuradoValido("9999999999999.firma")).toBe(false);
    expect(tokenJuradoValido(undefined)).toBe(false);
  });

  it("«¿ya pagó?» consulta referencia exacta y no elige entre montos repetidos", () => {
    const cobros = [
      { id: "c", num_ref: "9852982", monto_centavos: 1000, metodo: "pn", estatus: "pagado", creado_el: "2026-12-13T16:50:00Z" },
      { id: "b", num_ref: "8833742", monto_centavos: 1000, metodo: "pn", estatus: "creado", creado_el: "2026-12-13T16:47:00Z" },
      { id: "a", num_ref: "9612410", monto_centavos: 1000, metodo: "enlace", estatus: "creado", creado_el: "2026-12-13T15:54:00Z" },
    ];
    expect(resolverConsultaEstatus(cobros, "¿ya pagó la referencia 9852982?")).toMatchObject({
      tipo: "exacto",
      cobro: { id: "c", estatus: "pagado" },
    });
    expect(resolverConsultaEstatus(cobros, "¿ya pagó la ref 8833742?")).toMatchObject({
      tipo: "exacto",
      cobro: { id: "b", estatus: "creado" },
    });
    expect(
      resolverConsultaEstatus(cobros, "¿ya pagó?", {
        cobroId: "b",
        numRef: "8833742",
        montoPesos: 10,
        metodo: "pn",
        creadoEl: "2026-12-13T16:47:00Z",
      }),
    ).toMatchObject({ tipo: "exacto", cobro: { id: "b" } });
    const ambiguo = resolverConsultaEstatus(cobros, "¿ya pagó el de $10?");
    expect(ambiguo.tipo).toBe("ambiguo");
    if (ambiguo.tipo === "ambiguo") {
      expect(ambiguo.candidatos.map((c) => resumenCobroHistorial(c))).toEqual([
        { referencia: "9852982", metodo: "PUSH", montoPesos: 10, estado: "pagado", hora: "2026-12-13T16:50:00Z" },
        { referencia: "8833742", metodo: "PUSH", montoPesos: 10, estado: "creado", hora: "2026-12-13T16:47:00Z" },
        { referencia: "9612410", metodo: "ENLACE", montoPesos: 10, estado: "creado", hora: "2026-12-13T15:54:00Z" },
      ]);
    }
    expect(resolverConsultaEstatus(cobros, "¿ya pagó la referencia 0000000?").tipo).toBe("no_encontrado");
    expect(elegirCobroHistorial(cobros, "¿ya pagó el de $10?")).toBeUndefined();
  });
});
