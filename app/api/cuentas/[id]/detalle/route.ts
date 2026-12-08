/**
 * GET /api/cuentas/[id]/detalle — expediente completo de una cuenta por cobrar.
 *
 * Devuelve:
 *   - Datos de la cuenta + `saldoCentavos` real (monto - pagado_centavos).
 *   - Plan de pagos vigente (`planes_pago`) y calendario con fechas en español,
 *     marcando cada cuota como pagada o pendiente según lo abonado.
 *   - Historial completo de abonos pagados con su CFDI 4.0 (PDF/XML por cobroId)
 *     y su Merkle Root SHA-256 verificable.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { computeReceiptMerkle } from "@/lib/audit/merkle";
import { issueArchivoToken } from "@/lib/consent-token";
import { decryptPhone } from "@/lib/phone-crypto";
import { maskPhone } from "@/lib/privacy";
import {
  construirCalendario,
  evaluarCalendarioConAbonos,
  type ParcialidadConEstado,
} from "@/lib/cobranza/calendario";
import { etiquetaFrecuencia } from "@/lib/cobranza/policy";
import { getPoliticaNegocio } from "@/lib/cobranza/politica-store";
import { listarSeguimientos } from "@/lib/cobranza/seguimientos";

export const dynamic = "force-dynamic";

const UuidSchema = z.string().uuid();

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "id_invalido" }, { status: 400 });
  }

  const sb = supabaseAdmin();
  const [{ data: cuenta }, { data: cobrosPagados }, { data: plan }] = await Promise.all([
    sb
      .from("cuentas_por_cobrar")
      .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el")
      .eq("id", id)
      .maybeSingle(),
    sb
      .from("cobros")
      .select("id, pey_charge_id, pey_transaction_id, num_ref, metodo, monto_centavos, pagado_el")
      .eq("cuenta_id", id)
      .eq("estatus", "pagado")
      .order("pagado_el", { ascending: true }),
    sb
      .from("planes_pago")
      .select("id, parcialidades, monto_parcial_centavos, acordado_el")
      .eq("cuenta_id", id)
      .order("acordado_el", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!cuenta) {
    return NextResponse.json({ error: "cuenta_no_encontrada" }, { status: 404 });
  }

  const totalCentavos = Number(cuenta.monto_centavos);
  const cobrosList = (cobrosPagados ?? []) as Array<{
    id: string;
    pey_charge_id: string | null;
    pey_transaction_id: string | null;
    num_ref: string;
    metodo: string;
    monto_centavos: number;
    pagado_el: string | null;
  }>;

  const sumaCobros = cobrosList.reduce((acc, r) => acc + Number(r.monto_centavos), 0);
  const pagadoCentavos = Math.max(Number(cuenta.pagado_centavos ?? 0), sumaCobros);
  const saldoCentavos = Math.max(0, totalCentavos - pagadoCentavos);

  // Cargar facturas asociadas a todos los abonos pagados.
  const cobroIds = cobrosList.map((c) => c.id);
  const facturasMap = new Map<
    string,
    { uuid_cfdi: string | null; receptor_rfc: string | null; timbrado_el: string }
  >();
  if (cobroIds.length > 0) {
    const { data: facturas } = await sb
      .from("facturas")
      .select("cobro_id, uuid_cfdi, receptor_rfc, timbrado_el")
      .in("cobro_id", cobroIds)
      .order("timbrado_el", { ascending: false });
    for (const f of facturas ?? []) {
      const cid = String(f.cobro_id);
      if (!facturasMap.has(cid)) {
        facturasMap.set(cid, {
          uuid_cfdi: (f.uuid_cfdi as string | null) ?? null,
          receptor_rfc: (f.receptor_rfc as string | null) ?? null,
          timbrado_el: String(f.timbrado_el),
        });
      }
    }
  }

  const [politica, seguimientos] = await Promise.all([
    getPoliticaNegocio(sb, String(cuenta.negocio_id)),
    listarSeguimientos(sb, { negocioId: String(cuenta.negocio_id), cuentaId: id }),
  ]);

  let calendario: ParcialidadConEstado[] = [];
  if (plan && Number(plan.parcialidades) > 1) {
    const cal = construirCalendario({
      totalCentavos,
      parcialidades: Number(plan.parcialidades),
      montoPrimeraCentavos: Number(plan.monto_parcial_centavos),
      fechaBase: plan.acordado_el ? new Date(String(plan.acordado_el)) : new Date(),
      diasEntrePagos: politica.diasEntrePagos,
    });
    calendario = evaluarCalendarioConAbonos(cal, pagadoCentavos);
  }

  const siguienteCuota = calendario.find((c) => !c.pagada) ?? null;

  const abonos = cobrosList.map((c) => {
    const fac = facturasMap.get(c.id) ?? null;
    const merkle = computeReceiptMerkle({
      cuentaId: String(cuenta.id),
      montoCentavos: Number(c.monto_centavos),
      peyTransactionId: String(c.pey_transaction_id ?? c.pey_charge_id ?? c.id),
      uuidCfdi: fac?.uuid_cfdi ?? null,
    });
    return {
      cobroId: c.id,
      metodo: c.metodo,
      numRef: c.num_ref,
      montoCentavos: Number(c.monto_centavos),
      codiQrId: c.pey_charge_id,
      peyTransactionId: c.pey_transaction_id,
      pagadoEl: c.pagado_el,
      factura: fac
        ? {
            uuidCfdi: fac.uuid_cfdi,
            receptorRfc: fac.receptor_rfc,
            timbradoEl: fac.timbrado_el,
            pdfUrl: `/api/cuentas/${id}/recibo/archivo?formato=pdf&cobroId=${c.id}&token=${issueArchivoToken(id, c.id)}`,
            xmlUrl: `/api/cuentas/${id}/recibo/archivo?formato=xml&cobroId=${c.id}&token=${issueArchivoToken(id, c.id)}`,
          }
        : null,
      merkle,
    };
  });

  return NextResponse.json({
    ok: true,
    cuenta: {
      id: cuenta.id,
      clienteNombre: cuenta.cliente_nombre,
      clienteTel: maskPhone(decryptPhone((cuenta.cliente_tel as string | null) ?? null)),
      hasPhone: Boolean(decryptPhone((cuenta.cliente_tel as string | null) ?? null)),
      concepto: cuenta.concepto,
      montoCentavos: totalCentavos,
      pagadoCentavos,
      estatus: cuenta.estatus,
      origen: cuenta.origen,
      venceEl: cuenta.vence_el,
    },
    saldoCentavos,
    plan: plan
      ? {
          id: plan.id,
          parcialidades: Number(plan.parcialidades),
          montoParcialCentavos: Number(plan.monto_parcial_centavos),
          acordadoEl: plan.acordado_el,
        }
      : null,
    calendario,
    siguienteCuota,
    abonos,
    politica,
    frecuenciaTexto: etiquetaFrecuencia(politica.diasEntrePagos),
    seguimientos,
  });
}
