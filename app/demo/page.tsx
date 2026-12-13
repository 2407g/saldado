/**
 * Página SSR del tablero interactivo `/demo` (estado inicial sin PII ni cuentas de piloto).
 */
import { supabaseAdmin } from "@/lib/supabase-admin";
import { serverEnv } from "@/lib/env";
import { isTwilioConfigured } from "@/lib/messaging/twilio";
import { POLITICA_DEFAULT, type PoliticaCobranza } from "@/lib/cobranza/policy";
import { DEMO_NEGOCIO_ID, getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { cargarVistasDemo, type DemoVistasSnapshot } from "@/lib/demo-vistas";
import { esCuentaDePrueba } from "@/lib/demo-filtro";
import { decryptPhone } from "@/lib/phone-crypto";
import { maskPhone } from "@/lib/privacy";
import DemoClient, { type ChannelStatus, type Cuenta } from "./DemoClient";
import type { PlanResumen } from "./_components/types";

export const dynamic = "force-dynamic";

/**
 * Lee una variable del servidor sin tumbar el tablero si falta (por ejemplo en
 * una vista previa sin llaves): el canal solo se marca como apagado.
 */
function hayVariable(leer: () => unknown): boolean {
  try {
    return Boolean(leer());
  } catch {
    return false;
  }
}

export default async function DemoPage() {
  let cuentas: Cuenta[] = [];
  let initialPlanesByCuenta: Record<string, PlanResumen> = {};
  let initialFacturasCount = 0;
  let initialPolitica: PoliticaCobranza = { ...POLITICA_DEFAULT };
  let initialVistas: DemoVistasSnapshot = { logs: [], cobros: [], facturas: [], recuperadoCobrosCentavos: 0 };
  let configured = true;

  const channels: ChannelStatus = {
    codiLive: hayVariable(() => serverEnv.peyApiKey),
    cfdiFacturapi: hayVariable(() => serverEnv.facturapiKey),
    claudeIa: hayVariable(() => serverEnv.anthropicKey),
    vozVapi: hayVariable(() => serverEnv.vapiApiKey && serverEnv.vapiPhoneNumberId),
    mensajeriaTwilio: hayVariable(() => isTwilioConfigured()),
  };

  try {
    const sb = supabaseAdmin();
    const [{ data }, { count }, politicaCargada, vistas] = await Promise.all([
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el, creado_el")
        .eq("negocio_id", DEMO_NEGOCIO_ID)
        .order("creado_el", { ascending: false })
        .limit(40),
      sb.from("facturas").select("id", { count: "exact", head: true }),
      getPoliticaNegocio(sb, DEMO_NEGOCIO_ID),
      cargarVistasDemo(sb, DEMO_NEGOCIO_ID),
    ]);

    cuentas = (data ?? [])
      .filter((row) => !esCuentaDePrueba(row.origen as string | null))
      .map((row) => {
        const decTel = decryptPhone((row.cliente_tel as string | null) ?? null);
        return {
          id: String(row.id),
          cliente_nombre: String(row.cliente_nombre ?? ""),
          cliente_tel: maskPhone(decTel),
          has_phone: Boolean(decTel),
          concepto: String(row.concepto ?? ""),
          monto_centavos: Number(row.monto_centavos ?? 0),
          pagado_centavos: row.pagado_centavos !== null ? Number(row.pagado_centavos) : null,
          estatus: row.estatus as Cuenta["estatus"],
          origen: (row.origen as string | null) ?? null,
          vence_el: (row.vence_el as string | null) ?? null,
          creado_el: (row.creado_el as string | null) ?? null,
        };
      });

    const cuentaIds = cuentas.map((c) => c.id);
    if (cuentaIds.length > 0) {
      const { data: planesRaw } = await sb
        .from("planes_pago")
        .select("cuenta_id, parcialidades, monto_parcial_centavos, acordado_el")
        .in("cuenta_id", cuentaIds)
        .order("acordado_el", { ascending: false });

      const planesMap: Record<string, PlanResumen> = {};
      for (const p of planesRaw ?? []) {
        const cid = String(p.cuenta_id);
        if (!planesMap[cid]) {
          planesMap[cid] = {
            parcialidades: Number(p.parcialidades ?? 1),
            montoParcialCentavos: Number(p.monto_parcial_centavos ?? 0),
          };
        }
      }
      initialPlanesByCuenta = planesMap;
    }

    initialFacturasCount = count ?? vistas.facturas.length;
    initialPolitica = politicaCargada;
    initialVistas = vistas;
  } catch {
    configured = false;
  }

  return (
    <DemoClient
      initialCuentas={cuentas}
      initialPlanesByCuenta={initialPlanesByCuenta}
      initialFacturasCount={initialFacturasCount}
      initialPolitica={initialPolitica}
      initialVistas={initialVistas}
      channels={channels}
      configured={configured}
    />
  );
}
