/**
 * Helpers PUROS de mensajería (sin I/O, sin secretos, sin `server-only`).
 *
 * Viven separados de `twilio.ts` a propósito: ese módulo importa `serverEnv`
 * (`lib/env.ts`, marcado `server-only`), así que no puede entrar al bundle de
 * cliente. El tablero `/demo` (componente de cliente) solo necesita traducir
 * un código de error a texto legible, de modo que esa lógica pura vive aquí y
 * `twilio.ts` la re-exporta para el lado servidor. Sin esta separación,
 * `next build` falla con "You're importing a component that needs server-only".
 */

/**
 * Sanea errores del proveedor: Twilio devuelve el Account SID en texto plano
 * en sus mensajes ("Account AC… exceeded the 5 daily messages limit").
 * Nunca se propaga el mensaje crudo a logs, bitácora ni respuestas: solo un
 * código genérico. El detalle técnico queda en `console.error` del servidor.
 */
export function sanitizeTwilioError(raw?: string | null): string {
  const msg = (raw ?? "").toLowerCase();
  if (/exceed|limit|quota|63007|63038/.test(msg)) return "limite_diario_twilio";
  if (/invalid|not a valid|not verified|21211|21608/.test(msg)) return "destinatario_invalido";
  if (/unreachable|not reachable/.test(msg)) return "destinatario_no_alcanzable";
  return "envio_fallido";
}

/**
 * Mensaje humano para un código de fallo de envío (nunca el mensaje crudo
 * del proveedor). El fallo debe verse como error, no como éxito: antes un
 * envío fallido se mostraba en verde ("Cobro generado…") porque la ruta
 * respondía 200 con `okEnvio: false` y el cliente lo trataba como ok.
 */
export function mensajeErrorEnvioHumano(codigo?: string | null): string {
  switch ((codigo ?? "").trim()) {
    case "limite_diario_twilio":
      return "No se envió el mensaje: se alcanzó el límite diario de Twilio (5 mensajes). El cobro CoDi sí quedó generado; reintenta mañana o usa el enlace de pago.";
    case "destinatario_invalido":
      return "No se envió el mensaje: el número de destino no es válido o no está verificado. Revisa el celular e inténtalo de nuevo.";
    case "destinatario_no_alcanzable":
      return "No se envió el mensaje: el número de destino no es alcanzable por WhatsApp/SMS en este momento.";
    case "telefono_invalido":
      return "No se envió el mensaje: falta un celular mexicano válido de 10 dígitos.";
    case "rate_limited":
      return "Demasiados recordatorios seguidos: espera unos minutos antes de reintentar.";
    default:
      return "No se pudo enviar el mensaje por WhatsApp/SMS. El cobro CoDi sí quedó generado; usa el enlace de pago.";
  }
}
