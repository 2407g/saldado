/**
 * GET /api/integraciones/oauth/[provider]/connect — inicia flujo OAuth 1-clic.
 *
 * Adaptado de `aurbit-ads/app/api/integrations/oauth/[provider]/connect/route.ts`.
 * Si faltan las variables OAuth del servidor (`HUBSPOT_*` / `SALESFORCE_*`),
 * degrada con gracia avisando al popup para usar token manual.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { resolvePublicOrigin } from "@/lib/cobros";
import { getOAuthProvider, oauthProviderReady } from "@/lib/oauth/config";
import { signOAuthState } from "@/lib/oauth/tokens";

const UuidSchema = z.string().uuid();

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const p = getOAuthProvider(provider);
  if (!p) {
    return NextResponse.json({ error: "proveedor_desconocido" }, { status: 404 });
  }

  if (!oauthProviderReady(provider)) {
    const safeEsc = (v: string) =>
      v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const msg = `La conexión OAuth de ${p.label} requiere configurar ${provider.toUpperCase()}_CLIENT_ID y _CLIENT_SECRET en Vercel. Mientras tanto puedes pegar tu token manual en el panel.`;
    const html = `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;background:#0D0E10;color:#e5e7eb;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px">
<div><p style="font-size:15px;max-width:340px;line-height:1.5">${safeEsc(msg)}</p></div>
<script>try{window.opener&&window.opener.postMessage({type:"OAUTH_ERROR",provider:${JSON.stringify(provider)},message:${JSON.stringify(msg)}},window.location.origin)}catch(e){console.warn(e)}setTimeout(function(){window.close()},2800)</script>
</body>`;
    return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }

  const rawNegocio = req.nextUrl.searchParams.get("negocioId");
  const negocioId = rawNegocio && UuidSchema.safeParse(rawNegocio).success ? rawNegocio : DEMO_NEGOCIO_ID;
  const origin = resolvePublicOrigin(req.nextUrl.origin);
  const redirectUri = `${origin}/api/integraciones/oauth/${provider}/callback`;

  const authUrl = new URL(p.authorizeUrl);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", p.clientId!);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", p.scopes);
  authUrl.searchParams.set("state", signOAuthState(negocioId));

  return NextResponse.redirect(authUrl.toString());
}
