/**
 * POST /api/webhooks/pey/[negocioId] — CORAZÓN de Saldado.
 *
 * pey llama aquí al pagarse un cobro CoDi. Blindaje:
 *   1. body CRUDO (para verificar firma).
 *   2. firma Standard Webhooks con el secreto del PROPIO negocio (fail-closed).
 *   3. idempotencia atómica (UNIQUE en eventos_webhook.transaction_id).
 *   4. confirmación real con GET /transaction/{id} → status PAID + payableId.
 *   5. correlación: cobro.pey_charge_id == payableId (o == transactionId / numRef).
 *   6. reacción: cuenta → pagada + CFDI automático + auditoría.
 * Nunca expone detalles internos en la respuesta.
 */
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getNegocioConfig } from "@/lib/negocios";
import { readWebhookHeaders, verifyStandardWebhook } from "@/lib/pey/webhook";
import { getTransaction } from "@/lib/pey/adapter";
import { timbrarCfdi } from "@/lib/cfdi/facturapi";
import { logAction } from "@/lib/audit";
import { broadcastDemoUpdate } from "@/lib/realtime-broadcast";
import type { PeyWebhookPayload } from "@/lib/pey/types";

export async function POST(req: NextRequest, { params }: { params: Promise<{ negocioId: string }> }) {
  const { negocioId } = await params;
  const sb = supabaseAdmin();

  // 1. Body crudo (no req.json(): rompería la verificación de firma).
  const rawBody = await req.text();

  // 2. Verificar firma con el secreto del propio negocio.
  const negocio = await getNegocioConfig(negocioId);
  if (!negocio?.peyWebhookSecret) {
    await logAction(sb, { negocioId, accion: "webhook.rechazado", detalle: "negocio sin secreto" });
    return NextResponse.json({ error: "no_configurado" }, { status: 400 });
  }
  if (!verifyStandardWebhook(rawBody, readWebhookHeaders(req.headers), negocio.peyWebhookSecret)) {
    await logAction(sb, { negocioId, accion: "webhook.rechazado", detalle: "firma inválida" });
    return NextResponse.json({ error: "firma_invalida" }, { status: 400 });
  }

  let payload: PeyWebhookPayload;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "payload_invalido" }, { status: 400 }); }
  if (!payload?.transactionId) return NextResponse.json({ error: "payload_invalido" }, { status: 400 });

  // 3. Idempotencia atómica: el INSERT es la puerta.
  const { error: dupErr } = await sb.from("eventos_webhook").insert({
    transaction_id: payload.transactionId,
    tipo_evento: payload.type ?? "codi.payment_received",
    payload: payload as unknown as Record<string, unknown>,
    recibido_el: new Date().toISOString(),
  });
  if (dupErr) {
    if (dupErr.code === "23505") {
      await logAction(sb, { negocioId, accion: "webhook.duplicado", detalle: `tx=${payload.transactionId}` });
      return NextResponse.json({ ok: true, idempotent: true });
    }
    console.error("[pey/webhook] idempotencia:", dupErr.message);
    return NextResponse.json({ error: "temporal" }, { status: 500 }); // pey reintenta
  }
  await logAction(sb, { negocioId, accion: "webhook.recibido", detalle: `tx=${payload.transactionId}` });

  // 4. Confirmar el pago realmente contra pey (no confiar ciegamente).
  let payableId = payload.payableId;
  if (negocio.peyApiKey) {
    try {
      const info = await getTransaction(payload.transactionId, { apiKey: negocio.peyApiKey });
      if (info.status !== "PAID") return NextResponse.json({ ok: true, note: "pago no confirmado" });
      payableId = info.payableId ?? payableId;
    } catch (err) {
      console.error("[pey/webhook] confirmación:", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "temporal" }, { status: 500 }); // reintentar
    }
  }

  // 5. Correlacionar con el cobro: pey_charge_id == payableId | codiQrId | transactionId; o num_ref.
  type CobroRow = { id: string; cuenta_id: string; monto_centavos: number };
  const candidatos = [payableId, payload.codiQrId, payload.transactionId].filter(Boolean) as string[];
  let cobro: CobroRow | null = null;
  if (candidatos.length) {
    const { data } = await sb
      .from("cobros")
      .select("id, cuenta_id, monto_centavos")
      .in("pey_charge_id", candidatos)
      .eq("negocio_id", negocioId)
      .maybeSingle();
    cobro = (data as CobroRow | null) ?? null;
  }
  if (!cobro && payload.numRef) {
    const { data } = await sb
      .from("cobros")
      .select("id, cuenta_id, monto_centavos")
      .eq("num_ref", payload.numRef)
      .eq("negocio_id", negocioId)
      .maybeSingle();
    cobro = (data as CobroRow | null) ?? null;
  }
  if (!cobro) {
    // Antes se respondía en silencio: el pago quedaba sin rastro en la
    // bitácora y el usuario no veía qué pasó. Ahora queda registrado.
    await logAction(sb, {
      negocioId,
      accion: "webhook.sin_cobro",
      detalle: `tx=${payload.transactionId} numRef=${payload.numRef ?? "sin_ref"}`,
    });
    return NextResponse.json({ ok: true, note: "sin cobro asociado" }); // ack sin reaccionar
  }

  // 6. Reacción autónoma. Soporta PAGOS PARCIALES: acumula abonos y solo marca
  //    'pagada' cuando cubren el total; si no, la cuenta sigue activa con su saldo.
  //    La reclamación es atómica (solo si aún no está pagado): si el mismo pago
  //    llega dos veces por rutas distintas (webhook + reconciliación), la
  //    segunda no vuelve a timbrar CFDI ni a re-acumular el abono.
  const nowIso = new Date().toISOString();
  const { data: claimed } = await sb
    .from("cobros")
    .update({ estatus: "pagado", pey_transaction_id: payload.transactionId, pagado_el: nowIso })
    .eq("id", cobro.id)
    .neq("estatus", "pagado")
    .select("id")
    .maybeSingle();
  if (!claimed) {
    await logAction(sb, {
      negocioId,
      accion: "webhook.duplicado",
      detalle: `tx=${payload.transactionId} cobro ya pagado`,
    });
    return NextResponse.json({ ok: true, idempotent: true });
  }

  const { data: cuentaRow } = await sb
    .from("cuentas_por_cobrar")
    .select("monto_centavos, concepto")
    .eq("id", cobro.cuenta_id)
    .maybeSingle();
  const totalCuenta = Number(cuentaRow?.monto_centavos ?? cobro.monto_centavos);
  const conceptoCfdi = String(cuentaRow?.concepto ?? "").trim() || "Pago de servicio";
  const { data: abonos } = await sb
    .from("cobros")
    .select("monto_centavos")
    .eq("cuenta_id", cobro.cuenta_id)
    .eq("estatus", "pagado");
  const pagadoAcum = (abonos ?? []).reduce((acc, r) => acc + Number((r as { monto_centavos: number }).monto_centavos), 0);
  const liquidada = pagadoAcum >= totalCuenta;

  await sb
    .from("cuentas_por_cobrar")
    .update({
      estatus: liquidada ? "pagada" : "en_cobro",
      pagado_centavos: pagadoAcum,
      actualizado_el: nowIso,
    })
    .eq("id", cobro.cuenta_id);

  const saldoCentavos = Math.max(0, totalCuenta - pagadoAcum);
  await logAction(sb, {
    negocioId,
    accion: liquidada ? "cobro.pagado" : "cobro.parcial",
    detalle: liquidada
      ? `tx=${payload.transactionId} liquidada`
      : `tx=${payload.transactionId} abono=${(Number(cobro.monto_centavos) / 100).toFixed(2)} saldo=${(saldoCentavos / 100).toFixed(2)}`,
    meta: { montoMxn: Number(cobro.monto_centavos) / 100, pagadoAcum, totalCuenta, saldoCentavos, liquidada },
  });

  // Notificar en vivo al tablero: antes el webhook no emitía broadcast, así
  // que el demo solo se actualizaba al pulsar "Actualizar" y el pago no se
  // veía automático aunque ya estuviera timbrado.
  await broadcastDemoUpdate(sb, {
    type: "cobro_actualizado",
    cobroId: cobro.id,
    cuentaId: cobro.cuenta_id,
    estatus: liquidada ? "pagada" : "en_cobro",
  });

  // CFDI (default Público en General). Best-effort: no revierte el pago.
  // Solo si este cobro aún no tiene factura: sin este guard, una entrega
  // duplicada del webhook con otro transactionId timbraba el CFDI dos veces.
  if (negocio.facturapiKey) {
    const { count: facturasExistentes } = await sb
      .from("facturas")
      .select("id", { count: "exact", head: true })
      .eq("cobro_id", cobro.id);
    if (!facturasExistentes) {
      try {
        const ext = payload.metadata?.externalMetadata;
        const receptor =
          ext?.cfdi_rfc && ext?.cfdi_nombre && ext?.cfdi_regimen && ext?.cfdi_cp
            ? {
                tax_id: ext.cfdi_rfc,
                legal_name: ext.cfdi_nombre,
                tax_system: ext.cfdi_regimen,
                zip: ext.cfdi_cp,
              }
            : undefined;
        const factura = await timbrarCfdi({
          facturapiKey: negocio.facturapiKey,
          concepto: conceptoCfdi,
          montoMxn: Number(cobro.monto_centavos) / 100,
          receptor,
        });
        await sb.from("facturas").insert({
          cobro_id: cobro.id,
          uuid_cfdi: factura.uuid,
          pdf_url: factura.pdfUrl,
          xml_url: factura.xmlUrl,
          receptor_rfc: factura.receptorRfc,
        });
      await logAction(sb, { negocioId, accion: "cfdi.timbrado", detalle: `uuid=${factura.uuid}` });
      } catch (err) {
        await logAction(sb, { negocioId, accion: "cfdi.error", detalle: err instanceof Error ? err.message : "error" });
      }
    }
  }

  return NextResponse.json({ ok: true });
}
