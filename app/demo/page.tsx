import { supabaseAdmin } from "@/lib/supabase-admin";
import { serverEnv } from "@/lib/env";
import { isTwilioConfigured } from "@/lib/messaging/twilio";
import { POLITICA_DEFAULT, type PoliticaCobranza } from "@/lib/cobranza/policy";
import { DEMO_NEGOCIO_ID, getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import DemoClient, { type ChannelStatus, type Cuenta } from "./DemoClient";
import PilotoCard from "./PilotoCard";

export const dynamic = "force-dynamic";

export default async function DemoPage() {
  let cuentas: Cuenta[] = [];
  let initialFacturasCount = 0;
  let initialPolitica: PoliticaCobranza = { ...POLITICA_DEFAULT };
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
    const [{ data }, { count }, politicaCargada] = await Promise.all([
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el")
        .order("creado_el", { ascending: false })
        .limit(30),
      sb.from("facturas").select("id", { count: "exact", head: true }),
      getPoliticaNegocio(sb, DEMO_NEGOCIO_ID),
    ]);
    cuentas = (data ?? []) as Cuenta[];
    initialFacturasCount = count ?? 0;
    initialPolitica = politicaCargada;
  } catch {
    configured = false;
  }

  return (
    <DemoClient
      initialCuentas={cuentas}
      initialFacturasCount={initialFacturasCount}
      initialPolitica={initialPolitica}
      channels={channels}
      configured={configured}
      pilotoSlot={<PilotoCard />}
    />
  );
}
