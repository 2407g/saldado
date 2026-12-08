/**
 * Gestión de tokens OAuth cifrados por negocio + state HMAC firmado.
 * Adaptado de `aurbit-ads/lib/oauth/tokens.ts` sobre `lib/integraciones/store.ts`.
 */
import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { guardarConexion, obtenerConexion } from "@/lib/integraciones/store";
import { getOAuthProvider, type OAuthProviderId } from "./config";

export interface OAuthTokenPayload {
  access_token: string;
  refresh_token?: string;
  instance_url?: string;
  expires_in?: number;
  expires_at?: string | null;
  scope?: string;
}

function stateSecret(): string {
  const key = serverEnv.encryptionKey;
  if (!key) throw new Error("[oauth] falta SALDADO_ENCRYPTION_KEY para firmar state");
  return key;
}

export function signOAuthState(negocioId: string): string {
  const sig = crypto.createHmac("sha256", stateSecret()).update(negocioId).digest("hex").slice(0, 32);
  return Buffer.from(`${negocioId}.${sig}`).toString("base64url");
}

export function verifyOAuthState(state: string): string | null {
  try {
    const decoded = Buffer.from(state, "base64url").toString("utf8");
    const [negocioId, sig] = decoded.split(".");
    if (!negocioId || !sig) return null;
    const expected = crypto.createHmac("sha256", stateSecret()).update(negocioId).digest("hex").slice(0, 32);
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length) return null;
    return crypto.timingSafeEqual(a, b) ? negocioId : null;
  } catch {
    return null;
  }
}

export async function saveOAuthTokens(
  sb: SupabaseClient,
  negocioId: string,
  provider: OAuthProviderId,
  tokens: OAuthTokenPayload,
  label?: string,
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
  instanceUrl: string | null,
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
  } catch {
    return null;
  }
}

export async function getValidOAuthToken(
  sb: SupabaseClient,
  negocioId: string,
  provider: OAuthProviderId,
): Promise<{ accessToken: string; instanceUrl: string | null } | null> {
  const conn = await obtenerConexion<{
    accessToken?: string;
    refreshToken?: string | null;
    expiresAt?: string | null;
  }>(sb, negocioId, provider);

  if (!conn?.credenciales?.accessToken) return null;

  let accessToken = conn.credenciales.accessToken;
  const expiresAtMs = conn.credenciales.expiresAt ? new Date(conn.credenciales.expiresAt).getTime() : 0;
  const expired = expiresAtMs > 0 && Date.now() >= expiresAtMs - 60_000;

  if (expired && conn.credenciales.refreshToken) {
    const refreshed = await refreshAccessToken(provider, conn.credenciales.refreshToken, conn.instanceUrl);
    if (refreshed?.access_token) {
      accessToken = refreshed.access_token;
      await saveOAuthTokens(
        sb,
        negocioId,
        provider,
        {
          access_token: refreshed.access_token,
          refresh_token: refreshed.refresh_token ?? conn.credenciales.refreshToken,
          instance_url: refreshed.instance_url ?? conn.instanceUrl ?? undefined,
          expires_in: refreshed.expires_in,
        },
        conn.accountLabel ?? undefined,
      );
    }
  }

  return { accessToken, instanceUrl: conn.instanceUrl };
}
