/**
 * Motor autónomo de cobranza programada (callbacks + cuotas futuras 2..N + sync origen).
 * Ejecutado diariamente por Vercel Cron (`/api/cron/cobros-programados`) o desde `/demo`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { logAction } from "@/lib/audit";
import { hoyMxIso, fechaLargaMx } from "@/lib/dates-mx";
import { decryptPhone, encryptPhone } from "@/lib/phone-crypto";
import { listarAutorizacionesVencidas, avanzarProximoCobro, type AutorizacionRecurrente } from "./autorizaciones";
import { getNegocioConfig, type NegocioConfig } from "@/lib/negocios";
import { emitirCobroCodi } from "@/lib/cobros";
import { sendProactivo, enviarRecordatorioProactivo } from "@/lib/messaging/twilio";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { sincronizarPagosPendientesOrigen } from "@/lib/integraciones/push-estatus";
import { reconciliarCobrosPendientes } from "./reconciliar";
import { getPoliticaNegocio } from "./politica-store";
import { listarSeguimientos, marcarSeguimiento } from "./seguimientos";
import {
  procesarCuotasPlanes,
  type AccionCron,
  type CuentaSchedulerRow,
  type PlanResumenScheduler,
  type ProximoCallbackItem,
  type ResultadoCicloAutonomo,
} from "./scheduler-cuotas";

export type { AccionCron, ProximaCuotaItem, ProximoCallbackItem, ResultadoCicloAutonomo } from "./scheduler-cuotas";

/**
 * Procesa UN mandato recurrente ya vencido: crea la cuenta del mes, emite el
 * cobro CoDi real (con fallback pn→enlace) y avisa por WhatsApp. Extraído del
 * Paso D para reutilizarse también desde el botón de demo "Simular fecha de
 * corte hoy" (POST /api/autorizaciones/[id]/simular-corte), que solo opera
 * sobre mandatos con `consentimientoCanal === "demo"`.
 */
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

  const cuentasMap = new Map<string, CuentaSchedulerRow>();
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

  const ultimoPlanPorCuenta = new Map<string, PlanResumenScheduler>();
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
  let callbacksVencidosCount = 0;
  let callbacksProximosCount = 0;
  let recurrentesCobradas = 0;
  let ejecutadas = 0;

  // ── Paso A: Callbacks reagendados ──────────────────────────────────────
  const callbacksFiltrados = onlySeguimientoId
    ? seguimientosPendientes.filter((s) => s.id === onlySeguimientoId)
    : seguimientosPendientes;

  for (const seg of callbacksFiltrados) {
    const cuenta = cuentasMap.get(seg.cuentaId);
    const saldo = cuenta ? Math.max(0, cuenta.monto_centavos - Number(cuenta.pagado_centavos ?? 0)) : 0;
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

    if (!vencido) {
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
      continue;
    }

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
        await marcarSeguimiento(sb, { negocioId, seguimientoId: seg.id, estatus: "error", resultado: msg });
        acciones.push({ tipo: "callback", cuentaId: seg.cuentaId, clienteNombre: cuenta.cliente_nombre, canal: "voz", detalle: msg, estatus: "error" });
      }
    } else if (negocio?.peyApiKey) {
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
        await marcarSeguimiento(sb, { negocioId, seguimientoId: seg.id, estatus: "error", resultado: msg });
        acciones.push({ tipo: "callback", cuentaId: seg.cuentaId, clienteNombre: cuenta.cliente_nombre, canal: "whatsapp", detalle: msg, estatus: "error" });
      }
    }
  }

  // ── Paso B: Ejecución autónoma de cuotas futuras (2..N) ────────────────
  const cuotasRes = !onlySeguimientoId
    ? await procesarCuotasPlanes({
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
        ejecutadasInicial: ejecutadas,
      })
    : { ejecutadas, cuotasVencidasHoyCount: 0, cuotasFuturasCount: 0, acciones: [], proximasCuotas: [] };

  ejecutadas = cuotasRes.ejecutadas;
  acciones.push(...cuotasRes.acciones);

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
    } catch (err) {
      console.warn("[scheduler] aviso sincronizando origen:", err instanceof Error ? err.message : "error");
    }
  }

  // ── Paso D: Cobro recurrente autónomo (mandato "Pix Automático MX") ────
  // Por cada autorización activa cuyo proximo_cobro ya venció, se CREA la
  // cuenta del mes y se emite un cobro CoDi real + aviso; el webhook de pey
  // marca pagado y timbra CFDI igual que siempre. No es débito automático:
  // el cliente aprueba el cobro en su app bancaria. El cuerpo por mandato
  // vive en `procesarAutorizacionRecurrente` (reutilizado también por
  // POST /api/autorizaciones/[id]/simular-corte para el botón de demo).
  if (!onlySeguimientoId && negocio?.peyApiKey) {
    const vencidas = await listarAutorizacionesVencidas(sb, negocioId, hoyIso);
    const mesTexto = new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Mexico_City",
      month: "long",
      year: "numeric",
    }).format(now);

    for (const aut of vencidas) {
      const cobroMonto = Math.min(aut.montoCentavos, aut.montoMaxCentavos ?? aut.montoCentavos);

      if (dryRun) {
        acciones.push({
          tipo: "recurrente",
          cuentaId: aut.id,
          clienteNombre: aut.clienteNombre,
          canal: aut.canal === "voz" ? "voz" : "whatsapp",
          detalle: `Simulación: generar cobro CoDi recurrente de $${(cobroMonto / 100).toFixed(2)} (${aut.concepto} ${mesTexto})`,
          estatus: "simulado",
        });
        continue;
      }

      if (ejecutadas >= maxAcciones) {
        acciones.push({
          tipo: "recurrente",
          cuentaId: aut.id,
          clienteNombre: aut.clienteNombre,
          canal: "whatsapp",
          detalle: "Pospuesto por límite de acciones por ciclo",
          estatus: "omitido",
        });
        continue;
      }

      const accion = await procesarAutorizacionRecurrente({ sb, negocio, negocioId, autorizacion: aut, origin, hoyIso, mesTexto });
      if (accion.estatus === "ejecutado") recurrentesCobradas += 1;
      ejecutadas += 1;
      acciones.push(accion);
    }
  }

  // ── Paso E: Cuadre diario automático contra pey (reconciliación) ───────
  // Si un webhook de pey se pierde (red, reinicio, etc.), este paso lo
  // detecta y recupera el pago SOLO, todos los días, sin que nadie tenga que
  // darle clic al botón manual. Misma reacción que el webhook (marca pagado,
  // acumula abono, timbra CFDI); nunca duplica gracias al reclamo atómico.
  let reconciliadosAuto = 0;
  if (!onlySeguimientoId) {
    if (dryRun) {
      const { count: pendientesCount } = await sb
        .from("cobros")
        .select("id", { count: "exact", head: true })
        .eq("negocio_id", negocioId)
        .neq("estatus", "pagado");
      if (pendientesCount) {
        acciones.push({
          tipo: "reconciliacion",
          cuentaId: "-",
          clienteNombre: "Cuadre diario",
          canal: "sistema",
          detalle: `Simulación: revisar ${pendientesCount} cobro(s) pendientes contra pey`,
          estatus: "simulado",
        });
      }
    } else {
      try {
        const rec = await reconciliarCobrosPendientes(sb, { negocioId, limit: 20 });
        reconciliadosAuto = rec.reconciliados;
        if (rec.revisados > 0) {
          acciones.push({
            tipo: "reconciliacion",
            cuentaId: "-",
            clienteNombre: "Cuadre diario",
            canal: "sistema",
            detalle: `Revisados ${rec.revisados} cobro(s) pendientes; recuperados ${rec.reconciliados} pago(s) perdido(s) por pey`,
            estatus: rec.reconciliados > 0 ? "ejecutado" : "omitido",
          });
        }
      } catch (err) {
        console.warn("[scheduler] aviso en cuadre automático:", err instanceof Error ? err.message : "error");
      }
    }
  }

  if (!dryRun) {
    await logAction(sb, {
      negocioId,
      accion: "cron.ejecutado",
      detalle: `acciones=${ejecutadas} callbacksVencidos=${callbacksVencidosCount} cuotasVencidas=${cuotasRes.cuotasVencidasHoyCount} recurrentes=${recurrentesCobradas} reconciliados=${reconciliadosAuto} pushOrigen=${estatusEmpujadosOrigen}`,
      meta: {
        fechaHoy: hoyIso,
        ejecutadas,
        callbacksVencidosCount,
        cuotasVencidasHoyCount: cuotasRes.cuotasVencidasHoyCount,
        recurrentesCobradas,
        reconciliadosAuto,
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
      cuotasVencidasHoy: cuotasRes.cuotasVencidasHoyCount,
      cuotasFuturas: cuotasRes.cuotasFuturasCount,
      estatusEmpujadosOrigen,
      recurrentesCobradas,
      reconciliadosAuto,
      accionesEjecutadas: ejecutadas,
    },
    acciones,
    proximosCallbacks,
    proximasCuotas: cuotasRes.proximasCuotas,
  };
}
