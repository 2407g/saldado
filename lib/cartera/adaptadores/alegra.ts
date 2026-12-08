/**
 * Adaptador de ingesta Alegra ERP México → Saldado.
 * Consulta facturas abiertas (`GET /api/v1/invoices?status=open`) usando
 * autenticación Basic `base64(email:token)` cifrada por negocio.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdaptadorCartera, CuentaNormalizada } from "@/lib/cartera/normalizador";
import { obtenerConexion } from "@/lib/integraciones/store";

interface AlegraInvoice {
  id: string | number;
  numberTemplate?: { fullNumber?: string | null };
  number?: string | number | null;
  dueDate?: string | null;
  total?: number | string | null;
  balance?: number | string | null;
  status?: string | null;
  client?: {
    id?: string | number;
    name?: string | null;
    identification?: string | null;
    phonePrimary?: string | null;
    mobile?: string | null;
  } | null;
}

export const adaptadorAlegra: AdaptadorCartera = {
  provider: "alegra",

  async importar(
    sb: SupabaseClient,
    negocioId: string,
    ephemeralCreds?: Record<string, string>,
  ): Promise<CuentaNormalizada[]> {
    const ephEmail = ephemeralCreds?.email?.trim();
    const ephToken = ephemeralCreds?.token?.trim();
    const conn =
      ephEmail && ephToken
        ? null
        : await obtenerConexion<{ email?: string; token?: string }>(sb, negocioId, "alegra");
    const email = ephEmail || conn?.credenciales?.email?.trim();
    const token = ephToken || conn?.credenciales?.token?.trim();
    if (!email || !token) {
      throw new Error("Ingresa tu correo y API token de Alegra en esta sesión.");
    }

    const authHeader = `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;
    const res = await fetch("https://api.alegra.com/api/v1/invoices?status=open&limit=25", {
      headers: {
        Authorization: authHeader,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Alegra respondió ${res.status}: ${txt.slice(0, 180)}`);
    }

    const raw = (await res.json()) as AlegraInvoice[] | { data?: AlegraInvoice[] };
    const invoices = Array.isArray(raw) ? raw : raw.data ?? [];

    const cuentas: CuentaNormalizada[] = [];
    for (const inv of invoices) {
      const balance = Number(inv.balance ?? inv.total ?? 0);
      if (!Number.isFinite(balance) || balance <= 0) continue;

      const folio = inv.numberTemplate?.fullNumber ?? (inv.number ? `FAC-${inv.number}` : `Factura #${inv.id}`);
      const rfc = inv.client?.identification?.trim() || null;

      cuentas.push({
        clienteNombre: String(inv.client?.name ?? `Cliente Alegra #${inv.id}`).trim(),
        telefono: inv.client?.mobile ?? inv.client?.phonePrimary ?? null,
        concepto: `Factura Alegra ${folio}`,
        montoCentavos: Math.round(balance * 100),
        venceEl: inv.dueDate && /^\d{4}-\d{2}-\d{2}/.test(inv.dueDate) ? inv.dueDate.slice(0, 10) : null,
        externalId: String(inv.id),
        rfc,
        origen: "alegra",
      });
    }

    return cuentas;
  },
};
