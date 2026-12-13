/**
 * Consultas de solo lectura de Saldado AI sobre la cartera demo: conciliación
 * (quién pagó y quién debe, con o sin CFDI), reporte de riesgo y recuperación
 * por antigüedad, y cobros recurrentes con los que se atrasaron. Nada aquí
 * escribe ni mueve dinero; los cálculos son funciones puras para probarlas.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { aliasNombreCliente, esCuentaDePrueba } from "@/lib/demo-filtro";
import type { HerramientaModelo } from "./herramientas";

export interface CuentaFila {
  id: string;
  cliente_nombre: string | null;
  concepto: string | null;
  monto_centavos: number;
  pagado_centavos: number | null;
  estatus: string | null;
  origen: string | null;
  vence_el: string | null;
}
export interface CobroFila {
  id: string;
  cuenta_id: string | null;
  estatus: string | null;
  metodo: string | null;
  monto_centavos: number;
  pagado_el: string | null;
  creado_el: string | null;
}
export interface FacturaFila {
  cobro_id: string | null;
  uuid_cfdi: string | null;
}
export interface MandatoFila {
  cliente_nombre: string | null;
  concepto: string | null;
  monto_centavos: number;
  dia_cobro: number;
  estatus: string | null;
  proximo_cobro: string;
  ultimo_cobro_el: string | null;
  ciclos_cobrados: number | null;
}

const pesos = (c: number) => Number((c / 100).toFixed(2));
const saldoDe = (c: CuentaFila) => Math.max(0, Number(c.monto_centavos) - Number(c.pagado_centavos ?? 0));
const nombre = (c: CuentaFila) => aliasNombreCliente(String(c.cliente_nombre ?? ""), c.origen);

/** Fecha YYYY-MM-DD en Ciudad de México de un timestamp ISO. */
export function fechaMx(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(iso));
}

/** Días entre dos fechas YYYY-MM-DD (positivo si `hasta` es posterior). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

const PAGADO = new Set(["pagado", "pagada", "completado"]);

/** Conciliación: cobros pagados (en el periodo) con o sin CFDI, pendientes y quién sigue debiendo. */
export function conciliar(cuentas: CuentaFila[], cobros: CobroFila[], facturas: FacturaFila[], desde: string) {
  const reales = cuentas.filter((c) => !esCuentaDePrueba(c.origen));
  const porId = new Map(reales.map((c) => [c.id, c]));
  const conFactura = new Map(facturas.filter((f) => f.cobro_id).map((f) => [String(f.cobro_id), f.uuid_cfdi]));
  const visibles = cobros.filter((c) => c.cuenta_id && porId.has(c.cuenta_id));
  const vista = (c: CobroFila) => {
    const cuenta = porId.get(String(c.cuenta_id));
    return {
      cobroId: c.id,
      clienteNombre: cuenta ? nombre(cuenta) : "Cuenta",
      montoPesos: pesos(Number(c.monto_centavos)),
      metodo: c.metodo,
      estatus: c.estatus,
      pagadoEl: c.pagado_el,
      cfdi: conFactura.get(c.id) ? "emitido" : "sin CFDI",
    };
  };
  const pagados = visibles.filter((c) => PAGADO.has(String(c.estatus)) && c.pagado_el && fechaMx(c.pagado_el) >= desde);
  const pendientes = visibles.filter((c) => !PAGADO.has(String(c.estatus)));
  const deben = reales
    .filter((c) => saldoDe(c) > 0)
    .map((c) => ({ cuentaId: c.id, clienteNombre: nombre(c), saldoPesos: pesos(saldoDe(c)), estatus: c.estatus }))
    .sort((a, b) => b.saldoPesos - a.saldoPesos);
  return {
    desde,
    cobrado: { cobros: pagados.length, totalPesos: pesos(pagados.reduce((s, c) => s + Number(c.monto_centavos), 0)) },
    pagados: pagados.map(vista),
    pagadosSinCfdi: pagados.filter((c) => !conFactura.get(c.id)).length,
    cobrosPendientes: pendientes.slice(0, 10).map(vista),
    siguenDebiendo: deben,
    porCobrarPesos: pesos(reales.reduce((s, c) => s + saldoDe(c), 0)),
    nota: "El CFDI de prueba se timbra solo cuando pey confirma el pago; un pagado sin CFDI sigue en proceso o el negocio no tiene facturación activa.",
  };
}

/** Reporte de riesgo y recuperación por antigüedad de vencimiento. */
export function reporteRiesgo(cuentas: CuentaFila[], hoy: string) {
  const reales = cuentas.filter((c) => !esCuentaDePrueba(c.origen));
  const tramos = [
    { tramo: "Al corriente", min: -Infinity, max: 0 },
    { tramo: "1 a 30 días", min: 1, max: 30 },
    { tramo: "31 a 60 días", min: 31, max: 60 },
    { tramo: "Más de 60 días", min: 61, max: Infinity },
  ].map((t) => ({ ...t, cuentas: 0, saldoCentavos: 0 }));
  const riesgos: { cuentaId: string; clienteNombre: string; saldoPesos: number; diasVencida: number; riesgo: string }[] = [];
  let total = 0;
  let pagado = 0;
  for (const c of reales) {
    total += Number(c.monto_centavos);
    pagado += Math.min(Number(c.monto_centavos), Number(c.pagado_centavos ?? 0));
    const saldo = saldoDe(c);
    if (saldo === 0) continue;
    const dias = c.vence_el ? Math.max(0, diasEntre(c.vence_el, hoy)) : 0;
    const t = tramos.find((x) => dias >= x.min && dias <= x.max) ?? tramos[0]!;
    t.cuentas += 1;
    t.saldoCentavos += saldo;
    const riesgo = dias > 60 ? "alto" : dias > 30 ? "medio" : dias > 0 ? "bajo" : "al corriente";
    riesgos.push({ cuentaId: c.id, clienteNombre: nombre(c), saldoPesos: pesos(saldo), diasVencida: dias, riesgo });
  }
  riesgos.sort((a, b) => b.diasVencida - a.diasVencida || b.saldoPesos - a.saldoPesos);
  return {
    hoy,
    porAntiguedad: tramos.map((t) => ({ tramo: t.tramo, cuentas: t.cuentas, saldoPesos: pesos(t.saldoCentavos) })),
    recuperacion: {
      facturadoPesos: pesos(total),
      recuperadoPesos: pesos(pagado),
      porcentaje: total > 0 ? Math.round((pagado / total) * 100) : 0,
    },
    mayorRiesgo: riesgos.slice(0, 5),
  };
}

/** Cobros recurrentes: activos, próximos y los que ya debieron cobrarse y no se registraron. */
export function resumenRecurrentes(mandatos: MandatoFila[], hoy: string) {
  const vista = (m: MandatoFila) => ({
    clienteNombre: aliasNombreCliente(String(m.cliente_nombre ?? "")),
    concepto: m.concepto,
    montoPesos: pesos(Number(m.monto_centavos)),
    diaCobro: m.dia_cobro,
    estatus: m.estatus,
    proximoCobro: m.proximo_cobro,
    ciclosCobrados: Number(m.ciclos_cobrados ?? 0),
  });
  const activos = mandatos.filter((m) => m.estatus === "activa");
  return {
    hoy,
    activos: activos.length,
    mensualPesos: pesos(activos.reduce((s, m) => s + Number(m.monto_centavos), 0)),
    atrasados: activos.filter((m) => m.proximo_cobro < hoy).map(vista),
    proximos: activos.filter((m) => m.proximo_cobro >= hoy).sort((a, b) => a.proximo_cobro.localeCompare(b.proximo_cobro)).slice(0, 8).map(vista),
    pausadosORevocados: mandatos.filter((m) => m.estatus !== "activa").length,
    nota: "Un atrasado es un cobro cuya fecha ya pasó sin registrarse: el seguimiento (WhatsApp o Voz IA) se dispara desde el tablero.",
  };
}

export const CONSULTAS: HerramientaModelo[] = [
  {
    name: "saldado_conciliar",
    description:
      "Concilia la cartera: cobros pagados desde una fecha (con o sin CFDI emitido), cobros pendientes de pago y quién sigue debiendo. Solo lectura. Úsala para '¿quién me pagó hoy?', '¿qué falta facturar?' o '¿quién me debe todavía?'.",
    input_schema: {
      type: "object",
      properties: { desde: { type: "string", description: "Fecha YYYY-MM-DD; por defecto hoy." } },
    },
  },
  {
    name: "saldado_reporte_riesgo",
    description:
      "Reporte de riesgo y recuperación: saldo por antigüedad de vencimiento, porcentaje recuperado y las cuentas de mayor riesgo. Solo lectura.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "saldado_cobros_recurrentes",
    description:
      "Lista las mensualidades (cobros recurrentes con consentimiento): activas, próximos cobros y las atrasadas que requieren seguimiento. Solo lectura.",
    input_schema: { type: "object", properties: {} },
  },
];

export const NOMBRES_CONSULTAS = new Set(CONSULTAS.map((c) => c.name));

/** Ejecuta una consulta de solo lectura sobre el negocio demo. */
export async function ejecutarConsulta(sb: SupabaseClient, nombreTool: string, input: Record<string, unknown>, hoy: string) {
  const cuentasQ = () =>
    sb
      .from("cuentas_por_cobrar")
      .select("id, cliente_nombre, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .limit(200);

  if (nombreTool === "saldado_reporte_riesgo") {
    const { data, error } = await cuentasQ();
    if (error) throw new Error("No pude leer la cartera.");
    return reporteRiesgo((data ?? []) as CuentaFila[], hoy);
  }

  if (nombreTool === "saldado_conciliar") {
    const desde = typeof input.desde === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.desde) ? input.desde : hoy;
    const [cuentas, cobros] = await Promise.all([
      cuentasQ(),
      sb
        .from("cobros")
        .select("id, cuenta_id, estatus, metodo, monto_centavos, pagado_el, creado_el")
        .eq("negocio_id", DEMO_NEGOCIO_ID)
        .order("creado_el", { ascending: false })
        .limit(200),
    ]);
    if (cuentas.error || cobros.error) throw new Error("No pude leer los cobros.");
    const ids = (cobros.data ?? []).map((c) => String(c.id));
    const facturas = ids.length
      ? await sb.from("facturas").select("cobro_id, uuid_cfdi").in("cobro_id", ids)
      : { data: [], error: null };
    return conciliar(
      (cuentas.data ?? []) as CuentaFila[],
      (cobros.data ?? []) as CobroFila[],
      (facturas.error ? [] : (facturas.data ?? [])) as FacturaFila[],
      desde,
    );
  }

  if (nombreTool === "saldado_cobros_recurrentes") {
    const { data, error } = await sb
      .from("autorizaciones_recurrentes")
      .select("cliente_nombre, concepto, monto_centavos, dia_cobro, estatus, proximo_cobro, ultimo_cobro_el, ciclos_cobrados")
      .eq("negocio_id", DEMO_NEGOCIO_ID)
      .limit(100);
    if (error) throw new Error("No pude leer las mensualidades.");
    return resumenRecurrentes((data ?? []) as MandatoFila[], hoy);
  }

  throw new Error("Consulta no disponible.");
}
