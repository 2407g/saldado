/**
 * Ejecución de UN callback/seguimiento vencido (Paso A del motor autónomo).
 * Extraído de scheduler.ts para mantenerlo bajo el límite de 400 líneas del
 * gate de salud de código; el bookkeeping del lote (contadores, clasificación
 * próximo/vencido) sigue viviendo en `ejecutarCicloAutonomo`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { emitirCobroCodi } from "@/lib/cobros";
import { sendProactivo } from "@/lib/messaging/twilio";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import type { NegocioConfig } from "@/lib/negocios";
import { marcarSeguimiento, type SeguimientoProgramado } from "./seguimientos";
import type { AccionCron, CuentaSchedulerRow } from "./scheduler-cuotas";

export async function ejecutarCallbackVencido(input: {
  sb: SupabaseClient;
  negocio: NegocioConfig | null;
  negocioId: string;
  seg: SeguimientoProgramado;
  cuenta: CuentaSchedulerRow;
  saldo: number;
  origin: string;
}): Promise<{ accion: AccionCron; ejecutado: boolean }> {
  const { sb, negocio, negocioId, seg, cuenta, saldo, origin } = input;
  const phone = normalizeMexicanPhone(seg.telefono ?? cuenta.cliente_tel ?? "");

  if (seg.canal === "voz" && phone) {
    try {
      const llamada = await iniciarLlamadaVapi({
        sb,
        cuentaId: seg.cuentaId,
        telefono: phone.local10,
        origin,
        motivoSeguimiento: seg.motivo ?? `Seguimiento acordado para el ${seg.fechaTexto}`,
      });
      await marcarSeguimiento(sb, {
        negocioId,
        seguimientoId: seg.id,
        estatus: "ejecutado",
        resultado: `Llamada Vapi (${llamada.mode}) ${llamada.callId ?? "auditada"}`,
      });
      return {
        ejecutado: true,
        accion: {
          tipo: "callback",
          cuentaId: seg.cuentaId,
          clienteNombre: cuenta.cliente_nombre,
          canal: "voz",
          detalle: llamada.mensaje,
          estatus: "ejecutado",
          callId: llamada.callId,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error Vapi";
      await marcarSeguimiento(sb, { negocioId, seguimientoId: seg.id, estatus: "error", resultado: msg });
      return {
        ejecutado: false,
        accion: { tipo: "callback", cuentaId: seg.cuentaId, clienteNombre: cuenta.cliente_nombre, canal: "voz", detalle: msg, estatus: "error" },
      };
    }
  }

  if (negocio?.peyApiKey) {
    try {
      const cobroBase = {
        sb,
        negocio,
        cuentaId: seg.cuentaId,
        concepto: `Seguimiento ${cuenta.concepto}`,
        montoCentavos: saldo,
        clienteTel: phone?.e164 ?? cuenta.cliente_tel,
        enviarSms: false,
        origin,
      };
      // Mismo fallback pn→enlace que el resto del motor autónomo: no todo
      // teléfono real está registrado para Push CoDi.
      let cobro;
      try {
        cobro = phone
          ? await emitirCobroCodi({ ...cobroBase, metodo: "pn", payerPhone: phone.local10 })
          : await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
      } catch (errPn) {
        if (!phone) throw errPn;
        cobro = await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
      }
      let detalleEnvio = `Cobro CoDi generado (Ref. #${cobro.numRef})`;
      if (phone) {
        const envio = await sendProactivo({
          to: phone.e164,
          body: `Hola ${cuenta.cliente_nombre}, te contactamos como acordamos (${seg.fechaTexto}) desde ${negocio.nombre}. Tu saldo pendiente es $${(saldo / 100).toFixed(2)} MXN (Ref. #${cobro.numRef}). Paga sin comisiones aquí: ${cobro.paymentUrl}`,
        });
        detalleEnvio += envio.ok ? ` y enviado vía ${envio.canal}` : ` (sin envío: ${envio.error ?? "opcional"})`;
      }
      await marcarSeguimiento(sb, { negocioId, seguimientoId: seg.id, estatus: "ejecutado", resultado: detalleEnvio });
      return {
        ejecutado: true,
        accion: {
          tipo: "callback",
          cuentaId: seg.cuentaId,
          clienteNombre: cuenta.cliente_nombre,
          canal: "whatsapp",
          detalle: detalleEnvio,
          estatus: "ejecutado",
          cobroId: cobro.cobroId,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error cobro";
      await marcarSeguimiento(sb, { negocioId, seguimientoId: seg.id, estatus: "error", resultado: msg });
      return {
        ejecutado: false,
        accion: { tipo: "callback", cuentaId: seg.cuentaId, clienteNombre: cuenta.cliente_nombre, canal: "whatsapp", detalle: msg, estatus: "error" },
      };
    }
  }

  return {
    ejecutado: false,
    accion: {
      tipo: "callback",
      cuentaId: seg.cuentaId,
      clienteNombre: cuenta.cliente_nombre,
      canal: "sistema",
      detalle: "Sin canal disponible (sin teléfono de voz ni pey activo)",
      estatus: "omitido",
    },
  };
}
