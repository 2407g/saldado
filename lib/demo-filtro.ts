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
const ORIGENES_PRUEBA = new Set(["piloto", "agenda_visitante"]);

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
