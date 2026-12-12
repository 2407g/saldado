/**
 * GET /api/cuentas/[id]/recibo — comprobante público seguro de una cuenta pagada.
 *
 * Lee `cobros` y `facturas` con service-role para mantener RLS de `facturas`
 * cerrado a `anon`, sin exponer llaves ni URLs con bearer de Facturapi.
 * Calcula (y opcionalmente verifica vía `?verify=<hash>`) el Merkle root SHA-256.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { computeReceiptMerkle, verifyReceiptMerkle } from "@/lib/audit/merkle";
import { issueArchivoToken } from "@/lib/consent-token";
import { esCuentaDePrueba, personajeDemoPorCobro } from "@/lib/demo-filtro";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "id_invalido" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const { data: cuenta } = await sb
    .from("cuentas_por_cobrar")
    .select("id, negocio_id, cliente_nombre, concepto, monto_centavos, estatus, actualizado_el, origen")
    .eq("id", id)
    .maybeSingle();

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }

  const cobroIdParam = req.nextUrl.searchParams.get("cobroId");
  if (cobroIdParam && !UuidSchema.safeParse(cobroIdParam).success) {
    return NextResponse.json({ error: "cobro_id_invalido" }, { status: 400 });
  }

  let cobroQuery = sb
    .from("cobros")
    .select("id, pey_charge_id, pey_transaction_id, num_ref, metodo, monto_centavos, pagado_el")
    .eq("cuenta_id", id)
    .eq("estatus", "pagado");
  if (cobroIdParam) {
    cobroQuery = cobroQuery.eq("id", cobroIdParam);
  } else {
    cobroQuery = cobroQuery.order("pagado_el", { ascending: false, nullsFirst: false });
  }
  const { data: cobro } = await cobroQuery.limit(1).maybeSingle();

  if (!cobro) {
    return NextResponse.json({ error: "cobro_no_pagado" }, { status: 404 });
  }

  const { data: factura } = await sb
    .from("facturas")
    .select("uuid_cfdi, receptor_rfc, timbrado_el")
    .eq("cobro_id", cobro.id)
    .order("timbrado_el", { ascending: false })
    .limit(1)
    .maybeSingle();

  const merkleInput = {
    cuentaId: String(cuenta.id),
    montoCentavos: Number(cobro.monto_centavos),
    peyTransactionId: String(cobro.pey_transaction_id ?? cobro.pey_charge_id ?? cobro.id),
    uuidCfdi: factura?.uuid_cfdi ? String(factura.uuid_cfdi) : null,
  };
  const merkle = computeReceiptMerkle(merkleInput);

  const verifyParam = req.nextUrl.searchParams.get("verify");
  const verificado = verifyParam ? verifyReceiptMerkle(merkleInput, verifyParam) : null;

  return NextResponse.json({
    ok: true,
    cuenta: {
      id: cuenta.id,
      // Cuentas de prueba: el recibo público muestra el mismo personaje de demo que el carrusel.
      clienteNombre: esCuentaDePrueba(cuenta.origen as string | null)
        ? personajeDemoPorCobro(cobro.id).nombre
        : cuenta.cliente_nombre,
      concepto: cuenta.concepto,
      montoCentavos: Number(cuenta.monto_centavos),
      estatus: cuenta.estatus,
      actualizadoEl: cuenta.actualizado_el,
    },
    cobro: {
      id: cobro.id,
      metodo: cobro.metodo,
      numRef: cobro.num_ref,
      montoCentavos: Number(cobro.monto_centavos),
      codiQrId: cobro.pey_charge_id,
      peyTransactionId: cobro.pey_transaction_id,
      pagadoEl: cobro.pagado_el,
    },
    factura: factura
      ? {
          uuidCfdi: factura.uuid_cfdi,
          receptorRfc: factura.receptor_rfc,
          timbradoEl: factura.timbrado_el,
          pdfUrl: `/api/cuentas/${id}/recibo/archivo?formato=pdf&cobroId=${cobro.id}&token=${issueArchivoToken(id, cobro.id)}`,
          xmlUrl: `/api/cuentas/${id}/recibo/archivo?formato=xml&cobroId=${cobro.id}&token=${issueArchivoToken(id, cobro.id)}`,
        }
      : null,
    merkle,
    verificado,
  });
}
