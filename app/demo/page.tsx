import { supabaseAdmin } from "@/lib/supabase-admin";
import { serverEnv } from "@/lib/env";
import { isTwilioConfigured } from "@/lib/messaging/twilio";
import DemoClient, { type ChannelStatus, type Cuenta } from "./DemoClient";
import PilotoCard from "./PilotoCard";

export const dynamic = "force-dynamic";

export default async function DemoPage() {
  let cuentas: Cuenta[] = [];
  let initialFacturasCount = 0;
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
    const [{ data }, { count }] = await Promise.all([
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el")
        .order("creado_el", { ascending: false })
        .limit(30),
      sb.from("facturas").select("id", { count: "exact", head: true }),
    ]);
    cuentas = (data ?? []) as Cuenta[];
    initialFacturasCount = count ?? 0;
  } catch {
    configured = false;
  }

  return (
    <DemoClient
      initialCuentas={cuentas}
      initialFacturasCount={initialFacturasCount}
      channels={channels}
      configured={configured}
      pilotoSlot={<PilotoCard />}
    />
  );
}
