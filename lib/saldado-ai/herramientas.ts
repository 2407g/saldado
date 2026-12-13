/**
 * Herramientas de Saldado AI: las mismas 3 herramientas públicas del MCP
 * (cartera, estatus, cobro CoDi por QR/enlace) más `saldado_negociar_plan`,
 * que solo CALCULA un plan de pagos con la política del negocio (no escribe),
 * y las consultas de solo lectura de `./consultas` (conciliación, riesgo,
 * mensualidades).
 *
 * Todo corre contra la cartera demo y con los candados del modo público de
 * `/api/mcp` (lib/mcp/modo-publico.ts): sin WhatsApp, sin SMS, sin voz. La
 * única excepción es el chat del tablero (`conPush`): ahí el cobro puede
 * salir como aviso Push CoDi al número que escribió el usuario, igual que el
 * botón Push del tablero demo, con su propio límite por IP.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DEMO_NEGOCIO_ID, getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { negociar, etiquetaFrecuencia, type IntencionDeudor, type PoliticaCobranza } from "@/lib/cobranza/policy";
import { sumarDiasMxIso } from "@/lib/dates-mx";
import { aliasNombreCliente } from "@/lib/demo-filtro";
import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp/server-core";
import { HERRAMIENTA_ESCRITURA_PUBLICA, PUBLIC_TOOLS, prepararArgsPublicos } from "@/lib/mcp/modo-publico";
import { checkRateLimit } from "@/lib/rate-limit";
import { CONSULTAS, NOMBRES_CONSULTAS, ejecutarConsulta, fechaMx } from "./consultas";

/** Definición de herramienta en el formato de la Messages API de Anthropic. */
export interface HerramientaModelo {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export const HERRAMIENTA_NEGOCIAR = "saldado_negociar_plan";

const NEGOCIAR_DEF: HerramientaModelo = {
  name: HERRAMIENTA_NEGOCIAR,
  description:
    "Calcula, con la política de cobranza del negocio, un acuerdo para una cuenta: pago total, pronto pago con descuento o parcialidades con calendario. No cobra ni guarda nada; para cobrar el primer pago usa después saldado_generar_cobro_codi con ese monto.",
  input_schema: {
    type: "object",
    properties: {
      cuentaId: { type: "string", description: "UUID de la cuenta (sale de saldado_listar_cartera)." },
      tipo: { type: "string", enum: ["pagar_total", "pronto_pago", "parcialidades"] },
      cantidad: { type: "integer", minimum: 2, maximum: 12, description: "Número de pagos si tipo es parcialidades." },
    },
    required: ["cuentaId", "tipo"],
  },
};

/** Las herramientas que ve el modelo, en el orden en que se le ofrecen. */
export function herramientasModelo(conPush = false): HerramientaModelo[] {
  const publicas = MCP_TOOLS.filter((t) => PUBLIC_TOOLS.has(t.name)).map((t) => {
    const schema = JSON.parse(JSON.stringify(t.inputSchema)) as { properties?: Record<string, unknown> };
    // El modelo no debe ofrecer canales que el modo público ignora.
    if (schema.properties) {
      delete schema.properties.negocioId;
      if (conPush && t.name === HERRAMIENTA_ESCRITURA_PUBLICA) {
        schema.properties.telefono = { type: "string", description: "Celular MX de 10 dígitos que dio el usuario; solo con metodo pn." };
        schema.properties.metodo = { type: "string", enum: ["qr", "enlace", "pn"], default: "enlace" };
      } else {
        delete schema.properties.telefono;
        schema.properties.metodo = { type: "string", enum: ["qr", "enlace"], default: "qr" };
      }
    }
    return { name: t.name, description: t.description, input_schema: schema as Record<string, unknown> };
  });
  return [...publicas, NEGOCIAR_DEF, ...CONSULTAS];
}

export interface CuotaPlan {
  numero: number;
  fecha: string;
  montoPesos: number;
}

/** Arma el calendario: la primera cuota hoy y el resto repartido en partes iguales. */
export function calendarioPlan(
  saldoCentavos: number,
  primeraCentavos: number,
  parcialidades: number,
  politica: PoliticaCobranza,
  hoy: Date = new Date(),
): CuotaPlan[] {
  const cuotas: CuotaPlan[] = [{ numero: 1, fecha: sumarDiasMxIso(0, hoy), montoPesos: primeraCentavos / 100 }];
  const restantes = parcialidades - 1;
  if (restantes <= 0) return cuotas;
  const resto = Math.max(0, saldoCentavos - primeraCentavos);
  const base = Math.floor(resto / restantes);
  const residuo = resto - base * restantes;
  for (let i = 1; i <= restantes; i++) {
    const centavos = base + (i === restantes ? residuo : 0);
    cuotas.push({ numero: i + 1, fecha: sumarDiasMxIso(i * politica.diasEntrePagos, hoy), montoPesos: centavos / 100 });
  }
  return cuotas;
}

const NegociarInput = z.object({
  cuentaId: z.string().uuid(),
  tipo: z.enum(["pagar_total", "pronto_pago", "parcialidades"]),
  cantidad: z.number().int().min(2).max(12).optional(),
});

async function negociarPlan(sb: SupabaseClient, input: Record<string, unknown>): Promise<unknown> {
  const parsed = NegociarInput.safeParse(input);
  if (!parsed.success) throw new Error("Indica cuentaId (UUID) y tipo: pagar_total, pronto_pago o parcialidades.");
  const { cuentaId, tipo, cantidad } = parsed.data;

  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, cliente_nombre, concepto, monto_centavos, pagado_centavos, estatus, origen")
    .eq("id", cuentaId)
    .eq("negocio_id", DEMO_NEGOCIO_ID)
    .maybeSingle();
  if (!cuenta) throw new Error("Cuenta no encontrada en la cartera demo.");

  const saldo = Math.max(0, Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0));
  if (cuenta.estatus === "pagada" || saldo <= 0) throw new Error("La cuenta ya está liquidada al 100%.");

  const politica = await getPoliticaNegocio(sb, DEMO_NEGOCIO_ID);
  const intencion: IntencionDeudor = tipo === "parcialidades" ? { tipo, cantidad } : { tipo };
  const r = negociar(saldo, intencion, politica);
  const parcialidades = r.politica === "parcialidades" || r.politica === "contraoferta" ? r.parcialidades : 1;

  return {
    cuentaId,
    clienteNombre: aliasNombreCliente(String(cuenta.cliente_nombre ?? ""), cuenta.origen as string | null),
    concepto: cuenta.concepto,
    saldoPesos: saldo / 100,
    acuerdo: r.politica,
    dentroDePolitica: r.politica !== "contraoferta",
    descuentoPorcentaje: Math.round(r.descuento * 100),
    cobrarHoyPesos: r.montoCobroCentavos / 100,
    calendario: calendarioPlan(
      r.descuento > 0 ? r.montoCobroCentavos : saldo,
      r.montoCobroCentavos,
      parcialidades,
      politica,
    ),
    politica: {
      maxParcialidades: politica.maxParcialidades,
      frecuencia: etiquetaFrecuencia(politica.diasEntrePagos),
      primerPagoMinimoPorcentaje: Math.round(politica.minPrimerPago * 100),
      descuentoProntoPagoMaxPorcentaje: Math.round(politica.maxDescuentoProntoPago * 100),
    },
    resumen: r.resumen,
  };
}

/**
 * Ejecuta una herramienta pedida por el modelo. Lanza `Error` con un mensaje
 * legible si no está permitida o falla; el agente se lo devuelve al modelo.
 */
export async function ejecutarHerramienta(
  sb: SupabaseClient,
  origin: string,
  ip: string,
  nombre: string,
  input: Record<string, unknown>,
  conPush = false,
): Promise<unknown> {
  if (nombre === HERRAMIENTA_NEGOCIAR) return negociarPlan(sb, input);
  if (NOMBRES_CONSULTAS.has(nombre)) return ejecutarConsulta(sb, nombre, input, fechaMx(new Date().toISOString()));
  if (!PUBLIC_TOOLS.has(nombre)) {
    throw new Error("Esa acción requiere la llave del dueño del negocio; en esta demo hay cartera, estatus, planes, cobros por QR o enlace, conciliación, riesgo y mensualidades.");
  }
  const telPush = telefonoPush(conPush, nombre, input);
  const preparado = prepararArgsPublicos(nombre, input);
  const args = telPush ? { ...preparado.args, metodo: "pn" } : preparado.args;
  const aviso = telPush ? null : preparado.aviso;
  if (nombre === HERRAMIENTA_ESCRITURA_PUBLICA) {
    // Mismo cupo que el MCP público: 5 cobros por minuto por IP, sumando ambos.
    const rl = await checkRateLimit(`mcp:public-write:${ip}`, 5, 60_000, { failClosed: true });
    if (!rl.ok) throw new Error("Límite de la demo alcanzado (máx. 5 cobros por minuto). Intenta en un momento.");
  }
  if (telPush) {
    const rlPush = await checkRateLimit(`saldado-ai:push:${ip}`, 3, 60_000, { failClosed: true });
    if (!rlPush.ok) throw new Error("Límite de avisos al celular alcanzado (máx. 3 por minuto). Intenta en un momento.");
  }
  const data = await executeMcpTool(sb, DEMO_NEGOCIO_ID, origin, nombre, args, true, telPush);
  return aviso && data && typeof data === "object" ? { ...(data as Record<string, unknown>), aviso } : data;
}

/** Teléfono para Push CoDi: solo en el chat del tablero, con metodo pn y un número escrito por el usuario. */
export function telefonoPush(conPush: boolean, nombre: string, input: Record<string, unknown>): string | undefined {
  if (!conPush || nombre !== HERRAMIENTA_ESCRITURA_PUBLICA || input.metodo !== "pn") return undefined;
  const tel = typeof input.telefono === "string" ? input.telefono.replace(/\D/g, "") : "";
  if (!/^(52)?\d{10}$/.test(tel)) throw new Error("Para el aviso al celular necesito un número mexicano de 10 dígitos.");
  return tel.slice(-10);
}
