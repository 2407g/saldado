import { supabaseAdmin } from "@/lib/supabase-admin";
import { serverEnv } from "@/lib/env";
import { isTwilioConfigured } from "@/lib/messaging/twilio";
import { POLITICA_DEFAULT, type PoliticaCobranza } from "@/lib/cobranza/policy";
import { DEMO_NEGOCIO_ID, getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { cargarVistasDemo, type DemoVistasSnapshot } from "@/lib/demo-vistas";
import { maskPhone } from "@/lib/privacy";
import DemoClient, { type ChannelStatus, type Cuenta } from "./DemoClient";
import PilotoCard from "./PilotoCard";

export const dynamic = "force-dynamic";

export default async function DemoPage() {
  let cuentas: Cuenta[] = [];
  let initialFacturasCount = 0;
  let initialPolitica: PoliticaCobranza = { ...POLITICA_DEFAULT };
  let initialVistas: DemoVistasSnapshot = { logs: [], cobros: [], facturas: [] };
  let configured = true;

  const channels: ChannelStatus = {
    codiLive: Boolean(serverEnv.peyApiKey),
    cfdiFacturapi: Boolean(serverEnv.facturapiKey),
    claudeIa: Boolean(serverEnv.anthropicKey),
    vozVapi: Boolean(serverEnv.vapiApiKey && serverEnv.vapiPhoneNumberId),
    mensajeriaTwilio: isTwilioConfigured(),
  };

  try {
    const sb = supabaseAdmin();
    const [{ data }, { count }, politicaCargada, vistas] = await Promise.all([
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el")
        .eq("negocio_id", DEMO_NEGOCIO_ID)
        .order("creado_el", { ascending: false })
        .limit(30),
      sb.from("facturas").select("id", { count: "exact", head: true }),
      getPoliticaNegocio(sb, DEMO_NEGOCIO_ID),
      cargarVistasDemo(sb, DEMO_NEGOCIO_ID),
    ]);

    cuentas = (data ?? []).map((row) => ({
      id: String(row.id),
      cliente_nombre: String(row.cliente_nombre ?? ""),
      cliente_tel: maskPhone((row.cliente_tel as string | null) ?? null),
      has_phone: Boolean(row.cliente_tel),
      concepto: String(row.concepto ?? ""),
      monto_centavos: Number(row.monto_centavos ?? 0),
      pagado_centavos: row.pagado_centavos !== null ? Number(row.pagado_centavos) : null,
      estatus: row.estatus as Cuenta["estatus"],
      origen: (row.origen as string | null) ?? null,
      vence_el: (row.vence_el as string | null) ?? null,
    }));
    initialFacturasCount = count ?? vistas.facturas.length;
    initialPolitica = politicaCargada;
    initialVistas = vistas;
  } catch {
    configured = false;
  }

  return (
    <DemoClient
      initialCuentas={cuentas}
      initialFacturasCount={initialFacturasCount}
      initialPolitica={initialPolitica}
      initialVistas={initialVistas}
      channels={channels}
      configured={configured}
      pilotoSlot={<PilotoCard />}
    />
  );
}
