/**
 * Tipos compartidos y procesamiento autónomo de cuotas futuras (2..N) para el scheduler de cobranza.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { emitirCobroCodi } from "@/lib/cobros";
import { sendProactivo } from "@/lib/messaging/twilio";
import type { NegocioConfig } from "@/lib/negocios";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { construirCalendario, evaluarCalendarioConAbonos, fechaHablada } from "./calendario";
import type { PoliticaCobranza } from "./policy";

export interface AccionCron {
  tipo: "callback" | "cuota" | "escalacion_voz" | "push_origen" | "recurrente" | "reconciliacion";
  cuentaId: string;
  clienteNombre: string;
  canal: string;
  detalle: string;
  estatus: "ejecutado" | "simulado" | "omitido" | "error";
  cobroId?: string;
  callId?: string | null;
}

export interface ProximoCallbackItem {
  id: string;
  cuentaId: string;
  clienteNombre: string;
  canal: string;
  fechaIso: string;
  fechaTexto: string;
  motivo: string | null;
  vencido: boolean;
}

export interface ProximaCuotaItem {
  cuentaId: string;
  clienteNombre: string;
  cuotaNumero: number;
  totalCuotas: number;
  montoCentavos: number;
  venceEl: string;
  fechaTexto: string;
  vencida: boolean;
}

export interface CuentaSchedulerRow {
  id: string;
  cliente_nombre: string;
  cliente_tel: string | null;
  concepto: string;
  monto_centavos: number;
  pagado_centavos: number | null;
  estatus: string;
}

export interface PlanResumenScheduler {
  parcialidades: number;
  monto_parcial_centavos: number;
  acordado_el: string;
}

export interface ResultadoCicloAutonomo {
  ok: true;
  dryRun: boolean;
  fechaHoy: string;
  politica: PoliticaCobranza;
  resumen: {
    callbacksVencidos: number;
    callbacksProximos: number;
    cuotasVencidasHoy: number;
    cuotasFuturas: number;
    estatusEmpujadosOrigen: number;
    recurrentesCobradas: number;
    /** Pagos recuperados por el cuadre diario automático (webhook perdido/retrasado). */
    reconciliadosAuto: number;
    accionesEjecutadas: number;
  };
  acciones: AccionCron[];
  proximosCallbacks: ProximoCallbackItem[];
  proximasCuotas: ProximaCuotaItem[];
}

/** Evalúa planes de parcialidades y dispara cuotas vencidas con deduplicación 24h y escalación a voz. */
export async function procesarCuotasPlanes(input: {
  sb: SupabaseClient;
  negocio: NegocioConfig | null;
  politica: PoliticaCobranza;
  cuentasMap: Map<string, CuentaSchedulerRow>;
  ultimoPlanPorCuenta: Map<string, PlanResumenScheduler>;
  cobros24h: Array<{ cuentaId: string; montoCentavos: number }>;
  hoyIso: string;
  now: Date;
  dryRun: boolean;
  origin: string;
  maxAcciones: number;
  ejecutadasInicial: number;
}): Promise<{
  ejecutadas: number;
  cuotasVencidasHoyCount: number;
  cuotasFuturasCount: number;
  acciones: AccionCron[];
  proximasCuotas: ProximaCuotaItem[];
}> {
  const {
    sb,
    negocio,
    politica,
    cuentasMap,
    ultimoPlanPorCuenta,
    cobros24h,
    hoyIso,
    now,
    dryRun,
    origin,
    maxAcciones,
  } = input;

  let ejecutadas = input.ejecutadasInicial;
  let cuotasVencidasHoyCount = 0;
  let cuotasFuturasCount = 0;
  const acciones: AccionCron[] = [];
  const proximasCuotas: ProximaCuotaItem[] = [];

  for (const cuenta of cuentasMap.values()) {
    const saldo = Math.max(0, cuenta.monto_centavos - Number(cuenta.pagado_centavos ?? 0));
    if (saldo <= 0) continue;

    const plan = ultimoPlanPorCuenta.get(cuenta.id);
    if (!plan || plan.parcialidades <= 1) continue;

    const cal = construirCalendario({
      totalCentavos: cuenta.monto_centavos,
      parcialidades: plan.parcialidades,
      montoPrimeraCentavos: plan.monto_parcial_centavos,
      fechaBase: plan.acordado_el ? new Date(plan.acordado_el) : now,
      diasEntrePagos: politica.diasEntrePagos,
    });
    const cuotas = evaluarCalendarioConAbonos(cal, Number(cuenta.pagado_centavos ?? 0));
    const siguiente = cuotas.find((c) => !c.pagada && c.numero >= 2);
    if (!siguiente || siguiente.pendienteCentavos <= 0) continue;

    const vencida = siguiente.venceEl <= hoyIso;
    if (!vencida) {
      cuotasFuturasCount += 1;
      proximasCuotas.push({
        cuentaId: cuenta.id,
        clienteNombre: cuenta.cliente_nombre,
        cuotaNumero: siguiente.numero,
        totalCuotas: plan.parcialidades,
        montoCentavos: siguiente.pendienteCentavos,
        venceEl: siguiente.venceEl,
        fechaTexto: fechaHablada(siguiente.venceEl),
        vencida: false,
      });
      continue;
    }

    cuotasVencidasHoyCount += 1;
    proximasCuotas.push({
      cuentaId: cuenta.id,
      clienteNombre: cuenta.cliente_nombre,
      cuotaNumero: siguiente.numero,
      totalCuotas: plan.parcialidades,
      montoCentavos: siguiente.pendienteCentavos,
      venceEl: siguiente.venceEl,
      fechaTexto: fechaHablada(siguiente.venceEl),
      vencida: true,
    });

    const yaCobradaHoy = cobros24h.some(
      (r) => r.cuentaId === cuenta.id && r.montoCentavos === siguiente.pendienteCentavos,
    );
    if (yaCobradaHoy) {
      acciones.push({
        tipo: "cuota",
        cuentaId: cuenta.id,
        clienteNombre: cuenta.cliente_nombre,
        canal: "codi",
        detalle: `Cuota ${siguiente.numero}/${plan.parcialidades} ya emitida en las últimas 24 h (deduplicada)`,
        estatus: "omitido",
      });
      continue;
    }

    if (dryRun) {
      acciones.push({
        tipo: "cuota",
        cuentaId: cuenta.id,
        clienteNombre: cuenta.cliente_nombre,
        canal: "whatsapp+codi",
        detalle: `Simulación: emitir CoDi + WhatsApp por Cuota ${siguiente.numero}/${plan.parcialidades} ($${(siguiente.pendienteCentavos / 100).toFixed(2)} MXN, vence ${siguiente.venceEl})`,
        estatus: "simulado",
      });
      continue;
    }

    if (ejecutadas >= maxAcciones || !negocio?.peyApiKey) continue;

    const phone = normalizeMexicanPhone(cuenta.cliente_tel ?? "");
    try {
      const cobroBase = {
        sb,
        negocio,
        cuentaId: cuenta.id,
        concepto: `Cuota ${siguiente.numero}/${plan.parcialidades} ${cuenta.concepto}`,
        montoCentavos: siguiente.pendienteCentavos,
        clienteTel: phone?.e164 ?? cuenta.cliente_tel,
        enviarSms: false,
        origin,
      };
      // Push CoDi exige que el teléfono esté registrado en Banxico; no todo
      // deudor real lo tiene. Sin este fallback, una cuota autónoma con
      // teléfono no registrado fallaría para siempre sin intervención manual
      // (mismo patrón ya resuelto en /api/piloto y /api/cuentas/demo).
      let cobro;
      try {
        cobro = phone
          ? await emitirCobroCodi({ ...cobroBase, metodo: "pn", payerPhone: phone.local10 })
          : await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
      } catch (errPn) {
        if (!phone) throw errPn;
        cobro = await emitirCobroCodi({ ...cobroBase, metodo: "enlace" });
      }
      let detalle = `Cuota ${siguiente.numero}/${plan.parcialidades} emitida por $${(siguiente.pendienteCentavos / 100).toFixed(2)} MXN (Ref. #${cobro.numRef})`;
      if (phone) {
        const envio = await sendProactivo({
          to: phone.e164,
          body: `Hola ${cuenta.cliente_nombre}, hoy vence tu cuota ${siguiente.numero}/${plan.parcialidades} con ${negocio.nombre} por $${(siguiente.pendienteCentavos / 100).toFixed(2)} MXN (Ref. #${cobro.numRef}). Autoriza el Push CoDi o paga aquí: ${cobro.paymentUrl}`,
        });
        if (envio.ok) detalle += ` · enviado vía ${envio.canal}`;
      }
      ejecutadas += 1;
      acciones.push({
        tipo: "cuota",
        cuentaId: cuenta.id,
        clienteNombre: cuenta.cliente_nombre,
        canal: phone ? "whatsapp+codi" : "enlace",
        detalle,
        estatus: "ejecutado",
        cobroId: cobro.cobroId,
      });

      if (politica.autoEscalarVoz && siguiente.venceEl < hoyIso && phone && ejecutadas < maxAcciones) {
        const llamada = await iniciarLlamadaVapi({
          sb,
          cuentaId: cuenta.id,
          telefono: phone.local10,
          origin,
          motivoSeguimiento: `Cuota ${siguiente.numero} de ${plan.parcialidades} vencida desde el ${siguiente.fechaTexto}`,
        });
        ejecutadas += 1;
        acciones.push({
          tipo: "escalacion_voz",
          cuentaId: cuenta.id,
          clienteNombre: cuenta.cliente_nombre,
          canal: "voz",
          detalle: llamada.mensaje,
          estatus: "ejecutado",
          callId: llamada.callId,
        });
      }
    } catch (err) {
      acciones.push({
        tipo: "cuota",
        cuentaId: cuenta.id,
        clienteNombre: cuenta.cliente_nombre,
        canal: "codi",
        detalle: err instanceof Error ? err.message : "Error emitiendo cuota",
        estatus: "error",
      });
    }
  }

  return { ejecutadas, cuotasVencidasHoyCount, cuotasFuturasCount, acciones, proximasCuotas };
}
