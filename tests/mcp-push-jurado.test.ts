/**
 * Push CoDi por MCP público (cualquier cliente IA) sin cobros reales:
 * código de jurado dedicado, tope, cupos y QR/enlace explícitos.
 */
import { describe, expect, it, vi } from "vitest";
import { autorizarPushMcpPublico, esMetodoPush } from "@/lib/mcp/push-jurado";
import { prepararArgsPublicos } from "@/lib/mcp/modo-publico";
import { MCP_TOOLS } from "@/lib/mcp/tools-catalog";

const tel = "5512345678";
const ok = { estado: vi.fn(async () => "ok" as const), cupo: vi.fn(async () => {}) };

describe("MCP Push con código de jurado", () => {
  it("con código válido (mock) autoriza y devuelve el teléfono destino", async () => {
    await expect(
      autorizarPushMcpPublico({ metodo: "pn", telefono: tel, montoPesos: 4, codigoJurado: "secreto-mock" }, "1.2.3.4", ok),
    ).resolves.toBe(tel);
    expect(ok.cupo).toHaveBeenCalledWith("1.2.3.4", tel);
  });

  it("sin código: error claro, sin degradar a QR/enlace", async () => {
    await expect(autorizarPushMcpPublico({ metodo: "pn", telefono: tel, montoPesos: 4 }, "1.2.3.4", ok))
      .rejects.toThrow(/codigoJurado[\s\S]*no se generó QR ni enlace/);
  });

  it("código inválido o bloqueado: error claro sin Push/QR/enlace", async () => {
    const invalido = { estado: vi.fn(async () => "incorrecto" as const), cupo: vi.fn(async () => {}) };
    await expect(autorizarPushMcpPublico({ telefono: tel, codigoJurado: "malo" }, "1.2.3.4", invalido))
      .rejects.toThrow(/inválido[\s\S]*no se generó Push, QR ni enlace/);
    expect(invalido.cupo).not.toHaveBeenCalled();
    const bloqueado = { estado: vi.fn(async () => "bloqueado" as const), cupo: vi.fn(async () => {}) };
    await expect(autorizarPushMcpPublico({ telefono: tel, codigoJurado: "malo" }, "1.2.3.4", bloqueado))
      .rejects.toThrow(/Demasiados intentos/);
  });

  it("tope $100 y teléfono válido se exigen antes del código", async () => {
    await expect(autorizarPushMcpPublico({ telefono: tel, montoPesos: 101, codigoJurado: "x" }, "1.2.3.4", ok))
      .rejects.toThrow(/tope de \$100/);
    await expect(autorizarPushMcpPublico({ telefono: "123", codigoJurado: "x" }, "1.2.3.4", ok))
      .rejects.toThrow(/10 dígitos/);
  });

  it("límites diarios: si el cupo se agotó, el error se propaga y no hay Push", async () => {
    const sinCupo = {
      estado: vi.fn(async () => "ok" as const),
      cupo: vi.fn(async () => { throw new Error("Ese número ya recibió 3 avisos hoy."); }),
    };
    await expect(autorizarPushMcpPublico({ telefono: tel, montoPesos: 4, codigoJurado: "x" }, "1.2.3.4", sinCupo))
      .rejects.toThrow(/3 avisos hoy/);
  });

  it("prepararArgsPublicos: pn conserva teléfono+código; QR/enlace explícitos los quitan", () => {
    const push = prepararArgsPublicos("saldado_generar_cobro_codi", { metodo: "push", telefono: tel, codigoJurado: "x" });
    expect(push.args).toMatchObject({ metodo: "pn", telefono: tel, codigoJurado: "x" });
    expect(push.aviso).toBeNull();
    for (const metodo of ["qr", "enlace"]) {
      const r = prepararArgsPublicos("saldado_generar_cobro_codi", { metodo, telefono: tel, codigoJurado: "x" });
      expect(r.args.metodo).toBe(metodo);
      expect(r.args.telefono).toBeUndefined();
      expect(r.args.codigoJurado).toBeUndefined();
    }
  });

  it("catálogo genérico: cualquier cliente MCP ve codigoJurado y metodo pn/push", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "saldado_generar_cobro_codi")!;
    const props = (tool.inputSchema as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props.codigoJurado).toBeTruthy();
    expect(props.metodo.enum).toContain("pn");
    expect(tool.description).toMatch(/cualquier cliente MCP/);
    expect(esMetodoPush("push")).toBe(true);
  });
});
