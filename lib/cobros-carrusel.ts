/**
 * Helpers puros del carrusel de cobros reales de la portada (Tanda 4): el orden
 * en que se muestran las tarjetas. Viven fuera de la ruta porque un route.ts de
 * Next solo puede exportar los handlers HTTP y su configuración.
 */

// Un cobro pagado hace menos de 10 min va primero aunque sea de prueba: es el
// que un juez acaba de pagar con "Cóbrame $1.00" y espera verlo arriba.
const VENTANA_RECIENTE_MS = 10 * 60_000;

/**
 * Orden del carrusel (Tanda 4, B1): primero lo recién pagado, luego los cobros
 * de cuentas que no son de prueba y al final los de prueba; dentro de cada
 * grupo, por fecha de pago descendente.
 */
export function ordenarCobrosCarrusel<T extends { esPrueba: boolean; pagadoEl: string | null; creadoEl: string }>(
  cobros: T[],
  ahoraMs: number = Date.now(),
): T[] {
  const fecha = (c: T) => new Date(c.pagadoEl ?? c.creadoEl).getTime() || 0;
  const grupo = (c: T) => (ahoraMs - fecha(c) < VENTANA_RECIENTE_MS ? 0 : c.esPrueba ? 2 : 1);
  return [...cobros].sort((a, b) => grupo(a) - grupo(b) || fecha(b) - fecha(a));
}
