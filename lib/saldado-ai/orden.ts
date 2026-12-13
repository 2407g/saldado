/**
 * "Orden completa" de Saldado AI: convierte los pasos que la IA ejecutó en
 * una línea de tiempo honesta (buscar deudor → plan → contacto → CoDi →
 * pago → saldo → CFDI → auditoría). Cada etapa sale de un resultado real de
 * herramienta; lo que todavía no ocurre se marca pendiente, nunca se finge.
 */

export interface PasoOrden {
  nombre: string;
  ok: boolean;
  resultado: unknown;
}

export type EstadoEtapa = "hecho" | "pendiente" | "tablero" | "error";

export interface EtapaOrden {
  id: string;
  titulo: string;
  estado: EstadoEtapa;
  detalle: string;
}

type Obj = Record<string, unknown>;

const PAGADO = new Set(["pagado", "pagada", "completado", "liquidado", "saldado"]);

const mxn = (n: unknown) => Number(n ?? 0).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

const obj = (v: unknown): Obj | null => (v && typeof v === "object" ? (v as Obj) : null);

/** Último paso de una herramienta (el más reciente manda). */
function ultimo(pasos: PasoOrden[], nombre: string): PasoOrden | undefined {
  for (let i = pasos.length - 1; i >= 0; i--) if (pasos[i]?.nombre === nombre) return pasos[i];
  return undefined;
}

/** ¿Estos pasos forman parte de una orden de cobro (plan, cobro o estado)? */
export function esOrden(pasos: PasoOrden[]): boolean {
  return pasos.some((p) =>
    ["saldado_negociar_plan", "saldado_generar_cobro_codi", "saldado_estatus_pago"].includes(p.nombre),
  );
}

/** Arma la línea de tiempo de la orden a partir de los pasos acumulados. */
export function etapasOrden(pasos: PasoOrden[]): EtapaOrden[] {
  const lista = ultimo(pasos, "saldado_listar_cartera");
  const plan = ultimo(pasos, "saldado_negociar_plan");
  const cobro = ultimo(pasos, "saldado_generar_cobro_codi");
  const estatus = ultimo(pasos, "saldado_estatus_pago");

  const rPlan = plan?.ok ? obj(plan.resultado) : null;
  const rCobro = cobro?.ok ? obj(cobro.resultado) : null;
  const rEst = estatus?.ok ? obj(estatus.resultado) : null;
  const cobroEst = obj(rEst?.cobro);
  const cuentaEst = obj(rEst?.cuenta);
  const factura = obj(rEst?.factura);
  const pagado = PAGADO.has(String(cobroEst?.estatus ?? "").toLowerCase());

  const etapa = (id: string, titulo: string, estado: EstadoEtapa, detalle: string): EtapaOrden => ({
    id,
    titulo,
    estado,
    detalle,
  });

  const deudor = String(rPlan?.clienteNombre ?? cuentaEst?.clienteNombre ?? "el deudor");

  return [
    lista
      ? etapa("buscar", "Encontrar al deudor y su saldo", lista.ok ? "hecho" : "error", lista.ok
          ? rPlan
            ? `${deudor} debe ${mxn(rPlan.saldoPesos)}`
            : "Cartera consultada"
          : "No se pudo leer la cartera")
      : etapa("buscar", "Encontrar al deudor y su saldo", "pendiente", "Aún no consulta la cartera"),
    plan
      ? etapa("plan", "Acordar el plan de pagos", plan.ok ? "hecho" : "error", plan.ok
          ? String(rPlan?.resumen ?? `Hoy ${mxn(rPlan?.cobrarHoyPesos)}`)
          : String(plan.resultado ?? "No se pudo calcular el plan"))
      : etapa("plan", "Acordar el plan de pagos", "pendiente", "Sin plan todavía"),
    etapa(
      "contacto",
      "Escribirle o llamarle al deudor",
      "tablero",
      "WhatsApp y llamada con Voz IA salen desde el tablero, con la llave del negocio",
    ),
    cobro
      ? etapa("codi", "Mandar el cobro CoDi", cobro.ok ? "hecho" : "error", cobro.ok
          ? `${mxn(rCobro?.montoPesos)} por ${rCobro?.metodo === "enlace" ? "enlace" : "QR"}, ref. ${String(rCobro?.numRef ?? "—")}`
          : String(cobro.resultado ?? "No se pudo generar el cobro"))
      : etapa("codi", "Mandar el cobro CoDi", "pendiente", "Sin cobro todavía"),
    etapa(
      "pago",
      "Recibir el pago",
      pagado ? "hecho" : "pendiente",
      pagado ? "pey confirmó el pago" : rEst ? "Todavía no paga" : "Esperando a que pague; pregunta “¿Ya pagó?”",
    ),
    etapa(
      "saldo",
      "Actualizar saldo y pipeline",
      pagado ? "hecho" : "pendiente",
      pagado && cuentaEst ? `Saldo ahora ${mxn(cuentaEst.saldoPesos)}` : "Se actualiza solo cuando pey confirma el pago",
    ),
    etapa(
      "cfdi",
      "Emitir el CFDI (modo prueba)",
      factura?.uuid_cfdi ? "hecho" : "pendiente",
      factura?.uuid_cfdi ? `Folio ${String(factura.uuid_cfdi).slice(0, 8)}…` : "Se timbra solo al confirmarse el pago",
    ),
    etapa(
      "auditoria",
      "Dejar el registro de auditoría",
      pagado && rEst?.merkle ? "hecho" : "pendiente",
      pagado && rEst?.merkle ? "Recibo verificable generado" : "Se genera con el pago confirmado",
    ),
  ];
}
