/**
 * /pagar/[cobroId] — Enlace de pago hospedado para clientes y jueces en móvil.
 *
 * Permite escanear/copiar el QR CoDi, solicitar notificación Push a su app
 * bancaria (10 dígitos) y observar la confirmación en tiempo real + CFDI.
 */
import { notFound } from "next/navigation";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import PagarClient from "./PagarClient";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export default async function PagarPage({ params }: { params: Promise<{ cobroId: string }> }) {
  const { cobroId } = await params;
  if (!UuidSchema.safeParse(cobroId).success) notFound();

  const sb = supabaseAdmin();
  const { data: cobro } = await sb
    .from("cobros")
    .select("id, cuenta_id, negocio_id, num_ref, metodo, monto_centavos, estatus, qr_payload")
    .eq("id", cobroId)
    .maybeSingle();

  if (!cobro) notFound();

  const [{ data: cuenta }, { data: negocio }] = await Promise.all([
    sb
      .from("cuentas_por_cobrar")
      .select("id, cliente_nombre, concepto, estatus")
      .eq("id", cobro.cuenta_id)
      .maybeSingle(),
    sb
      .from("negocios")
      .select("nombre")
      .eq("id", cobro.negocio_id)
      .maybeSingle(),
  ]);

  if (!cuenta) notFound();

  return (
    <PagarClient
      cobro={{
        id: String(cobro.id),
        cuentaId: String(cobro.cuenta_id),
        negocioNombre: String(negocio?.nombre ?? "Comercio Saldado"),
        clienteNombre: String(cuenta.cliente_nombre),
        concepto: String(cuenta.concepto),
        montoCentavos: Number(cobro.monto_centavos),
        numRef: String(cobro.num_ref),
        estatusCuenta: String(cuenta.estatus),
        qrPayload: (cobro.qr_payload as string | null) ?? null,
      }}
    />
  );
}
