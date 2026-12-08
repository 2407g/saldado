/**
 * Motor autónomo de cobranza programada (callbacks + cuotas futuras 2..N).
 *
 * Ejecutado diariamente por Vercel Cron (`/api/cron/cobros-programados`) o desde
 * el tablero `/demo` en modo simulación (`dryRun: true`) o disparo real.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAction } from "@/lib/audit";
import { hoyMxIso } from "@/lib/dates-mx";
import { decryptPhone } from "@/lib/phone-crypto";
import { getNegocioConfig } from "@/lib/negocios";
import { emitirCobroCodi } from "@/lib/cobros";
import { sendProactivo } from "@/lib/messaging/twilio";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { construirCalendario, evaluarCalendarioConAbonos, fechaHablada } from "./calendario";
import type { PoliticaCobranza } from "./policy";
import { getPoliticaNegocio } from "./politica-store";
import { listarSeguimientos, marcarSeguimiento } from "./seguimientos";
import { sincronizarPagosPendientesOrigen } from "@/lib/integraciones/push-estatus";

export interface AccionCron {
  tipo: "callback" | "cuota" | "escalacion_voz" | "push_origen";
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
    accionesEjecutadas: number;
  };
  acciones: AccionCron[];
  proximosCallbacks: ProximoCallbackItem[];
  proximasCuotas: ProximaCuotaItem[];
}

export async function ejecutarCicloAutonomo(input: {
  sb: SupabaseClient;
  negocioId: string;
  origin: string;
  dryRun: boolean;
  onlySeguimientoId?: string;
  maxAcciones?: number;
}): Promise<ResultadoCicloAutonomo> {
  const { sb, negocioId, origin, dryRun, onlySeguimientoId, maxAcciones = 5 } = input;
  const now = new Date();
  const hoyIso = hoyMxIso();
  const hace24hIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const [negocio, politica, seguimientosPendientes, { data: cuentasRaw }, { data: planesRaw }, { data: cobrosRecientes }] =
    await Promise.all([
      getNegocioConfig(negocioId),
      getPoliticaNegocio(sb, negocioId),
      listarSeguimientos(sb, { negocioId, soloPendientes: true }),
      sb
        .from("cuentas_por_cobrar")
        .select("id, negocio_id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
        .eq("negocio_id", negocioId)
        .in("estatus", ["vencida", "en_cobro", "vigente"])
        .limit(100),
      sb
        .from("planes_pago")
        .select("id, cuenta_id, parcialidades, monto_parcial_centavos, acordado_el")
        .order("acordado_el", { ascending: false })
        .limit(200),
      sb
        .from("cobros")
        .select("id, cuenta_id, monto_centavos, creado_el")
        .eq("negocio_id", negocioId)
        .gte("creado_el", hace24hIso)
        .limit(200),
    ]);

  const cuentasMap = new Map<
    string,
    {
      id: string;
      cliente_nombre: string;
      cliente_tel: string | null;
      concepto: string;
      monto_centavos: number;
      pagado_centavos: number | null;
      estatus: string;
    }
  >();
  for (const c of cuentasRaw ?? []) {
    cuentasMap.set(String(c.id), {
      id: String(c.id),
      cliente_nombre: String(c.cliente_nombre),
      cliente_tel: decryptPhone((c.cliente_tel as string | null) ?? null),
      concepto: String(c.concepto),
      monto_centavos: Number(c.monto_centavos),
      pagado_centavos: c.pagado_centavos != null ? Number(c.pagado_centavos) : 0,
      estatus: String(c.estatus),
    });
  }

  const ultimoPlanPorCuenta = new Map<
    string,
    { parcialidades: number; monto_parcial_centavos: number; acordado_el: string }
  >();
  for (const p of planesRaw ?? []) {
    const cid = String(p.cuenta_id);
    if (!ultimoPlanPorCuenta.has(cid)) {
      ultimoPlanPorCuenta.set(cid, {
        parcialidades: Number(p.parcialidades),
        monto_parcial_centavos: Number(p.monto_parcial_centavos),
        acordado_el: String(p.acordado_el),
      });
    }
  }

  const cobros24h = (cobrosRecientes ?? []).map((c) => ({
    cuentaId: String(c.cuenta_id),
    montoCentavos: Number(c.monto_centavos),
  }));

  const acciones: AccionCron[] = [];
  const proximosCallbacks: ProximoCallbackItem[] = [];
  const proximasCuotas: ProximaCuotaItem[] = [];
  let callbacksVencidosCount = 0;
  let callbacksProximosCount = 0;
  let cuotasVencidasHoyCount = 0;
  let cuotasFuturasCount = 0;
  let ejecutadas = 0;

  // ── Paso A: Callbacks reagendados ──────────────────────────────────────
  const callbacksFiltrados = onlySeguimientoId
    ? seguimientosPendientes.filter((s) => s.id === onlySeguimientoId)
    : seguimientosPendientes;

  for (const seg of callbacksFiltrados) {
    const cuenta = cuentasMap.get(seg.cuentaId);
    const saldo = cuenta
      ? Math.max(0, cuenta.monto_centavos - Number(cuenta.pagado_centavos ?? 0))
      : 0;
    const vencido = seg.fechaIso <= hoyIso || seg.id === onlySeguimientoId;

    if (!cuenta || saldo <= 0) {
      if (!dryRun) {
        await marcarSeguimiento(sb, {
          negocioId,
          seguimientoId: seg.id,
          estatus: "cancelado",
          resultado: "Cuenta ya liquidada o inactiva",
        });
      }
      continue;
    }

    if (vencido) {
      callbacksVencidosCount += 1;
      proximosCallbacks.push({
        id: seg.id,
        cuentaId: seg.cuentaId,
        clienteNombre: cuenta.cliente_nombre,
        canal: seg.canal,
        fechaIso: seg.fechaIso,
        fechaTexto: seg.fechaTexto,
        motivo: seg.motivo,
        vencido: true,
      });

      if (dryRun) {
        acciones.push({
          tipo: "callback",
          cuentaId: seg.cuentaId,
          clienteNombre: cuenta.cliente_nombre,
          canal: seg.canal,
          detalle: `Simulación: disparar ${seg.canal === "voz" ? "llamada Vapi" : "WhatsApp CoDi"} (${seg.motivo ?? seg.fechaTexto})`,
          estatus: "simulado",
        });
        continue;
      }

      if (ejecutadas >= maxAcciones) {
        acciones.push({
          tipo: "callback",
          cuentaId: seg.cuentaId,
          clienteNombre: cuenta.cliente_nombre,
          canal: seg.canal,
          detalle: "Pospuesto por límite de acciones por ciclo",
          estatus: "omitido",
        });
        continue;
      }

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
          ejecutadas += 1;
          acciones.push({
            tipo: "callback",
            cuentaId: seg.cuentaId,
            clienteNombre: cuenta.cliente_nombre,
            canal: "voz",
            detalle: llamada.mensaje,
            estatus: "ejecutado",
            callId: llamada.callId,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Error Vapi";
          await marcarSeguimiento(sb, {
            negocioId,
            seguimientoId: seg.id,
            estatus: "error",
            resultado: msg,
          });
          acciones.push({
            tipo: "callback",
            cuentaId: seg.cuentaId,
            clienteNombre: cuenta.cliente_nombre,
            canal: "voz",
            detalle: msg,
            estatus: "error",
          });
        }
      } else if (negocio?.peyApiKey) {
        try {
          const cobro = await emitirCobroCodi({
            sb,
            negocio,
            cuentaId: seg.cuentaId,
            concepto: `Seguimiento ${cuenta.concepto}`,
            montoCentavos: saldo,
            metodo: phone ? "pn" : "enlace",
            payerPhone: phone?.local10,
            clienteTel: phone?.e164 ?? cuenta.cliente_tel,
            enviarSms: false,
            origin,
          });
          let detalleEnvio = `Cobro CoDi generado (Ref. #${cobro.numRef})`;
          if (phone) {
            const envio = await sendProactivo({
              to: phone.e164,
              body: `Hola ${cuenta.cliente_nombre}, te contactamos como acordamos (${seg.fechaTexto}) desde ${negocio.nombre}. Tu saldo pendiente es $${(saldo / 100).toFixed(2)} MXN (Ref. #${cobro.numRef}). Paga sin comisiones aquí: ${cobro.paymentUrl}`,
            });
            detalleEnvio += envio.ok ? ` y enviado vía ${envio.canal}` : ` (sin envío: ${envio.error ?? "opcional"})`;
          }
          await marcarSeguimiento(sb, {
            negocioId,
            seguimientoId: seg.id,
            estatus: "ejecutado",
            resultado: detalleEnvio,
          });
          ejecutadas += 1;
          acciones.push({
            tipo: "callback",
            cuentaId: seg.cuentaId,
            clienteNombre: cuenta.cliente_nombre,
            canal: "whatsapp",
            detalle: detalleEnvio,
            estatus: "ejecutado",
            cobroId: cobro.cobroId,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Error cobro";
          await marcarSeguimiento(sb, {
            negocioId,
            seguimientoId: seg.id,
            estatus: "error",
            resultado: msg,
          });
          acciones.push({
            tipo: "callback",
            cuentaId: seg.cuentaId,
            clienteNombre: cuenta.cliente_nombre,
            canal: "whatsapp",
            detalle: msg,
            estatus: "error",
          });
        }
      }
    } else {
      callbacksProximosCount += 1;
      proximosCallbacks.push({
        id: seg.id,
        cuentaId: seg.cuentaId,
        clienteNombre: cuenta.cliente_nombre,
        canal: seg.canal,
        fechaIso: seg.fechaIso,
        fechaTexto: seg.fechaTexto,
        motivo: seg.motivo,
        vencido: false,
      });
    }
  }

  // ── Paso B: Ejecución autónoma de cuotas futuras (2..N) ────────────────
  if (!onlySeguimientoId) {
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

      if (ejecutadas >= maxAcciones || !negocio?.peyApiKey) {
        continue;
      }

      const phone = normalizeMexicanPhone(cuenta.cliente_tel ?? "");
      try {
        const cobro = await emitirCobroCodi({
          sb,
          negocio,
          cuentaId: cuenta.id,
          concepto: `Cuota ${siguiente.numero}/${plan.parcialidades} ${cuenta.concepto}`,
          montoCentavos: siguiente.pendienteCentavos,
          metodo: phone ? "pn" : "enlace",
          payerPhone: phone?.local10,
          clienteTel: phone?.e164 ?? cuenta.cliente_tel,
          enviarSms: false,
          origin,
        });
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

        // Escalado autónomo a llamada de voz si la cuota tiene días vencidos y la política lo permite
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
  }

  // ── Paso C: Sync bidireccional de estatus hacia CRM / ERP origen ───────
  let estatusEmpujadosOrigen = 0;
  if (!onlySeguimientoId) {
    try {
      const pushes = await sincronizarPagosPendientesOrigen(sb, negocioId, dryRun);
      for (const p of pushes) {
        if (!dryRun && p.ok) {
          estatusEmpujadosOrigen += 1;
          ejecutadas += 1;
        }
        acciones.push({
          tipo: "push_origen",
          cuentaId: p.cuentaId,
          clienteNombre: p.fuente.toUpperCase(),
          canal: p.fuente,
          detalle: p.detalle,
          estatus: dryRun ? "simulado" : p.ok ? "ejecutado" : "error",
          cobroId: p.cobroId,
        });
      }
    } catch {
      // No interrumpe el resto del ciclo autónomo.
    }
  }

  if (!dryRun) {
    await logAction(sb, {
      negocioId,
      accion: "cron.ejecutado",
      detalle: `acciones=${ejecutadas} callbacksVencidos=${callbacksVencidosCount} cuotasVencidas=${cuotasVencidasHoyCount} pushOrigen=${estatusEmpujadosOrigen}`,
      meta: {
        fechaHoy: hoyIso,
        ejecutadas,
        callbacksVencidosCount,
        cuotasVencidasHoyCount,
        estatusEmpujadosOrigen,
      },
    });
  }

  return {
    ok: true,
    dryRun,
    fechaHoy: hoyIso,
    politica,
    resumen: {
      callbacksVencidos: callbacksVencidosCount,
      callbacksProximos: callbacksProximosCount,
      cuotasVencidasHoy: cuotasVencidasHoyCount,
      cuotasFuturas: cuotasFuturasCount,
      estatusEmpujadosOrigen,
      accionesEjecutadas: ejecutadas,
    },
    acciones,
    proximosCallbacks,
    proximasCuotas,
  };
}
