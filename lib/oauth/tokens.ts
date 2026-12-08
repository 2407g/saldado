/**
 * Gestión de tokens OAuth cifrados por negocio + state HMAC firmado con expiración y nonce.
 * Regla AURBIT 13, 30: secreto OAuth separado (`OAUTH_STATE_SECRET`), TTL de 10 min y anti-replay.
 */
import "server-only";
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isProductionEnv, serverEnv, timingSafeSecretMatch } from "@/lib/env";
import { guardarConexion, obtenerConexion } from "@/lib/integraciones/store";
import { consumeOAuthNonceOnce } from "@/lib/rate-limit";
import { getOAuthProvider, type OAuthProviderId } from "./config";

export interface OAuthTokenPayload {
  access_token: string;
  refresh_token?: string;
  instance_url?: string;
  expires_in?: number;
  expires_at?: string | null;
  scope?: string;
}

interface OAuthStateEnvelope {
  negocioId: string;
  exp: number;
  nonce: string;
}

function stateSecret(): string {
  const secret = serverEnv.oauthStateSecret;
  if (!secret) {
    if (isProductionEnv()) {
      throw new Error("[oauth] falta OAUTH_STATE_SECRET en producción");
    }
    return "saldado-dev-oauth-state-secret";
  }
  return secret;
}

/** Firma un state OAuth con expiración (10 min) y nonce de un solo uso. */
export function signOAuthState(negocioId: string, ttlSeconds = 600): string {
  const payload: OAuthStateEnvelope = {
    negocioId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    nonce: crypto.randomBytes(12).toString("hex"),
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", stateSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/** Verifica firma HMAC, vigencia `exp` y unicidad del `nonce` en `state`. */
export async function verifyOAuthState(state: string): Promise<string | null> {
  try {
    const dot = state.indexOf(".");
    if (dot <= 0) return null;
    const body = state.slice(0, dot);
    const sig = state.slice(dot + 1);
    const expected = crypto.createHmac("sha256", stateSecret()).update(body).digest("base64url");
    if (!timingSafeSecretMatch(sig, expected)) return null;

    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<OAuthStateEnvelope>;
    if (!parsed.negocioId || typeof parsed.exp !== "number" || !parsed.nonce) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;

    const fresh = await consumeOAuthNonceOnce(parsed.nonce, 600);
    if (!fresh) return null;
    return parsed.negocioId;
  } catch (err) {
    console.error("[oauth] fallo al validar state:", err instanceof Error ? err.message : "error");
    return null;
  }
}

/** Guarda tokens OAuth cifrados con AES-256-GCM en `conexiones_integraciones`. */
export async function saveOAuthTokens(
  sb: SupabaseClient,
  negocioId: string,
  provider: OAuthProviderId,
  tokens: OAuthTokenPayload,
  label?: string
): Promise<void> {
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
    : tokens.expires_at ?? null;

  await guardarConexion(sb, {
    negocioId,
    provider,
    tipo: "oauth",
    credencialesObj: {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt,
      scope: tokens.scope ?? null,
    },
    instanceUrl: tokens.instance_url ?? null,
    accountLabel: label ?? provider,
  });
}

async function refreshAccessToken(
  provider: OAuthProviderId,
  refreshToken: string,
  instanceUrl: string | null
): Promise<OAuthTokenPayload | null> {
  const p = getOAuthProvider(provider);
  if (!p?.clientId || !p?.clientSecret) return null;

  const url = p.usesInstanceUrl && instanceUrl ? `${instanceUrl}/services/oauth2/token` : p.tokenUrl;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: p.clientId,
        client_secret: p.clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as OAuthTokenPayload;
  } catch (err) {
    console.error("[oauth] error refrescando access_token:", provider, err instanceof Error ? err.message : "error");
    return null;
  }
}

/** Obtiene token vigente de un proveedor OAuth, renovándolo automáticamente si está por expirar. */
export async function getValidOAuthToken(
  sb: SupabaseClient,
  negocioId: string,
  provider: OAuthProviderId
): Promise<{ accessToken: string; instanceUrl: string | null } | null> {
  const conn = await obtenerConexion<{
    accessToken?: string;
    refreshToken?: string | null;
    expiresAt?: string | null;
  }>(sb, negocioId, provider);
  if (!conn?.credenciales.accessToken) return null;

  const exp = conn.credenciales.expiresAt ? Date.parse(conn.credenciales.expiresAt) : NaN;
  const aboutToExpire = Number.isFinite(exp) && exp - Date.now() < 120_000;
  if (!aboutToExpire) {
    return { accessToken: conn.credenciales.accessToken, instanceUrl: conn.instanceUrl };
  }

  if (!conn.credenciales.refreshToken) {
    return { accessToken: conn.credenciales.accessToken, instanceUrl: conn.instanceUrl };
  }

  const refreshed = await refreshAccessToken(provider, conn.credenciales.refreshToken, conn.instanceUrl);
  if (!refreshed?.access_token) {
    return { accessToken: conn.credenciales.accessToken, instanceUrl: conn.instanceUrl };
  }

  await saveOAuthTokens(sb, negocioId, provider, {
    ...refreshed,
    refresh_token: refreshed.refresh_token ?? conn.credenciales.refreshToken,
    instance_url: refreshed.instance_url ?? conn.instanceUrl ?? undefined,
  });

  return {
    accessToken: refreshed.access_token,
    instanceUrl: refreshed.instance_url ?? conn.instanceUrl,
  };
}
