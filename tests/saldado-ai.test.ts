/**
 * Pruebas de Saldado AI: el ciclo del agente (modelo → herramientas → modelo),
 * los candados del modo público y el calendario de planes de pago.
 */
import { describe, expect, it, vi } from "vitest";
import { conversar, MAX_RONDAS, type PeticionModelo, type RespuestaModelo } from "@/lib/saldado-ai/agente";
import { prepararArgsPublicos, PUBLIC_TOOLS } from "@/lib/mcp/modo-publico";
import { calendarioPlan, herramientasModelo } from "@/lib/saldado-ai/herramientas";
import { POLITICA_DEFAULT } from "@/lib/cobranza/policy";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";

const base = { herramientas: [], hoyIso: "2026-12-13" };

describe("Saldado AI — ciclo del agente", () => {
  it("ejecuta la herramienta pedida y devuelve el texto final con el paso", async () => {
    const respuestas: RespuestaModelo[] = [
      { content: [{ type: "tool_use", id: "t1", name: "saldado_listar_cartera", input: {} }] },
      { content: [{ type: "text", text: "María te debe más." }] },
    ];
    const llamarModelo = vi.fn(async (_p: PeticionModelo) => respuestas.shift()!);
    const ejecutar = vi.fn(async () => ({ cuentas: [] }));
    const r = await conversar([], "¿Quién me debe más?", { ...base, llamarModelo, ejecutar });
    expect(r.respuesta).toBe("María te debe más.");
    expect(r.pasos).toEqual([{ nombre: "saldado_listar_cartera", entrada: {}, ok: true, resultado: { cuentas: [] } }]);
    expect(ejecutar).toHaveBeenCalledWith("saldado_listar_cartera", {});
    const segunda = llamarModelo.mock.calls[1]?.[0];
    expect(segunda?.messages.at(-1)?.content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: JSON.stringify({ cuentas: [] }) },
    ]);
  });

  it("le pasa al modelo el error de la herramienta en vez de romperse", async () => {
    const respuestas: RespuestaModelo[] = [
      { content: [{ type: "tool_use", id: "t1", name: "saldado_agendar_llamada_voz", input: {} }] },
      { content: [{ type: "text", text: "Eso requiere la llave del dueño." }] },
    ];
    const r = await conversar([], "llámale", {
      ...base,
      llamarModelo: async () => respuestas.shift()!,
      ejecutar: async () => {
        throw new Error("requiere llave");
      },
    });
    expect(r.pasos[0]).toMatchObject({ ok: false, resultado: "requiere llave" });
    expect(r.respuesta).toContain("llave");
  });

  it("se detiene tras el máximo de rondas", async () => {
    const llamarModelo = vi.fn(async (): Promise<RespuestaModelo> => ({
      content: [{ type: "tool_use", id: "t", name: "saldado_listar_cartera", input: {} }],
    }));
    const r = await conversar([], "x", { ...base, llamarModelo, ejecutar: async () => ({}) });
    expect(llamarModelo).toHaveBeenCalledTimes(MAX_RONDAS);
    expect(r.pasos).toHaveLength(MAX_RONDAS);
  });
});

describe("Saldado AI — candados del modo público", () => {
  it("fuerza el negocio demo; Push conserva teléfono+código para validar en servidor, QR los quita", () => {
    const push = prepararArgsPublicos("saldado_generar_cobro_codi", {
      negocioId: "otro", telefono: "5512345678", metodo: "pn", codigoJurado: "x",
    });
    expect(push.args.negocioId).toBe(DEMO_NEGOCIO_ID);
    expect(push.args).toMatchObject({ metodo: "pn", telefono: "5512345678", codigoJurado: "x" });
    const qr = prepararArgsPublicos("saldado_generar_cobro_codi", {
      negocioId: "otro", telefono: "5512345678", metodo: "qr", codigoJurado: "x",
    });
    expect(qr.args.telefono).toBeUndefined();
    expect(qr.args.codigoJurado).toBeUndefined();
    expect(qr.aviso).toBeTruthy();
  });

  it("el modelo ve las 3 públicas, negociar y las 3 consultas de lectura, sin teléfono ni Push", () => {
    const tools = herramientasModelo();
    expect(tools.map((t) => t.name).sort()).toEqual([
      ...PUBLIC_TOOLS,
      "saldado_negociar_plan",
      "saldado_conciliar",
      "saldado_reporte_riesgo",
      "saldado_cobros_recurrentes",
    ].sort());
    const cobro = tools.find((t) => t.name === "saldado_generar_cobro_codi")!;
    const props = (cobro.input_schema as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(props.telefono).toBeUndefined();
    expect(props.metodo.enum).toEqual(["qr", "enlace"]);
  });
});

describe("Saldado AI — calendario de plan", () => {
  it("reparte el resto en partes iguales y cuadra al centavo", () => {
    const hoy = new Date("2026-12-13T18:00:00Z");
    const cal = calendarioPlan(100_000, 40_000, 3, POLITICA_DEFAULT, hoy);
    expect(cal.map((c) => c.montoPesos)).toEqual([400, 300, 300]);
    expect(cal.map((c) => c.fecha)).toEqual(["2026-12-13", "2026-12-27", "2027-01-10"]);
    const total = cal.reduce((s, c) => s + Math.round(c.montoPesos * 100), 0);
    expect(total).toBe(100_000);
  });

  it("un solo pago no agrega cuotas", () => {
    expect(calendarioPlan(5_000, 5_000, 1, POLITICA_DEFAULT)).toHaveLength(1);
  });
});
