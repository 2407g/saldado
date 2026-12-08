/**
 * Proveedores OAuth multi-tenant — reciclado y adaptado de `aurbit-ads/lib/oauth/config.ts`.
 *
 * El dueño de la instancia registra UNA app OAuth por proveedor en env
 * (`HUBSPOT_CLIENT_ID`/`SECRET`, `SALESFORCE_CLIENT_ID`/`SECRET`) y cada negocio
 * autoriza su propia cuenta con un clic.
 */
import { serverEnv } from "@/lib/env";

export type OAuthProviderId = "hubspot" | "salesforce";

export interface OAuthProviderSpec {
  id: OAuthProviderId;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string;
  clientId?: string;
  clientSecret?: string;
  usesInstanceUrl?: boolean;
}

export function getOAuthProvider(provider: string): OAuthProviderSpec | null {
  if (provider === "salesforce") {
    return {
      id: "salesforce",
      label: "Salesforce",
      authorizeUrl: "https://login.salesforce.com/services/oauth2/authorize",
      tokenUrl: "https://login.salesforce.com/services/oauth2/token",
      scopes: "api refresh_token offline_access",
      clientId: serverEnv.salesforceClientId,
      clientSecret: serverEnv.salesforceClientSecret,
      usesInstanceUrl: true,
    };
  }
  if (provider === "hubspot") {
    return {
      id: "hubspot",
      label: "HubSpot",
      authorizeUrl: "https://app.hubspot.com/oauth/authorize",
      tokenUrl: "https://api.hubapi.com/oauth/v1/token",
      scopes: "crm.objects.deals.read crm.objects.deals.write crm.objects.contacts.read oauth",
      clientId: serverEnv.hubspotClientId,
      clientSecret: serverEnv.hubspotClientSecret,
    };
  }
  return null;
}

export function oauthProviderReady(id: string): boolean {
  const p = getOAuthProvider(id);
  return Boolean(p && p.clientId && p.clientSecret);
}
