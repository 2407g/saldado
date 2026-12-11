/**
 * Procesa UN mandato recurrente ya vencido (Paso D del motor autónomo).
 * Extraído de scheduler.ts para mantenerlo bajo el límite de 400 líneas del
 * gate de salud de código. Crea la cuenta del mes, emite el cobro CoDi real
 * (con fallback pn→enlace) y avisa por WhatsApp. Reutilizado también desde
 * el botón de demo "Simular fecha de corte hoy"
 * (POST /api/autorizaciones/[id]/simular-corte), que solo opera sobre
 * mandatos con `consentimientoCanal === "demo"`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fechaLargaMx } from "@/lib/dates-mx";
import { encryptPhone } from "@/lib/phone-crypto";
import { emitirCobroCodi } from "@/lib/cobros";
import { enviarRecordatorioProactivo } from "@/lib/messaging/twilio";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import type { NegocioConfig } from "@/lib/negocios";
import { avanzarProximoCobro, type AutorizacionRecurrente } from "./autorizaciones";
import type { AccionCron } from "./scheduler-cuotas";

export async function procesarAutorizacionRecurrente(input: {
  sb: SupabaseClient;
  negocio: NegocioConfig;
  negocioId: string;
  autorizacion: AutorizacionRecurrente;
  origin: string;
  hoyIso: string;
  mesTexto: string;
}): Promise<AccionCron> {
  const { sb, negocio, negocioId, autorizacion: aut, origin, hoyIso, mesTexto } = input;
  const cobroMonto = Math.min(aut.montoCentavos, aut.montoMaxCentavos ?? aut.montoCentavos);
  const phone = normalizeMexicanPhone(aut.clienteTel ?? "");

  try {
    // Cuenta del mes (cada ciclo es su propia cuenta_por_cobrar).
    const { data: cuentaNueva, error: cuentaErr } = await sb
      .from("cuentas_por_cobrar")
      .insert({
        negocio_id: negocioId,
        cliente_nombre: aut.clienteNombre,
        cliente_tel: phone ? encryptPhone(phone.e164) : null,
        concepto: `${aut.concepto} ${mesTexto}`.slice(0, 110),
        monto_centavos: cobroMonto,
        vence_el: hoyIso,
        estatus: "en_cobro",
        origen: "recurrente",
      })
      .select("id")
      .maybeSingle();
    if (cuentaErr || !cuentaNueva) {
      throw new Error(cuentaErr?.message ?? "no se pudo crear la cuenta del mes");
    }
    const nuevaCuentaId = String((cuentaNueva as { id: string }).id);

    const cobroBase = {
      sb,
      negocio,
      cuentaId: nuevaCuentaId,
      concepto: `${aut.concepto} ${mesTexto}`,
      montoCentavos: cobroMonto,
      clienteTel: phone?.e164 ?? aut.clienteTel,
      enviarSms: false,
      origin,
    };
    // Push CoDi exige teléfono registrado en Banxico; si el mandato no lo
    // tiene registrado (o pey lo rechaza por cualquier otro motivo), cae a
    // enlace en vez de fallar el ciclo completo (mismo patrón que
    // /api/piloto y la cuota 2..N de scheduler-cuotas.ts).
    let cobro;
    try {
      cobro = phone
        ? await emitirCobroCodi({ ...cobroBase, metodo: "pn", payerPhone: phone.local10 })
        : await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
    } catch (errPn) {
      if (!phone) throw errPn;
      cobro = await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
    }

    let detalle = `Cobro CoDi recurrente generado (Ref. #${cobro.numRef}) por $${(cobroMonto / 100).toFixed(2)}`;
    if (phone) {
      // Cobro recurrente que inicia el negocio → plantilla aprobada
      // (fuera de 24 h). Fallback controlado a mensaje libre si no hay SID.
      const bodyLibre = `Hola ${aut.clienteNombre}, este es tu cobro de ${aut.concepto} (${mesTexto}) de ${negocio.nombre}: $${(cobroMonto / 100).toFixed(2)} MXN (Ref. #${cobro.numRef}). Autorizaste este cobro recurrente; paga sin comisiones aquí: ${cobro.paymentUrl} — Para cancelarlo responde BAJA.`;
      const envio = await enviarRecordatorioProactivo({
        to: phone.e164,
        nombreCliente: aut.clienteNombre,
        nombreNegocio: negocio.nombre,
        montoCentavos: cobroMonto,
        concepto: `${aut.concepto} ${mesTexto}`,
        fechaLimite: fechaLargaMx(hoyIso),
        fallbackBody: bodyLibre,
      });
      detalle += envio.ok ? ` y enviado vía ${envio.canal}${envio.viaPlantilla ? " (plantilla)" : ""}` : ` (sin envío: ${envio.error ?? "opcional"})`;
    }

    await avanzarProximoCobro(sb, aut);
    return {
      tipo: "recurrente",
      cuentaId: nuevaCuentaId,
      clienteNombre: aut.clienteNombre,
      canal: phone ? "whatsapp" : "enlace",
      detalle,
      estatus: "ejecutado",
      cobroId: cobro.cobroId,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error cobro recurrente";
    return {
      tipo: "recurrente",
      cuentaId: aut.id,
      clienteNombre: aut.clienteNombre,
      canal: "whatsapp",
      detalle: msg,
      estatus: "error",
    };
  }
}
