/**
 * Herramientas de Saldado AI: las mismas 3 herramientas públicas del MCP
 * (cartera, estatus, cobro CoDi por QR/enlace) más `saldado_negociar_plan`,
 * que solo CALCULA un plan de pagos con la política del negocio (no escribe),
 * y las consultas de solo lectura de `./consultas` (conciliación, riesgo,
 * mensualidades).
 *
 * Todo corre contra la cartera demo y con los candados del modo público de
 * `/api/mcp` (lib/mcp/modo-publico.ts): sin WhatsApp, sin SMS, sin voz. La
 * única excepción es `conPush` (código de jurado válido, ver ./jurado): ahí
 * el cobro puede salir como aviso Push CoDi al número que escribió el
 * usuario, con tope de $100 y cupos por minuto, por número y por día.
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
import { revisarCupoPush } from "./jurado";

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
export interface CobroRecordado {
  cobroId: string;
  numRef?: string;
  montoPesos?: number;
  metodo?: string;
  creadoEl?: string;
}

export interface ContextoOrden {
  /** Mensaje actual del usuario: de aquí sale el teléfono y la intención Push, no de la memoria del modelo. */
  mensaje?: string;
  /** Último cobro que este navegador recuerda (sobrevive recargas en localStorage). */
  ultimoCobroId?: string;
  /** Referencia exacta guardada al crear el cobro: manda en «¿ya pagó?» sin datos. */
  ultimoCobro?: CobroRecordado;
}

export async function ejecutarHerramienta(
  sb: SupabaseClient,
  origin: string,
  ip: string,
  nombre: string,
  input: Record<string, unknown>,
  conPush = false,
  contexto: ContextoOrden = {},
): Promise<unknown> {
  if (nombre === HERRAMIENTA_NEGOCIAR) return negociarPlan(sb, input);
  if (NOMBRES_CONSULTAS.has(nombre)) return ejecutarConsulta(sb, nombre, input, fechaMx(new Date().toISOString()));
  if (!PUBLIC_TOOLS.has(nombre)) {
    throw new Error("Esa acción requiere la llave del dueño del negocio; en esta demo hay cartera, estatus, planes, cobros por QR o enlace, conciliación, riesgo y mensualidades.");
  }
  const canal = resolverCanalCobro(conPush, nombre, input, contexto.mensaje ?? "");
  const telPush = canal.telefono;
  const preparado = prepararArgsPublicos(nombre, canal.input);
  const args = telPush ? { ...preparado.args, metodo: "pn" } : preparado.args;
  const aviso = telPush ? null : preparado.aviso;
  if (nombre === HERRAMIENTA_ESCRITURA_PUBLICA) {
    // Mismo cupo que el MCP público: 5 cobros por minuto por IP, sumando ambos.
    const rl = await checkRateLimit(`mcp:public-write:${ip}`, 5, 60_000, { failClosed: true });
    if (!rl.ok) throw new Error("Límite de la demo alcanzado (máx. 5 cobros por minuto). Intenta en un momento.");
  }
  if (telPush) await revisarCupoPush(ip, telPush);
  if (nombre === "saldado_estatus_pago") {
    const resolucion = await resolverEstatusReal(sb, args, contexto);
    if (resolucion.tipo !== "exacto") return resolucion.resultado;
    const data = await executeMcpTool(sb, DEMO_NEGOCIO_ID, origin, nombre, resolucion.args, true, telPush);
    return data && typeof data === "object"
      ? { ...(data as Record<string, unknown>), cobroExacto: resumenCobroHistorial(resolucion.cobro) }
      : data;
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

/** Extrae un celular MX de 10 dígitos escrito por el usuario (con o sin +52, espacios o guiones). */
export function extraerTelefono(texto: string): string | undefined {
  const limpio = texto.replace(/[^\d+]/g, " ");
  for (const candidato of limpio.split(/\s+/)) {
    const digitos = candidato.replace(/\D/g, "");
    if (/^(52)?\d{10}$/.test(digitos)) return digitos.slice(-10);
  }
  // Dictado por voz: dígitos separados por espacios, p. ej. "55 12 34 56 78" ya cubierto arriba por grupos;
  // si vienen pegados a palabras, busca la corrida larga.
  const corrida = texto.replace(/\D/g, " ").match(/(?:52\s*)?(?:\d[\s-]?){10}/);
  if (corrida) {
    const digitos = corrida[0].replace(/\D/g, "");
    if (/^(52)?\d{10}$/.test(digitos)) return digitos.slice(-10);
  }
  return undefined;
}

/** ¿El usuario pidió aviso Push al celular (y no solo enlace/QR)? */
export function pidePush(texto: string): boolean {
  const t = texto.toLowerCase();
  const niegaPush = /\bno\s+(por\s+)?push\b|\bsin\s+push\b|\bno\s+.*\baviso\b/.test(t);
  if (niegaPush) return false;
  if (/\b(enlace|link|qr)\b/.test(t) && !/push|aviso|notificaci/.test(t)) return false;
  return /push|aviso al celular|notificaci|m[aá]ndale el cobro|al (n[uú]mero|celular|tel[eé]fono)/.test(t);
}

export const MENSAJE_SIN_CODIGO_JURADO =
  "Para mandar el aviso Push CoDi a un celular primero activa el código de jurado con el botón «¿Tienes código de jurado?» abajo del chat. El código está documentado en las instrucciones de entrega del Portal del Hackatón. Sin código no mando Push: el cobro saldría solo por enlace o QR.";

/**
 * Canal determinista, sin depender de que el modelo elija bien `metodo`:
 * - Con código activo + teléfono del usuario + intención Push (o metodo pn) => Push CoDi (pn), nunca enlace.
 * - Push pedido sin código => error claro que apunta al botón y al Portal; no se degrada en silencio a enlace.
 * - Push pedido con código pero sin número => se pide el número; tampoco sale enlace.
 */
export function resolverCanalCobro(
  conPush: boolean,
  nombre: string,
  input: Record<string, unknown>,
  mensaje: string,
): { telefono?: string; input: Record<string, unknown> } {
  if (nombre !== HERRAMIENTA_ESCRITURA_PUBLICA) return { input };
  const telMensaje = extraerTelefono(mensaje);
  const telInput = typeof input.telefono === "string" ? extraerTelefono(input.telefono) : undefined;
  const telefono = telMensaje ?? telInput;
  const quierePush = pidePush(mensaje) || input.metodo === "pn" || Boolean(conPush && telefono && /c[oó]br/.test(mensaje.toLowerCase()));
  if (!quierePush) return { input };
  if (!conPush) throw new Error(MENSAJE_SIN_CODIGO_JURADO);
  if (!telefono) throw new Error("El aviso Push CoDi está activado, pero necesito el celular mexicano de 10 dígitos al que mando el cobro. Escríbelo y lo envío como Push, no como enlace.");
  const monto = Number(input.montoPesos ?? 0);
  if (Number.isFinite(monto) && monto > 100) {
    throw new Error("El aviso Push CoDi de la demo tiene tope de $100 por cobro. Pide $100 o menos y lo mando al celular.");
  }
  return { telefono, input: { ...input, metodo: "pn", telefono } };
}

export interface CobroHistorial {
  id: string;
  num_ref?: unknown;
  monto_centavos?: unknown;
  metodo?: unknown;
  estatus?: unknown;
  creado_el?: unknown;
}

export function etiquetaMetodoCobro(metodo: unknown): string {
  if (metodo === "pn") return "PUSH";
  if (metodo === "enlace") return "ENLACE";
  if (metodo === "qr") return "QR";
  return String(metodo ?? "CoDi").toUpperCase();
}

export function resumenCobroHistorial(c: CobroHistorial): {
  referencia: string;
  metodo: string;
  montoPesos: number;
  estado: string;
  hora: string | null;
} {
  return {
    referencia: String(c.num_ref ?? "—"),
    metodo: etiquetaMetodoCobro(c.metodo),
    montoPesos: Number(c.monto_centavos ?? 0) / 100,
    estado: String(c.estatus ?? "desconocido"),
    hora: typeof c.creado_el === "string" ? c.creado_el : null,
  };
}

export type ResolucionConsultaEstatus<T extends CobroHistorial> =
  | { tipo: "exacto"; cobro: T }
  | { tipo: "ambiguo"; candidatos: T[]; motivo: string }
  | { tipo: "no_encontrado"; motivo: string };

function referenciasMencionadas(mensaje: string): string[] {
  const refs = new Set<string>();
  for (const m of mensaje.matchAll(/\b(?:ref(?:erencia)?\.?\s*#?|#)\s*(\d{6,})\b/gi)) refs.add(m[1]);
  for (const m of mensaje.matchAll(/\b\d{7}\b/g)) refs.add(m[0]);
  return [...refs];
}

function montosMencionadosCentavos(mensaje: string): number[] {
  const montos = new Set<number>();
  for (const m of mensaje.matchAll(/\$\s*(\d+(?:\.\d{1,2})?)/g)) montos.add(Math.round(Number(m[1]) * 100));
  for (const m of mensaje.matchAll(/\b(\d+(?:\.\d{1,2})?)\s*pesos\b/gi)) montos.add(Math.round(Number(m[1]) * 100));
  return [...montos];
}

/**
 * Consulta exacta de estatus, sin elegir en silencio:
 * - referencia nombrada => esa referencia o no encontrado;
 * - monto nombrado => único exacto, o lista ambigua si hay varios;
 * - sin datos => referencia guardada en sesión persistente;
 * - sin guardada => pregunta cuál, listando recientes.
 */
export function resolverConsultaEstatus<T extends CobroHistorial>(
  cobros: T[],
  mensaje: string,
  ultimoCobro?: CobroRecordado,
  ultimoCobroId?: string,
): ResolucionConsultaEstatus<T> {
  const refs = referenciasMencionadas(mensaje);
  if (refs.length) {
    const encontrados = cobros.filter((c) => refs.includes(String(c.num_ref ?? "")));
    if (encontrados.length === 1) return { tipo: "exacto", cobro: encontrados[0] };
    if (encontrados.length > 1) return { tipo: "ambiguo", candidatos: encontrados, motivo: "varias_referencias" };
    return { tipo: "no_encontrado", motivo: `referencia_${refs.join("_")}` };
  }
  const montos = montosMencionadosCentavos(mensaje);
  if (montos.length) {
    const encontrados = cobros.filter((c) => montos.includes(Number(c.monto_centavos)));
    if (encontrados.length === 1) return { tipo: "exacto", cobro: encontrados[0] };
    if (encontrados.length > 1) return { tipo: "ambiguo", candidatos: encontrados, motivo: "varios_con_ese_monto" };
    return { tipo: "no_encontrado", motivo: "monto_sin_cobros" };
  }
  const guardadoId = ultimoCobro?.cobroId ?? ultimoCobroId;
  const guardadaRef = ultimoCobro?.numRef;
  const guardado = cobros.find(
    (c) => (guardadoId && c.id === guardadoId) || (guardadaRef && String(c.num_ref ?? "") === guardadaRef),
  );
  if (guardado) return { tipo: "exacto", cobro: guardado };
  if (guardadoId || guardadaRef) return { tipo: "no_encontrado", motivo: "referencia_guardada_no_en_historial" };
  if (cobros.length) return { tipo: "ambiguo", candidatos: cobros.slice(0, 5), motivo: "sin_referencia_guardada" };
  return { tipo: "no_encontrado", motivo: "historial_vacio" };
}

/** Compatibilidad: solo devuelve cobro cuando la consulta es exacta. */
export function elegirCobroHistorial<T extends CobroHistorial>(
  cobros: T[],
  mensaje: string,
  ultimoCobroId?: string,
): T | undefined {
  const r = resolverConsultaEstatus(cobros, mensaje, undefined, ultimoCobroId);
  return r.tipo === "exacto" ? r.cobro : undefined;
}

async function resolverEstatusReal(
  sb: SupabaseClient,
  args: Record<string, unknown>,
  contexto: ContextoOrden,
): Promise<
  | { tipo: "exacto"; cobro: CobroHistorial; args: Record<string, unknown> }
  | { tipo: "ambiguo" | "no_encontrado"; resultado: Record<string, unknown> }
> {
  const { data } = await sb
    .from("cobros")
    .select("id, num_ref, monto_centavos, metodo, estatus, creado_el")
    .eq("negocio_id", DEMO_NEGOCIO_ID)
    .order("creado_el", { ascending: false })
    .limit(100);
  const cobros = (data ?? []) as CobroHistorial[];
  const r = resolverConsultaEstatus(cobros, contexto.mensaje ?? "", contexto.ultimoCobro, contexto.ultimoCobroId);
  if (r.tipo === "exacto") {
    return { tipo: "exacto", cobro: r.cobro, args: { ...args, cobroId: r.cobro.id, cuentaId: undefined } };
  }
  if (r.tipo === "ambiguo") {
    return {
      tipo: "ambiguo",
      resultado: {
        consultaAmbigua: true,
        motivo: r.motivo,
        candidatos: r.candidatos.map(resumenCobroHistorial),
        pregunta: "Hay varios cobros que coinciden. Lista cada candidato con referencia, método, monto, hora y estado, y pregunta cuál referencia quiere revisar. No elijas uno en silencio.",
      },
    };
  }
  return {
    tipo: "no_encontrado",
    resultado: {
      consultaAmbigua: false,
      noEncontrado: true,
      motivo: r.motivo,
      pregunta: "Di que esa referencia o monto no aparece en el historial real de CoDi y pide la referencia exacta. No consultes otro cobro en su lugar.",
    },
  };
}
