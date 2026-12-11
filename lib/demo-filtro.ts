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
