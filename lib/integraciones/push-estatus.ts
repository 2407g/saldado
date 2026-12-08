/**
 * Sincronización bidireccional post-pago (Saldado → CRM / ERP de origen).
 *
 * Se ejecuta de forma autónoma sin tocar `app/api/webhooks/pey/[negocioId]/route.ts`.
 * Cuando un cobro CoDi pasa a `pagado` y su cuenta proviene de Alegra, Bind ERP,
 * HubSpot o Salesforce, registra el pago o mueve el Deal/Opportunity a ganado
 * adjuntando el UUID CFDI 4.0 cuando exista.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAction } from "@/lib/audit";
import { assertSafeExternalUrl } from "@/lib/net/ssrf";
import { obtenerVinculoCuenta } from "@/lib/cartera/normalizador";
import { obtenerConexion } from "./store";
import { getValidOAuthToken } from "@/lib/oauth/tokens";

export interface PushEstatusResultado {
  cobroId: string;
  cuentaId: string;
  fuente: string;
  externalId: string;
  ok: boolean;
  detalle: string;
}

export async function empujarEstatusPagado(
  sb: SupabaseClient,
  cobroId: string,
): Promise<PushEstatusResultado | null> {
  const { data: cobro } = await sb
    .from("cobros")
    .select("id, cuenta_id, negocio_id, monto_centavos, estatus, num_ref, pagado_el")
    .eq("id", cobroId)
    .maybeSingle();

  if (!cobro || cobro.estatus !== "pagado") return null;

  const negocioId = String(cobro.negocio_id);
  const cuentaId = String(cobro.cuenta_id);
  const vinculo = await obtenerVinculoCuenta(sb, negocioId, cuentaId);
  const fuente = (vinculo.fuente ?? "").toLowerCase();
  const externalId = vinculo.externalId;

  if (!externalId || !["alegra", "bind", "hubspot", "salesforce"].includes(fuente)) {
    return null;
  }

  const { data: factura } = await sb
    .from("facturas")
    .select("uuid_cfdi")
    .eq("cobro_id", cobroId)
    .order("timbrado_el", { ascending: false })
    .limit(1)
    .maybeSingle();

  const uuidCfdi = (factura?.uuid_cfdi as string | null) ?? null;
  const montoPesos = Number((Number(cobro.monto_centavos) / 100).toFixed(2));
  const fechaIso = (cobro.pagado_el ? String(cobro.pagado_el) : new Date().toISOString()).slice(0, 10);
  const nota = `Cobrado por CoDi vía Saldado (Ref. #${String(cobro.num_ref)}${uuidCfdi ? ` · CFDI ${uuidCfdi}` : ""})`;

  let ok = false;
  let detalle = "";

  try {
    if (fuente === "hubspot") {
      const auth = await getValidOAuthToken(sb, negocioId, "hubspot");
      if (!auth) throw new Error("HubSpot desconectado");
      const res = await fetch(
        `https://api.hubapi.com/crm/v3/objects/deals/${encodeURIComponent(externalId)}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ properties: { dealstage: "closedwon" } }),
          signal: AbortSignal.timeout(12_000),
        },
      );
      ok = res.ok;
      detalle = res.ok ? `Deal ${externalId} → closedwon` : `HubSpot HTTP ${res.status}`;
    } else if (fuente === "salesforce") {
      const auth = await getValidOAuthToken(sb, negocioId, "salesforce");
      if (!auth?.instanceUrl) throw new Error("Salesforce desconectado o sin instanceUrl");
      const safeBase = assertSafeExternalUrl(auth.instanceUrl).toString().replace(/\/+$/, "");
      const res = await fetch(
        `${safeBase}/services/data/v60.0/sobjects/Opportunity/${encodeURIComponent(externalId)}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ StageName: "Closed Won", Description: nota }),
          signal: AbortSignal.timeout(12_000),
        },
      );
      ok = res.ok;
      detalle = res.ok ? `Opportunity ${externalId} → Closed Won` : `Salesforce HTTP ${res.status}`;
    } else if (fuente === "alegra") {
      const conn = await obtenerConexion<{ email?: string; token?: string }>(sb, negocioId, "alegra");
      if (!conn?.credenciales?.email || !conn?.credenciales?.token) throw new Error("Alegra desconectado");
      const auth = `Basic ${Buffer.from(`${conn.credenciales.email}:${conn.credenciales.token}`).toString("base64")}`;

      // Consultar cliente de la factura antes de registrar el pago.
      const invRes = await fetch(`https://api.alegra.com/api/v1/invoices/${encodeURIComponent(externalId)}`, {
        headers: { Authorization: auth, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      const invData = (invRes.ok ? await invRes.json() : {}) as { client?: { id?: number | string } };
      const clientId = invData.client?.id;

      const payRes = await fetch("https://api.alegra.com/api/v1/payments", {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          date: fechaIso,
          ...(clientId ? { client: clientId } : {}),
          paymentMethod: "transfer",
          amount: montoPesos,
          observations: nota,
          invoices: [{ id: Number(externalId) || externalId, amount: montoPesos }],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      ok = payRes.ok;
      detalle = payRes.ok ? `Pago registrado en Alegra factura ${externalId}` : `Alegra HTTP ${payRes.status}`;
    } else if (fuente === "bind") {
      const conn = await obtenerConexion<{ apiKey?: string; bankAccountId?: string | null }>(
        sb,
        negocioId,
        "bind",
      );
      if (!conn?.credenciales?.apiKey) throw new Error("Bind ERP desconectado");
      const res = await fetch("https://api.bind.com.mx/api/Invoices/Payment", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${conn.credenciales.apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          ID: externalId,
          Amount: montoPesos,
          Date: fechaIso,
          Reference: `CoDi #${String(cobro.num_ref)}`,
          Comments: nota,
          ...(conn.credenciales.bankAccountId ? { BankAccountID: conn.credenciales.bankAccountId } : {}),
        }),
        signal: AbortSignal.timeout(12_000),
      });
      ok = res.ok;
      detalle = res.ok ? `Pago enviado a Bind ERP factura ${externalId}` : `Bind ERP HTTP ${res.status}`;
    }
  } catch (err) {
    ok = false;
    detalle = err instanceof Error ? err.message : "Error de red empujando estatus";
  }

  await logAction(sb, {
    negocioId,
    accion: "integracion.push_estatus",
    detalle: `cobro=${cobroId} fuente=${fuente} ok=${ok} ${detalle}`,
    meta: { cobroId, cuentaId, fuente, externalId, ok, detalle, uuidCfdi },
  });

  return { cobroId, cuentaId, fuente, externalId, ok, detalle };
}

export async function sincronizarPagosPendientesOrigen(
  sb: SupabaseClient,
  negocioId: string,
  dryRun: boolean,
): Promise<PushEstatusResultado[]> {
  const hace7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [{ data: cobros }, { data: logsPush }] = await Promise.all([
    sb
      .from("cobros")
      .select("id, cuenta_id, pagado_el")
      .eq("negocio_id", negocioId)
      .eq("estatus", "pagado")
      .gte("pagado_el", hace7d)
      .order("pagado_el", { ascending: false })
      .limit(40),
    sb
      .from("logs_auditoria")
      .select("meta")
      .eq("negocio_id", negocioId)
      .eq("accion", "integracion.push_estatus")
      .limit(200),
  ]);

  const yaEmpujados = new Set<string>();
  for (const row of logsPush ?? []) {
    const meta = (row.meta ?? {}) as Record<string, unknown>;
    if (meta.ok === true && typeof meta.cobroId === "string") {
      yaEmpujados.add(meta.cobroId);
    }
  }

  const resultados: PushEstatusResultado[] = [];
  for (const cobro of cobros ?? []) {
    const cobroId = String(cobro.id);
    if (yaEmpujados.has(cobroId)) continue;

    const vinculo = await obtenerVinculoCuenta(sb, negocioId, String(cobro.cuenta_id));
    const fuente = (vinculo.fuente ?? "").toLowerCase();
    if (!vinculo.externalId || !["alegra", "bind", "hubspot", "salesforce"].includes(fuente)) {
      continue;
    }

    if (dryRun) {
      resultados.push({
        cobroId,
        cuentaId: String(cobro.cuenta_id),
        fuente,
        externalId: vinculo.externalId,
        ok: true,
        detalle: `Simulación: empujar pago hacia ${fuente} (${vinculo.externalId})`,
      });
    } else {
      const res = await empujarEstatusPagado(sb, cobroId);
      if (res) resultados.push(res);
    }
  }

  return resultados;
}
