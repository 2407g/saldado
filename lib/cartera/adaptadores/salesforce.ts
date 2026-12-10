/**
 * Adaptador de ingesta Salesforce CRM → Saldado.
 * Ejecuta consulta SOQL sobre Opportunities abiertas usando `instanceUrl` y el
 * token OAuth cifrado por negocio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdaptadorCartera, CuentaNormalizada } from "@/lib/cartera/normalizador";
import { assertSafeExternalUrl } from "@/lib/net/ssrf";
import { getValidOAuthToken } from "@/lib/oauth/tokens";

interface SalesforceOpportunity {
  Id: string;
  Name?: string | null;
  Amount?: number | null;
  CloseDate?: string | null;
  Account?: {
    Name?: string | null;
    Phone?: string | null;
  } | null;
}

export const adaptadorSalesforce: AdaptadorCartera = {
  provider: "salesforce",

  async importar(
    sb: SupabaseClient,
    negocioId: string,
    ephemeralCreds?: Record<string, string>,
  ): Promise<CuentaNormalizada[]> {
    const ephToken = ephemeralCreds?.accessToken?.trim();
    const ephUrl = ephemeralCreds?.instanceUrl?.trim();
    const auth =
      ephToken && ephUrl
        ? { accessToken: ephToken, instanceUrl: ephUrl }
        : await getValidOAuthToken(sb, negocioId, "salesforce");
    if (!auth) {
      throw new Error("Ingresa tu Instance URL y Access Token de Salesforce en esta sesión.");
    }
    if (!auth.instanceUrl) {
      throw new Error("Falta `instanceUrl` (My Domain) en la conexión de Salesforce.");
    }

    const soql =
      "SELECT Id, Name, Amount, CloseDate, Account.Name, Account.Phone FROM Opportunity WHERE IsClosed = false AND Amount > 0 ORDER BY CloseDate ASC LIMIT 25";
    const base = auth.instanceUrl.replace(/\/+$/, "");
    // `instanceUrl` puede venir de credenciales efímeras de un visitante sin login
    // (POST /api/cartera/sync): se valida igual que el importador de Google Sheets
    // (HTTPS + sin IP privada/metadata + lista blanca de hosts reales de Salesforce).
    const safeUrl = assertSafeExternalUrl(`${base}/services/data/v60.0/query?q=${encodeURIComponent(soql)}`, {
      allowedHosts: ["salesforce.com", "force.com"],
    });

    const res = await fetch(safeUrl.toString(), {
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Salesforce respondió ${res.status}: ${txt.slice(0, 180)}`);
    }

    const body = (await res.json()) as { records?: SalesforceOpportunity[] };
    const records = body.records ?? [];

    return records
      .filter((r) => typeof r.Amount === "number" && r.Amount > 0)
      .map((r) => ({
        clienteNombre: String(r.Account?.Name ?? r.Name ?? `Cliente ${r.Id}`).trim(),
        telefono: r.Account?.Phone ?? null,
        concepto: String(r.Name ?? `Opportunity ${r.Id}`).trim(),
        montoCentavos: Math.round(Number(r.Amount) * 100),
        venceEl: r.CloseDate && /^\d{4}-\d{2}-\d{2}/.test(r.CloseDate) ? r.CloseDate.slice(0, 10) : null,
        externalId: String(r.Id),
        origen: "salesforce",
      }));
  },
};
