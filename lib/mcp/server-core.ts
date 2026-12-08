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
import { emitirCobroCodi } from "@/lib/cobros";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { crearSeguimiento } from "@/lib/cobranza/seguimientos";
import { getNegocioConfig } from "@/lib/negocios";
import { iniciarLlamadaVapi } from "@/lib/vapi/call";
import { normalizeMexicanPhone } from "@/lib/vapi/phone";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "saldado_listar_cartera",
    description: "Lista cuentas por cobrar del negocio con su saldo pendiente real, abonos y origen.",
    inputSchema: {
      type: "object",
      properties: {
        negocioId: { type: "string", description: "UUID del negocio (opcional; usa demo por defecto)." },
        estatus: {
          type: "string",
          enum: ["vigente", "vencida", "en_cobro", "pagada", "cancelada"],
          description: "Filtro opcional por estatus.",
        },
      },
    },
  },
  {
    name: "saldado_generar_cobro_codi",
    description:
      "Genera un cobro CoDi real vía pey (QR, Push a 10 dígitos o enlace) sobre una cuenta existente o creando una nueva.",
    inputSchema: {
      type: "object",
      properties: {
        cuentaId: { type: "string", description: "UUID de cuenta existente." },
        clienteNombre: { type: "string", description: "Nombre del deudor si se crea cuenta nueva." },
        telefono: { type: "string", description: "Teléfono mexicano (10 dígitos) para Push CoDi / SMS." },
        concepto: { type: "string", description: "Concepto del cobro si se crea cuenta nueva." },
        montoPesos: { type: "number", description: "Monto en pesos MXN (opcional si usa saldo de cuenta)." },
        metodo: { type: "string", enum: ["qr", "pn", "enlace"], default: "qr" },
      },
    },
  },
  {
    name: "saldado_estatus_pago",
    description: "Consulta el estado real de pago de un cobro o cuenta, saldo pendiente, CFDI 4.0 y Merkle Root.",
    inputSchema: {
      type: "object",
      properties: {
        cobroId: { type: "string", description: "UUID del cobro CoDi." },
        cuentaId: { type: "string", description: "UUID de la cuenta por cobrar." },
      },
    },
  },
  {
    name: "saldado_agendar_llamada_voz",
    description:
      "Lanza una llamada de Voz IA (Vapi) en este instante o agenda una llamada automática para dentro de N días.",
    inputSchema: {
      type: "object",
      properties: {
        cuentaId: { type: "string", description: "UUID de la cuenta por cobrar." },
        telefono: { type: "string", description: "Celular mexicano 10 dígitos (opcional si la cuenta ya tiene)." },
        dias: { type: "integer", description: "Si se indica (>= 1), agenda llamada automática futura." },
        motivo: { type: "string", description: "Motivo del seguimiento o llamada." },
      },
      required: ["cuentaId"],
    },
  },
  {
    name: "saldado_timbrar_recibo",
    description: "Obtiene el recibo fiscal CFDI 4.0 (UUID + links PDF/XML) y prueba criptográfica Merkle SHA-256.",
    inputSchema: {
      type: "object",
      properties: {
        cobroId: { type: "string", description: "UUID del cobro pagado." },
        cuentaId: { type: "string", description: "UUID de la cuenta." },
      },
    },
  },
  {
    name: "saldado_conectar_crm",
    description: "Devuelve el enlace OAuth 1-clic o instrucciones de conexión API para HubSpot, Salesforce, Alegra, Bind o Webhook.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["hubspot", "salesforce", "alegra", "bind", "webhook"],
        },
      },
      required: ["provider"],
    },
  },
];

const UuidSchema = z.string().uuid();

export async function executeMcpTool(
  sb: SupabaseClient,
  negocioIdDefault: string,
  origin: string,
  toolName: string,
  rawArgs: Record<string, unknown>,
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
        cuentas: (data ?? []).map((c) => {
          const total = Number(c.monto_centavos);
          const pagado = Number(c.pagado_centavos ?? 0);
          return {
            id: c.id,
            clienteNombre: c.cliente_nombre,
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
      const metodo = rawArgs.metodo === "pn" ? "pn" : rawArgs.metodo === "enlace" ? "enlace" : "qr";
      let cuentaId = typeof rawArgs.cuentaId === "string" && UuidSchema.safeParse(rawArgs.cuentaId).success
        ? rawArgs.cuentaId
        : null;

      if (!cuentaId) {
        const clienteNombre = typeof rawArgs.clienteNombre === "string" ? rawArgs.clienteNombre.trim() : "";
        const concepto = typeof rawArgs.concepto === "string" ? rawArgs.concepto.trim() : "";
        const montoPesos = Number(rawArgs.montoPesos ?? 0);
        if (!clienteNombre || !concepto || !Number.isFinite(montoPesos) || montoPesos <= 0) {
          throw new Error("Indica cuentaId o (clienteNombre, concepto, montoPesos > 0).");
        }
        const phone = typeof rawArgs.telefono === "string" ? normalizeMexicanPhone(rawArgs.telefono) : null;
        const { data: nueva, error } = await sb
          .from("cuentas_por_cobrar")
          .insert({
            negocio_id: negocioId,
            cliente_nombre: clienteNombre.slice(0, 120),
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

      const { data: cuenta } = await sb
        .from("cuentas_por_cobrar")
        .select("id, negocio_id, cliente_tel, concepto, monto_centavos, pagado_centavos, estatus")
        .eq("id", cuentaId)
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

      const savedTel = decryptPhone((cuenta.cliente_tel as string | null) ?? null);
      const phone = normalizeMexicanPhone(
        typeof rawArgs.telefono === "string" ? rawArgs.telefono : String(savedTel ?? ""),
      );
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
        clienteTel: phone?.e164 ?? savedTel ?? null,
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

      let cobroRow: Record<string, unknown> | null = null;
      if (cobroId) {
        const { data } = await sb
          .from("cobros")
          .select("id, cuenta_id, estatus, metodo, num_ref, monto_centavos, pey_charge_id, pey_transaction_id, pagado_el")
          .eq("id", cobroId)
          .maybeSingle();
        cobroRow = data as Record<string, unknown> | null;
      } else if (cuentaIdParam) {
        const { data } = await sb
          .from("cobros")
          .select("id, cuenta_id, estatus, metodo, num_ref, monto_centavos, pey_charge_id, pey_transaction_id, pagado_el")
          .eq("cuenta_id", cuentaIdParam)
          .order("creado_el", { ascending: false })
          .limit(1)
          .maybeSingle();
        cobroRow = data as Record<string, unknown> | null;
      }

      const targetCuentaId = (cobroRow?.cuenta_id as string | undefined) ?? cuentaIdParam;
      const { data: cuenta } = targetCuentaId
        ? await sb
            .from("cuentas_por_cobrar")
            .select("id, cliente_nombre, monto_centavos, pagado_centavos, estatus")
            .eq("id", targetCuentaId)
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
              clienteNombre: cuenta.cliente_nombre,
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
        pdfUrl: `${origin}/api/cuentas/${cId}/recibo/archivo?formato=pdf&cobroId=${cobro.id}`,
        xmlUrl: `${origin}/api/cuentas/${cId}/recibo/archivo?formato=xml&cobroId=${cobro.id}`,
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
