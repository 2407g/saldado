/**
 * Rate limiting distribuido vía Upstash Redis REST (`saldado:rl:*`) con ventana fija y fallback en memoria.
 * Regla AURBIT 16, 17:
 *   - Solo ejecuta `INCR`, `PEXPIRE`, `PTTL`, `SET ... EX ... NX` bajo prefijo `saldado:rl:*` (prohibido `KEYS *`/`FLUSHDB`).
 *   - En rutas con costo financiero/API paga (`failClosed: true`), si Redis falla en producción bloquea la petición.
 */
import "server-only";
import { isProductionEnv, serverEnv } from "./env";

const REDIS_PREFIX = "saldado:rl:";
const MAX_LOCAL_KEYS = 2000;
const hits = new Map<string, number[]>();
const seenNonces = new Map<string, number>();

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
  source?: "redis" | "memory" | "fail-closed";
}

export interface RateLimitOptions {
  /** Si true, bloquea la petición en producción cuando Redis no está disponible o falla. */
  failClosed?: boolean;
}

function upstashConfig(): { url: string; token: string } | null {
  const url = serverEnv.upstashRedisRestUrl;
  const token = serverEnv.upstashRedisRestToken;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

function checkMemoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  if (hits.size > MAX_LOCAL_KEYS) {
    for (const [k, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) hits.delete(k);
    }
  }
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    const retryAfterMs = Math.max(1000, windowMs - (now - arr[0]));
    hits.set(key, arr);
    return { ok: false, remaining: 0, retryAfterMs, source: "memory" };
  }
  arr.push(now);
  hits.set(key, arr);
  return { ok: true, remaining: Math.max(0, limit - arr.length), retryAfterMs: 0, source: "memory" };
}

async function upstashPipeline(commands: Array<Array<string | number>>): Promise<Array<{ result?: unknown; error?: string }>> {
  const cfg = upstashConfig();
  if (!cfg) throw new Error("upstash_unconfigured");
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) {
    throw new Error(`upstash_http_${res.status}`);
  }
  return (await res.json()) as Array<{ result?: unknown; error?: string }>;
}

/**
 * Evalúa límite de tasa distribuido bajo `saldado:rl:<key>`.
 */
export async function checkRateLimit(
  key: string,
  limit = 10,
  windowMs = 60_000,
  opts?: RateLimitOptions
): Promise<RateLimitResult> {
  const redisKey = `${REDIS_PREFIX}${key}`;
  const cfg = upstashConfig();

  if (!cfg) {
    if (opts?.failClosed && isProductionEnv()) {
      console.error("[rate-limit] Upstash no configurado en producción para ruta fail-closed:", key);
      return { ok: false, remaining: 0, retryAfterMs: 30_000, source: "fail-closed" };
    }
    return checkMemoryRateLimit(redisKey, limit, windowMs);
  }

  try {
    const pipelineRes = await upstashPipeline([
      ["INCR", redisKey],
      ["PTTL", redisKey],
    ]);
    const count = Number(pipelineRes[0]?.result ?? 0);
    let pttl = Number(pipelineRes[1]?.result ?? -1);

    if (count === 1 || pttl < 0) {
      await upstashPipeline([["PEXPIRE", redisKey, windowMs]]);
      pttl = windowMs;
    }

    if (count > limit) {
      return {
        ok: false,
        remaining: 0,
        retryAfterMs: Math.max(1000, pttl > 0 ? pttl : windowMs),
        source: "redis",
      };
    }

    return {
      ok: true,
      remaining: Math.max(0, limit - count),
      retryAfterMs: 0,
      source: "redis",
    };
  } catch (err) {
    console.error("[rate-limit] fallo Upstash:", err instanceof Error ? err.message : "error");
    if (opts?.failClosed && isProductionEnv()) {
      return { ok: false, remaining: 0, retryAfterMs: 30_000, source: "fail-closed" };
    }
    return checkMemoryRateLimit(redisKey, limit, windowMs);
  }
}

/**
 * Marca un nonce OAuth de un solo uso bajo `saldado:rl:oauth_nonce:<nonce>`.
 * Devuelve `true` si es nuevo y fue reservado; `false` si ya fue usado (replay).
 */
export async function consumeOAuthNonceOnce(nonce: string, ttlSeconds = 600): Promise<boolean> {
  const now = Date.now();
  const cfg = upstashConfig();
  if (cfg) {
    try {
      const res = await upstashPipeline([
        ["SET", `${REDIS_PREFIX}oauth_nonce:${nonce}`, "1", "EX", ttlSeconds, "NX"],
      ]);
      return res[0]?.result === "OK";
    } catch (err) {
      console.error("[rate-limit] error validando nonce OAuth en Upstash:", err instanceof Error ? err.message : "error");
      if (isProductionEnv()) return false;
    }
  } else if (isProductionEnv()) {
    return false;
  }

  for (const [k, exp] of seenNonces.entries()) {
    if (exp < now) seenNonces.delete(k);
  }
  if (seenNonces.has(nonce)) return false;
  seenNonces.set(nonce, now + ttlSeconds * 1000);
  return true;
}

/** Extrae una IP razonable de los headers (Vercel / proxy). */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}
