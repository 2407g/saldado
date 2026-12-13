/**
 * Código de jurado de Saldado AI: el aviso Push CoDi al celular solo se
 * activa con el código guardado en la variable de servidor
 * `SALDADO_CODIGO_JURADO`. Sin variable, el aviso queda apagado para todos.
 *
 * Además del tope de $100 por cobro, los avisos tienen límites por día:
 * en total, por número y por IP, y las revisiones del código se limitan por IP.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { checkRateLimit } from "@/lib/rate-limit";

export type EstadoJurado = "ok" | "sin-codigo" | "incorrecto" | "bloqueado" | "apagado";

const DIA_MS = 24 * 60 * 60 * 1000;
export const AVISOS_POR_DIA = 20;
export const AVISOS_POR_NUMERO_DIA = 3;

function huella(texto: string): Buffer {
  return createHash("sha256").update(texto.trim().toUpperCase()).digest();
}

/** Compara en tiempo constante, sin distinguir mayúsculas ni espacios en los extremos. */
export function codigoCoincide(dado: string | undefined, esperado: string | undefined): boolean {
  if (!dado || !esperado) return false;
  return timingSafeEqual(huella(dado), huella(esperado));
}

/** Revisa el código del visitante; cada IP tiene 60 revisiones cada 10 minutos, así adivinarlo no es práctico. */
export async function estadoCodigoJurado(codigo: string | undefined, ip: string): Promise<EstadoJurado> {
  if (!codigo) return "sin-codigo";
  const esperado = serverEnv.codigoJurado;
  if (!esperado) return "apagado";
  const intentos = await checkRateLimit(`saldado-ai:jurado:${ip}`, 60, 10 * 60_000, { failClosed: true });
  if (!intentos.ok) return "bloqueado";
  return codigoCoincide(codigo, esperado) ? "ok" : "incorrecto";
}

/** Cupos del aviso al celular: 3 por minuto por IP, 3 al día por número y 20 al día en total. */
export async function revisarCupoPush(ip: string, tel10: string): Promise<void> {
  const porIp = await checkRateLimit(`saldado-ai:push:${ip}`, 3, 60_000, { failClosed: true });
  if (!porIp.ok) throw new Error("Límite de avisos al celular alcanzado (máx. 3 por minuto). Intenta en un momento.");
  const num = createHash("sha256").update(tel10).digest("hex").slice(0, 24);
  const porNumero = await checkRateLimit(`saldado-ai:push-num:${num}`, AVISOS_POR_NUMERO_DIA, DIA_MS, { failClosed: true });
  if (!porNumero.ok) throw new Error(`Ese número ya recibió ${AVISOS_POR_NUMERO_DIA} avisos hoy. Usa el enlace de pago o prueba mañana.`);
  const total = await checkRateLimit("saldado-ai:push-dia", AVISOS_POR_DIA, DIA_MS, { failClosed: true });
  if (!total.ok) throw new Error("Se acabaron los avisos al celular de hoy en la demo. El cobro por enlace sigue disponible.");
}
