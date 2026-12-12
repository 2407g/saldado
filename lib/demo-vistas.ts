/**
 * Loader compartido para las vistas operativas de /demo (Voz IA Logs, Cobros CoDi, CFDI 4.0).
 * Usado por `app/demo/page.tsx` (SSR inicial) y `GET /api/demo/vistas` (refresco en vivo).
 * Todo dato textual se sanitiza para nunca exponer teléfonos personales al navegador.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeReceiptMerkle } from "@/lib/audit/merkle";
import { DEMO_NEGOCIO_ID } from "@/lib/cobranza/politica-store";
import { issueArchivoToken } from "@/lib/consent-token";
import { sanitizeAuditMeta, sanitizePhoneText, sanitizeSensitiveText } from "@/lib/privacy";
import {
  aliasConceptoCliente,
  aliasNombreCliente,
  limpiarReporteVapi,
  ocultarCuentaIdEnDetalle,
  sanitizeNombreRealEnTexto,
  sanitizeNombrePruebaEnDetalle,
} from "@/lib/demo-filtro";

export interface AuditLogItem {
  id: string;
  accion: string;
  detalle: string | null;
  meta: Record<string, unknown>;
  creado_el: string;
}

export interface CobroVistaItem {
  id: string;
  cuenta_id: string;
  cliente_nombre: string;
  concepto: string;
  metodo: "qr" | "pn" | "enlace" | string;
  num_ref: string;
  monto_centavos: number;
  estatus: string;
  payment_url: string | null;
  pey_transaction_id: string | null;
  creado_el: string;
  pagado_el: string | null;
}

export interface FacturaVistaItem {
  id: string;
  cobro_id: string;
  cuenta_id: string;
  cliente_nombre: string;
  concepto: string;
  monto_centavos: number;
  num_ref: string;
  uuid_cfdi: string | null;
  receptor_rfc: string | null;
  timbrado_el: string;
  pdfUrl: string;
  xmlUrl: string;
  merkleRoot: string;
}

export interface DemoVistasSnapshot {
  logs: AuditLogItem[];
  cobros: CobroVistaItem[];
  facturas: FacturaVistaItem[];
  /** Única fuente de verdad de Recuperado: suma de cobros CoDi con estatus pagado. */
  recuperadoCobrosCentavos: number;
}

export async function cargarVistasDemo(
  sb: SupabaseClient,
  negocioId = DEMO_NEGOCIO_ID,
): Promise<DemoVistasSnapshot> {
  const [{ data: logsRaw }, { data: cobrosRaw }, { data: cuentasRaw }, { data: facturasRaw }] =
    await Promise.all([
      sb
        .from("logs_auditoria")
        .select("id, accion, detalle, meta, creado_el")
        .eq("negocio_id", negocioId)
        .order("creado_el", { ascending: false })
        .limit(80),
      sb
        .from("cobros")
        .select(
          "id, cuenta_id, pey_charge_id, pey_transaction_id, num_ref, metodo, monto_centavos, estatus, payment_url, creado_el, pagado_el",
        )
        .eq("negocio_id", negocioId)
        .order("creado_el", { ascending: false })
        .limit(80),
      sb
        .from("cuentas_por_cobrar")
        .select("id, cliente_nombre, concepto, origen")
        .eq("negocio_id", negocioId)
        .limit(200),
      sb
        .from("facturas")
        .select("id, cobro_id, uuid_cfdi, receptor_rfc, timbrado_el")
        .order("timbrado_el", { ascending: false })
        .limit(80),
    ]);

  const cuentasMap = new Map<string, { cliente_nombre: string; concepto: string }>();
  for (const c of cuentasRaw ?? []) {
    cuentasMap.set(String(c.id), {
      // Los cobros/CFDI de cuentas de prueba (piloto/agenda_visitante) NO se
      // ocultan de estas vistas (son evidencia real de ejecución en
      // producción) — solo se alias el nombre real a uno neutro.
      cliente_nombre: aliasNombreCliente(String(c.cliente_nombre ?? "Cliente"), (c.origen as string | null) ?? null),
      concepto: aliasConceptoCliente(String(c.concepto ?? ""), (c.origen as string | null) ?? null),
    });
  }

  const cobrosMap = new Map<
    string,
    {
      cuenta_id: string;
      monto_centavos: number;
      pey_transaction_id: string | null;
      pey_charge_id: string | null;
    }
  >();
  const hace24h = Date.now() - 24 * 60 * 60 * 1000;
  const cobrosRawAll: CobroVistaItem[] = (cobrosRaw ?? []).map((row) => {
    const cid = String(row.cuenta_id);
    const cta = cuentasMap.get(cid);
    cobrosMap.set(String(row.id), {
      cuenta_id: cid,
      monto_centavos: Number(row.monto_centavos ?? 0),
      pey_transaction_id: (row.pey_transaction_id as string | null) ?? null,
      pey_charge_id: (row.pey_charge_id as string | null) ?? null,
    });
    const estatusRaw = String(row.estatus ?? "pendiente");
    const creadoEl = String(row.creado_el ?? "");
    // "Pendientes" no debe inflarse con intentos abandonados: un cobro que
    // nunca se pagó ni se canceló en 24h se muestra como expirado (solo en
    // pantalla — nunca se borra ni se reescribe el estatus real en BD).
    const estatus =
      estatusRaw === "creado" && creadoEl && Date.parse(creadoEl) < hace24h ? "expirado" : estatusRaw;
    return {
      id: String(row.id),
      cuenta_id: cid,
      cliente_nombre: cta?.cliente_nombre ?? "Cliente",
      concepto: cta?.concepto ?? "Cobro CoDi",
      metodo: String(row.metodo ?? "qr"),
      num_ref: String(row.num_ref ?? ""),
      monto_centavos: Number(row.monto_centavos ?? 0),
      estatus,
      payment_url: (row.payment_url as string | null) ?? null,
      pey_transaction_id: (row.pey_transaction_id as string | null) ?? null,
      creado_el: creadoEl,
      pagado_el: (row.pagado_el as string | null) ?? null,
    };
  });

  // Regla única de verdad: conservar todos los pagados y, para pendientes,
  // únicamente el intento más reciente por cuenta (evita cargos duplicados acumulados).
  const seenPendingAccount = new Set<string>();
  const cobros = cobrosRawAll.filter((c) => {
    if (c.estatus === "pagado") return true;
    if (seenPendingAccount.has(c.cuenta_id)) return false;
    seenPendingAccount.add(c.cuenta_id);
    return true;
  });

  const logs: AuditLogItem[] = (logsRaw ?? [])
    .filter((row) => String(row.accion) !== "integracion.desconectada")
    .map((row) => {
      const accion = String(row.accion);
      // Saneamiento de SOLO LECTURA: `logs_auditoria` es WORM (nunca se
      // actualiza ni se borra), así que las filas viejas que se escribieron
      // antes de estas reglas (SID de Twilio sin enmascarar, "Cody" en vez
      // de "CoDi", nombres de prueba embebidos) se limpian aquí, cada vez
      // que se leen, sin tocar la fila real en Supabase.
      const detalle = (() => {
        const d = sanitizePhoneText((row.detalle as string | null) ?? null);
        if (d === null) return null;
        const d2 = sanitizeSensitiveText(d) ?? d;
        const d3 = sanitizeNombreRealEnTexto(d2);
        const d4 = sanitizeNombrePruebaEnDetalle(accion, d3);
        const d5 = limpiarReporteVapi(accion, d4);
        return ocultarCuentaIdEnDetalle(d5);
      })();
      return {
        id: String(row.id),
        accion,
        detalle,
        meta: sanitizeAuditMeta((row.meta as Record<string, unknown> | null) ?? {}),
        creado_el: String(row.creado_el ?? ""),
      };
    });

  const facturas: FacturaVistaItem[] = [];
  for (const f of facturasRaw ?? []) {
    const cobroId = String(f.cobro_id);
    const cobro = cobrosMap.get(cobroId);
    if (!cobro) continue;
    const cta = cuentasMap.get(cobro.cuenta_id);
    const uuidCfdi = (f.uuid_cfdi as string | null) ?? null;
    const merkle = computeReceiptMerkle({
      cuentaId: cobro.cuenta_id,
      montoCentavos: cobro.monto_centavos,
      peyTransactionId: String(cobro.pey_transaction_id ?? cobro.pey_charge_id ?? cobroId),
      uuidCfdi,
    });
    const token = issueArchivoToken(cobro.cuenta_id, cobroId);
    const numRef = cobrosRawAll.find((c) => c.id === cobroId)?.num_ref ?? "";
    facturas.push({
      id: String(f.id),
      cobro_id: cobroId,
      cuenta_id: cobro.cuenta_id,
      cliente_nombre: cta?.cliente_nombre ?? "Cliente",
      concepto: cta?.concepto ?? "Comprobante CFDI 4.0",
      monto_centavos: cobro.monto_centavos,
      num_ref: numRef,
      uuid_cfdi: uuidCfdi,
      receptor_rfc: (f.receptor_rfc as string | null) ?? "XAXX010101000",
      timbrado_el: String(f.timbrado_el ?? ""),
      pdfUrl: `/api/cuentas/${cobro.cuenta_id}/recibo/archivo?formato=pdf&cobroId=${cobroId}&token=${token}`,
      xmlUrl: `/api/cuentas/${cobro.cuenta_id}/recibo/archivo?formato=xml&cobroId=${cobroId}&token=${token}`,
      merkleRoot: merkle.root,
    });
  }

  // Única fuente de verdad de Recuperado: cobros CoDi pagados (incluye los
  // $1.00 de "Cóbrame" (origen=piloto), cuya cuenta no está en la cartera
  // visible pero cuyo cobro sí está en esta tabla).
  const recuperadoCobrosCentavos = cobrosRawAll
    .filter((c) => c.estatus === "pagado")
    .reduce((acc, c) => acc + Number(c.monto_centavos ?? 0), 0);

  return { logs, cobros, facturas, recuperadoCobrosCentavos };
}
