import { supabaseAdmin } from "@/lib/supabase-admin";
import DemoClient, { type Cuenta } from "./DemoClient";

// El tablero refleja estado real; no se cachea.
export const dynamic = "force-dynamic";

export default async function DemoPage() {
  let cuentas: Cuenta[] = [];
  let initialFacturasCount = 0;
  let configured = true;
  try {
    const sb = supabaseAdmin();
    const [{ data }, { count }] = await Promise.all([
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, estatus, origen, vence_el")
        .order("creado_el", { ascending: false })
        .limit(30),
      sb.from("facturas").select("id", { count: "exact", head: true }),
    ]);
    cuentas = (data ?? []) as Cuenta[];
    initialFacturasCount = count ?? 0;
  } catch {
    // Supabase aún sin configurar (faltan llaves): el tablero muestra el estado vacío.
    configured = false;
  }
  return (
    <DemoClient
      initialCuentas={cuentas}
      initialFacturasCount={initialFacturasCount}
      configured={configured}
    />
  );
}
