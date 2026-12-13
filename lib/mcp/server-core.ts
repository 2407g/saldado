/**
 * Núcleo de herramientas MCP de Saldado (compartido por `/api/mcp` y stdio).
 *
 * Permite que cualquier agente IA (Claude Desktop, Cursor, Antigravity, etc.)
 * liste cartera, genere cobros CoDi reales vía `lib/cobros.ts`, consulte pagos,
 * dispare llamadas de Voz IA / reagendamientos y obtenga CFDIs 4.0 + Merkle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { logAction } from "@/lib/audit";
import { decryptPhone, encryptPhone } from "@/lib/phone-crypto";
import { computeReceiptMerkle } from "@/lib/audit/merkle";
import { issueArchivoToken } from "@/lib/consent-token";
import { emitirCobroCodi } from "@/lib/cobros";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import { getNegocioConfig } from "@/lib/negocios";
import { checkRateLimit } from "@/lib/rate-limit";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";
import { esCuentaDePrueba, aliasNombreCliente, limpiarNombreLibreMcp, validarMontoNuevaCuentaMcp } from "@/lib/demo-filtro";
import { autorizarPushMcpPublico, esMetodoPush, TOPE_PUSH_MCP_PESOS } from "./push-jurado";
export { MCP_TOOLS, type McpToolDef } from "./tools-catalog";

const UuidSchema = z.string().uuid();

export async function executeMcpTool(
  sb: SupabaseClient,
  negocioIdDefault: string,
  origin: string,
  toolName: string,
  rawArgs: Record<string, unknown>,
  // `true` cuando la llamada llegó SIN API key (modo demo público de
  // /api/mcp): cierra el teléfono guardado de la cuenta como canal de
  // SMS/Push, incluso si en el futuro algún caller público deja de limpiar
  // `rawArgs.telefono` antes de llegar aquí.
  publicMode = false,
  // Solo el chat del tablero demo: número que el visitante escribió para el Push (nunca el guardado, nunca SMS).
  telefonoPushVisitante?: string,
  ipCliente = "mcp",
): Promise<unknown> {
  const negCandidate = typeof rawArgs.negocioId === "string" ? rawArgs.negocioId : negocioIdDefault;
  const negocioId = UuidSchema.safeParse(negCandidate).success ? negCandidate : DEMO_NEGOCIO_ID;
  let result: unknown;
  switch (toolName) {
    case "saldado_listar_cartera": {
      let q = sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus, origen, vence_el")
        .eq("negocio_id", negocioId)
        .order("creado_el", { ascending: false })
        .limit(25);
      if (typeof rawArgs.estatus === "string") q = q.eq("estatus", rawArgs.estatus);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      result = {
        negocioId,
        // Mismo filtro que la cartera pública de /demo: las cuentas efímeras
        // de un visitante (agenda_visitante) o de "Cóbrame" de prueba
        // (piloto) no son cartera real del negocio — UI, API y MCP deben
        // contar la misma historia.
        cuentas: (data ?? [])
          .filter((c) => !esCuentaDePrueba(c.origen as string | null))
          .map((c) => {
            const total = Number(c.monto_centavos);
            const pagado = Number(c.pagado_centavos ?? 0);
            return {
              id: c.id,
              clienteNombre: aliasNombreCliente(String(c.cliente_nombre ?? ""), c.origen as string | null),
              concepto: c.concepto,
              montoPesos: Number((total / 100).toFixed(2)),
              pagadoPesos: Number((pagado / 100).toFixed(2)),
              saldoPesos: Number((Math.max(0, total - pagado) / 100).toFixed(2)),
              estatus: c.estatus,
              origen: c.origen,
              venceEl: c.vence_el,
            };
          }),
      };
      break;
    }
    case "saldado_generar_cobro_codi": {
      const metodo = esMetodoPush(rawArgs.metodo) ? "pn" : rawArgs.metodo === "enlace" ? "enlace" : "qr";
      // Push público MCP: código dedicado+teléfono+tope+cupos antes de crear
      // nada; sin código, error claro (nunca QR silencioso). Saldado AI ya
      // autorizó con cookie (telefonoPushVisitante) y no revalida.
      const telPushMcp = metodo === "pn" && publicMode && !telefonoPushVisitante
        ? await autorizarPushMcpPublico(rawArgs, ipCliente) : null;
      let cuentaId = typeof rawArgs.cuentaId === "string" && UuidSchema.safeParse(rawArgs.cuentaId).success
        ? rawArgs.cuentaId
        : null;
      if (!cuentaId) {
        const clienteNombre = typeof rawArgs.clienteNombre === "string" ? limpiarNombreLibreMcp(rawArgs.clienteNombre) : "";
        const concepto = typeof rawArgs.concepto === "string" ? rawArgs.concepto.trim() : "";
        const montoPesos = Number(rawArgs.montoPesos ?? 0);
        if (!clienteNombre || !concepto || !Number.isFinite(montoPesos) || montoPesos <= 0) {
          throw new Error("Indica cuentaId o (clienteNombre, concepto, montoPesos > 0).");
        }
        validarMontoNuevaCuentaMcp(montoPesos, publicMode);
        const phone = typeof rawArgs.telefono === "string" ? normalizeMexicanPhone(rawArgs.telefono) : null;
        const { data: nueva, error } = await sb
          .from("cuentas_por_cobrar")
          .insert({
            negocio_id: negocioId,
            cliente_nombre: clienteNombre,
            cliente_tel: phone?.e164 ? encryptPhone(phone.e164) : null,
            concepto: concepto.slice(0, 120),
            monto_centavos: Math.round(montoPesos * 100),
            estatus: "vencida",
            origen: "mcp",
          })
          .select("id")
          .single();
        if (error || !nueva) throw new Error(error?.message ?? "No se pudo crear la cuenta");
        cuentaId = String(nueva.id);
      }
      // Sin el filtro de negocio_id, cualquier caller (público o con key de
      // OTRO negocio) podía pasar el cuentaId de un tercero y generar un
      // cobro real sobre una cuenta que no le pertenece (IDOR). `negocioId`
      // ya viene resuelto arriba (DEMO_NEGOCIO_ID en modo público, o el
      // negocio del propio dueño de la key), así que basta exigir que
      // coincida con la cuenta.
      const { data: cuenta } = await sb
        .from("cuentas_por_cobrar")
        .select("id, negocio_id, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
        .eq("id", cuentaId)
        .eq("negocio_id", negocioId)
        .maybeSingle();
      if (!cuenta) throw new Error("Cuenta no encontrada");
      const saldo = Math.max(0, Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0));
      if (cuenta.estatus === "pagada" || saldo <= 0) {
        throw new Error("La cuenta ya está liquidada al 100%.");
      }
      const negocio = await getNegocioConfig(String(cuenta.negocio_id));
      if (!negocio?.peyApiKey) throw new Error("El negocio no tiene PEY_API_KEY activa.");
      const montoReq = Number(rawArgs.montoPesos ?? 0);
      const montoCentavos =
        Number.isFinite(montoReq) && montoReq > 0 ? Math.min(saldo, Math.round(montoReq * 100)) : saldo;

      // En modo público nunca leemos el teléfono guardado de la cuenta ni lo
      // usamos como destino de SMS/Push: ese número es de un cliente real
      // (María/Juan), no del visitante anónimo que está llamando la API.
      const savedTel = publicMode ? null : decryptPhone((cuenta.cliente_tel as string | null) ?? null);
      const phone = publicMode
        ? normalizeMexicanPhone(telPushMcp ?? telefonoPushVisitante ?? "")
        : normalizeMexicanPhone(typeof rawArgs.telefono === "string" ? rawArgs.telefono : String(savedTel ?? ""));
      if (metodo === "pn" && publicMode && montoCentavos > TOPE_PUSH_MCP_PESOS * 100) {
        throw new Error(`Push CoDi tiene tope de $${TOPE_PUSH_MCP_PESOS} por cobro en la demo. Indica montoPesos de $${TOPE_PUSH_MCP_PESOS} o menos; no se generó QR ni enlace.`);
      }
      if (metodo === "pn" && !phone?.local10) {
        throw new Error("Push CoDi (pn) requiere un teléfono mexicano válido de 10 dígitos.");
      }

      const cobro = await emitirCobroCodi({
        sb,
        negocio,
        cuentaId,
        concepto: String(cuenta.concepto),
        montoCentavos,
        metodo,
        payerPhone: phone?.local10,
        clienteTel: publicMode ? null : phone?.e164 ?? savedTel ?? null,
        enviarSms: false, // SMS eliminado para todos
        origin,
      });

      result = {
        cobroId: cobro.cobroId,
        cuentaId,
        metodo: cobro.metodo,
        montoPesos: Number((cobro.montoCentavos / 100).toFixed(2)),
        numRef: cobro.numRef,
        paymentUrl: cobro.paymentUrl,
        qrPayload: cobro.qrPayload,
        codiId: cobro.codiId,
        smsEnviado: cobro.smsEnviado,
      };
      break;
    }

    case "saldado_estatus_pago": {
      const cobroId = typeof rawArgs.cobroId === "string" && UuidSchema.safeParse(rawArgs.cobroId).success ? rawArgs.cobroId : null;
      const cuentaIdParam = typeof rawArgs.cuentaId === "string" && UuidSchema.safeParse(rawArgs.cuentaId).success ? rawArgs.cuentaId : null;
      if (!cobroId && !cuentaIdParam) throw new Error("Indica cobroId o cuentaId UUID válido.");

      // Sin filtrar por negocio_id, cualquier caller (público o con key de
      // OTRO negocio) podía pasar el cobroId/cuentaId de un tercero y leer
      // su cliente, saldo, CFDI y Merkle (IDOR de lectura). `negocioId` ya
      // viene resuelto arriba, igual que en `saldado_generar_cobro_codi`.
      let cobroRow: Record<string, unknown> | null = null;
      if (cobroId) {
        const { data } = await sb
          .from("cobros")
          .select("id, cuenta_id, negocio_id, estatus, metodo, num_ref, monto_centavos, pey_charge_id, pey_transaction_id, pagado_el, creado_el")
          .eq("id", cobroId)
          .eq("negocio_id", negocioId)
          .maybeSingle();
        cobroRow = data as Record<string, unknown> | null;
      } else if (cuentaIdParam) {
        const { data } = await sb
          .from("cobros")
          .select("id, cuenta_id, negocio_id, estatus, metodo, num_ref, monto_centavos, pey_charge_id, pey_transaction_id, pagado_el, creado_el")
          .eq("cuenta_id", cuentaIdParam)
          .eq("negocio_id", negocioId)
          .order("creado_el", { ascending: false })
          .limit(1)
          .maybeSingle();
        cobroRow = data as Record<string, unknown> | null;
      }

      const targetCuentaId = (cobroRow?.cuenta_id as string | undefined) ?? cuentaIdParam;
      const { data: cuenta } = targetCuentaId
        ? await sb
            .from("cuentas_por_cobrar")
            .select("id, cliente_nombre, monto_centavos, pagado_centavos, estatus, origen")
            .eq("id", targetCuentaId)
            .eq("negocio_id", negocioId)
            .maybeSingle()
        : { data: null };

      const { data: factura } = cobroRow?.id
        ? await sb
            .from("facturas")
            .select("uuid_cfdi, receptor_rfc, timbrado_el")
            .eq("cobro_id", String(cobroRow.id))
            .order("timbrado_el", { ascending: false })
            .limit(1)
            .maybeSingle()
        : { data: null };

      const merkle =
        cobroRow && targetCuentaId
          ? computeReceiptMerkle({
              cuentaId: targetCuentaId,
              montoCentavos: Number(cobroRow.monto_centavos),
              peyTransactionId: String(cobroRow.pey_transaction_id ?? cobroRow.pey_charge_id ?? cobroRow.id),
              uuidCfdi: (factura?.uuid_cfdi as string | null) ?? null,
            })
          : null;

      result = {
        cuenta: cuenta
          ? {
              id: cuenta.id,
              clienteNombre: aliasNombreCliente(String(cuenta.cliente_nombre ?? ""), (cuenta.origen as string | null) ?? null),
              estatus: cuenta.estatus,
              saldoPesos: Number(
                (Math.max(0, Number(cuenta.monto_centavos) - Number(cuenta.pagado_centavos ?? 0)) / 100).toFixed(2),
              ),
            }
          : null,
        cobro: cobroRow,
        factura,
        merkle,
      };
      break;
    }

    case "saldado_agendar_llamada_voz": {
      const cuentaId = typeof rawArgs.cuentaId === "string" && UuidSchema.safeParse(rawArgs.cuentaId).success ? rawArgs.cuentaId : null;
      if (!cuentaId) throw new Error("cuentaId UUID requerido.");

      const { data: cuenta } = await sb
        .from("cuentas_por_cobrar")
        .select("id, negocio_id, cliente_tel")
        .eq("id", cuentaId)
        .maybeSingle();
      if (!cuenta) throw new Error("Cuenta no encontrada.");

      const dias = typeof rawArgs.dias === "number" && rawArgs.dias >= 1 ? Math.round(rawArgs.dias) : null;
      const motivo = typeof rawArgs.motivo === "string" ? rawArgs.motivo : null;
      const savedTel = decryptPhone((cuenta.cliente_tel as string | null) ?? null);
      const tel = typeof rawArgs.telefono === "string" && rawArgs.telefono.trim()
        ? rawArgs.telefono.trim()
        : String(savedTel ?? "");

      if (dias) {
        const seg = await crearSeguimiento(sb, {
          negocioId: String(cuenta.negocio_id),
          cuentaId,
          tipo: "callback",
          canal: "voz",
          dias,
          motivo: motivo ?? "Agendado vía MCP",
          telefono: tel || null,
        });
        result = { agendado: true, seguimiento: seg };
      } else {
        if (!tel) throw new Error("Falta teléfono mexicano de 10 dígitos para marcar.");
        // Mismo límite que /api/vapi/llamar (3 cada 5 min): sin esto, un caller MCP
        // solo heredaba el límite genérico del endpoint (30/min), hasta 10x más llamadas reales.
        const rl = await checkRateLimit(`vapi:mcp:${negocioId}`, 3, 300_000, { failClosed: true });
        if (!rl.ok) {
          throw new Error("Límite de llamadas de Voz IA alcanzado (máx. 3 cada 5 minutos). Intenta de nuevo en unos minutos.");
        }
        result = await iniciarLlamadaVapi({
          sb,
          cuentaId,
          telefono: tel,
          origin,
          motivoSeguimiento: motivo,
        });
      }
      break;
    }

    case "saldado_timbrar_recibo": {
      const cobroIdParam = typeof rawArgs.cobroId === "string" && UuidSchema.safeParse(rawArgs.cobroId).success ? rawArgs.cobroId : null;
      const cuentaIdParam = typeof rawArgs.cuentaId === "string" && UuidSchema.safeParse(rawArgs.cuentaId).success ? rawArgs.cuentaId : null;
      if (!cobroIdParam && !cuentaIdParam) throw new Error("Indica cobroId o cuentaId UUID.");

      const { data: cobro } = cobroIdParam
        ? await sb
            .from("cobros")
            .select("id, cuenta_id, monto_centavos, estatus, pey_transaction_id, pey_charge_id, num_ref")
            .eq("id", cobroIdParam)
            .maybeSingle()
        : await sb
            .from("cobros")
            .select("id, cuenta_id, monto_centavos, estatus, pey_transaction_id, pey_charge_id, num_ref")
            .eq("cuenta_id", cuentaIdParam!)
            .eq("estatus", "pagado")
            .order("pagado_el", { ascending: false })
            .limit(1)
            .maybeSingle();

      if (!cobro) throw new Error("No se encontró un cobro liquidado para emitir recibo.");
      const cId = String(cobro.cuenta_id);
      const { data: factura } = await sb
        .from("facturas")
        .select("uuid_cfdi, receptor_rfc, timbrado_el")
        .eq("cobro_id", String(cobro.id))
        .order("timbrado_el", { ascending: false })
        .limit(1)
        .maybeSingle();

      const merkle = computeReceiptMerkle({
        cuentaId: cId,
        montoCentavos: Number(cobro.monto_centavos),
        peyTransactionId: String(cobro.pey_transaction_id ?? cobro.pey_charge_id ?? cobro.id),
        uuidCfdi: (factura?.uuid_cfdi as string | null) ?? null,
      });

      result = {
        cobroId: cobro.id,
        cuentaId: cId,
        numRef: cobro.num_ref,
        uuidCfdi: factura?.uuid_cfdi ?? null,
        receptorRfc: factura?.receptor_rfc ?? "XAXX010101000",
        pdfUrl: `${origin}/api/cuentas/${cId}/recibo/archivo?formato=pdf&cobroId=${cobro.id}&token=${issueArchivoToken(cId, cobro.id)}`,
        xmlUrl: `${origin}/api/cuentas/${cId}/recibo/archivo?formato=xml&cobroId=${cobro.id}&token=${issueArchivoToken(cId, cobro.id)}`,
        merkle,
      };
      break;
    }

    case "saldado_conectar_crm": {
      const provider = String(rawArgs.provider ?? "");
      if (provider === "hubspot" || provider === "salesforce") {
        result = {
          provider,
          metodo: "oauth_1_clic",
          connectUrl: `${origin}/api/integraciones/oauth/${provider}/connect?negocioId=${negocioId}`,
          alternativaManual: `${origin}/api/integraciones (POST con accessToken)`,
        };
      } else if (provider === "alegra" || provider === "bind") {
        result = {
          provider,
          metodo: "apikey",
          configEndpoint: `${origin}/api/integraciones`,
          syncEndpoint: `${origin}/api/cartera/sync`,
        };
      } else if (provider === "webhook") {
        result = {
          provider: "webhook",
          metodo: "hmac_sha256",
          webhookUrl: `${origin}/api/cartera/webhook`,
          docs: `${origin}/demo`,
        };
      } else {
        throw new Error(`Proveedor desconocido: ${provider}`);
      }
      break;
    }

    default:
      throw new Error(`Herramienta MCP no reconocida: ${toolName}`);
  }

  await logAction(sb, {
    negocioId,
    accion: "mcp.tool_call",
    detalle: `tool=${toolName}`,
    meta: { toolName },
  });

  return result;
}
