/**
 * /pagar/[cobroId] — Enlace de pago hospedado para clientes y jueces en móvil.
 *
 * Permite escanear/copiar el QR CoDi, solicitar notificación Push a su app
 * bancaria (10 dígitos) y observar la confirmación en tiempo real + CFDI.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { aliasNombreCliente } from "@/lib/demo-filtro";
import PagarClient, { type EstatusPagarVista } from "./PagarClient";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();
const VENTANA_EXPIRACION_MS = 24 * 60 * 60 * 1000;

// Metadata genérica a propósito: este enlace se comparte por WhatsApp/SMS y
// la vista previa (título/descripción) la ve cualquiera en ese chat, no solo
// el deudor — nunca debe filtrar su nombre real ni el monto que debe.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ cobroId: string }>;
}): Promise<Metadata> {
  const fallback: Metadata = { title: "Saldado — Cobro CoDi" };
  const { cobroId } = await params;
  if (!UuidSchema.safeParse(cobroId).success) return fallback;

  const sb = supabaseAdmin();
  const { data: cobro } = await sb.from("cobros").select("negocio_id").eq("id", cobroId).maybeSingle();
  if (!cobro) return fallback;
  const { data: negocio } = await sb.from("negocios").select("nombre").eq("id", cobro.negocio_id).maybeSingle();
  const nombreNegocio = String(negocio?.nombre ?? "Comercio Saldado");
  return {
    title: `Cobro CoDi · ${nombreNegocio} — Saldado`,
    description: "Paga tu cobro directo CoDi, 0% comisión. Sin registro, sin apps.",
  };
}

export default async function PagarPage({ params }: { params: Promise<{ cobroId: string }> }) {
  const { cobroId } = await params;
  if (!UuidSchema.safeParse(cobroId).success) notFound();

  const sb = supabaseAdmin();
  const { data: cobro } = await sb
    .from("cobros")
    .select("id, cuenta_id, negocio_id, num_ref, metodo, monto_centavos, estatus, qr_payload, creado_el")
    .eq("id", cobroId)
    .maybeSingle();

  if (!cobro) notFound();

  const [{ data: cuenta }, { data: negocio }] = await Promise.all([
    sb
      .from("cuentas_por_cobrar")
      .select("id, cliente_nombre, concepto, estatus, origen")
      .eq("id", cobro.cuenta_id)
      .maybeSingle(),
    sb
      .from("negocios")
      .select("nombre")
      .eq("id", cobro.negocio_id)
      .maybeSingle(),
  ]);

  if (!cuenta) notFound();

  // La cuenta es la fuente de verdad de "ya se pagó" (la marca el webhook de
  // pey). Lo nuevo aquí es "expirado": un cobro que nunca se pagó ni se
  // canceló en 24h — mismo criterio que ya usa la vista CoDi de /demo — para
  // no dejar un QR "vivo" indefinidamente a quien reabra un enlace viejo.
  const pagada = String(cuenta.estatus) === "pagada";
  const creadoEl = (cobro.creado_el as string | null) ?? null;
  const expirado = !pagada && Boolean(creadoEl) && Date.now() - Date.parse(creadoEl!) > VENTANA_EXPIRACION_MS;
  const estatus: EstatusPagarVista = pagada ? "pagada" : expirado ? "expirado" : "pendiente";

  return (
    <PagarClient
      cobro={{
        id: String(cobro.id),
        cuentaId: String(cobro.cuenta_id),
        negocioNombre: String(negocio?.nombre ?? "Comercio Saldado"),
        clienteNombre: aliasNombreCliente(String(cuenta.cliente_nombre), (cuenta.origen as string | null) ?? null),
        concepto: String(cuenta.concepto),
        montoCentavos: Number(cobro.monto_centavos),
        numRef: String(cobro.num_ref),
        estatus,
        qrPayload: (cobro.qr_payload as string | null) ?? null,
      }}
    />
  );
}
