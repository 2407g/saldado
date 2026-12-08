/**
 * Adaptador de ingesta Bind ERP México → Saldado.
 * Consulta facturas/cuentas por cobrar pendientes (`GET /api/Invoices`) en
 * `https://api.bind.com.mx` usando Bearer API key cifrada por negocio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdaptadorCartera, CuentaNormalizada } from "@/lib/cartera/normalizador";
import { obtenerConexion } from "@/lib/integraciones/store";

interface BindInvoice {
  ID?: string;
  UUID?: string | null;
  Number?: string | number | null;
  Serie?: string | null;
  ClientName?: string | null;
  ClientPhoneNumber?: string | null;
  RFC?: string | null;
  Total?: number | null;
  Payments?: number | null;
  PendingAmount?: number | null;
  Status?: number | string | null;
  ExpirationDate?: string | null;
}

export const adaptadorBind: AdaptadorCartera = {
  provider: "bind",

  async importar(
    sb: SupabaseClient,
    negocioId: string,
    ephemeralCreds?: Record<string, string>,
  ): Promise<CuentaNormalizada[]> {
    const ephKey = ephemeralCreds?.apiKey?.trim();
    const conn = ephKey ? null : await obtenerConexion<{ apiKey?: string }>(sb, negocioId, "bind");
    const apiKey = ephKey || conn?.credenciales?.apiKey?.trim();
    if (!apiKey) {
      throw new Error("Ingresa tu API Key de Bind ERP en esta sesión.");
    }

    const res = await fetch("https://api.bind.com.mx/api/Invoices", {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Bind ERP respondió ${res.status}: ${txt.slice(0, 180)}`);
    }

    const raw = (await res.json()) as BindInvoice[] | { value?: BindInvoice[]; Data?: BindInvoice[] };
    const invoices = Array.isArray(raw) ? raw : raw.value ?? raw.Data ?? [];

    const cuentas: CuentaNormalizada[] = [];
    for (const inv of invoices.slice(0, 50)) {
      const statusStr = String(inv.Status ?? "").toLowerCase();
      if (statusStr === "2" || statusStr.includes("cancel") || statusStr.includes("pagad") || statusStr === "paid") {
        continue;
      }

      const pendiente =
        typeof inv.PendingAmount === "number"
          ? inv.PendingAmount
          : Number(inv.Total ?? 0) - Number(inv.Payments ?? 0);

      if (!Number.isFinite(pendiente) || pendiente <= 0) continue;

      const extId = String(inv.ID ?? inv.UUID ?? inv.Number ?? "").trim();
      if (!extId) continue;

      const folio = [inv.Serie, inv.Number].filter(Boolean).join("-") || extId;
      const venceRaw = inv.ExpirationDate ?? null;
      const venceEl = venceRaw && /^\d{4}-\d{2}-\d{2}/.test(venceRaw) ? venceRaw.slice(0, 10) : null;

      cuentas.push({
        clienteNombre: String(inv.ClientName ?? `Cliente Bind ${folio}`).trim(),
        telefono: inv.ClientPhoneNumber ?? null,
        concepto: `Factura Bind ${folio}`,
        montoCentavos: Math.round(pendiente * 100),
        venceEl,
        externalId: extId,
        rfc: inv.RFC?.trim() || null,
        origen: "bind",
      });
    }

    return cuentas;
  },
};
