/**
 * GET /api/integraciones/oauth/[provider]/callback — retorno de OAuth CRM.
 *
 * Intercambia el `code` por `access_token` / `refresh_token`, cifra las
 * credenciales con AES-256-GCM en `conexiones_integraciones` y notifica al opener.
 */
import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { resolvePublicOrigin } from "@/lib/cobros";
import { getOAuthProvider } from "@/lib/oauth/config";
import { saveOAuthTokens, verifyOAuthState, type OAuthTokenPayload } from "@/lib/oauth/tokens";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function closeHtml(ok: boolean, msg: string) {
  const safeMsg = escapeHtml(msg);
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${ok ? "Conectado" : "Error"}</title>
<style>body{background:#0D0E10;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;padding:2rem}</style></head>
<body><div><p style="font-size:1.5rem;color:${ok ? "#34d399" : "#f59e0b"}">${ok ? "LISTO" : "ATENCIÓN"}</p><p style="max-width:340px;line-height:1.5">${safeMsg}</p></div>
<script>try{window.opener&&window.opener.postMessage({type:'OAUTH_${ok ? "SUCCESS" : "ERROR"}'},window.location.origin)}catch(e){console.warn(e)}setTimeout(()=>window.close(),${ok ? 1200 : 3000})</script>
</body></html>`;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const p = getOAuthProvider(provider);
  const html = (ok: boolean, msg: string) =>
    new Response(closeHtml(ok, msg), { headers: { "Content-Type": "text/html; charset=utf-8" } });

  if (!p) return html(false, "Proveedor desconocido.");
  if (!p.clientId || !p.clientSecret) return html(false, `${p.label} OAuth no está configurado en el servidor.`);

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state") ?? "";
  const err = req.nextUrl.searchParams.get("error_description") ?? req.nextUrl.searchParams.get("error");
  if (err) return html(false, `El CRM rechazó la conexión: ${err}`);
  if (!code) return html(false, "No se recibió el código de autorización.");

  const negocioId = await verifyOAuthState(state);
  if (!negocioId) return html(false, "Sesión OAuth inválida o expirada. Intenta de nuevo.");

  const redirectUri = `${resolvePublicOrigin(req.nextUrl.origin)}/api/integraciones/oauth/${provider}/callback`;
  try {
    const res = await fetch(p.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: p.clientId,
        client_secret: p.clientSecret,
        redirect_uri: redirectUri,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const tokens = (await res.json()) as OAuthTokenPayload & { error_description?: string };
    if (!res.ok || !tokens.access_token) {
      return html(false, `No se pudo completar la conexión: ${tokens.error_description ?? "token inválido"}`);
    }

    await saveOAuthTokens(supabaseAdmin(), negocioId, p.id, tokens, p.label);
    return html(true, `${p.label} conectado a Saldado. Ya puedes importar tu cartera.`);
  } catch (e) {
    return html(false, `Error de red al conectar: ${e instanceof Error ? e.message : "desconocido"}`);
  }
}
