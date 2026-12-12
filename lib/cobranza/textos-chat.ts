/**
 * Textos que el agente de cobranza devuelve al chat cuando el deudor pide
 * otra fecha. Viven aparte de la ruta para poder probarlos sin base de datos.
 *
 * En modo visitante (jurado en /demo) no se guarda ningún seguimiento, así que
 * el texto no puede afirmar que la llamada "quedó agendada". La fecha ISO no
 * va en el chat: ya viaja en el JSON (`seguimiento.fechaIso`) y en el log.
 */
export function textoReagendar(esAdmin: boolean, fechaTexto: string): string {
  return esAdmin
    ? `Perfecto, dejé agendada la llamada automática para el ${fechaTexto}. Sin cargos hoy.`
    : `Perfecto, te llamaríamos el ${fechaTexto}. Sin cargos hoy. (En la demo no se agenda ninguna llamada real.)`;
}
