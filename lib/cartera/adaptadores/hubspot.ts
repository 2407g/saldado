/**
 * Adaptador de ingesta HubSpot CRM → Saldado.
 * Consulta Deals abiertos con asociaciones a Contacts vía API v3 usando
 * el token OAuth (o Private App token) cifrado por negocio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdaptadorCartera, CuentaNormalizada } from "@/lib/cartera/normalizador";
import { getValidOAuthToken } from "@/lib/oauth/tokens";

interface HubSpotDeal {
  id: string;
  properties?: {
    amount?: string | null;
    dealname?: string | null;
    closedate?: string | null;
    dealstage?: string | null;
  };
  associations?: {
    contacts?: {
      results?: Array<{ id: string }>;
    };
  };
}

interface HubSpotContact {
  properties?: {
    firstname?: string | null;
    lastname?: string | null;
    phone?: string | null;
    mobilephone?: string | null;
  };
}

export const adaptadorHubspot: AdaptadorCartera = {
  provider: "hubspot",

  async importar(
    sb: SupabaseClient,
    negocioId: string,
    ephemeralCreds?: Record<string, string>,
  ): Promise<CuentaNormalizada[]> {
    const ephToken = ephemeralCreds?.accessToken?.trim();
    const auth = ephToken
      ? { accessToken: ephToken }
      : await getValidOAuthToken(sb, negocioId, "hubspot");
    if (!auth) {
      throw new Error("Ingresa tu token de HubSpot en esta sesión para importar.");
    }

    const res = await fetch(
      "https://api.hubapi.com/crm/v3/objects/deals?limit=25&properties=amount,dealname,closedate,dealstage&associations=contacts",
      {
        headers: {
          Authorization: `Bearer ${auth.accessToken}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      },
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`HubSpot respondió ${res.status}: ${txt.slice(0, 180)}`);
    }

    const body = (await res.json()) as { results?: HubSpotDeal[] };
    const deals = body.results ?? [];
    const cuentas: CuentaNormalizada[] = [];

    for (const deal of deals) {
      const stage = String(deal.properties?.dealstage ?? "").toLowerCase();
      if (stage === "closedwon" || stage === "closedlost") continue;

      const amountNum = Number(deal.properties?.amount ?? 0);
      if (!Number.isFinite(amountNum) || amountNum <= 0) continue;

      const montoCentavos = Math.round(amountNum * 100);
      const concepto = String(deal.properties?.dealname ?? `Deal #${deal.id}`).trim();
      const venceRaw = deal.properties?.closedate ?? null;
      const venceEl = venceRaw && /^\d{4}-\d{2}-\d{2}/.test(venceRaw) ? venceRaw.slice(0, 10) : null;

      let clienteNombre = concepto;
      let telefono: string | null = null;

      const contactId = deal.associations?.contacts?.results?.[0]?.id;
      if (contactId) {
        try {
          const cRes = await fetch(
            `https://api.hubapi.com/crm/v3/objects/contacts/${encodeURIComponent(contactId)}?properties=firstname,lastname,phone,mobilephone`,
            {
              headers: {
                Authorization: `Bearer ${auth.accessToken}`,
                Accept: "application/json",
              },
              signal: AbortSignal.timeout(8_000),
            },
          );
          if (cRes.ok) {
            const cData = (await cRes.json()) as HubSpotContact;
            const fullName = [cData.properties?.firstname, cData.properties?.lastname]
              .filter(Boolean)
              .join(" ")
              .trim();
            if (fullName) clienteNombre = fullName;
            telefono = cData.properties?.mobilephone ?? cData.properties?.phone ?? null;
          }
        } catch {
          // Continuamos con el nombre del deal si falla el contacto individual.
        }
      }

      cuentas.push({
        clienteNombre,
        telefono,
        concepto,
        montoCentavos,
        venceEl,
        externalId: String(deal.id),
        origen: "hubspot",
      });
    }

    return cuentas;
  },
};
