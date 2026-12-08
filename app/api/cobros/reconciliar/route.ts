/**
 * POST /api/cobros/reconciliar — reconciliación manual de pagos CoDi.
 *
 * Si un webhook de pey se pierde o se retrasa, este endpoint consulta
 * directamente el estado real de cada cobro pendiente contra la API de pey
 * (`GET /transaction/{id}`) y, si está PAGADO, aplica la MISMA reacción que el
 * webhook: marca el cobro pagado, acumula el abono, marca la cuenta pagada solo
 * si se cubre el total y timbra el CFDI 4.0. No reemplaza al webhook; lo respalda.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { getTransaction } from "@/lib/pey/adapter";
import { timbrarCfdi } from "@/lib/cfdi/facturapi";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { logAction } from "@/lib/audit";
import { broadcastDemoUpdate } from "@/lib/realtime-broadcast";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  cuentaId: z.string().uuid().optional(),
  cobroId: z.string().uuid().optional(),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`reconciliar:${clientIp(req.headers)}`, 10, 300_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "rate_limited", detail: "Máximo 10 reconciliaciones cada 5 minutos." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success || (!parsed.data.cuentaId && !parsed.data.cobroId)) {
    return NextResponse.json({ error: "payload_invalido", detail: "Indica cuentaId o cobroId." }, { status: 422 });
  }

  const sb = supabaseAdmin();

  // Cobros pendientes (aún no 'pagado') a verificar.
  let query = sb
    .from("cobros")
    .select("id, cuenta_id, negocio_id, pey_charge_id, num_ref, monto_centavos, estatus")
    .neq("estatus", "pagado");
  if (parsed.data.cobroId) query = query.eq("id", parsed.data.cobroId);
  else if (parsed.data.cuentaId) query = query.eq("cuenta_id", parsed.data.cuentaId);

  const { data: cobros } = await query.limit(20);
  if (!cobros || cobros.length === 0) {
    return NextResponse.json({ ok: true, revisados: 0, reconciliados: 0, detalle: [] });
  }

  const detalle: Array<{ cobroId: string; numRef: string; status: string; reconciliado: boolean }> = [];
  let reconciliados = 0;

  for (const cobro of cobros) {
    const negocio = await getNegocioConfig(String(cobro.negocio_id));
    if (!negocio?.peyApiKey || !cobro.pey_charge_id) {
      detalle.push({ cobroId: String(cobro.id), numRef: String(cobro.num_ref), status: "sin_config", reconciliado: false });
      continue;
    }

    let status = "ERROR";
    const transactionId = String(cobro.pey_charge_id);
    try {
      const info = await getTransaction(String(cobro.pey_charge_id), { apiKey: negocio.peyApiKey });
      status = info.status;
    } catch (err) {
      console.error("[reconciliar] getTransaction:", err instanceof Error ? err.message : err);
      detalle.push({ cobroId: String(cobro.id), numRef: String(cobro.num_ref), status: "ERROR", reconciliado: false });
      continue;
    }

    if (status !== "PAID") {
      detalle.push({ cobroId: String(cobro.id), numRef: String(cobro.num_ref), status, reconciliado: false });
      continue;
    }

    // ── Reacción atómica (previene doble abono / doble timbrado CFDI por carrera) ──
    const nowIso = new Date().toISOString();
    const { data: claimed } = await sb
      .from("cobros")
      .update({ estatus: "pagado", pey_transaction_id: transactionId, pagado_el: nowIso })
      .eq("id", cobro.id)
      .neq("estatus", "pagado")
      .select("id")
      .maybeSingle();

    if (!claimed) {
      detalle.push({ cobroId: String(cobro.id), numRef: String(cobro.num_ref), status: "YA_PROCESADO", reconciliado: false });
      continue;
    }

    // Registro en `eventos_webhook` (columnas reales de la migración 001:
    // `transaction_id` PK, `tipo_evento`, `payload`, `recibido_el`). Antes se
    // insertaba con columnas inexistentes (`pey_event_id`, `tipo`) y el
    // registro fallaba siempre en silencio. Si el webhook ya registró esta
    // transacción, el choque 23505 se ignora: el pago ya quedó registrado.
    const { error: evErr } = await sb.from("eventos_webhook").insert({
      transaction_id: transactionId,
      tipo_evento: "payment.reconciled",
      payload: { cobroId: cobro.id, transactionId, montoCentavos: cobro.monto_centavos },
      recibido_el: nowIso,
    });
    if (evErr && String((evErr as { code?: string }).code ?? "") !== "23505") {
      console.error("[reconciliar] aviso registrando eventos_webhook:", evErr.message);
    }

    const { data: cuentaRow } = await sb
      .from("cuentas_por_cobrar")
      .select("monto_centavos")
      .eq("id", cobro.cuenta_id)
      .maybeSingle();
    const totalCuenta = Number(cuentaRow?.monto_centavos ?? cobro.monto_centavos);
    const { data: abonos } = await sb
      .from("cobros")
      .select("monto_centavos")
      .eq("cuenta_id", cobro.cuenta_id)
      .eq("estatus", "pagado");
    const pagadoAcum = (abonos ?? []).reduce((acc, r) => acc + Number((r as { monto_centavos: number }).monto_centavos), 0);
    const liquidada = pagadoAcum >= totalCuenta;

    await sb
      .from("cuentas_por_cobrar")
      .update({ estatus: liquidada ? "pagada" : "en_cobro", pagado_centavos: pagadoAcum, actualizado_el: nowIso })
      .eq("id", cobro.cuenta_id);

    const saldoCentavos = Math.max(0, totalCuenta - pagadoAcum);
    await logAction(sb, {
      negocioId: String(cobro.negocio_id),
      accion: liquidada ? "cobro.pagado" : "cobro.parcial",
      detalle: `reconciliado tx=${transactionId} ${liquidada ? "liquidada" : `abono=${(Number(cobro.monto_centavos) / 100).toFixed(2)} saldo=${(saldoCentavos / 100).toFixed(2)}`}`,
      meta: { cobroId: String(cobro.id), pagadoAcum, totalCuenta, liquidada, reconciliado: true },
    });

    await broadcastDemoUpdate(sb, {
      type: "cobro_actualizado",
      cobroId: String(cobro.id),
      cuentaId: String(cobro.cuenta_id),
      estatus: liquidada ? "pagada" : "en_cobro",
    });

    // CFDI (solo si este cobro aún no tiene factura).
    if (negocio.facturapiKey) {
      const { count } = await sb
        .from("facturas")
        .select("id", { count: "exact", head: true })
        .eq("cobro_id", cobro.id);
      if (!count) {
        try {
          const factura = await timbrarCfdi({
            facturapiKey: negocio.facturapiKey,
            concepto: `Pago cuenta ${String(cobro.cuenta_id).slice(0, 8)}`,
            montoMxn: Number(cobro.monto_centavos) / 100,
          });
          await sb.from("facturas").insert({
            cobro_id: cobro.id,
            uuid_cfdi: factura.uuid,
            pdf_url: factura.pdfUrl,
            xml_url: factura.xmlUrl,
            receptor_rfc: factura.receptorRfc,
          });
          await logAction(sb, { negocioId: String(cobro.negocio_id), accion: "cfdi.timbrado", detalle: `uuid=${factura.uuid} (reconciliado)` });
        } catch (err) {
          await logAction(sb, { negocioId: String(cobro.negocio_id), accion: "cfdi.error", detalle: err instanceof Error ? err.message : "error" });
        }
      }
    }

    reconciliados += 1;
    detalle.push({ cobroId: String(cobro.id), numRef: String(cobro.num_ref), status: "PAID", reconciliado: true });
  }

  return NextResponse.json({ ok: true, revisados: cobros.length, reconciliados, detalle });
}
