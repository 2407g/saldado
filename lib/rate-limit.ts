/**
 * Rate limiting en memoria (ventana deslizante) para endpoints públicos.
 *
 * Suficiente para la demo (una instancia). En producción multi-instancia se
 * sustituye por Upstash Redis manteniendo la misma firma — por eso el límite
 * se encapsula aquí y los routes solo llaman checkRateLimit().
 */

const hits = new Map<string, number[]>();

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
}

/**
 * @param key      identificador del cliente (ip + ruta).
 * @param limit    máximo de peticiones por ventana.
 * @param windowMs tamaño de la ventana en ms.
 */
export function checkRateLimit(key: string, limit = 10, windowMs = 60_000): RateLimitResult {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    const retryAfterMs = windowMs - (now - arr[0]);
    hits.set(key, arr);
    return { ok: false, remaining: 0, retryAfterMs };
  }
  arr.push(now);
  hits.set(key, arr);
  return { ok: true, remaining: limit - arr.length, retryAfterMs: 0 };
}

/** Extrae una IP razonable de los headers (Vercel / proxy). */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}
