/**
 * Pruebas de la orden completa y de las consultas de solo lectura de Saldado AI:
 * la línea de tiempo nunca marca pagado sin confirmación, y los reportes de
 * conciliación, riesgo y mensualidades suman y clasifican bien.
 */
import { describe, expect, it } from "vitest";
import { etapasOrden, esOrden } from "@/lib/saldado-ai/orden";
import {
  conciliar,
  diasEntre,
  reporteRiesgo,
  resumenRecurrentes,
  type CobroFila,
  type CuentaFila,
} from "@/lib/saldado-ai/consultas";

const estado = (pasos: Parameters<typeof etapasOrden>[0], id: string) => etapasOrden(pasos).find((e) => e.id === id)?.estado;

describe("orden completa", () => {
  const base = [
    { nombre: "saldado_listar_cartera", ok: true, resultado: { cuentas: [] } },
    {
      nombre: "saldado_negociar_plan",
      ok: true,
      resultado: { clienteNombre: "María López", saldoPesos: 10, cobrarHoyPesos: 4, resumen: "3 pagos" },
    },
    { nombre: "saldado_generar_cobro_codi", ok: true, resultado: { montoPesos: 4, metodo: "enlace", numRef: "123" } },
  ];

  it("marca hecho lo que corrió y deja pendiente el pago, el saldo y el CFDI", () => {
    expect(esOrden(base)).toBe(true);
    expect(estado(base, "buscar")).toBe("hecho");
    expect(estado(base, "plan")).toBe("hecho");
    expect(estado(base, "contacto")).toBe("tablero");
    expect(estado(base, "codi")).toBe("hecho");
    expect(estado(base, "pago")).toBe("pendiente");
    expect(estado(base, "saldo")).toBe("pendiente");
    expect(estado(base, "cfdi")).toBe("pendiente");
    expect(estado(base, "auditoria")).toBe("pendiente");
  });

  it("solo marca pagado, saldo, CFDI y auditoría cuando el estatus lo confirma", () => {
    const pendiente = [...base, { nombre: "saldado_estatus_pago", ok: true, resultado: { cobro: { estatus: "pendiente" }, merkle: "x" } }];
    expect(estado(pendiente, "pago")).toBe("pendiente");
    expect(estado(pendiente, "auditoria")).toBe("pendiente");
    const pagado = [
      ...base,
      {
        nombre: "saldado_estatus_pago",
        ok: true,
        resultado: { cobro: { estatus: "pagado" }, cuenta: { saldoPesos: 6 }, factura: { uuid_cfdi: "abcd1234-ffff" }, merkle: "x" },
      },
    ];
    expect(estado(pagado, "pago")).toBe("hecho");
    expect(estado(pagado, "saldo")).toBe("hecho");
    expect(estado(pagado, "cfdi")).toBe("hecho");
    expect(estado(pagado, "auditoria")).toBe("hecho");
  });

  it("muestra el error si el cobro falló y no cuenta la cartera sola como orden", () => {
    const fallo = [...base.slice(0, 2), { nombre: "saldado_generar_cobro_codi", ok: false, resultado: "Límite" }];
    expect(estado(fallo, "codi")).toBe("error");
    expect(esOrden(base.slice(0, 1))).toBe(false);
  });
});

const cuenta = (id: string, monto: number, pagado: number, vence: string, origen = "cartera"): CuentaFila => ({
  id,
  cliente_nombre: `Cliente ${id}`,
  concepto: "Servicio",
  monto_centavos: monto,
  pagado_centavos: pagado,
  estatus: pagado >= monto ? "pagada" : "vencida",
  origen,
  vence_el: vence,
});

describe("consultas de solo lectura", () => {
  it("cuenta días entre fechas", () => {
    expect(diasEntre("2026-12-01", "2026-12-13")).toBe(12);
  });

  it("reporte de riesgo agrupa por antigüedad y calcula recuperación", () => {
    const r = reporteRiesgo(
      [cuenta("a", 1000, 0, "2026-12-20"), cuenta("b", 1000, 500, "2026-12-01"), cuenta("c", 2000, 0, "2026-09-01"), cuenta("d", 1000, 1000, "2026-10-01")],
      "2026-12-13",
    );
    expect(r.porAntiguedad.map((t) => t.cuentas)).toEqual([1, 1, 0, 1]);
    expect(r.recuperacion).toEqual({ facturadoPesos: 50, recuperadoPesos: 15, porcentaje: 30 });
    expect(r.mayorRiesgo[0]?.cuentaId).toBe("c");
    expect(r.mayorRiesgo[0]?.riesgo).toBe("alto");
  });

  it("conciliación separa pagados con y sin CFDI y quién sigue debiendo", () => {
    const cuentas = [cuenta("a", 1000, 400, "2026-12-01"), cuenta("b", 600, 600, "2026-12-01"), cuenta("p", 500, 0, "2026-12-01", "piloto")];
    const cobros: CobroFila[] = [
      { id: "c1", cuenta_id: "a", estatus: "pagado", metodo: "qr", monto_centavos: 400, pagado_el: "2026-12-13T18:00:00Z", creado_el: null },
      { id: "c2", cuenta_id: "b", estatus: "pagado", metodo: "qr", monto_centavos: 600, pagado_el: "2026-12-13T19:00:00Z", creado_el: null },
      { id: "c3", cuenta_id: "a", estatus: "pendiente", metodo: "enlace", monto_centavos: 300, pagado_el: null, creado_el: null },
      { id: "c4", cuenta_id: "p", estatus: "pagado", metodo: "qr", monto_centavos: 500, pagado_el: "2026-12-13T19:00:00Z", creado_el: null },
    ];
    const r = conciliar(cuentas, cobros, [{ cobro_id: "c1", uuid_cfdi: "uuid" }], "2026-12-13");
    expect(r.cobrado).toEqual({ cobros: 2, totalPesos: 10 });
    expect(r.pagadosSinCfdi).toBe(1);
    expect(r.cobrosPendientes.map((c) => c.cobroId)).toEqual(["c3"]);
    expect(r.siguenDebiendo.map((c) => c.cuentaId)).toEqual(["a"]);
    expect(r.porCobrarPesos).toBe(6);
  });

  it("mensualidades separa activas atrasadas y próximas", () => {
    const m = (estatus: string, proximo: string) => ({
      cliente_nombre: "Ana",
      concepto: "Mensualidad",
      monto_centavos: 500,
      dia_cobro: 5,
      estatus,
      proximo_cobro: proximo,
      ultimo_cobro_el: null,
      ciclos_cobrados: 1,
    });
    const r = resumenRecurrentes([m("activa", "2026-12-05"), m("activa", "2027-01-05"), m("revocada", "2026-11-05")], "2026-12-13");
    expect(r.activos).toBe(2);
    expect(r.mensualPesos).toBe(10);
    expect(r.atrasados).toHaveLength(1);
    expect(r.proximos).toHaveLength(1);
    expect(r.pausadosORevocados).toBe(1);
  });
});
