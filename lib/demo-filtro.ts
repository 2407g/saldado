/**
 * Filtro consistente de cuentas de prueba/desarrollo para que UI, API y MCP
 * cuenten la misma historia (Tanda 1 de limpieza final):
 *   - `esCuentaDePrueba`: oculta de la cartera pública (Deudores, MCP
 *     `saldado_listar_cartera`) las cuentas efímeras de un visitante
 *     (`agenda_visitante`) o del "Cóbrame" de prueba (`piloto`).
 *   - `aliasNombreCliente`: los cobros/CFDI YA liquidados de esas cuentas
 *     NUNCA se ocultan (son evidencia real de ejecución en producción) — solo
 *     se sustituye el nombre real por un alias neutro en las vistas públicas
 *     y en MCP.
 */
// "mcp": cada cuenta que un agente/juez crea desde el MCP público ("cóbrale
// $50 a Juan") sin API key — se queda en la cartera compartida de la demo si
// no se trata como de prueba, igual que piloto/agenda_visitante.
const ORIGENES_PRUEBA = new Set(["piloto", "agenda_visitante", "mcp"]);

export function esCuentaDePrueba(origen: string | null | undefined): boolean {
  return Boolean(origen && ORIGENES_PRUEBA.has(origen));
}

const ALIAS_CLIENTE_PILOTO = "Cliente piloto";

// Nombre real del desarrollador usado al probar "Cóbrame" en vivo durante el
// hackatón (origen=piloto): nunca debe aparecer en una vista pública ni en
// MCP, aunque el filtro de origen falle o el texto venga de un campo libre
// (p. ej. `detalle` de logs_auditoria). Regex `g` es stateful (lastIndex) en
// `.test()`/`.exec()` repetidos sobre el MISMO objeto — aquí se crea uno
// nuevo en cada llamada para no arrastrar estado entre invocaciones.
const NOMBRE_REAL_SOURCE = "german(\\s+arturo\\s+torres\\s+alvarado)?";

/** Para un `cliente_nombre` exacto: alias completo si la cuenta es de prueba. */
export function aliasNombreCliente(nombre: string, origen?: string | null): string {
  if (esCuentaDePrueba(origen) || new RegExp(NOMBRE_REAL_SOURCE, "i").test(nombre)) return ALIAS_CLIENTE_PILOTO;
  return nombre;
}

const CONCEPTO_PRUEBA = "Servicio de prueba";

/** Para un `concepto` exacto: alias neutro si la cuenta es de prueba (ej. "Prueba de jurado" -> "Servicio de prueba"). */
export function aliasConceptoCliente(concepto: string, origen?: string | null): string {
  return esCuentaDePrueba(origen) ? CONCEPTO_PRUEBA : concepto;
}

/** Para texto libre (p. ej. `detalle` de logs_auditoria): sustituye solo la coincidencia. */
export function sanitizeNombreRealEnTexto(texto: string): string {
  return texto.replace(new RegExp(NOMBRE_REAL_SOURCE, "gi"), ALIAS_CLIENTE_PILOTO);
}

// Estas 4 acciones de auditoría embeben el nombre del cliente como primer
// segmento de `detalle` ("{nombre} · resto": monto, teléfono enmascarado,
// canal o "ejecutado"). Durante las pruebas del equipo ese nombre fue
// literalmente "Prueba <algo>" — nunca el alias por cuentaId porque esas
// filas son anteriores a la limpieza de Tanda 1, o su cuentaId quedó
// mutilado por el bug de sanitizePhoneText sobre UUIDs (ya corregido).
const ACCIONES_CON_NOMBRE_EN_DETALLE = new Set([
  "piloto.iniciado",
  "cuenta.creada",
  "autorizacion.creada",
  "autorizacion.simulacion_corte",
]);

/**
 * Sustituye el primer segmento de `detalle` por el alias SOLO si es
 * obviamente un nombre de prueba del propio equipo ("Prueba ..."). Nunca
 * toca el resto del texto ni nombres reales de clientes — a diferencia de
 * `sanitizeNombreRealEnTexto`, que persigue un nombre fijo conocido, esto
 * cubre cualquier variante ("Prueba QR", "Prueba Boton Corte", etc.) sin
 * tener que listarlas a mano.
 */
export function sanitizeNombrePruebaEnDetalle(accion: string, detalle: string): string {
  if (!ACCIONES_CON_NOMBRE_EN_DETALLE.has(accion)) return detalle;
  const idx = detalle.indexOf(" · ");
  if (idx <= 0) return detalle;
  const nombre = detalle.slice(0, idx);
  if (/^prueba\b/i.test(nombre)) {
    return ALIAS_CLIENTE_PILOTO + detalle.slice(idx);
  }
  return detalle;
}

// `cuenta=<uuid>` aparece en el `detalle` de muchas acciones (agente.negociacion,
// vapi.llamada, seguimiento.programado, etc.). Nunca es información útil para
// un juez — ni siquiera cuando el UUID está intacto — así que se oculta por
// completo en la vista, en vez de intentar distinguir caso por caso cuáles
// quedaron mutilados por el bug (ya corregido) de `sanitizePhoneText`.
const CUENTA_ID_FRAGMENTO = /\bcuenta=.*?(?=\s+\S+=|$)/gi;

/** Quita cualquier fragmento `cuenta=...` de un `detalle` de auditoría, sin tocar el resto del texto. */
export function ocultarCuentaIdEnDetalle(detalle: string): string {
  return detalle.replace(CUENTA_ID_FRAGMENTO, "").replace(/\s{2,}/g, " ").trim();
}

const FIN_LLAMADA_ES: Record<string, string> = {
  "twilio-failed-to-connect-call": "No se pudo conectar la llamada",
  "customer-ended-call": "El cliente colgó",
  "customer-did-not-answer": "El cliente no contestó",
  "assistant-ended-call": "Terminó normal",
  "assistant-forwarded-call": "Transferida",
  "exceeded-max-duration": "Se agotó el tiempo máximo",
  "silence-timed-out": "Silencio prolongado",
};

// El resumen de reportes viejos de Vapi (antes de fijar el analysisPlan en
// español) quedó en inglés; en vez de traducir texto libre arbitrario, se
// detecta por palabras delatoras y se sustituye por un texto genérico fijo.
const RESUMEN_INGLES_HINT = /\b(the|and|assistant|called|offered|collect|customer|charge|pending)\b/i;
const RESUMEN_GENERICO_ES = "Llamada de cobranza, se envió enlace de pago CoDi.";

/**
 * Limpia el `detalle` de `vapi.reporte` ("{duración}s · fin=... · {resumen}"):
 * traduce el motivo de fin conocido (o "Otro motivo" si no se reconoce) y, si
 * el resumen quedó en inglés, lo reemplaza por un texto genérico en español.
 */
/** Nombre libre para una cuenta nueva vía MCP: 60 caracteres máximo, sin saltos de línea (rompían el layout de Deudores/Cobros CoDi). */
export function limpiarNombreLibreMcp(nombre: string): string {
  return nombre.replace(/\s*\n+\s*/g, " ").trim().slice(0, 60);
}

/**
 * Tope de monto para cuentas NUEVAS creadas vía MCP en modo público (sin API
 * key): sin esto, cualquier visitante podía generar un cobro CoDi real por
 * cualquier cantidad contra la cuenta pey del negocio demo.
 */
/** Tope por cobro de cuenta nueva en la demo pública (MCP sin llave y Saldado AI). */
export const TOPE_DEMO_PESOS = 100;

export function validarMontoNuevaCuentaMcp(montoPesos: number, publicMode: boolean): void {
  if (publicMode && montoPesos > TOPE_DEMO_PESOS) {
    throw new Error(`En modo demo público el monto máximo por cobro de cuenta nueva es $${TOPE_DEMO_PESOS}.00 MXN.`);
  }
}

export function limpiarReporteVapi(accion: string, detalle: string): string {
  if (accion !== "vapi.reporte") return detalle;
  return detalle
    .split(" · ")
    .map((parte) => {
      if (parte.startsWith("fin=")) {
        const razon = parte.slice(4);
        return `Motivo: ${FIN_LLAMADA_ES[razon] ?? "Otro motivo"}`;
      }
      return RESUMEN_INGLES_HINT.test(parte) ? RESUMEN_GENERICO_ES : parte;
    })
    .join(" · ");
}

// Personajes inventados (nombres comunes, ninguno de una persona conocida) que
// sustituyen a "Cliente piloto / Cobro de prueba" SOLO en la capa de
// presentación del carrusel de cobros reales y su modal. El cobro, el CFDI y
// el registro de pey no cambian; la sección avisa que los nombres son de la demo.
const PERSONAJES_DEMO: ReadonlyArray<{ nombre: string; concepto: string }> = [
  { nombre: "Luis Hernández", concepto: "Afinación menor" },
  { nombre: "Sofía Ramírez", concepto: "Cambio de balatas" },
  { nombre: "Jorge Méndez", concepto: "Servicio de frenos" },
  { nombre: "Daniela Castro", concepto: "Alineación y balanceo" },
  { nombre: "Miguel Ortega", concepto: "Cambio de aceite" },
  { nombre: "Valeria Soto", concepto: "Diagnóstico eléctrico" },
  { nombre: "Ricardo Vega", concepto: "Cambio de llantas" },
  { nombre: "Andrea Molina", concepto: "Afinación mayor" },
];

/**
 * Personaje de demostración estable para un cobro: el mismo `cobroId` siempre
 * da el mismo nombre (hash FNV-1a de 32 bits, módulo el tamaño de la lista),
 * para que la tarjeta y el modal digan lo mismo en cada visita.
 */
export function personajeDemoPorCobro(cobroId: string): { nombre: string; concepto: string } {
  let h = 0x811c9dc5;
  for (let i = 0; i < cobroId.length; i++) {
    h ^= cobroId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return PERSONAJES_DEMO[h % PERSONAJES_DEMO.length];
}

// Fragmentos técnicos de `detalle` que la bitácora pública muestra en español.
// Se aplica al pintar (después de detectar fallas), así que no cambia la
// lógica que busca "canal=ninguno" para contar envíos fallidos.
const DETALLE_LEGIBLE: Array<[RegExp, string]> = [
  [/\bcanal=ninguno(\s+fallo)?\b/gi, "No se pudo enviar por ningún canal"],
  [/\bfin=/g, "Motivo: "],
];

/** Texto legible para la columna "Detalle" de la vista Voz IA. */
export function detalleLegibleVoz(detalle: string): string {
  return DETALLE_LEGIBLE.reduce((txt, [re, rep]) => txt.replace(re, rep), detalle);
}

const UUID_RE = /(call=)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/**
 * Parte el detalle en texto y UUIDs: cada UUID se muestra corto y el completo
 * queda para el `title`. Solo `call=<uuid>` se etiqueta "Llamada ·"; cualquier
 * otro UUID (CFDI, cobro) conserva su prefijo y se acorta a "…" + 6 caracteres.
 */
export function partirUuidsDetalle(
  detalle: string,
): Array<{ tipo: "texto"; texto: string } | { tipo: "uuid"; corto: string; completo: string }> {
  const partes: Array<{ tipo: "texto"; texto: string } | { tipo: "uuid"; corto: string; completo: string }> = [];
  let ultimo = 0;
  for (const m of detalle.matchAll(UUID_RE)) {
    const idx = m.index ?? 0;
    if (idx > ultimo) partes.push({ tipo: "texto", texto: detalle.slice(ultimo, idx) });
    const uuid = m[2];
    const fin = uuid.slice(-6);
    partes.push({ tipo: "uuid", corto: m[1] ? `Llamada ·${fin}` : `…${fin}`, completo: uuid });
    ultimo = idx + m[0].length;
  }
  if (ultimo < detalle.length) partes.push({ tipo: "texto", texto: detalle.slice(ultimo) });
  return partes;
}
